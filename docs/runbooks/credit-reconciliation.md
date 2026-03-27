## When to run this
- After any credit-related deploy
- When a tenant reports unexpected balance
- As part of SOC2 monthly audit
- Automatically: 3am daily via scheduled worker

## How to run (step by step)
1. Audit mode first (always): node scripts/reconcile-credits.mjs --mode=audit
2. Review output — expected fields, what each means
3. Dry-run before any correction: --mode=dry-run
4. Correction (requires flag): enable FF_CREDIT_RECONCILE_ENFORCE, then --mode=correct
5. Verify: re-run audit, expect zero mismatches

## Interpreting output
- drift > 0: recorded_balance is HIGHER than ledger (user got free credits somehow)
- drift < 0: recorded_balance is LOWER than ledger (user was undercharged — lower urgency)
- large drift (>500): DO NOT auto-correct — escalate to engineering

## Safe correction SQL (for manual use)
-- Always run in a transaction
-- Always insert reconciliation ledger entry first
-- Never update balance directly without ledger entry

BEGIN;
  INSERT INTO credits (
    id,
    user_id,
    amount,
    type,
    reason,
    metadata,
    balance_after,
    status,
    created_at,
    updated_at
  )
  VALUES (
    ?,
    ?,
    ?,
    'adjustment',
    'reconciliation:manual-correct',
    ?,
    ?,
    'completed',
    unixepoch(),
    unixepoch()
  );

  UPDATE credit_balance
  SET balance = ?,
      updated_at = unixepoch(),
      last_transaction_id = ?
  WHERE user_id = ?
    AND balance = ?; -- optimistic lock on current value

  -- If UPDATE affected 0 rows: ROLLBACK (balance changed during correction)
COMMIT;

## Incident checklist
- [ ] Run audit mode first, save output
- [ ] Identify affected user_ids and drift amounts
- [ ] Check credits ledger for those users — any suspicious tx patterns?
- [ ] Check deploy log — did a credit-related deploy precede the drift?
- [ ] If race condition suspected: check for duplicate tx_ids in ledger
- [ ] Apply dry-run, confirm corrections look right
- [ ] Apply correction with enforce flag
- [ ] Re-run audit — confirm zero mismatches
- [ ] File incident report with: affected users, drift amounts, root cause, fix applied
