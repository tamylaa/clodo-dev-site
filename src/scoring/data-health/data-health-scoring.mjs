/**
 * Data Health Scoring — Contact Portfolio Analysis
 * 
 * Computes portfolio health across five contact data buckets:
 * - Free: Publicly sourced, zero acquisition cost
 * - Responsive: Generated through engagement cycles
 * - Paid: Purchased from data vendors
 * - Partner: From institutional relationships
 * - Referred: Socially transmitted by individuals
 * 
 * Each bucket has a quality score (0-100) and a volume ceiling indicator.
 * Portfolio score normalizes all buckets into a single 0-100 metric.
 */

/**
 * Dimension scores for a contact bucket
 * Each dimension is scored 0-5 and has a weight in the quality computation
 */
const DIMENSION_SPECS = {
  intentSignal: { weight: 0.30, label: 'Intent Signal', scores: { free: 1, responsive: 4, paid: 1, partner: 3, referred: 5 } },
  accuracy: { weight: 0.25, label: 'Accuracy', scores: { free: 2, responsive: 5, paid: 3, partner: 4, referred: 5 } },
  currentness: { weight: 0.20, label: 'Currentness', scores: { free: 2, responsive: 5, paid: 2, partner: 3, referred: 4 } },
  difficultyValue: { weight: 0.15, label: 'Difficulty Value', scores: { free: 1, responsive: 3, paid: 2, partner: 4, referred: 5 } },
  reachVelocity: { weight: 0.10, label: 'Reach Velocity', scores: { free: 4, responsive: 3, paid: 5, partner: 3, referred: 2 } },
};

/**
 * Dummy content model for UI preview.
 * This is intentional placeholder content until real attribution joins are wired.
 */
const BUCKET_CONTENT = {
  free: {
    title: 'Free contact data',
    subtitle: 'Publicly sourced, imported, zero cost',
    narrative:
      'Free data gives you volume immediately. Import from at least one public source to establish your baseline. Expect low intent but high reach.',
    actionLabel: 'Start free data import',
    displayScore: 84,
  },
  responsive: {
    title: 'Responsive contact data',
    subtitle: 'Generated through your outreach cycles - inbound and outbound',
    narrative:
      'This is your highest quality bucket and you have none. Every outreach cycle generates responsive data - start capturing it systematically or it dissolves into email threads.',
    actionLabel: 'Set up response capture',
    displayScore: 45,
  },
  paid: {
    title: 'Paid contact data',
    subtitle: 'Purchased from data vendors - identity upfront, thin signal',
    narrative:
      'Paid data gives you immediate volume and identity. Useful for cold starts but decays fast - plan to use within 60 days of purchase.',
    actionLabel: 'Evaluate data vendors',
    displayScore: 68,
  },
  partner: {
    title: 'Partner contact data',
    subtitle: 'From institutional relationships - co-marketing, integrations, resellers',
    narrative:
      'Partner data arrives with relational context - the contact knows the partner who vouched for you. One good partner relationship is worth thousands of cold contacts.',
    actionLabel: 'Identify one partner candidate',
    displayScore: 90,
  },
  referred: {
    title: 'Referred contact data',
    subtitle: 'Socially transmitted - individual endorsement, highest trust transfer',
    narrative:
      'Referred contacts convert at the highest rate of any bucket. Even 10 referred contacts outperform 1000 cold. Build one referral trigger into your next campaign.',
    actionLabel: 'Add referral trigger to campaign',
    displayScore: 91,
  },
};

/** Portfolio weight multiplier for each bucket type */
const BUCKET_WEIGHTS = {
  free: 0.8,
  responsive: 1.4,
  paid: 0.9,
  partner: 1.1,
  referred: 1.5,
};

/** Volume ceiling ceiling pip count (max 5) for each bucket */
const VOLUME_CEILINGS = {
  free: 5,
  responsive: 3,
  paid: 4,
  partner: 2,
  referred: 1,
};

/** Bucket states */
const BUCKET_STATES = {
  INACTIVE: 'inactive',
  BUILDING: 'building',
  ACTIVE: 'active',
};

/**
 * Compute quality score for a single bucket (0-100)
 * Quality = sum(dimension_score * weight) where dimension_score is normalized to 0-1
 */
function computeBucketQuality(bucketType) {
  const specs = DIMENSION_SPECS;
  let totalScore = 0;
  let totalWeight = 0;

  for (const [_dimensionKey, dimensionSpec] of Object.entries(specs)) {
    const dimensionScore = dimensionSpec.scores[bucketType] || 0;
    const normalizedScore = dimensionScore / 5; // Normalize to 0-1
    totalScore += normalizedScore * dimensionSpec.weight;
    totalWeight += dimensionSpec.weight;
  }

  return totalWeight > 0 ? Math.round((totalScore / totalWeight) * 100) : 0;
}

