# T2-05 Design: HMAC-Signed Internal Requests

## Goal
Strengthen worker-to-worker authentication beyond shared static header secrets by adding tamper detection and replay resistance.

## Problem with secret-only header
Current model uses X-Internal-Secret. If an internal request is captured inside logs, proxy layers, or misconfigured middleware, the static secret can be replayed until rotated. Secret-only checks also do not bind authentication to request path or body.

## Proposed model
Each internal request includes:
- X-Internal-Key-Id: identifier for active secret set
- X-Internal-Timestamp: unix epoch seconds
- X-Internal-Nonce: unique random request nonce
- X-Internal-Signature: HMAC-SHA256 over canonical request string

Receiver validates signature and freshness before any privileged route logic.

## Canonical string
Canonical string fields, in strict order:
1. HTTP method (uppercase)
2. URL path (no domain)
3. canonical query string (sorted keys, normalized encoding)
4. timestamp
5. nonce
6. body SHA-256 hash (hex)

String is newline-delimited. Signature = HMAC-SHA256(canonicalString, secretForKeyId).

## Validation rules
- Reject if timestamp skew is greater than 30 seconds.
- Reject if nonce has already been seen in replay window.
- Reject if key id is unknown.
- Reject if signature mismatch.
- Reject if request body hash does not match transmitted body.

## Replay protection store
Use KV or D1 for nonce tracking:
- key: hmac-nonce:<keyId>:<nonce>
- TTL: 60 seconds
- Insert-once semantics required.

Preferred path:
- D1 table with primary key on nonce and created_at, for strict replay guarantees.
Fallback path:
- KV with short TTL and best-effort insert/read (acceptable for MVP, weaker under race).

## Key management
- Maintain key ring with active + rollover keys.
- Sender signs with active key id.
- Receiver validates against active and rollover keys.
- Rotation process:
  1. deploy new key as rollover on receiver
  2. switch sender active key id
  3. remove old rollover key after burn-in window

## Compatibility and rollout
Phase 1:
- Dual validation on receiver: accept either X-Internal-Secret or HMAC signature.
- Sender emits both headers for observability.

Phase 2:
- Enforce signature for high-risk internal routes.
- Keep secret-only as emergency fallback behind kill switch.

Phase 3:
- Remove secret-only path from privileged routes.

## Observability
Emit structured security logs for each reject reason:
- reason: timestamp_skew, nonce_replay, signature_mismatch, unknown_key
- caller identity and route
- correlation id

Add metrics:
- hmac_auth_accept_count
- hmac_auth_reject_count by reason
- nonce_replay_detected_count
- key_id_distribution

## Failure behavior
Default fail-closed for privileged internal endpoints.
Allow fail-open only for explicitly low-risk telemetry endpoints and only behind a temporary incident flag.

## Threat coverage
Mitigates:
- replay of captured internal requests
- path/body tampering in transit
- unauthorized request forging without key material

Does not mitigate:
- full sender worker compromise (attacker with key material)
- endpoint abuse from authorized but malicious caller (needs authz policy on top)
