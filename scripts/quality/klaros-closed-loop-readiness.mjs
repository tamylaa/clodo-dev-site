#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const repoRoots = {
    analytics: root,
    marketing: path.resolve(root, '..', 'visibility-marketing'),
    matrikz: path.resolve(root, '..', '..', 'matrikz'),
    skrip: path.resolve(root, '..', '..', 'skrip'),
};

const results = [];

function readText(filePath) {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}

function exists(relativeRoot, relativePath) {
    return fs.existsSync(path.join(repoRoots[relativeRoot], relativePath));
}

function add(status, id, message, detail = '') {
    results.push({ status, id, message, detail });
}

function check(condition, id, passMessage, failMessage, detail = '') {
    add(condition ? 'PASS' : 'FAIL', id, condition ? passMessage : failMessage, detail);
}

for (const [name, repoPath] of Object.entries(repoRoots)) {
    check(
        fs.existsSync(repoPath),
        `repo.${name}`,
        `${name} repo found`,
        `${name} repo missing`,
        repoPath,
    );
}

const matrikzContracts = readText(path.join(repoRoots.matrikz, 'packages/growth-agent-contracts/src/index.ts'));
check(
    matrikzContracts.includes('VisibilitySurfaceDiagnoseRequestSchema'),
    'contracts.visibilitySurfaceDiagnose',
    'Canonical Matrikz contracts include visibility surface diagnosis',
    'Canonical Matrikz contracts are missing visibility surface diagnosis',
);
check(
    matrikzContracts.includes('OutcomeFeedbackRequestSchema') && matrikzContracts.includes('modelChannel'),
    'contracts.outcomeFeedbackModelChannel',
    'Outcome feedback contract carries model channel lineage',
    'Outcome feedback contract is missing model channel lineage',
);
check(
    matrikzContracts.includes('PendingRecommendationSchema') && matrikzContracts.includes('attribution'),
    'contracts.pendingRecommendationAttribution',
    'Pending recommendation contract carries attribution',
    'Pending recommendation contract is missing attribution',
);
check(
    matrikzContracts.includes('traceparent'),
    'contracts.traceparent',
    'Pending recommendation contract carries trace context',
    'Pending recommendation contract is missing trace context',
);

const deprecatedMarketingPackages = [
    'packages/growth-agent',
    'packages/growth-agent-dispatcher',
    'packages/growth-agent-contracts',
].filter((relativePath) => exists('marketing', relativePath));

if (deprecatedMarketingPackages.length > 0) {
    add(
        'WARN',
        'marketing.duplicateGrowthPackages',
        'Visibility Marketing still contains duplicate growth-agent packages',
        deprecatedMarketingPackages.join(', '),
    );
} else {
    add('PASS', 'marketing.duplicateGrowthPackages', 'No duplicate growth-agent packages found in Visibility Marketing');
}

for (const relativePath of deprecatedMarketingPackages) {
    const readme = readText(path.join(repoRoots.marketing, relativePath, 'README.md'));
    check(
        readme.includes('Deprecated') && readme.includes('D:\\coding\\matrikz'),
        `marketing.deprecatedNotice.${relativePath}`,
        `Deprecated package carries canonical Matrikz notice: ${relativePath}`,
        `Deprecated package is missing canonical Matrikz notice: ${relativePath}`,
    );
}

const marketerPackage = readText(path.join(repoRoots.marketing, 'packages/marketer/package.json'));
if (marketerPackage.includes('@clodo/growth-agent-contracts')) {
    add(
        'WARN',
        'marketing.clodoContractsDependency',
        'Active marketer package still depends on @clodo/growth-agent-contracts',
        'Migrate to canonical contracts or an explicit adapter.',
    );
} else {
    add('PASS', 'marketing.clodoContractsDependency', 'Active marketer package does not depend on @clodo/growth-agent-contracts');
}

const marketingLoopFiles = [
    'packages/marketer/src/routes/dispatch.ts',
    'packages/marketer/src/routes/webhooks-skrip.ts',
    'packages/marketer/src/lib/growth/feedbackClient.ts',
    'packages/marketer/tests/integration/dispatch-outcome-feedback.e2e.test.ts',
];
for (const filePath of marketingLoopFiles) {
    check(
        exists('marketing', filePath),
        `marketing.loop.${filePath}`,
        `Visibility Marketing loop surface exists: ${filePath}`,
        `Visibility Marketing loop surface missing: ${filePath}`,
    );
}

const skripLoopFiles = [
    'src/lib/outcomes/growth-agent-feedback.ts',
    'src/lib/outcomes/growth-agent-feedback-outbox.ts',
    'scripts/run-staging-synthetic-cycle.ps1',
    'scripts/drain-staging-feedback-outbox.ps1',
    'scripts/smoke-staging-closed-loop.ps1',
];
for (const filePath of skripLoopFiles) {
    check(
        exists('skrip', filePath),
        `skrip.loop.${filePath}`,
        `Skrip loop surface exists: ${filePath}`,
        `Skrip loop surface missing: ${filePath}`,
    );
}

const matrikzProofFiles = [
    'scripts/smoke-outcome-feedback-contract.mjs',
    'scripts/smoke-growth-next-action-staging.mjs',
    'packages/growth-agent/src/capabilities/visibilitySurfaceDiagnose.ts',
    'packages/growth-agent/src/policy/evidenceIntegrityChecker.ts',
    'packages/growth-agent/src/queue/recommendationStore.ts',
];
for (const filePath of matrikzProofFiles) {
    check(
        exists('matrikz', filePath),
        `matrikz.proof.${filePath}`,
        `Matrikz proof surface exists: ${filePath}`,
        `Matrikz proof surface missing: ${filePath}`,
    );
}

check(
    exists('analytics', 'docs/product/KLAROS_CLOSED_LOOP_OPERATING_SYSTEM_TODO_2026-05-11.md'),
    'analytics.planSaved',
    'Klaros closed-loop operating-system plan is saved',
    'Klaros closed-loop operating-system plan is missing',
);

const cockpitHandler = readText(path.join(repoRoots.analytics, 'src/api/user-cockpit-handler.mjs'));
if (cockpitHandler.includes('LoopProofSummary') || cockpitHandler.includes('loopProof')) {
    add('PASS', 'analytics.loopProofPayload', 'Cockpit payload appears to include loop proof data');
} else {
    add(
        'WARN',
        'analytics.loopProofPayload',
        'Cockpit payload does not yet expose LoopProofSummary',
        'Add signal, decision, dispatch, execution, outcome, learning, and next-move proof to cockpit data.',
    );
}

const statusRank = { FAIL: 0, WARN: 1, PASS: 2 };
results.sort((left, right) => statusRank[left.status] - statusRank[right.status] || left.id.localeCompare(right.id));

for (const result of results) {
    const detail = result.detail ? ` - ${result.detail}` : '';
    console.log(`[${result.status}] ${result.id}: ${result.message}${detail}`);
}

const summary = results.reduce(
    (accumulator, result) => {
        accumulator[result.status] += 1;
        return accumulator;
    },
    { PASS: 0, WARN: 0, FAIL: 0 },
);

console.log('\nKlaros closed-loop readiness summary');
console.log(JSON.stringify(summary, null, 2));

if (summary.FAIL > 0) {
    process.exit(1);
}
