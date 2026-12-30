/**
 * POST /request-fix - stores a website fix-up request in Brevo.
 *
 * The site address goes into SOURCE, an attribute the newsletter form already
 * uses, because Brevo drops attributes that are not set up in the account.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INBOX = 'product@clodo.dev';

/** The address as a plain URL, or null when it is not a public website */
export function siteUrl(value) {
    const text = String(value ?? '').trim();
    if (!text || text.length > 200) return null;
    try {
        const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
        return /^https?:$/.test(url.protocol) && /\.[a-z]{2,}$/i.test(url.hostname) && !url.username ? url.origin + url.pathname : null;
    } catch {
        return null;
    }
}

const brevo = (env, path, body) => fetch(`https://api.brevo.com/v3/${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'api-key': env.BREVO_API_KEY },
    body: JSON.stringify(body),
});

export async function onRequestPost({ request, env }) {
    const isJson = (request.headers.get('content-type') || '').includes('application/json');
    const reply = (status, body) => (isJson
        ? Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
        : status < 400
            ? new Response(null, { status: 303, headers: { Location: '/request-received' } })
            : new Response(`${body.error} Please go back, or write to ${INBOX}.`, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));

    let input;
    try {
        input = isJson ? await request.json() : Object.fromEntries(new URLSearchParams(await request.text()));
    } catch {
        return reply(400, { error: 'We could not read the form.' });
    }

    // Only a program fills in the hidden field. It gets the normal answer, and nothing is stored
    if (input.company_fax) return reply(200, { ok: true });

    const email = String(input.email ?? '').trim();
    const site = siteUrl(input.site);
    if (!site) return reply(400, { error: 'Please enter a website address, such as example.com.' });
    if (!EMAIL.test(email) || email.length > 200) return reply(400, { error: 'Please enter a valid email address.' });
    if (!input.consent) return reply(400, { error: 'Please tick the box so that we may reply to you.' });
    if (!env.BREVO_API_KEY) return reply(503, { error: 'We cannot take requests right now.' });

    try {
        // No list: this person asked for a fix-up, not for the newsletter
        const stored = await brevo(env, 'contacts', { email, updateEnabled: true, attributes: { SOURCE: `website-fix-up ${site}` } });
        if (!stored.ok) {
            console.error('Brevo refused a fix-up request:', stored.status);
            return reply(502, { error: 'We could not save your request.' });
        }
        const notified = await brevo(env, 'smtp/email', {
            sender: { name: 'clodo.dev', email: INBOX },
            to: [{ email: INBOX }],
            replyTo: { email },
            subject: `Website fix-up request: ${site}`,
            textContent: `Site: ${site}\nReply to: ${email}\nAudit: https://visibility.clodo.dev/audit?url=${encodeURIComponent(site)}\n`,
        });
        if (!notified.ok) console.error('The request is stored, but the notice email was refused:', notified.status);
        return reply(200, { ok: true, notified: notified.ok });
    } catch (error) {
        console.error('Fix-up request failed:', error);
        return reply(503, { error: 'We could not save your request.' });
    }
}
