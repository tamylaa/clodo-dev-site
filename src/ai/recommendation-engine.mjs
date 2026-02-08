/**
 * AI Recommendation Engine
 * Generates contextual recommendations using Anthropic, OpenAI, or Azure OpenAI
 */

export async function generateRecommendations(consolidatedData, env) {
  const provider = env.AI_PROVIDER || 'anthropic';

  try {
    if (provider === 'anthropic') {
      return await generateWithAnthropic(consolidatedData, env);
    } else if (provider === 'openai') {
      return await generateWithOpenAI(consolidatedData, env);
    } else if (provider === 'azure') {
      return await generateWithAzureOpenAI(consolidatedData, env);
    } else {
      throw new Error(`Unknown AI provider: ${provider}`);
    }
  } catch (error) {
    console.error('[AI] Recommendation generation failed:', error);
    throw error;
  }
}

/**
 * Generate recommendations with tracking metadata
 */
export function createTrackedRecommendations(recommendations, consolidatedData) {
  const baseId = `rec-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  return recommendations.map((rec, index) => ({
    ...rec,
    id: `${baseId}-${index}`,
    generatedAt: new Date().toISOString(),
    status: 'generated', // generated -> sent -> viewed -> acted -> completed
    priority: rec.priority || 'medium',
    category: rec.category || 'general',
    estimatedImpact: rec.estimatedImpact || 'medium',
    timeToImplement: rec.timeToImplement || 'medium',
    tracking: {
      sentAt: null,
      viewedAt: null,
      actedAt: null,
      completedAt: null,
      impactMeasured: false,
      baselineMetrics: {
        date: consolidatedData.period?.end,
        impressions: consolidatedData.summary?.totalImpressions || 0,
        clicks: consolidatedData.summary?.totalClicks || 0,
        ctr: consolidatedData.summary?.avgCTR || 0,
        position: consolidatedData.summary?.avgPosition || 0
      }
    },
    actions: rec.actions || [],
    successMetrics: rec.successMetrics || []
  }));
}

async function generateWithAnthropic(consolidatedData, env) {
  const apiKey = env.ANTHROPIC_API_KEY;
  const model = env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-20241022';

  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY not configured');
  }

  const prompt = buildAnalysisPrompt(consolidatedData);

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{
          role: 'user',
          content: prompt
        }]
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Anthropic API error: ${error.error?.message || response.statusText}`);
    }

    const result = await response.json();
    const responseText = result.content[0]?.text || '';

    // Parse the structured response
    const recommendations = parseRecommendations(responseText);

    return {
      timestamp: new Date().toISOString(),
      version: '1.0',
      model,
      provider: 'anthropic',
      recommendations,
      insights: extractInsights(recommendations),
      metadata: {
        analysisTimeMs: 0,
        tokensUsed: {
          input: result.usage?.input_tokens || 0,
          output: result.usage?.output_tokens || 0
        }
      }
    };

  } catch (error) {
    console.error('[Anthropic] Error:', error);
    throw error;
  }
}

async function generateWithOpenAI(consolidatedData, env) {
  const apiKey = env.OPENAI_API_KEY;
  const model = env.OPENAI_MODEL || 'gpt-4-turbo-preview';

  if (!apiKey) {
    throw new Error('OPENAI_API_KEY not configured');
  }

  const prompt = buildAnalysisPrompt(consolidatedData);

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{
          role: 'user',
          content: prompt
        }]
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`OpenAI API error: ${error.error?.message || response.statusText}`);
    }

    const result = await response.json();
    const responseText = result.choices[0]?.message?.content || '';

    const recommendations = parseRecommendations(responseText);

    return {
      timestamp: new Date().toISOString(),
      version: '1.0',
      model,
      provider: 'openai',
      recommendations,
      insights: extractInsights(recommendations),
      metadata: {
        analysisTimeMs: 0,
        tokensUsed: {
          input: result.usage?.prompt_tokens || 0,
          output: result.usage?.completion_tokens || 0
        }
      }
    };

  } catch (error) {
    console.error('[OpenAI] Error:', error);
    throw error;
  }
}

