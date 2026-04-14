# Security Audit Exceptions

This file tracks temporary exceptions for CI security audit failures.

## Policy
- Exceptions are temporary and must have expiry dates.
- Exceptions require owner approval and mitigation notes.
- Expired exceptions are invalid and must fail CI.

## Source Of Truth
- CI reads `config/security-audit-exceptions.json`.
- Any exception must be added there using the required schema.

## Schema
- package: npm package name
- advisory: advisory id/CVE/GHSA
- expiresOn: YYYY-MM-DD
- owner: responsible team/person
- rationale: short mitigation rationale

## Exceptions
None.
