/**
 * E-E-A-T Composite Scorer — Evaluates Experience, Expertise, Authoritativeness,
 * and Trustworthiness signals across content pages.
 *
 * Signals evaluated:
 *   Experience: First-person narrative, case studies, original data
 *   Expertise: Author credentials, structured author schema, technical depth
 *   Authoritativeness: Backlink profile, brand queries, domain authority
 *   Trustworthiness: HTTPS, privacy policy, contact info, citation quality
 *
 * @module insights/eeat-composite-scorer
 */

/**
 * Score E-E-A-T signals across pages.
 *
 * @param {object} consolidatedData - Consolidated analytics data.
 * @param {object} [options] - Additional options.
 * @returns {Array<object>} Array of insight objects.
 */
export function scoreEEAT(consolidatedData, _options = {}) {
    const insights = [];
    const pages = consolidatedData?.contentAnalysis?.pages || [];

    if (!pages.length) {
        return insights;
    }

    const pageScores = [];

    for (const page of pages) {
        const elms = page.elements || page;
        const url = page.url || elms.url;
        const wordCount = elms.wordCount || 0;

        if (wordCount < 100) {
            continue;
        }

        const bodyText = elms.bodyText || '';
        const schemas = elms.structuredDataTypes || [];

        // Experience signals
        const experience = {
            hasFirstPerson: /\b(I |we |my |our |I've|we've|I'm|we're)\b/i.test(bodyText),
            hasCaseStudy: /\b(case study|in our experience|we found|we tested|our results)\b/i.test(
                bodyText
            ),
            hasOriginalData: /\b(our data|our research|we surveyed|we analyzed|our findings)\b/i.test(
                bodyText
            ),
        };
        const experienceScore = countTrue(experience) / Object.keys(experience).length;

        // Expertise signals
        const expertise = {
            hasAuthor: Boolean(elms.authorName || elms.hasAuthorMarkup),
            hasAuthorSchema: schemas.includes('Person'),
            hasTechnicalDepth: wordCount > 1500,
            hasStructuredHeadings: (elms.h2Tags?.length || 0) >= 3,
        };
        const expertiseScore = countTrue(expertise) / Object.keys(expertise).length;

        // Authoritativeness signals (limited to per-page signals)
        const authoritativeness = {
            hasOrgSchema: schemas.some((t) => t === 'Organization' || t === 'LocalBusiness'),
            hasSameAs: Boolean(elms.hasSameAs),
            hasExternalLinks: (elms.externalLinks || 0) >= 2,
        };
        const authoritativenessScore =
            countTrue(authoritativeness) / Object.keys(authoritativeness).length;

        // Trustworthiness signals
        const trustworthiness = {
            isHTTPS: url?.startsWith('https://'),
            hasCanonical: Boolean(elms.canonicalUrl),
            hasDateModified: Boolean(elms.dateModified || elms.lastModifiedBest),
            hasCitations: /\b(according to|source:|cited|references)\b/i.test(bodyText),
        };
        const trustworthinessScore = countTrue(trustworthiness) / Object.keys(trustworthiness).length;

        // Weighted composite
        const composite =
            experienceScore * 0.2 +
            expertiseScore * 0.3 +
            authoritativenessScore * 0.25 +
            trustworthinessScore * 0.25;

        pageScores.push({
            url,
            composite: Math.round(composite * 100) / 100,
            experience: Math.round(experienceScore * 100) / 100,
            expertise: Math.round(expertiseScore * 100) / 100,
            authoritativeness: Math.round(authoritativenessScore * 100) / 100,
            trustworthiness: Math.round(trustworthinessScore * 100) / 100,
        });
    }

    if (pageScores.length === 0) {
        return insights;
    }

    pageScores.sort((a, b) => a.composite - b.composite);

    const avgComposite = pageScores.reduce((s, p) => s + p.composite, 0) / pageScores.length;
    const poorPages = pageScores.filter((p) => p.composite < 0.4);
    const strongPages = pageScores.filter((p) => p.composite >= 0.7);

    // Find weakest E-E-A-T dimension
    const avgByDim = {
        experience: pageScores.reduce((s, p) => s + p.experience, 0) / pageScores.length,
        expertise: pageScores.reduce((s, p) => s + p.expertise, 0) / pageScores.length,
        authoritativeness: pageScores.reduce((s, p) => s + p.authoritativeness, 0) / pageScores.length,
        trustworthiness: pageScores.reduce((s, p) => s + p.trustworthiness, 0) / pageScores.length,
    };

    const weakestDim = Object.entries(avgByDim).sort((a, b) => a[1] - b[1])[0];

    if (poorPages.length === 0 && avgComposite >= 0.65) {
        return insights;
    }

    const severity = avgComposite < 0.3 ? 'high' : avgComposite < 0.5 ? 'medium' : 'low';

    insights.push({
        type: 'eeat-score',
        severity,
        title: `E-E-A-T score: ${Math.round(avgComposite * 100)}% (weakest: ${weakestDim[0]} at ${Math.round(weakestDim[1] * 100)}%)`,
        description:
            `${strongPages.length} pages show strong E-E-A-T signals (70%+), ` +
            `${poorPages.length} need improvement. ` +
            `Weakest dimension: ${weakestDim[0]} (${Math.round(weakestDim[1] * 100)}%).`,
        data: {
            totalPagesScored: pageScores.length,
            avgComposite: Math.round(avgComposite * 100) / 100,
            strongPageCount: strongPages.length,
            poorPageCount: poorPages.length,
            avgByDimension: {
                experience: Math.round(avgByDim.experience * 100) / 100,
                expertise: Math.round(avgByDim.expertise * 100) / 100,
                authoritativeness: Math.round(avgByDim.authoritativeness * 100) / 100,
                trustworthiness: Math.round(avgByDim.trustworthiness * 100) / 100,
            },
            weakestDimension: weakestDim[0],
            worstPages: poorPages.slice(0, 10).map((p) => ({
                url: p.url,
                composite: p.composite,
                experience: p.experience,
                expertise: p.expertise,
                authoritativeness: p.authoritativeness,
                trustworthiness: p.trustworthiness,
            })),
        },
        suggestedAction: getEEATSuggestion(weakestDim[0]),
        projectedImpact: poorPages.length,
        agentAction: 'improve_eeat',
    });

    return insights;
}

function countTrue(obj) {
    return Object.values(obj).filter(Boolean).length;
}

function getEEATSuggestion(weakDim) {
    switch (weakDim) {
        case 'experience':
            return 'Add first-person experience narratives, case studies, and original data to demonstrate real-world experience.';
        case 'expertise':
            return 'Add author bylines with credentials, Person schema, and increase content depth with structured headings.';
        case 'authoritativeness':
            return 'Add Organization schema with sameAs links. Build external references and ensure brand consistency.';
        case 'trustworthiness':
            return 'Ensure HTTPS, add canonical URLs, maintain date accuracy, and cite authoritative sources.';
        default:
            return 'Improve all E-E-A-T dimensions: add author attribution, organization schema, and source citations.';
    }
}
