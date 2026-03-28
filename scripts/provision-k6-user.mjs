#!/usr/bin/env node

import crypto from 'crypto';
import { execSync } from 'child_process';

const DEFAULTS = {
  dbName: 'visibility-analytics-db',
  config: 'config/wrangler.toml',
  ttlDays: 90,
  credits: 60,
  label: 'k6-load',
};

function parseArgs(argv) {
  const args = {
    email: '',
    ttlDays: DEFAULTS.ttlDays,
    credits: DEFAULTS.credits,
    label: DEFAULTS.label,
    dbName: DEFAULTS.dbName,
    config: DEFAULTS.config,
    apply: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === '--email') {
      args.email = String(argv[i + 1] || '').trim();
      i += 1;
      continue;
    }
    if (item === '--ttl-days') {
      args.ttlDays = Number(argv[i + 1]);
      i += 1;
      continue;
    }
    if (item === '--credits') {
      args.credits = Number(argv[i + 1]);
      i += 1;
      continue;
    }
    if (item === '--label') {
      args.label = String(argv[i + 1] || '').trim();
      i += 1;
      continue;
    }
    if (item === '--db-name') {
      args.dbName = String(argv[i + 1] || '').trim() || DEFAULTS.dbName;
      i += 1;
      continue;
    }
    if (item === '--config') {
      args.config = String(argv[i + 1] || '').trim() || DEFAULTS.config;
      i += 1;
      continue;
    }
    if (item === '--apply') {
      args.apply = true;
      continue;
    }
  }

  return args;
}

function usage() {
  console.log('Usage: node scripts/provision-k6-user.mjs --email <email> [options]');
  console.log('');
  console.log('Options:');
  console.log('  --ttl-days <n>   API key TTL in days (default: 90)');
  console.log('  --credits <n>    Credits to add to test user (default: 60)');
  console.log('  --label <text>   Metadata label on key row (default: k6-load)');
  console.log('  --db-name <name> D1 database name (default: visibility-analytics-db)');
  console.log('  --config <path>  Wrangler config path (default: config/wrangler.toml)');
  console.log('  --apply          Execute against remote D1 (default is dry-run)');
  console.log('');
  console.log('Examples:');
  console.log('  node scripts/provision-k6-user.mjs --email qa+k6@example.com');
  console.log('  node scripts/provision-k6-user.mjs --email qa+k6@example.com --credits 100 --apply');
}

function assertValid(args) {
  if (!args.email || !args.email.includes('@')) {
    throw new Error('A valid --email is required.');
  }
  if (!Number.isFinite(args.ttlDays) || args.ttlDays <= 0 || args.ttlDays > 365) {
    throw new Error('--ttl-days must be a number between 1 and 365.');
  }
  if (!Number.isFinite(args.credits) || args.credits < 0 || !Number.isInteger(args.credits)) {
    throw new Error('--credits must be a non-negative integer.');
  }
}

function sqlString(value) {
  const escaped = String(value).replace(/'/g, "''");
  return `'${escaped}'`;
}

function createKeyMaterial() {
  const key = `vk_${crypto.randomBytes(32).toString('hex')}`;
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const keyId = `ak_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  return { key, keyHash, keyId };
}

function buildSql({ email, ttlDays, credits, label }, keyMaterial) {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + Math.floor(ttlDays) * 24 * 60 * 60;
  const txId = `seed_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const metadata = JSON.stringify({
    label,
    source: 'scripts/provision-k6-user.mjs',
  });

  const statements = [
    `UPDATE agent_api_keys SET revoked_at = ${now} WHERE user_email = ${sqlString(email)} AND revoked_at IS NULL;`,
    `INSERT INTO agent_api_keys (id, user_email, key_hash, created_at, expires_at, last_used_at, revoked_at, rotated_from, metadata) VALUES (${sqlString(keyMaterial.keyId)}, ${sqlString(email)}, ${sqlString(keyMaterial.keyHash)}, ${now}, ${expiresAt}, NULL, NULL, NULL, ${sqlString(metadata)});`,
    `INSERT OR IGNORE INTO credit_balance (user_id, balance, updated_at, last_transaction_id) VALUES (${sqlString(email)}, 0, ${now}, NULL);`,
    `UPDATE credit_balance SET balance = balance + ${credits}, updated_at = ${now}, last_transaction_id = ${sqlString(txId)} WHERE user_id = ${sqlString(email)};`,
    `INSERT INTO credits (id, user_id, amount, type, reason, metadata, balance_after, status, created_at, updated_at) VALUES (${sqlString(txId)}, ${sqlString(email)}, ${credits}, 'adjustment', 'k6 test seed', ${sqlString(JSON.stringify({ source: 'provision-k6-user.mjs' }))}, (SELECT balance FROM credit_balance WHERE user_id = ${sqlString(email)}), 'completed', ${now}, ${now});`,
  ];

  return { statements, expiresAt };
}

function runSql(dbName, config, statements) {
  const outputs = [];
  for (const statement of statements) {
    const escapedSql = String(statement).replace(/"/g, '\\"');
    const command = `npx wrangler d1 execute ${dbName} --remote --config ${config} --command "${escapedSql}"`;
    outputs.push(execSync(command, { encoding: 'utf8', stdio: 'pipe' }));
  }
  return outputs.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.email) {
    usage();
    process.exit(1);
  }

  assertValid(args);

  const keyMaterial = createKeyMaterial();
  const { statements, expiresAt } = buildSql(args, keyMaterial);

  console.log('Provision summary');
  console.log(`Email: ${args.email}`);
  console.log(`TTL days: ${args.ttlDays}`);
  console.log(`Credits added: ${args.credits}`);
  console.log(`Key id: ${keyMaterial.keyId}`);
  console.log(`Key expires at (UTC): ${new Date(expiresAt * 1000).toISOString()}`);
  console.log('');

  if (!args.apply) {
    console.log('Dry run mode: no remote changes were made.');
    console.log('Re-run with --apply to execute the transaction.');
    console.log('');
    console.log('Generated TEST_API_KEY (save this now):');
    console.log(keyMaterial.key);
    console.log('');
    console.log('Generated SQL statements:');
    console.log(statements.join('\n'));
    return;
  }

  const output = runSql(args.dbName, args.config, statements);
  console.log('Remote D1 transaction completed.');
  console.log(output.trim());
  console.log('');
  console.log('Generated TEST_API_KEY (save this now):');
  console.log(keyMaterial.key);
}

try {
  main();
} catch (err) {
  console.error('Failed to provision k6 user:', err.message);
  process.exit(1);
}
