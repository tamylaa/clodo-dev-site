import { describe, it, expect } from 'vitest';
import { deriveSourceStates } from '../../src/analysis/source-readiness.mjs';

describe('source-readiness external consensus guardrails', () => {
  function baseInput(referrers) {
    return {
      siteStats: {
        cfReferrers: referrers,
      },
      meta: {
        timestamp: new Date().toISOString(),
      },
    };
  }

  it('activates external consensus when signal volume and platform diversity are sufficient', () => {
    const input = baseInput([
      { referrer: 'https://www.linkedin.com/feed/' },
      { referrer: 'https://www.reddit.com/r/seo/comments/x' },
      { referrer: 'https://www.youtube.com/watch?v=abc' },
      { referrer: 'https://www.linkedin.com/posts/x' },
    ]);

    const states = deriveSourceStates(input);
    const consensus = states.externalConsensus;

    expect(consensus.active).toBe(true);
    expect(consensus.quality.hasMinimumSignals).toBe(true);
    expect(consensus.quality.hasPlatformDiversity).toBe(true);
    expect(consensus.quality.distinctPlatforms).toBeGreaterThanOrEqual(2);
  });

  it('rejects external consensus for low-volume signals', () => {
    const input = baseInput([
      { referrer: 'https://www.linkedin.com/feed/' },
      { referrer: 'https://www.reddit.com/r/seo/' },
    ]);

    const states = deriveSourceStates(input);
    const consensus = states.externalConsensus;

    expect(consensus.active).toBe(false);
    expect(consensus.quality.hasMinimumSignals).toBe(false);
  });

  it('rejects external consensus when one platform dominates high-volume traffic', () => {
    const input = baseInput([
      { referrer: 'https://www.linkedin.com/feed/' },
      { referrer: 'https://www.linkedin.com/feed/?a=1' },
      { referrer: 'https://www.linkedin.com/feed/?a=2' },
      { referrer: 'https://www.linkedin.com/feed/?a=3' },
      { referrer: 'https://www.linkedin.com/feed/?a=4' },
      { referrer: 'https://www.linkedin.com/feed/?a=5' },
      { referrer: 'https://www.linkedin.com/feed/?a=6' },
      { referrer: 'https://www.linkedin.com/feed/?a=7' },
      { referrer: 'https://www.linkedin.com/feed/?a=8' },
      { referrer: 'https://www.linkedin.com/feed/?a=9' },
      { referrer: 'https://www.reddit.com/r/seo/' },
    ]);

    const states = deriveSourceStates(input);
    const consensus = states.externalConsensus;

    expect(consensus.quality.hasMinimumSignals).toBe(true);
    expect(consensus.quality.hasPlatformDiversity).toBe(true);
    expect(consensus.quality.passesDominanceCheck).toBe(false);
    expect(consensus.active).toBe(false);
  });
});