/**
 * Compute portfolio score from bucket states and qualities
 * Portfolio score = sum(bucket_quality * bucket_weight) / sum(active_bucket_weights)
 * Inactive buckets contribute 0, building contributes 50% of their weight
 */
function computePortfolioScore(buckets) {
  let weightedSum = 0;
  let activeWeightSum = 0;

  for (const bucket of buckets) {
    const bucketType = bucket.type; // 'free', 'responsive', etc.
    const state = bucket.state || BUCKET_STATES.INACTIVE;
    const quality = bucket.quality || computeBucketQuality(bucketType);
    const weight = BUCKET_WEIGHTS[bucketType] || 1;

    if (state === BUCKET_STATES.ACTIVE) {
      weightedSum += (quality / 100) * weight;
      activeWeightSum += weight;
    } else if (state === BUCKET_STATES.BUILDING) {
      weightedSum += (quality / 100) * weight * 0.5;
      activeWeightSum += weight * 0.5;
    }
    // INACTIVE contributes nothing
  }

  if (activeWeightSum === 0) {
    return 0;
  }
  return Math.round((weightedSum / activeWeightSum) * 100);
}

/**
 * Identify the primary constraint (highest-value gap)
 * Priority: referred first, responsive, partner, free, paid
 * Within same priority, building ranks above inactive
 */
function identifyPrimaryConstraint(buckets) {
  const priorityOrder = ['referred', 'responsive', 'partner', 'free', 'paid'];
  const stateRank = { active: 3, building: 2, inactive: 1 };

  let bestGap = null;
  let bestScore = -Infinity;

  for (const bucketType of priorityOrder) {
    const bucket = buckets.find(b => b.type === bucketType);
    if (!bucket) {
      continue;
    }

    const state = bucket.state || BUCKET_STATES.INACTIVE;
    const isGap = state !== BUCKET_STATES.ACTIVE;

    if (isGap) {
      const score = priorityOrder.indexOf(bucketType) * 1000 + stateRank[state];
      if (score > bestScore) {
        bestScore = score;
        bestGap = bucket;
      }
    }
  }

  return bestGap;
}

/**
 * Assess portfolio balance
 * Returns: { balanceStatus, rationale }
 * - volume-heavy: intent signal avg < 0.35, volume ceiling avg high
 * - high-quality-dry: intent avg > 0.70, volume avg < 0.35
 * - well-balanced: 4+ buckets active or mixed metrics
 */
function assessPortfolioBalance(buckets) {
  const activeBuckets = buckets.filter(b => b.state === BUCKET_STATES.ACTIVE);
  
  if (activeBuckets.length === 0) {
    return { status: 'inactive', rationale: 'No active contact sources detected.' };
  }

  if (activeBuckets.length >= 4) {
    return { status: 'well-balanced', rationale: 'Portfolio spans four or more contact sources.' };
  }

  // Compute average intent signal and volume ceiling across active buckets
  const intentSignals = activeBuckets.map(b => {
    const intentScore = DIMENSION_SPECS.intentSignal.scores[b.type] || 0;
    return intentScore / 5;
  });
  const volumeCeilings = activeBuckets.map(b => {
    return VOLUME_CEILINGS[b.type] || 0 / 5;
  });

  const intentAvg = intentSignals.reduce((a, b) => a + b, 0) / Math.max(1, intentSignals.length);
  const volumeAvg = volumeCeilings.reduce((a, b) => a + b, 0) / Math.max(1, volumeCeilings.length);

  if (intentAvg < 0.35) {
    return { status: 'volume-heavy', rationale: 'High reach but low intent signal. Contacts lack readiness indicators.' };
  }
  if (intentAvg > 0.70 && volumeAvg < 0.35) {
    return { status: 'high-quality-dry', rationale: 'High-quality but limited volume. Will deplete quickly.' };
  }

  return { status: 'mixed', rationale: 'Portfolio has mixed intent and volume characteristics.' };
}

/**
 * Generate actionable nudge based on portfolio state
 */
