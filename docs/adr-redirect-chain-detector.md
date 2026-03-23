# ADR: Redirect Chain Depth Detector

Status: Accepted (implementation started)
Date: 2026-03-23
Owners: Visibility Analytics - Insights Pipeline

## Context
Current technical integrity checks detect basic redirect mismatch (`finalUrl != url`) and stale internal links, but do not model:
- Multi-hop redirect chains
- Redirect loops/cycles
- Chain depth severity thresholds

This leaves Phase 2 partially complete and misses high-impact technical debt patterns.

## Decision
Implement redirect chain depth detection inside `technical-integrity-detector` with a deterministic schema and bounded CPU profile.

## Detector Output Schema
Insight type: `technical-integrity`

Data payload extension:
```json
{
  "redirectedPageCount": 12,
  "staleInternalLinkCount": 34,
  "maxChainDepth": 4,
  "avgChainDepth": 1.6,
  "longChains": [
    {
      "url": "https://example.com/old-a",
      "finalUrl": "https://example.com/new-a",
      "chainDepth": 4,
      "trace": [
        "https://example.com/old-a",
        "https://example.com/legacy-a",
        "https://example.com/archive-a",
        "https://example.com/new-a"
      ],
      "impressions": 220
    }
  ],
  "loops": [
    {
      "url": "https://example.com/x",
      "trace": [
        "https://example.com/x",
        "https://example.com/y",
        "https://example.com/x"
      ],
      "loopAt": "/x"
    }
  ],
  "staleLinkExamples": [
    {
      "page": "/hub",
      "href": "/old-a",
      "target": "/new-a"
    }
  ]
}
```

## Input Sources
Priority order:
1. `contentAudit.pages[].redirectTrace` (if available)
2. Fallback: `url -> finalUrl` (single-hop chain)
3. Optional future prober integration (`redirect: manual`) for high-value unresolved URLs

## Severity Rules
- `critical`: any loop detected OR max depth `>= 4`
- `high`: long chains count > 0 and affected impressions significant
- `medium`: stale internal redirect links above threshold
- `low/info`: minor hygiene only

## CPU Budget and Guardrails
Worker target budget (detector-local):
- Budget: <= 150 ms average, <= 400 ms p95
- Max pages analyzed: 500
- Max chain traces emitted: 20
- Max stale link examples: 20
- Optional network probing disabled by default in-request path

Complexity:
- Graph build: `O(n)`
- Loop/chain walk: `O(n + e)` bounded by page cap
- Link scan: `O(total_internal_links)`

No unbounded network calls in detector execution path.

## Rollout Plan
1. Ship deterministic chain/loop logic using available audit fields.
2. Validate with unit tests and insights-pipeline integration tests.
3. Enable optional probe adapter later behind explicit option flag and strict sample cap.

## Consequences
Positive:
- Closes Phase 2 technical integrity gap.
- Produces actionable URL-level remediation for redirect debt.
- Safe runtime profile without introducing unpredictable request latency.

Trade-offs:
- Chain fidelity depends on availability of `redirectTrace` in crawl output.
- Without trace/probing, fallback only sees 1-hop redirects.
