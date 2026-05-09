# API

## Health
- GET /health
- GET /ready

## Policies
- POST /v1/policies
- GET /v1/policies
- GET /v1/policies/:id
- PUT /v1/policies/:id
- DELETE /v1/policies/:id

## Authority Graph
- POST /v1/authority-graph/edges
- GET /v1/authority-graph/edges
- DELETE /v1/authority-graph/edges/:id
- GET /v1/authority-graph/tenants/:tenantId

## Decisions
- POST /v1/decisions/outbound
- POST /v1/decisions/enrollment
- POST /v1/decisions/simulate
- GET /v1/decisions
- GET /v1/decisions/:decisionId

## Replay
- POST /v1/decisions/replay
- GET /v1/decisions/replay/:id

## Cache
- POST /v1/cache/invalidate

## Token Verify
- POST /v1/tokens/verify

## Common Response
{
  "ok": true,
  "requestId": "...",
  "data": {}
}
