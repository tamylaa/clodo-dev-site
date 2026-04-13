#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);

function hasFlag(flag) {
  return args.includes(flag);
}

function getFlagValue(flag, fallback = '') {
  const index = args.indexOf(flag);
  if (index === -1) {
    return fallback;
  }
  return args[index + 1] || fallback;
}

function printHelp() {
  console.log(`
White-label GitHub release-gate bootstrap

Usage:
  node scripts/setup-white-label-gate.mjs [options]

Options:
  --env <name>         GitHub environment to target (default: production)
  --repo <owner/repo>  Override the repository slug (default: GITHUB_REPOSITORY)
  --from-file <path>   Load values from a local .env-style file
  --vars-only          Only sync GitHub variables
  --secrets-only       Only sync GitHub secrets
  --dry-run            Print the gh commands without applying them
  --help               Show this help text

Required values:
  WHITE_LABEL_EXPECTED_BRAND
  WHITE_LABEL_EXPECTED_SUPPORT_EMAIL
  WHITE_LABEL_EXPECTED_BILLING_URL
  WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS
  and one of ADMIN_TOKEN / ADMIN_BEARER_TOKEN / COOKIE_SESSION

Optional values:
  WHITE_LABEL_GATE_BASE_URL (or BASE_URL)
`);
}

if (hasFlag('--help')) {
  printHelp();
  process.exit(0);
}

const dryRun = hasFlag('--dry-run');
const envName = String(getFlagValue('--env', 'production') || 'production').trim() || 'production';
const repo = String(getFlagValue('--repo', process.env.GITHUB_REPOSITORY || '') || '').trim();
const fromFile = String(getFlagValue('--from-file', '') || '').trim();
const varsOnly = hasFlag('--vars-only');
const secretsOnly = hasFlag('--secrets-only');

if (varsOnly && secretsOnly) {
  console.error('Choose only one of --vars-only or --secrets-only.');
  process.exit(1);
}

function parseEnvFile(filePath) {
  if (!filePath) {
    return {};
  }

  const resolvedPath = resolve(process.cwd(), filePath);
  if (!existsSync(resolvedPath)) {
    throw new Error(`Env file not found: ${resolvedPath}`);
  }

  const result = {};
  const lines = readFileSync(resolvedPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const separator = line.indexOf('=');
    if (separator === -1) {
      continue;
    }

    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (!key) {
      continue;
    }

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }

  return result;
}

const fileValues = parseEnvFile(fromFile);

function readValue(name) {
  const envValue = String(process.env[name] || '').trim();
  if (envValue) {
    return envValue;
  }
  return String(fileValues[name] || '').trim();
}

function pickValue(names) {
  for (const name of names) {
    const value = readValue(name);
    if (value) {
      return value;
    }
  }
  return '';
}

const requiredVariables = [
  'WHITE_LABEL_EXPECTED_BRAND',
  'WHITE_LABEL_EXPECTED_SUPPORT_EMAIL',
  'WHITE_LABEL_EXPECTED_BILLING_URL',
  'WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS',
];

const optionalVariableMap = [
  {
    name: 'WHITE_LABEL_GATE_BASE_URL',
    value: pickValue(['WHITE_LABEL_GATE_BASE_URL', 'BASE_URL']),
  },
];

const variables = requiredVariables.map((name) => ({
  name,
  value: readValue(name),
  required: true,
}));
for (const entry of optionalVariableMap) {
  if (entry.value) {
    variables.push({ ...entry, required: false });
  }
}

const secretEntries = [
  {
    name: 'ADMIN_TOKEN',
    value: pickValue(['ADMIN_TOKEN', 'ADMIN_BEARER_TOKEN']),
  },
  {
    name: 'COOKIE_SESSION',
    value: pickValue(['COOKIE_SESSION']),
  },
].filter((entry) => entry.value);

const missingVariables = variables.filter((entry) => entry.required && !entry.value).map((entry) => entry.name);
const hasAuthSecret = secretEntries.some((entry) => entry.name === 'ADMIN_TOKEN' || entry.name === 'COOKIE_SESSION');

if (missingVariables.length || !hasAuthSecret) {
  console.error('\n❌ Cannot bootstrap the white-label release gate.\n');

  if (missingVariables.length) {
    console.error('Missing required GitHub variable values:');
    for (const name of missingVariables) {
      console.error(`- ${name}`);
    }
    console.error('');
  }

  if (!hasAuthSecret) {
    console.error('Missing authenticated admin secret:');
    console.error('- provide ADMIN_TOKEN (or ADMIN_BEARER_TOKEN) or COOKIE_SESSION');
    console.error('');
  }

  console.error('Set them in your shell or a local env file, then rerun this command.');
  process.exit(1);
}

function ensureGhAvailable() {
  if (dryRun) {
    return;
  }

  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
  } catch {
    console.error('GitHub CLI (`gh`) is required for this automation. Install it and run `gh auth login`.');
    process.exit(1);
  }

  try {
    execFileSync('gh', ['auth', 'status'], { stdio: 'ignore' });
  } catch {
    console.error('GitHub CLI is not authenticated. Run `gh auth login` first.');
    process.exit(1);
  }
}

function ghArgs(kind, name, value) {
  const commandArgs = [kind, 'set', name, '--env', envName];
  if (repo) {
    commandArgs.push('--repo', repo);
  }
  commandArgs.push('--body', value);
  return commandArgs;
}

function applyEntry(kind, name, value) {
  const commandArgs = ghArgs(kind, name, value);
  const prefix = dryRun ? '[dry-run]' : '•';
  const shownValue = kind === 'secret' ? '<redacted>' : value;
  console.log(`${prefix} gh ${kind} set ${name} --env ${envName}${repo ? ` --repo ${repo}` : ''} --body ${shownValue}`);

  if (!dryRun) {
    execFileSync('gh', commandArgs, { stdio: 'inherit' });
  }
}

ensureGhAvailable();

console.log(`\n🔐 Syncing white-label release-gate settings for GitHub environment \"${envName}\"${repo ? ` in ${repo}` : ''}.`);
if (fromFile) {
  console.log(`📄 Source file: ${resolve(process.cwd(), fromFile)}`);
}

if (!secretsOnly) {
  for (const entry of variables) {
    applyEntry('variable', entry.name, entry.value);
  }
}

if (!varsOnly) {
  for (const entry of secretEntries) {
    applyEntry('secret', entry.name, entry.value);
  }
}

console.log(dryRun
  ? '\n✅ Dry run complete. Remove --dry-run to apply these GitHub variable/secret updates.'
  : '\n✅ White-label release-gate GitHub settings synced successfully.');