function generateNudge(primaryConstraint, _portfolioScore, _activeBucketCount) {
  if (!primaryConstraint) {
    return {
      title: 'Portfolio Complete',
      copy: 'All five contact sources are active. Focus now on quality and engagement velocity.',
      action: 'Review responsive data capture and outreach velocity.',
      buttonLabel: 'Check cycles',
    };
  }

  const { type: bucketType, state } = primaryConstraint;

  if (state === BUCKET_STATES.INACTIVE) {
    const copies = {
      referred: `Add referred contacts through partnership programs. Each referral carries 1.5× weight in your portfolio.`,
      responsive: `Capture responsive contacts from engagement cycles. These carry the highest accuracy signal (1.4× weight).`,
      partner: `Unlock partner channels through co-marketing or integrations (1.1× weight).`,
      free: `Bootstrap with free sources while building owned channels. Foundation play (0.8× weight).`,
      paid: `Purchase from reputable vendors for volume. Highest velocity acquisition (0.9× weight).`,
    };
    return {
      title: `Activate ${bucketType.charAt(0).toUpperCase() + bucketType.slice(1)} Contacts`,
      copy: copies[bucketType] || 'Activate this contact source.',
      action: `Start ${bucketType} program this week.`,
      buttonLabel: `Activate ${bucketType}`,
    };
  }

  if (state === BUCKET_STATES.BUILDING) {
    const copies = {
      referred: `Referral program is in motion. Systematize the referral capture process to scale quality contacts.`,
      responsive: `Responsive capture is running. Accelerate engagement cycles to increase responsive data volume.`,
      partner: `Partner program launched. Expand partner relationships to increase quality contact flow.`,
      free: `Free data collection started. Establish regular capture cadence to maintain baseline reach.`,
      paid: `Paid vendor relationship initiated. Validate bounce rate and compliance weekly.`,
    };
    return {
      title: `Accelerate ${bucketType.charAt(0).toUpperCase() + bucketType.slice(1)} Capture`,
      copy: copies[bucketType] || 'Accelerate this program.',
      action: `Scale ${bucketType} capture process.`,
      buttonLabel: `Scale process`,
    };
  }

  return {
    title: 'Review Data Quality',
    copy: 'All active sources are now running. Audit contact accuracy and engagement signals weekly.',
    action: 'Review quality metrics and refresh decay.',
    buttonLabel: 'View metrics',
  };
}

/**
 * Build complete Data Health scorecard
 * Accepts userData or mock data with optional contact bucket states
 * Returns comprehensive portfolio diagnostics
 */
export function buildDataHealthScorecard(userData = {}) {
  // Default bucket configuration - can be overridden from userData
  const defaultBuckets = [
    { type: 'free', state: BUCKET_STATES.INACTIVE, count: 0 },
    { type: 'responsive', state: BUCKET_STATES.INACTIVE, count: 0 },
    { type: 'paid', state: BUCKET_STATES.BUILDING, count: 0 },
    { type: 'partner', state: BUCKET_STATES.INACTIVE, count: 0 },
    { type: 'referred', state: BUCKET_STATES.INACTIVE, count: 0 },
  ];

  // Allow override from userData if provided
  const contactBuckets = userData.contactDataBuckets || defaultBuckets;

  // Ensure all buckets have quality scores
  const bucketsWithQuality = contactBuckets.map(bucket => ({
    ...bucket,
    quality: bucket.quality !== undefined
      ? bucket.quality
      : (BUCKET_CONTENT[bucket.type]?.displayScore ?? computeBucketQuality(bucket.type)),
    volumeCeiling: VOLUME_CEILINGS[bucket.type] || 0,
    weight: BUCKET_WEIGHTS[bucket.type] || 1,
    title: BUCKET_CONTENT[bucket.type]?.title || `${bucket.type} contact data`,
    subtitle: BUCKET_CONTENT[bucket.type]?.subtitle || '',
    narrative: BUCKET_CONTENT[bucket.type]?.narrative || '',
    actionLabel: BUCKET_CONTENT[bucket.type]?.actionLabel || `Start ${bucket.type}`,
  }));

  const portfolioScore = computePortfolioScore(bucketsWithQuality);
  const primaryConstraint = identifyPrimaryConstraint(bucketsWithQuality);
  const balanceAssessment = assessPortfolioBalance(bucketsWithQuality);
  const nudge = generateNudge(primaryConstraint, portfolioScore, bucketsWithQuality.filter(b => b.state === BUCKET_STATES.ACTIVE).length);

  // Collect dimensions for each bucket for detail view
  const bucketDetails = bucketsWithQuality.map(bucket => {
    const dims = {};
    for (const [key, spec] of Object.entries(DIMENSION_SPECS)) {
      dims[key] = {
        score: spec.scores[bucket.type] || 0,
        max: 5,
        label: spec.label,
      };
    }
    return {
      ...bucket,
      dimensions: dims,
    };
  });

  return {
    isMockData: true,
    dataSource: 'dummy-preview',
    portfolioScore,
    portfolioStatus: portfolioScore < 30 ? 'low' : portfolioScore < 60 ? 'mixed' : 'healthy',
    buckets: bucketDetails,
    primaryConstraint,
    constraintLabel: primaryConstraint ? `${primaryConstraint.type} (${primaryConstraint.weight}× weight)` : 'None',
    balanceAssessment,
    nudge,
    dimensionSpecs: DIMENSION_SPECS,
    bucketWeights: BUCKET_WEIGHTS,
  };
}

export { BUCKET_STATES, DIMENSION_SPECS, BUCKET_WEIGHTS, VOLUME_CEILINGS, BUCKET_CONTENT };
