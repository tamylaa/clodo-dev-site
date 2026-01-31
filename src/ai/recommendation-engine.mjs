/**
 * AI Recommendation Engine
 * Generates contextual recommendations using Anthropic or OpenAI
 */

export async function generateRecommendations(consolidatedData, env) {
  const provider = env.AI_PROVIDER || 'anthropic';

  try {
    if (provider === 'anthropic') {
      return await generateWithAnthropic(consolidatedData, env);
    } else if (provider === 'openai') {
      return await generateWithOpenAI(consolidatedData, env);
    } else {
      throw new Error(`Unknown AI provider: ${provider}`);
    }
  } catch (error) {
    console.error('[AI] Recommendation generation failed:', error);
    throw error;
  }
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

function buildAnalysisPrompt(consolidatedData) {
  const summary = consolidatedData.summary || {};
  const gsc = consolidatedData.gsc || {};
  const cloudflare = consolidatedData.cloudflare || {};

  return `You are an expert SEO and content strategist analyzing website analytics data. Generate strategic, actionable recommendations to improve search performance, content, and user experience.

CURRENT METRICS:
- Average CTR: ${(summary.avgCTR || 0).toFixed(2)}%
- Average Position: ${(summary.avgPosition || 0).toFixed(1)}
- Top Queries: ${(summary.topQueries || []).join(', ')}
- Traffic Trend: ${summary.trafficTrend || 'unknown'}
- Page Views: ${cloudflare.traffic?.pageViews || 0}
- Bounce Rate: ${(cloudflare.traffic?.bounceRate || 0).toFixed(2)}

LOW PERFORMING PAGES:
${(summary.lowPerformingPages || []).slice(0, 5).map(p => `- ${p}`).join('\n') || 'None identified'}

Please provide recommendations in JSON format:
{
  "recommendations": [
    {
      "type": "content|seo|technical|visual|performance|ux|messaging",
      "priority": "critical|high|medium|low",
      "title": "Clear action title",
      "description": "Detailed description",
      "context": {
        "affectedPages": ["URL1", "URL2"],
        "affectedQueries": ["query1", "query2"],
        "currentMetrics": {"metric": value}
      },
      "recommendations": [
        {
          "action": "Specific action to take",
          "rationale": "Why this matters",
          "expectedImpact": "How this improves metrics",
          "complexity": "low|medium|high"
        }
      ],
      "examples": [
        {
          "title": "Example title",
          "description": "What to do",
          "implementation": "How to implement"
        }
      ]
    }
  ],
  "insights": {
    "topOpportunities": ["Opportunity 1", "Opportunity 2"],
    "riskAreas": ["Risk 1", "Risk 2"],
    "successMetrics": ["Metric to track 1", "Metric to track 2"]
  }
}

Generate 5-8 recommendations prioritized by impact. Focus on actionable insights specific to clodo.dev's content and audience.`;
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
