/**
 * Quick smoke-test for the Google Custom Search Engine integration.
 * Usage: node scripts/test-cse.mjs  (reads credentials from .dev.vars)
 * Uses OAuth2 with service account to avoid API key region/project issues
 */
import { readFileSync, existsSync } from 'fs';

// Parse .dev.vars
const vars = {};
if (existsSync('.dev.vars')) {
    for (const line of readFileSync('.dev.vars', 'utf8').split(/\r?\n/)) {
        if (!line || line.startsWith('#') || !line.includes('=')) continue;
        const i = line.indexOf('=');
        vars[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
}

const CX = vars.GOOGLE_CSE_ID || 'f67864f4428b14f85';
const TEST_QUERY = 'seo tools';
let accessToken = null;

// Try to get access token using service account
if (vars.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY) {
    try {
        const serviceAccount = JSON.parse(vars.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY);
        const { jwtToken } = await createJWT(serviceAccount);
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion: jwtToken,
            }).toString(),
        });
        const tokenBody = await tokenRes.json();
        if (tokenBody.access_token) {
            accessToken = tokenBody.access_token;
            console.log('✓ Got access token from service account');
        }
    } catch (e) {
        console.log('⚠ Service account auth failed:', e.message);
    }
}

// Fallback to API key
const KEY = vars.GOOGLE_CSE_API_KEY || vars.PAGESPEED_API_KEY;
console.log(`Testing CSE: cx=${CX}`);
if (accessToken) console.log('Auth: OAuth2 (service account)');
else if (KEY) console.log(`Auth: API Key (${KEY.slice(0, 12)}...)`);
else {
    console.error('ERROR: No credentials found');
    process.exit(1);
}

const url = new URL('https://www.googleapis.com/customsearch/v1');
url.searchParams.set('cx', CX);
url.searchParams.set('q', TEST_QUERY);
url.searchParams.set('num', '5');

if (accessToken) {
    url.searchParams.set('prettyPrint', 'false');
} else {
    url.searchParams.set('key', KEY);
}

const headers = accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {};
const res = await fetch(url.toString(), { headers });
const body = await res.json();

if (!res.ok) {
    console.error('FAIL', res.status, body?.error?.message);
    console.error('Details:', JSON.stringify(body?.error?.errors?.[0], null, 2));
    process.exit(1);
}

console.log('');
console.log(`✓ API response: ${res.status}`);
console.log(`✓ Total results: ${body.searchInformation?.totalResults}`);
console.log(`✓ Items returned: ${body.items?.length}`);
console.log('');
if (body.items?.length > 0) {
    console.log('Top 5 results:');
    for (const [i, item] of (body.items || []).entries()) {
        console.log(`  ${i + 1}. ${item.displayLink}  —  ${item.title.slice(0, 60)}`);
    }
}

// JWT helper
async function createJWT(serviceAccount) {
    const crypto = await import('crypto');
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({
        iss: serviceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/cse',
        aud: 'https://oauth2.googleapis.com/token',
        exp: now + 3600,
        iat: now,
    })).toString('base64url');
    const signInput = `${header}.${payload}`;
    const signature = crypto
        .createSign('RSA-SHA256')
        .update(signInput)
        .sign(serviceAccount.private_key, 'base64url');
    const jwtToken = `${signInput}.${signature}`;
    return { jwtToken };
}
