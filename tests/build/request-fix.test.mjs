import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { onRequestPost, siteUrl } from '../../functions/request-fix.js';

const realFetch = globalThis.fetch;
let calls;
let answers;

beforeEach(() => {
    calls = [];
    answers = { contacts: 201, 'smtp/email': 201 };
    globalThis.fetch = async (url, init) => {
        const path = String(url).replace('https://api.brevo.com/v3/', '');
        calls.push({ path, body: JSON.parse(init.body) });
        return new Response('{}', { status: answers[path] });
    };
});
afterEach(() => { globalThis.fetch = realFetch; });

const env = { BREVO_API_KEY: 'test' };
const good = { site: 'example.com', email: 'a@example.com', consent: '1' };
const send = (body, asForm = false) => onRequestPost({
    env,
    request: new Request('https://www.clodo.dev/request-fix', asForm
        ? { method: 'POST', body: new URLSearchParams(body) }
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
});

test('stores the request and sends a notice', async () => {
    const response = await send(good);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, notified: true });
    assert.deepEqual(calls.map(c => c.path), ['contacts', 'smtp/email']);
    assert.equal(calls[0].body.attributes.SOURCE, 'website-fix-up https://example.com/');
    assert.equal(calls[0].body.listIds, undefined, 'a request is not a newsletter sign-up');
    assert.equal(calls[1].body.replyTo.email, 'a@example.com');
});

test('is still a success when only the notice fails, because the request is stored', async () => {
    answers['smtp/email'] = 400;
    assert.deepEqual(await (await send(good)).json(), { ok: true, notified: false });
});

test('says so when the request could not be stored', async () => {
    answers.contacts = 401;
    const response = await send(good);
    assert.equal(response.status, 502);
    assert.equal(calls.length, 1);
});

test('refuses incomplete requests and stores nothing', async () => {
    for (const change of [{ site: '' }, { site: 'localhost' }, { email: 'nope' }, { consent: '' }]) {
        assert.equal((await send({ ...good, ...change })).status, 400, JSON.stringify(change));
    }
    assert.equal(calls.length, 0);
});

test('stores nothing when the hidden field is filled in', async () => {
    assert.equal((await send({ ...good, company_fax: 'x' })).status, 200);
    assert.equal(calls.length, 0);
});

test('works without JavaScript', async () => {
    const response = await send(good, true);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/request-received');
});

test('accepts the ways people write an address, and only public websites', () => {
    assert.equal(siteUrl(' Example.com '), 'https://example.com/');
    assert.equal(siteUrl('http://example.com/shop?x=1'), 'http://example.com/shop');
    for (const bad of ['', 'javascript:alert(1)', 'ftp://example.com', 'https://user:pw@example.com', '127.0.0.1', 'localhost']) assert.equal(siteUrl(bad), null, bad);
});

// Cloudflare answers 405 for a function that is missing from this list, so every request would be lost
test('_routes.json sends every function its requests', () => {
    const root = new URL('../../', import.meta.url);
    const { include } = JSON.parse(readFileSync(new URL('public/_routes.json', root), 'utf8'));
    const paths = readdirSync(new URL('functions/', root), { recursive: true })
        .map(file => file.replaceAll('\\', '/'))
        .filter(file => file.endsWith('.js'))
        .map(file => `/${file.slice(0, -3)}`);
    assert.ok(paths.includes('/request-fix'));
    const routed = path => include.some(rule => (rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule));
    assert.deepEqual(paths.filter(path => !routed(path)), []);
});
