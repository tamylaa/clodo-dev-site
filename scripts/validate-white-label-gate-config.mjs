#!/usr/bin/env node

const required = [
    'WHITE_LABEL_LIVE_SMOKE',
    'BASE_URL',
    'WHITE_LABEL_EXPECTED_BRAND',
    'WHITE_LABEL_EXPECTED_SUPPORT_EMAIL',
    'WHITE_LABEL_EXPECTED_BILLING_URL',
    'WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS',
];

const authCandidates = ['ADMIN_BEARER_TOKEN', 'ADMIN_TOKEN', 'COOKIE_SESSION'];

function hasValue(name) {
    return String(process.env[name] || '').trim().length > 0;
}

const missing = required.filter((name) => !hasValue(name));
const configuredAuth = authCandidates.find((name) => hasValue(name));

if (missing.length || !configuredAuth) {
    console.error('\n❌ White-label release-gate configuration is incomplete.\n');

    if (missing.length) {
        console.error('Missing required environment values:');
        for (const name of missing) {
            console.error(`- ${name}`);
        }
        console.error('');
    }

    if (!configuredAuth) {
        console.error('Missing required authenticated admin credential:');
        console.error(`- set one of ${authCandidates.join(', ')}`);
        console.error('');
    }

    console.error('Configure these in GitHub Actions repository/environment vars and secrets before relying on the live smoke gate as a deploy blocker.');
    process.exit(1);
}

console.log('✅ White-label release-gate configuration looks complete.');
console.log(`- Base URL: ${process.env.BASE_URL}`);
console.log(`- Expected brand: ${process.env.WHITE_LABEL_EXPECTED_BRAND}`);
console.log(`- Auth source: ${configuredAuth}`);