async function generateWithAzureOpenAI(consolidatedData, env) {
  const apiKey = env.AZURE_OPENAI_API_KEY;
  const endpoint = env.AZURE_OPENAI_ENDPOINT;
  const deployment = env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4';
  const apiVersion = env.AZURE_OPENAI_API_VERSION || '2023-12-01-preview';

  if (!apiKey || !endpoint) {
    throw new Error('AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT not configured');
  }

  const prompt = buildAnalysisPrompt(consolidatedData);

  try {
    const response = await fetch(`${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messages: [{
          role: 'user',
          content: prompt
        }],
        max_tokens: 4096,
        temperature: 0.7
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Azure OpenAI API error: ${error.error?.message || response.statusText}`);
    }

    const result = await response.json();
    const responseText = result.choices[0]?.message?.content || '';

    const recommendations = parseRecommendations(responseText);

    return {
      recommendations,
      metadata: {
        analysisTimeMs: 0,
        tokensUsed: {
          input: result.usage?.prompt_tokens || 0,
          output: result.usage?.completion_tokens || 0
        }
      }
    };

  } catch (error) {
    console.error('[Azure OpenAI] Error:', error);
    throw error;
  }
}

function buildAnalysisPrompt(consolidatedData) {
  const summary = consolidatedData.summary || {};
  const gsc = consolidatedData.gsc || {};
  const cloudflare = consolidatedData.cloudflare || {};
  const contentAudit = consolidatedData.contentAudit || {};

  // Build content audit section if available
  let contentAuditSection = '';
  if (contentAudit.pages?.length > 0) {
    const auditSummary = contentAudit.summary || {};
    const pageSummaries = contentAudit.pages.slice(0, 8).map(p => {
      const el = p.elements || {};
      const issues = (p.issues || []).map(i => `${i.severity}: ${i.message}`).join('; ');
      return `  - ${p.url}
    Title: ${el.title || 'MISSING'} (${el.titleLength || 0} chars)
    Meta Desc: ${el.metaDescription ? el.metaDescription.substring(0, 80) + '...' : 'MISSING'}
    H1: ${el.h1s?.[0] || 'MISSING'} | H2s: ${el.h2Count || 0} | Words: ${el.wordCount || 0}
    Schema: ${el.hasSchema ? el.schemas?.map(s => s.type).join(', ') : 'NONE'}
    Images: ${el.totalImages || 0} total, ${el.imagesWithoutAlt || 0} missing alt text
    Links: ${el.internalLinks || 0} internal, ${el.externalLinks || 0} external
    OG Tags: ${el.ogTitle ? 'yes' : 'missing'} title, ${el.ogImage ? 'yes' : 'missing'} image
    Canonical: ${el.canonical || 'MISSING'}
    Issues: ${issues || 'none detected'}`;
    }).join('\n');

    contentAuditSection = `

CONTENT AUDIT RESULTS (${contentAudit.successfulPages || 0} pages crawled):
Summary:
  - Missing titles: ${auditSummary.pagesWithMissingTitle || 0}
  - Missing meta descriptions: ${auditSummary.pagesWithMissingDescription || 0}
  - Missing H1: ${auditSummary.pagesWithMissingH1 || 0}
  - No schema markup: ${auditSummary.pagesWithNoSchema || 0}
  - Thin content (<300 words): ${auditSummary.pagesWithThinContent || 0}
  - Average word count: ${auditSummary.avgWordCount || 0}
  - Total issues: ${auditSummary.totalIssues || 0} (${auditSummary.criticalIssues || 0} critical, ${auditSummary.warningIssues || 0} warnings)

Per-Page Details:
${pageSummaries}`;
  }

  // Build keyword data section
  const queries = gsc.queries || [];
  const topQueries = queries.sort((a, b) => (b.impressions || 0) - (a.impressions || 0)).slice(0, 15);
  const zeroClickQueries = queries.filter(q => (q.impressions || 0) > 5 && (q.clicks || 0) === 0);
  const page1Queries = queries.filter(q => (q.position || 100) <= 10);

  let keywordSection = '';
  if (topQueries.length > 0) {
    keywordSection = `

KEYWORD DATA (${queries.length} total keywords):
Top 15 by impressions:
${topQueries.map(q => `  - "${q.query}" — pos ${(q.position || 0).toFixed(1)}, ${q.impressions || 0} imp, ${q.clicks || 0} clicks, ${((q.ctr || 0) * 100).toFixed(1)}% CTR`).join('\n')}

Page 1 Keywords (pos 1-10): ${page1Queries.length}
Zero-Click Keywords (5+ impressions, 0 clicks): ${zeroClickQueries.length}`;
  }

  return `You are an expert SEO strategist, technical SEO specialist, and UX consultant analyzing a comprehensive website audit. Generate diverse, strategic recommendations covering ALL aspects of SEO — not just titles and descriptions.

IMPORTANT: Your recommendations MUST cover a DIVERSE range of SEO factors including:
- On-page SEO (titles, descriptions, headings, keyword optimization)
- Structured data / Schema markup (FAQ, Article, HowTo, Product, Review schema)
- Content quality (depth, freshness, E-E-A-T signals, multimedia)
- Technical SEO (mobile-friendliness, Core Web Vitals, canonical tags, crawlability)
- Image SEO (alt text, file names, compression, lazy loading)
- Internal linking strategy (link equity distribution, topical clusters, hub pages)
- Social / Open Graph optimization (sharing previews, social signals)
- Rich snippets & SERP features (featured snippets, People Also Ask, video carousels)
- User experience (CTAs, page layout, above-the-fold content, navigation)
- Backlink opportunities (link-worthy content, digital PR, guest posting angles)
- Content gaps and competitor analysis angles
- Local SEO signals (if applicable)

DO NOT focus only on titles and meta descriptions. Those are just one small piece.

CURRENT METRICS:
- Average CTR: ${(summary.avgCTR || 0).toFixed(2)}%
- Average Position: ${(summary.avgPosition || 0).toFixed(1)}
- Traffic Trend: ${summary.trafficTrend || 'unknown'}
- Page Views: ${cloudflare.traffic?.pageViews || 0}
- Bounce Rate: ${(cloudflare.traffic?.bounceRate || 0).toFixed(2)}
${keywordSection}
${contentAuditSection}

LOW PERFORMING PAGES:
${(summary.lowPerformingPages || []).slice(0, 5).map(p => `- ${p}`).join('\n') || 'None identified'}

Please provide recommendations in JSON format:
{
  "recommendations": [
    {
      "type": "content|seo|technical|schema|images|linking|social|ux|performance|rich-snippets",
      "priority": "critical|high|medium|low",
      "title": "Clear action title",
      "description": "Detailed description of the issue and why it matters",
      "category": "on-page|structured-data|content-quality|technical|image-seo|internal-linking|social|serp-features|ux|backlinks|content-gap",
      "context": {
        "affectedPages": ["URL1", "URL2"],
        "affectedQueries": ["query1", "query2"],
        "currentMetrics": {"metric": "value"}
      },
      "recommendations": [
        {
          "action": "Specific action to take",
          "rationale": "Why this matters for rankings/traffic",
          "expectedImpact": "Quantified if possible (e.g., +20% CTR, +500 clicks/month)",
          "complexity": "low|medium|high"
        }
      ],
      "examples": [
        {
          "title": "Before/After example",
          "description": "What to change",
          "implementation": "Step-by-step how to implement"
        }
      ]
    }
  ],
  "insights": {
    "topOpportunities": ["Opportunity 1", "Opportunity 2", "Opportunity 3"],
    "riskAreas": ["Risk 1", "Risk 2"],
    "successMetrics": ["Metric to track 1", "Metric to track 2"],
    "quickWins": ["Quick win 1", "Quick win 2"],
    "longTermPlays": ["Long term strategy 1"]
  }
}

Generate 8-12 recommendations prioritized by impact. ENSURE diversity across categories — at minimum cover: on-page, structured data, content depth, images, internal linking, and one technical or UX recommendation. Be specific to this site's actual data.`;
}

function parseRecommendations(responseText) {
  try {
    // Extract JSON from response
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn('[AI] Could not find JSON in response');
      return [];
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return parsed.recommendations || [];

  } catch (error) {
    console.error('[AI] Failed to parse recommendations:', error);
    return [];
  }
}

function extractInsights(recommendations) {
  const critical = recommendations.filter(r => r.priority === 'critical');
  const high = recommendations.filter(r => r.priority === 'high');

  return {
    topOpportunities: critical.slice(0, 3).map(r => r.title),
    riskAreas: recommendations
      .filter(r => r.type === 'technical' || r.type === 'performance')
      .slice(0, 3)
      .map(r => r.title),
    successMetrics: [
      'Improve average CTR by 15%',
      'Increase search visibility',
      'Reduce bounce rate',
      'Improve page performance'
    ]
  };
}
