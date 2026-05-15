/**
 * Discoverability Factors: Presence, Amplification, Qualification
 */

import { Factor, FactorScore } from "../scoring-engine.mjs";

function safeNumber(value) {
    const parsed = Number(value || 0);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function clamp01(value) {
    if (!Number.isFinite(Number(value))) {
        return 0;
    }
    return Math.max(0, Math.min(1, Number(value)));
}

function normalizeHost(rawUrl) {
    try {
        const parsed = new URL(String(rawUrl || ""));
        return String(parsed.hostname || "").trim().toLowerCase().replace(/^www\./, "");
    } catch {
        return "";
    }
}

function collectUniqueHosts(registryData = []) {
    const hosts = new Set();

    for (const surface of registryData) {
        const proofUrls = Array.isArray(surface?.proofUrls) ? surface.proofUrls : [];
        for (const url of proofUrls) {
            const host = normalizeHost(url);
            if (host) hosts.add(host);
        }

        const checks = Array.isArray(surface?.proofChecks) ? surface.proofChecks : [];
        for (const check of checks) {
            const host = normalizeHost(check?.finalUrl || check?.url || "");
            if (host) hosts.add(host);
        }
    }

    return hosts.size;
}

function getAmplificationFunnel(contextData = {}) {
    const outboundFunnel = contextData?.outboundStats?.funnel;
    const loopFunnel = contextData?.loopProof?.execution?.funnel;
    const source =
        outboundFunnel && typeof outboundFunnel === "object"
            ? outboundFunnel
            : loopFunnel && typeof loopFunnel === "object"
                ? loopFunnel
                : {};

    return {
        discovered: safeNumber(source.discovered),
        qualified: safeNumber(source.qualified),
        sent: safeNumber(source.sent),
        engaged: safeNumber(source.engaged),
        converted: safeNumber(source.converted),
    };
}

function getOutcomeSignals(contextData = {}) {
    const outcomes =
        contextData?.recommendationOutcomes ||
        contextData?.loopProof?.outcome?.recommendationOutcomes ||
        {};

    const total = safeNumber(outcomes.total || outcomes.totalCount);
    const improved = safeNumber(outcomes.improved || outcomes.improvedCount);

    return {
        total,
        improved,
        improvementRatio: total > 0 ? clamp01(improved / Math.max(1, total)) : 0,
    };
}

function safeRatio(numerator, denominator) {
    const n = safeNumber(numerator);
    const d = safeNumber(denominator);
    if (d <= 0) return 0;
    return n / d;
}

function pickMarketingTotals(contextData = {}) {
    const totals =
        contextData?.marketingMetrics?.totals ||
        contextData?.marketingMetrics?.data?.totals ||
        null;

    if (!totals || typeof totals !== "object") {
        return {
            sent: 0,
            opened: 0,
            clicked: 0,
            replied: 0,
            source: "none",
            windowDays: null,
        };
    }

    return {
        sent: safeNumber(totals.sent),
        opened: safeNumber(totals.opened),
        clicked: safeNumber(totals.clicked),
        replied: safeNumber(totals.replied),
        source: "visibility-marketing",
        windowDays: Number(contextData?.marketingMetrics?.windowDays || 0) || null,
    };
}

function getMarketingInteractionSignals(contextData = {}) {
    const totals = pickMarketingTotals(contextData);
    const sent = Math.max(1, totals.sent);

    return {
        ...totals,
        openRate: totals.sent > 0 ? clamp01(totals.opened / sent) : 0,
        clickRate: totals.sent > 0 ? clamp01(totals.clicked / sent) : 0,
        replyRate: totals.sent > 0 ? clamp01(totals.replied / sent) : 0,
    };
}

function getMeasurementReadiness(contextData = {}) {
    const hasOutboundStats = Boolean(contextData?.outboundStats);
    const hasLoopProof = Boolean(contextData?.loopProof);
    const hasRecommendationOutcomes = Boolean(contextData?.recommendationOutcomes) ||
        Boolean(contextData?.loopProof?.outcome?.recommendationOutcomes);
    const hasImpactData = Boolean(contextData?.impactData);
    const hasMarketingMetrics = Boolean(contextData?.marketingMetrics?.totals) ||
        Boolean(contextData?.marketingMetrics?.data?.totals);

    const covered = [
        hasOutboundStats,
        hasLoopProof,
        hasRecommendationOutcomes,
        hasImpactData,
        hasMarketingMetrics,
    ].filter(Boolean).length;

    return {
        hasOutboundStats,
        hasLoopProof,
        hasRecommendationOutcomes,
        hasImpactData,
        hasMarketingMetrics,
        sourceCoverageRatio: Number((covered / 5).toFixed(3)),
    };
}

function getAttributionSignals(contextData = {}) {
    const attribution = contextData?.attribution;
    if (!attribution || attribution.available !== true) {
        return {
            available: false,
            touches: 0,
            conversions: 0,
            creditedConversions: 0,
            conversionCoverage: 0,
            confidenceRatio: 0,
            channelCoverage: 0,
            channelsWithCredit: 0,
            totalChannels: 0,
        };
    }

    return {
        available: true,
        touches: safeNumber(attribution?.totals?.touches),
        conversions: safeNumber(attribution?.totals?.conversions),
        creditedConversions: safeNumber(attribution?.totals?.creditedConversions),
        conversionCoverage: clamp01(attribution?.coverage?.conversionCoverage),
        confidenceRatio: clamp01(attribution?.coverage?.confidenceRatio),
        channelCoverage: clamp01(attribution?.coverage?.channelCoverage),
        channelsWithCredit: safeNumber(attribution?.coverage?.channelsWithCredit),
        totalChannels: safeNumber(attribution?.coverage?.totalChannels),
    };
}

const CHANNEL_HOST_RULES = [
    [/(?:^|\.)linkedin\.com$/i, "linkedin"],
    [/(?:^|\.)twitter\.com$/i, "x"],
    [/(?:^|\.)x\.com$/i, "x"],
    [/(?:^|\.)youtube\.com$/i, "youtube"],
    [/(?:^|\.)youtu\.be$/i, "youtube"],
    [/(?:^|\.)instagram\.com$/i, "instagram"],
    [/(?:^|\.)facebook\.com$/i, "facebook"],
    [/(?:^|\.)tiktok\.com$/i, "tiktok"],
    [/(?:^|\.)reddit\.com$/i, "reddit"],
    [/(?:^|\.)github\.com$/i, "community"],
    [/(?:^|\.)stackoverflow\.com$/i, "community"],
    [/(?:^|\.)discord\.com$/i, "community"],
    [/(?:^|\.)slack\.com$/i, "community"],
    [/(?:^|\.)g2\.com$/i, "marketplace"],
    [/(?:^|\.)capterra\.com$/i, "marketplace"],
    [/(?:^|\.)producthunt\.com$/i, "marketplace"],
    [/(?:^|\.)yelp\.com$/i, "directory"],
    [/(?:^|\.)yellowpages\.com$/i, "directory"],
    [/(?:^|\.)crunchbase\.com$/i, "directory"],
    [/(?:^|\.)medium\.com$/i, "pr"],
    [/(?:^|\.)substack\.com$/i, "pr"],
];

function inferChannelFromHost(host = "") {
    const value = String(host || "").trim().toLowerCase();
    if (!value) return "";

    for (const [rule, channelId] of CHANNEL_HOST_RULES) {
        if (rule.test(value)) {
            return channelId;
        }
    }

    return "website";
}

function normalizeChannelHint(rawHint = "") {
    const value = String(rawHint || "").trim().toLowerCase();
    if (!value) return "";

    if (value.includes("linkedin")) return "linkedin";
    if (value.includes("twitter") || value === "x" || value.includes("x.com")) return "x";
    if (value.includes("youtube")) return "youtube";
    if (value.includes("instagram")) return "instagram";
    if (value.includes("facebook")) return "facebook";
    if (value.includes("tiktok")) return "tiktok";
    if (value.includes("reddit")) return "reddit";
    if (value.includes("community") || value.includes("forum") || value.includes("discord") || value.includes("slack")) return "community";
    if (value.includes("market") || value.includes("g2") || value.includes("capterra") || value.includes("product hunt")) return "marketplace";
    if (value.includes("directory") || value.includes("listing") || value.includes("review")) return "directory";
    if (value.includes("seo") || value.includes("search") || value.includes("organic")) return "seo";
    if (value.includes("press") || value.includes("pr") || value.includes("media")) return "pr";
    if (value.includes("event") || value.includes("webinar") || value.includes("conference") || value.includes("podcast")) return "events";
    if (value.includes("email") || value.includes("newsletter") || value.includes("outbound")) return "email";
    if (value.includes("sms") || value.includes("whatsapp")) return "sms";
    if (value.includes("partner") || value.includes("affiliate") || value.includes("referral")) return "partner";
    if (value.includes("site") || value.includes("website") || value.includes("blog") || value.includes("landing")) return "website";

    return "";
}

function getChannelType(channelId = "") {
    switch (channelId) {
        case "seo":
        case "directory":
        case "pr":
        case "events":
            return "traditional";
        case "website":
        case "email":
        case "sms":
            return "owned";
        default:
            return "non_traditional";
    }
}

function extractMessageFormatSignals(rawText = "") {
    const text = String(rawText || "").toLowerCase();
    if (!text) {
        return {
            shortForm: false,
            longForm: false,
            personalized: false,
            templateLibraryHint: false,
        };
    }

    return {
        shortForm: /\b(short|post|snippet|tweet|social)\b/.test(text),
        longForm: /\b(long|article|blog|guide|case study|whitepaper)\b/.test(text),
        personalized: /\b(personal|persona|segment|custom|dynamic)\b/.test(text),
        templateLibraryHint: /\b(template|library|playbook|sequence|variant)\b/.test(text),
    };
}

/**
 * Presence Factor: How many distribution surfaces are active/available
 */
export const PresenceFactor = new Factor({
    id: "presence",
    category: "discoverability",
    maxPoints: 3,
    weightPercentage: 30,

    statusMultipliers: {
        active: 1.0,
        partial: 0.5,
        not_active: 0,
    },

    confidenceGates: {
        dataComplexity: "simple",
        minDataPoints: 1,
    },

    timeDecayConfig: {
        enabled: true,
        halfLifeDays: 90,
        minRetention: 0.2,
    },

    compute(input) {
        const { registryData = [], lastUpdatedAt = new Date() } = input;

        const surfaceScores = registryData.map((surface) => {
            const status = this.statusMultipliers[surface?.status] != null
                ? surface.status
                : 'not_active';
            const statusWeight = this.statusMultipliers[status] || 0;
            const apiConnectedCount = Number(surface?.apiConnectedCount || 0);
            const proofUrls = Array.isArray(surface?.proofUrls) ? surface.proofUrls : [];
            const proofChecks = Array.isArray(surface?.proofChecks) ? surface.proofChecks : [];

            const verifiedProofCount = proofChecks.filter((check) => check?.status === 'verified').length;
            const pendingProofCount = proofChecks.filter((check) => check?.status === 'pending').length;
            const failedProofCount = proofChecks.filter((check) => check?.status === 'failed').length;

            let sourceConfidence = 0;
            if (apiConnectedCount > 0 || verifiedProofCount > 0) {
                sourceConfidence = 1.0;
            } else if (proofUrls.length > 0) {
                if (pendingProofCount > 0) {
                    sourceConfidence = 0.55;
                } else if (failedProofCount > 0) {
                    sourceConfidence = 0.3;
                } else {
                    sourceConfidence = 0.45;
                }
            } else if (status === 'active') {
                sourceConfidence = 0.35;
            } else if (status === 'partial') {
                sourceConfidence = 0.25;
            }

            return {
                id: surface?.id || null,
                status,
                statusWeight,
                sourceConfidence,
                weightedContribution: statusWeight * sourceConfidence,
                apiConnectedCount,
                verifiedProofCount,
                pendingProofCount,
                failedProofCount,
                proofUrlCount: proofUrls.length,
            };
        });

        const activeSurfaces = surfaceScores.filter((s) => s.status === 'active');
        const partialSurfaces = surfaceScores.filter((s) => s.status === 'partial');
        const verifiedSurfaces = surfaceScores.filter(
            (s) => s.apiConnectedCount > 0 || s.verifiedProofCount > 0
        );
        const pendingOnlySurfaces = surfaceScores.filter(
            (s) => s.proofUrlCount > 0 && s.verifiedProofCount === 0 && s.pendingProofCount > 0
        );

        let earned = surfaceScores.reduce((sum, surface) => sum + surface.weightedContribution, 0);
        earned = Math.min(earned, this.maxPoints);

        // Apply time decay if configured
        if (this.timeDecayConfig?.enabled && lastUpdatedAt) {
            const daysSinceUpdate =
                (Date.now() - new Date(lastUpdatedAt).getTime()) /
                (1000 * 60 * 60 * 24);
            const halfLife = this.timeDecayConfig.halfLifeDays;
            const decayFactor = Math.pow(0.5, daysSinceUpdate / halfLife);
            const minRetention = this.timeDecayConfig.minRetention;
            earned *= Math.max(minRetention, decayFactor);
        }

        const surfaceCount = Math.max(1, surfaceScores.length);
        const evidenceCoverageRatio = verifiedSurfaces.length / surfaceCount;
        const pendingCoverageRatio = pendingOnlySurfaces.length / surfaceCount;
        const confidenceWeight = verifiedSurfaces.length > 0
            ? 1
            : Math.max(0.55, Math.min(0.9, 0.55 + pendingCoverageRatio * 0.3));
        const rawEvidenceWeightedScore = Number(earned.toFixed(4));
        const confidenceWeightedEarned = Math.min(
            this.maxPoints,
            earned * confidenceWeight
        );

        const confidence = verifiedSurfaces.length >= 2
            ? 'high'
            : verifiedSurfaces.length > 0 || pendingOnlySurfaces.length > 0
                ? 'medium'
                : 'low';

        return new FactorScore({
            factorId: this.id,
            earnedPoints: confidenceWeightedEarned,
            maxPoints: this.maxPoints,
            multiplier: Number(confidenceWeight.toFixed(3)),
            confidence,
            components: {
                activeSurfaces: activeSurfaces.length,
                partialSurfaces: partialSurfaces.length,
                verifiedSurfaces: verifiedSurfaces.length,
                pendingOnlySurfaces: pendingOnlySurfaces.length,
                evidenceCoverageRatio: Number(evidenceCoverageRatio.toFixed(3)),
                pendingCoverageRatio: Number(pendingCoverageRatio.toFixed(3)),
                confidenceWeight: Number(confidenceWeight.toFixed(3)),
                rawEvidenceWeightedSurfaceScore: rawEvidenceWeightedScore,
                evidenceWeightedSurfaceScore: Number(confidenceWeightedEarned.toFixed(4)),
            },
            auditNotes: `${activeSurfaces.length} active, ${partialSurfaces.length} partial surfaces (${verifiedSurfaces.length} verified evidence-backed, confidence x${confidenceWeight.toFixed(2)})`,
        });
    },
});

/**
 * Amplification Factor: Composite of data comprehension, reach breadth/depth,
 * and message comprehensiveness.
 */
export const AmplificationFactor = new Factor({
    id: "amplification",
    category: "discoverability",
    maxPoints: 5,
    weightPercentage: 50,

    statusMultipliers: {
        active: 1.0,
        partial: 0.5,
        not_active: 0,
    },

    confidenceGates: {
        dataComplexity: "moderate",
        auditRequiredThreshold: 2,
    },

    timeDecayConfig: {
        enabled: true,
        halfLifeDays: 60,
        minRetention: 0.15,
    },

    compute(input) {
        const {
            registryData = [],
            lastUpdatedAt = new Date(),
            contextData = {},
        } = input;

        const surfaceCount = Math.max(1, registryData.length);
        const activeCount = registryData.filter((surface) => surface?.status === "active").length;
        const partialCount = registryData.filter((surface) => surface?.status === "partial").length;

        const totalApiConnections = registryData.reduce(
            (sum, surface) => sum + safeNumber(surface?.apiConnectedCount),
            0
        );
        const totalPageUrls = registryData.reduce(
            (sum, surface) => sum + safeNumber(surface?.pageUrlCount),
            0
        );

        let totalProofUrls = 0;
        let verifiedProofCount = 0;
        let channelHintCount = 0;
        let noteCoverageCount = 0;
        let surfacesWithSignals = 0;
        let signalRichSurfaces = 0;
        const funnel = getAmplificationFunnel(contextData);
        const outcomeSignals = getOutcomeSignals(contextData);
        const marketingSignals = getMarketingInteractionSignals(contextData);
        const measurementReadiness = getMeasurementReadiness(contextData);
        const attributionSignals = getAttributionSignals(contextData);

        const channelStats = new Map();
        const messageFormatPresence = {
            shortForm: 0,
            longForm: 0,
            personalized: 0,
        };
        let templateSignalCount = 0;

        const upsertChannel = (channelId) => {
            const normalizedId = String(channelId || "").trim().toLowerCase();
            if (!normalizedId) {
                return null;
            }

            if (!channelStats.has(normalizedId)) {
                channelStats.set(normalizedId, {
                    channelId: normalizedId,
                    type: getChannelType(normalizedId),
                    surfaceCount: 0,
                    apiConnections: 0,
                    proofUrls: 0,
                    verifiedProofs: 0,
                    noteSignals: 0,
                    shortFormSignals: 0,
                    longFormSignals: 0,
                    personalizedSignals: 0,
                    templateSignals: 0,
                    interactionSignals: 0,
                    sentSignals: 0,
                    hasProvisionSignal: false,
                });
            }

            return channelStats.get(normalizedId);
        };

        for (const surface of registryData) {
            const proofUrls = Array.isArray(surface?.proofUrls) ? surface.proofUrls : [];
            const proofChecks = Array.isArray(surface?.proofChecks) ? surface.proofChecks : [];
            const channelHints = Array.isArray(surface?.channelHints) ? surface.channelHints : [];

            const apiConnected = safeNumber(surface?.apiConnectedCount);
            const pageUrls = safeNumber(surface?.pageUrlCount);
            const proofCount = proofUrls.length;
            const verifiedCount = proofChecks.filter((check) => check?.status === "verified").length;
            const hasNotes = typeof surface?.notes === "string" && surface.notes.trim().length > 0;
            const messageSignals = extractMessageFormatSignals(surface?.notes || "");

            totalProofUrls += proofCount;
            verifiedProofCount += verifiedCount;
            channelHintCount += channelHints.length;
            if (hasNotes) noteCoverageCount += 1;

            if (messageSignals.shortForm) messageFormatPresence.shortForm = 1;
            if (messageSignals.longForm) messageFormatPresence.longForm = 1;
            if (messageSignals.personalized) messageFormatPresence.personalized = 1;
            if (messageSignals.templateLibraryHint) templateSignalCount += 1;

            const signalTypes = [
                apiConnected > 0,
                pageUrls > 0,
                proofCount > 0,
                channelHints.length > 0,
                hasNotes,
            ].filter(Boolean).length;

            if (signalTypes > 0) surfacesWithSignals += 1;
            if (signalTypes >= 2) signalRichSurfaces += 1;

            const surfaceChannels = new Set();
            for (const hint of channelHints) {
                const normalizedHint = normalizeChannelHint(hint);
                if (normalizedHint) {
                    surfaceChannels.add(normalizedHint);
                }
            }

            for (const proofUrl of proofUrls) {
                const inferred = inferChannelFromHost(normalizeHost(proofUrl));
                if (inferred) {
                    surfaceChannels.add(inferred);
                }
            }

            for (const check of proofChecks) {
                const inferred = inferChannelFromHost(normalizeHost(check?.finalUrl || check?.url || ""));
                if (inferred) {
                    surfaceChannels.add(inferred);
                }
            }

            if (pageUrls > 0) {
                surfaceChannels.add("website");
            }

            if (apiConnected > 0 && surfaceChannels.size === 0) {
                surfaceChannels.add("integrations");
            }

            const perChannelDivisor = Math.max(1, surfaceChannels.size);
            const apiPerChannel = apiConnected / perChannelDivisor;
            const proofPerChannel = proofCount / perChannelDivisor;
            const verifiedPerChannel = verifiedCount / perChannelDivisor;

            for (const channelId of surfaceChannels) {
                const channel = upsertChannel(channelId);
                if (!channel) {
                    continue;
                }

                channel.surfaceCount += 1;
                channel.apiConnections += apiPerChannel;
                channel.proofUrls += proofPerChannel;
                channel.verifiedProofs += verifiedPerChannel;
                if (hasNotes) channel.noteSignals += 1;
                if (messageSignals.shortForm) channel.shortFormSignals += 1;
                if (messageSignals.longForm) channel.longFormSignals += 1;
                if (messageSignals.personalized) channel.personalizedSignals += 1;
                if (messageSignals.templateLibraryHint) channel.templateSignals += 1;
                if (apiConnected > 0) channel.hasProvisionSignal = true;
            }
        }

        if (funnel.sent > 0 || marketingSignals.sent > 0) {
            const emailChannel = upsertChannel("email");
            if (emailChannel) {
                emailChannel.hasProvisionSignal = true;
                emailChannel.sentSignals += funnel.sent + marketingSignals.sent;
                emailChannel.interactionSignals +=
                    funnel.engaged +
                    funnel.converted +
                    marketingSignals.opened +
                    marketingSignals.clicked +
                    marketingSignals.replied;
            }
        }

        if (funnel.converted > 0 || outcomeSignals.total > 0) {
            const integrationChannel = upsertChannel("integrations");
            if (integrationChannel) {
                integrationChannel.hasProvisionSignal = true;
                integrationChannel.interactionSignals += funnel.converted + outcomeSignals.total;
            }
        }

        const channelEntries = Array.from(channelStats.values()).map((channel) => {
            const apiScore = clamp01(channel.apiConnections / 4);
            const proofScore = clamp01((channel.verifiedProofs * 1.2 + channel.proofUrls * 0.5) / 4);
            const interactionScore = clamp01((channel.interactionSignals + channel.sentSignals * 0.25) / 40);
            const messageSignalScore = clamp01(
                (
                    channel.noteSignals +
                    channel.shortFormSignals +
                    channel.longFormSignals +
                    channel.personalizedSignals +
                    channel.templateSignals * 0.5
                ) / 6
            );
            const evidenceScore = clamp01(
                0.35 * apiScore +
                0.3 * proofScore +
                0.2 * interactionScore +
                0.15 * messageSignalScore
            );
            const hasProvisionSignal = Boolean(
                channel.hasProvisionSignal ||
                channel.verifiedProofs > 0 ||
                channel.proofUrls > 0 ||
                channel.interactionSignals > 0
            );

            return {
                ...channel,
                evidenceScore,
                messageSignalScore,
                hasProvisionSignal,
            };
        });

        const totalChannels = channelEntries.length;
        const traditionalChannels = channelEntries.filter((channel) => channel.type === "traditional").length;
        const nonTraditionalChannels = channelEntries.filter((channel) => channel.type === "non_traditional").length;
        const ownedChannels = channelEntries.filter((channel) => channel.type === "owned").length;
        const apiBackedChannels = channelEntries.filter(
            (channel) => channel.apiConnections > 0 || channel.interactionSignals > 0
        ).length;
        const evidenceBackedChannels = channelEntries.filter((channel) => channel.hasProvisionSignal).length;
        const missingProvisionChannels = Math.max(0, totalChannels - evidenceBackedChannels);
        const dataProvisionCoverage = totalChannels > 0
            ? clamp01(
                (
                    apiBackedChannels +
                    Math.max(0, evidenceBackedChannels - apiBackedChannels) * 0.65
                ) / totalChannels
            )
            : 0;

        const channelMixCoverage = clamp01(
            (
                (traditionalChannels > 0 ? 1 : 0) +
                (nonTraditionalChannels > 0 ? 1 : 0) +
                (ownedChannels > 0 ? 1 : 0)
            ) / 3
        );

        const channelBreadthScore = clamp01(totalChannels / Math.max(4, Math.min(10, surfaceCount + 4)));
        const averageChannelEvidence = totalChannels > 0
            ? clamp01(channelEntries.reduce((sum, channel) => sum + channel.evidenceScore, 0) / totalChannels)
            : 0;

        const uniqueHostCount = collectUniqueHosts(registryData);
        const hostDiversityScore = clamp01(uniqueHostCount / Math.max(2, Math.min(8, surfaceCount + 2)));

        const proofQualityScore = totalProofUrls > 0
            ? clamp01((verifiedProofCount + (totalProofUrls - verifiedProofCount) * 0.45) / totalProofUrls)
            : totalApiConnections > 0
                ? 1
                : 0;

        const signalCoverageRatio = clamp01(surfacesWithSignals / surfaceCount);
        const signalRichnessIndex = clamp01(signalRichSurfaces / surfaceCount);
        const sourceDiversityIndex = hostDiversityScore;
        const discoveryBase = funnel.discovered > 0
            ? funnel.discovered
            : funnel.qualified > 0
                ? funnel.qualified
                : funnel.sent;
        const enrichmentContinuityScore = clamp01(safeRatio(funnel.qualified, Math.max(1, discoveryBase)));

        const dataComprehensionScore = clamp01(
            0.21 * signalCoverageRatio +
            0.17 * sourceDiversityIndex +
            0.17 * Math.max(proofQualityScore, signalRichnessIndex) +
            0.12 * enrichmentContinuityScore +
            0.18 * dataProvisionCoverage +
            0.1 * attributionSignals.conversionCoverage +
            0.05 * attributionSignals.confidenceRatio
        );

        const funnelProgressionScore = clamp01(
            0.4 * safeRatio(funnel.sent, Math.max(1, funnel.qualified || funnel.discovered || 1)) +
            0.35 * safeRatio(funnel.engaged, Math.max(1, funnel.sent || 1)) +
            0.25 * safeRatio(funnel.converted, Math.max(1, funnel.engaged || funnel.sent || 1))
        );

        const interactionDepthScore = clamp01(
            (funnel.sent / 240) * 0.35 +
            (funnel.engaged / 90) * 0.3 +
            (funnel.converted / 30) * 0.2 +
            funnelProgressionScore * 0.15
        );

        const reachBreadthScore = clamp01(
            0.5 * channelBreadthScore +
            0.3 * channelMixCoverage +
            0.2 * signalCoverageRatio
        );
        const verifiedCoveragePerChannel = totalChannels > 0
            ? clamp01(verifiedProofCount / Math.max(1, totalChannels * 2))
            : 0;
        const reachDepthScore = clamp01(
            0.37 * averageChannelEvidence +
            0.21 * verifiedCoveragePerChannel +
            0.24 * interactionDepthScore +
            0.1 * attributionSignals.channelCoverage +
            0.08 * attributionSignals.conversionCoverage
        );
        const reachPillarScore = clamp01(0.5 * reachBreadthScore + 0.5 * reachDepthScore);

        const formatCoverage = clamp01(
            (messageFormatPresence.shortForm + messageFormatPresence.longForm + messageFormatPresence.personalized) / 3
        );
        const channelsWithMessageSignals = channelEntries.filter((channel) => channel.messageSignalScore > 0).length;
        const channelMessageCoverage = totalChannels > 0
            ? clamp01(channelsWithMessageSignals / totalChannels)
            : 0;

        const explicitMessageLibraryChannels = safeNumber(contextData?.messageLibrary?.channelCount);
        const explicitMessageLibraryVariants = safeNumber(contextData?.messageLibrary?.variantCount);
        const inferredLibraryCoverage = clamp01(
            0.55 * channelMessageCoverage +
            0.3 * formatCoverage +
            0.15 * clamp01(templateSignalCount / Math.max(1, surfaceCount))
        );
        const explicitLibraryCoverage = explicitMessageLibraryChannels > 0
            ? clamp01(
                0.7 * safeRatio(explicitMessageLibraryChannels, Math.max(1, totalChannels)) +
                0.3 * clamp01(explicitMessageLibraryVariants / Math.max(3, totalChannels * 2))
            )
            : 0;
        const messageLibraryCoverage = explicitMessageLibraryChannels > 0
            ? explicitLibraryCoverage
            : inferredLibraryCoverage;
        const messageCoverageScore = clamp01(0.55 * channelMessageCoverage + 0.45 * formatCoverage);

        const funnelMessageInteractionScore = funnel.sent > 0
            ? clamp01((funnel.engaged + funnel.converted * 2) / funnel.sent)
            : 0;
        const marketingMessageInteractionScore = clamp01(
            marketingSignals.openRate * 0.45 +
            marketingSignals.clickRate * 0.35 +
            marketingSignals.replyRate * 0.2
        );
        const messageInteractionScore = Math.max(
            funnelMessageInteractionScore,
            marketingMessageInteractionScore
        );

        const messageComprehensivenessScore = clamp01(
            0.2 * messageCoverageScore +
            0.3 * messageLibraryCoverage +
            0.3 * messageInteractionScore +
            0.2 * Math.max(outcomeSignals.improvementRatio, funnel.sent > 0 ? 0.35 : 0)
        );

        const amplificationComposite = clamp01(
            0.35 * dataComprehensionScore +
            0.4 * reachPillarScore +
            0.25 * messageComprehensivenessScore
        );

        let earned = this.maxPoints * amplificationComposite;

        // Apply time decay if configured
        if (this.timeDecayConfig?.enabled && lastUpdatedAt) {
            const daysSinceUpdate =
                (Date.now() - new Date(lastUpdatedAt).getTime()) /
                (1000 * 60 * 60 * 24);
            const halfLife = this.timeDecayConfig.halfLifeDays;
            const decayFactor = Math.pow(0.5, daysSinceUpdate / halfLife);
            const minRetention = this.timeDecayConfig.minRetention;
            earned *= Math.max(minRetention, decayFactor);
        }

        const signalDensityScore = clamp01(
            0.25 * signalCoverageRatio +
            0.17 * proofQualityScore +
            0.17 * interactionDepthScore +
            0.13 * dataProvisionCoverage +
            0.13 * measurementReadiness.sourceCoverageRatio +
            0.1 * attributionSignals.conversionCoverage +
            0.05 * attributionSignals.channelCoverage
        );

        const confidence = signalDensityScore >= 0.72
            ? "high"
            : signalDensityScore >= 0.4
                ? "medium"
                : "low";

        return new FactorScore({
            factorId: this.id,
            earnedPoints: earned,
            maxPoints: this.maxPoints,
            multiplier: Number(amplificationComposite.toFixed(3)),
            confidence,
            components: {
                totalApiConnections,
                totalPageUrls,
                totalProofUrls,
                verifiedProofCount,
                uniqueHostCount,
                activeSurfaces: activeCount,
                partialSurfaces: partialCount,
                totalChannels,
                traditionalChannels,
                nonTraditionalChannels,
                ownedChannels,
                apiBackedChannels,
                evidenceBackedChannels,
                missingProvisionChannels,
                channelHintCount,
                noteCoverageCount,
                channelMixCoverage: Number(channelMixCoverage.toFixed(3)),
                channelBreadthScore: Number(channelBreadthScore.toFixed(3)),
                averageChannelEvidence: Number(averageChannelEvidence.toFixed(3)),
                dataProvisionCoverage: Number(dataProvisionCoverage.toFixed(3)),
                signalCoverageRatio: Number(signalCoverageRatio.toFixed(3)),
                sourceDiversityIndex: Number(sourceDiversityIndex.toFixed(3)),
                signalRichnessIndex: Number(signalRichnessIndex.toFixed(3)),
                enrichmentContinuityScore: Number(enrichmentContinuityScore.toFixed(3)),
                dataComprehensionScore: Number(dataComprehensionScore.toFixed(3)),
                reachBreadthScore: Number(reachBreadthScore.toFixed(3)),
                reachDepthScore: Number(reachDepthScore.toFixed(3)),
                reachPillarScore: Number(reachPillarScore.toFixed(3)),
                funnelProgressionScore: Number(funnelProgressionScore.toFixed(3)),
                funnelMessageInteractionScore: Number(funnelMessageInteractionScore.toFixed(3)),
                marketingMessageInteractionScore: Number(marketingMessageInteractionScore.toFixed(3)),
                messageCoverageScore: Number(messageCoverageScore.toFixed(3)),
                messageFormatCoverage: Number(formatCoverage.toFixed(3)),
                channelMessageCoverage: Number(channelMessageCoverage.toFixed(3)),
                messageLibraryCoverage: Number(messageLibraryCoverage.toFixed(3)),
                explicitMessageLibraryChannels,
                explicitMessageLibraryVariants,
                templateSignalCount,
                outcomeLearningRatio: Number(outcomeSignals.improvementRatio.toFixed(3)),
                messageComprehensivenessScore: Number(messageComprehensivenessScore.toFixed(3)),
                signalDensityScore: Number(signalDensityScore.toFixed(3)),
                amplificationComposite: Number(amplificationComposite.toFixed(3)),
                effectiveReach: Number(earned.toFixed(4)),
                channelBreakdown: channelEntries
                    .sort((left, right) => right.evidenceScore - left.evidenceScore)
                    .slice(0, 12)
                    .map((channel) => ({
                        channelId: channel.channelId,
                        type: channel.type,
                        evidenceScore: Number(channel.evidenceScore.toFixed(3)),
                        apiConnections: Number(channel.apiConnections.toFixed(2)),
                        proofUrls: Number(channel.proofUrls.toFixed(2)),
                        verifiedProofs: Number(channel.verifiedProofs.toFixed(2)),
                        provisioned: channel.hasProvisionSignal,
                    })),
                outreachFunnel: funnel,
                marketingInteraction: {
                    source: marketingSignals.source,
                    windowDays: marketingSignals.windowDays,
                    sent: marketingSignals.sent,
                    opened: marketingSignals.opened,
                    clicked: marketingSignals.clicked,
                    replied: marketingSignals.replied,
                    openRate: Number(marketingSignals.openRate.toFixed(3)),
                    clickRate: Number(marketingSignals.clickRate.toFixed(3)),
                    replyRate: Number(marketingSignals.replyRate.toFixed(3)),
                },
                measurementReadiness,
                attributionSignals,
            },
            auditNotes:
                `Amplification pillars - data comprehension ${(dataComprehensionScore * 100).toFixed(0)}%, ` +
                `reach ${(reachPillarScore * 100).toFixed(0)}%, ` +
                `message comprehensiveness ${(messageComprehensivenessScore * 100).toFixed(0)}% ` +
                `(channels ${totalChannels}, provisioned ${evidenceBackedChannels}, readiness ${(measurementReadiness.sourceCoverageRatio * 100).toFixed(0)}%, attribution ${(attributionSignals.conversionCoverage * 100).toFixed(0)}%)`,
        });
    },
});

/**
 * Qualification Factor: Quality-audited surfaces
 */
export const QualificationFactor = new Factor({
    id: "qualification",
    category: "discoverability",
    maxPoints: 2,
    weightPercentage: 20,

    statusMultipliers: {
        active: 1.0,
        partial: 0.5,
        not_active: 0,
    },

    confidenceGates: {
        dataComplexity: "complex",
        auditRequiredThreshold: 3,
    },

    compute(input) {
        const { registryData = [], qualityAudit = null } = input;

        const certifiedSurfaceIds = qualityAudit?.certified || [];
        const qualifiedSurfaces = registryData.filter(
            (s) =>
                s.status === "active" &&
                certifiedSurfaceIds.includes(s.id)
        );

        // Full points if any audited surfaces, otherwise 0
        let earned = qualifiedSurfaces.length > 0 ? this.maxPoints : 0;

        return new FactorScore({
            factorId: this.id,
            earnedPoints: earned,
            maxPoints: this.maxPoints,
            multiplier: earned > 0 ? 1.0 : 0,
            confidence:
                qualifiedSurfaces.length > 2
                    ? "high"
                    : qualifiedSurfaces.length > 0
                        ? "medium"
                        : "low",
            components: {
                qualifiedSurfaces: qualifiedSurfaces.length,
                totalSurfaces: registryData.length,
                auditCoverage:
                    registryData.length > 0
                        ? Math.round(
                            (qualifiedSurfaces.length / registryData.length) * 100
                        )
                        : 0,
            },
            auditNotes: `${qualifiedSurfaces.length}/${registryData.length} surfaces quality-audited and certified`,
        });
    },
});

export default {
    PresenceFactor,
    AmplificationFactor,
    QualificationFactor,
};
