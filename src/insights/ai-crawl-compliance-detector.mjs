/**
 * AI Crawl Compliance Detector — Evaluates robots.txt and meta directives
 * for AI bot access (GPTBot, ClaudeBot, GoogleBot-Extended, etc.).
 *
 * Detects:
 *   - robots.txt rules blocking AI crawlers
 *   - X-Robots-Tag headers restricting AI access
 *   - Meta robots noai/noimageai directives
 *   - Sitemap accessibility for AI crawlers
 *
 * @module insights/ai-crawl-compliance-detector
 */

import { AI_BOT_USER_AGENTS } from '../config/analysis-constants.mjs';

/**
 * Detect AI crawler access compliance issues.
 *
 * @param {object} consolidatedData - Consolidated analytics data with content analysis.
 * @param {object} [options] - May include {robotsTxt, siteUrl}.
 * @returns {Array<object>} Array of insight objects.
 */
export function detectAICrawlCompliance(consolidatedData, options = {}) {
  const insights = [];
  const pages = consolidatedData?.contentAnalysis?.pages || [];
  const robotsTxt = options?.robotsTxt || consolidatedData?.technical?.robotsTxt || '';
  const siteUrl = options?.siteUrl || '';

  // 1. Analyze robots.txt for AI bot rules
  const robotsAnalysis = analyzeRobotsTxt(robotsTxt);

  // 2. Analyze page-level directives
  const pageAnalysis = analyzePageDirectives(pages);

  // Combine findings
  const blockedBots = robotsAnalysis.blockedBots;
  const allowedBots = robotsAnalysis.allowedBots;
  const partiallyBlocked = robotsAnalysis.partiallyBlocked;

  // Determine severity
  const totalBots = AI_BOT_USER_AGENTS.length;
  const blockedCount = blockedBots.length;
  const severity =
    blockedCount >= totalBots * 0.75 ? 'high' : blockedCount >= totalBots * 0.25 ? 'medium' : 'low';

  // Only emit if there are findings
  if (blockedCount === 0 && pageAnalysis.restrictedPages === 0 && !robotsTxt) {
    // No robots.txt found — flag as informational
    if (siteUrl) {
      insights.push({
        type: 'ai-crawl-compliance',
        severity: 'medium',
        title: 'No robots.txt detected — AI crawler policy undefined',
        description:
          'No robots.txt file was found. AI crawlers (GPTBot, ClaudeBot, etc.) will default to full access. ' +
          'Define an explicit policy to control which AI services can crawl your content.',
        data: { robotsTxtFound: false, siteUrl },
        suggestedAction:
          'Create a robots.txt file with explicit allow/disallow rules for AI crawlers. ' +
          'Consider allowing GPTBot and ClaudeBot for AI citation visibility.',
        projectedImpact: totalBots,
        agentAction: 'create_robots_txt_ai_policy',
      });
    }
    return insights;
  }

  if (blockedCount > 0 || partiallyBlocked.length > 0) {
    insights.push({
      type: 'ai-crawl-compliance',
      severity,
      title: `AI crawler access: ${blockedCount} of ${totalBots} AI bots blocked`,
      description:
        `Your robots.txt blocks ${blockedCount} AI crawlers: ${blockedBots.join(', ')}. ` +
        `${allowedBots.length} AI crawlers are allowed: ${allowedBots.join(', ') || 'none'}. ` +
        (partiallyBlocked.length > 0
          ? `${partiallyBlocked.length} have partial restrictions.`
          : ''),
      data: {
        totalAIBots: totalBots,
        blockedBots,
        allowedBots,
        partiallyBlocked,
        robotsTxtLength: robotsTxt.length,
      },
      suggestedAction:
        blockedCount >= totalBots * 0.5
          ? 'Consider allowing key AI crawlers (GPTBot, ClaudeBot, Google-Extended) for AI citation visibility. ' +
            'Blocking AI crawlers reduces your chances of appearing in AI-generated answers.'
          : 'Review blocked AI crawlers. Ensure strategic crawlers (GPTBot, Google-Extended) have access for AI answer visibility.',
      projectedImpact: blockedCount,
      agentAction: 'update_robots_txt_ai_access',
    });
  }

  // Page-level AI restrictions
  if (pageAnalysis.restrictedPages > 0) {
    insights.push({
      type: 'ai-crawl-compliance',
      severity: 'medium',
      title: `${pageAnalysis.restrictedPages} pages restrict AI crawlers via meta/header directives`,
      description: `${pageAnalysis.restrictedPages} pages use X-Robots-Tag or meta directives that may restrict AI crawler access.`,
      data: {
        restrictedPages: pageAnalysis.restrictedPages,
        restrictedUrls: pageAnalysis.restrictedUrls.slice(0, 10),
        directiveTypes: pageAnalysis.directiveTypes,
      },
      suggestedAction:
        'Review page-level AI restrictions. Remove noai/noimageai directives from pages you want discoverable by AI systems.',
      projectedImpact: pageAnalysis.restrictedPages,
      agentAction: 'fix_page_ai_directives',
    });
  }

  return insights;
}

/**
 * Analyze robots.txt for AI bot rules.
 * @param {string} robotsTxt
 * @returns {{ blockedBots: string[], allowedBots: string[], partiallyBlocked: string[] }}
 */
function analyzeRobotsTxt(robotsTxt) {
  const blockedBots = [];
  const allowedBots = [];
  const partiallyBlocked = [];

  if (!robotsTxt) {
    return { blockedBots, allowedBots: [...AI_BOT_USER_AGENTS], partiallyBlocked };
  }

  const lines = robotsTxt.split('\n').map((l) => l.trim());

  for (const bot of AI_BOT_USER_AGENTS) {
    let inSection = false;
    let hasDisallow = false;
    let hasAllow = false;
    let hasDisallowAll = false;

    for (const line of lines) {
      // Check for User-agent sections
      const uaMatch = line.match(/^User-agent:\s*(.+)/i);
      if (uaMatch) {
        const ua = uaMatch[1].trim();
        inSection = ua === '*' || ua.toLowerCase() === bot.toLowerCase();
        continue;
      }

      if (!inSection) {
        continue;
      }

      if (/^Disallow:\s*\/\s*$/i.test(line)) {
        hasDisallowAll = true;
        hasDisallow = true;
      } else if (/^Disallow:\s*\S/i.test(line)) {
        hasDisallow = true;
      } else if (/^Allow:/i.test(line)) {
        hasAllow = true;
      }
    }

    if (hasDisallowAll && !hasAllow) {
      blockedBots.push(bot);
    } else if (hasDisallow && hasAllow) {
      partiallyBlocked.push(bot);
    } else {
      allowedBots.push(bot);
    }
  }

  return { blockedBots, allowedBots, partiallyBlocked };
}

/**
 * Analyze page-level AI directives.
 * @param {Array<object>} pages
 * @returns {{ restrictedPages: number, restrictedUrls: string[], directiveTypes: string[] }}
 */
function analyzePageDirectives(pages) {
  const restrictedUrls = [];
  const directiveTypes = new Set();

  for (const page of pages) {
    const elms = page.elements || page;
    const url = page.url || elms.url;
    const xRobotsTag = elms.xRobotsTag || '';
    const metaRobots = elms.metaRobots || '';

    const combined = `${xRobotsTag} ${metaRobots}`.toLowerCase();

    if (combined.includes('noai') || combined.includes('noimageai')) {
      restrictedUrls.push(url);
      if (combined.includes('noai')) {
        directiveTypes.add('noai');
      }
      if (combined.includes('noimageai')) {
        directiveTypes.add('noimageai');
      }
    }
  }

  return {
    restrictedPages: restrictedUrls.length,
    restrictedUrls,
    directiveTypes: [...directiveTypes],
  };
}
