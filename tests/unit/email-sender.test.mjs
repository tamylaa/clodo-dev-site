import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmailNotification } from '@internal/cloudflare-wl-platform/email';

describe('email-sender reply-to propagation', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        global.fetch = vi.fn(async () =>
            new Response(JSON.stringify({ id: 'mail-123' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('forwards reply-to headers to Mailgun requests', async () => {
        await sendEmailNotification(
            {
                provider: 'mailgun',
                apiKey: 'mailgun-key',
                domain: 'mg.clientbrand.com',
                fromAddress: 'noreply@clientbrand.com',
                fromName: 'ClientBrand',
                subject: 'Welcome',
                replyTo: 'support@clientbrand.com',
            },
            'user@example.com',
            '<p>Hello</p>',
            'Hello',
            {}
        );

        expect(global.fetch).toHaveBeenCalledOnce();
        const [, options] = global.fetch.mock.calls[0];
        expect(options.body.get('h:Reply-To')).toBe('support@clientbrand.com');
    });
});

describe('resolveSenderIdentity — per-tenant sender override', () => {
    const brevoConfig = {
        provider: 'brevo',
        apiKey: 'brevo-key',
        fromAddress: 'platform@example.com',
        fromName: 'Platform',
        subject: 'Test Subject',
    };

    beforeEach(() => {
        vi.restoreAllMocks();
        global.fetch = vi.fn(async () =>
            new Response(JSON.stringify({ messageId: 'msg-1' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('Level 1: tenant emailSender.fromAddress overrides config fromAddress in Brevo body', async () => {
        const tenant = {
            config: { emailSender: { fromName: 'Acme', fromAddress: 'acme@example.com', replyToAddress: '', subjectPrefix: '' } },
        };
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', {}, tenant);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.sender.email).toBe('acme@example.com');
        expect(body.sender.name).toBe('Acme');
    });

    it('Level 1: subjectPrefix is prepended to subject line', async () => {
        const tenant = {
            config: { emailSender: { fromName: 'Acme', fromAddress: 'acme@example.com', replyToAddress: '', subjectPrefix: '[Acme]' } },
        };
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', {}, tenant);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.subject).toBe('[Acme] Test Subject');
    });

    it('Level 1: replyToAddress is forwarded as replyTo in Brevo body', async () => {
        const tenant = {
            config: { emailSender: { fromName: 'Acme', fromAddress: 'acme@example.com', replyToAddress: 'reply@acme.com', subjectPrefix: '' } },
        };
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', {}, tenant);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.replyTo.email).toBe('reply@acme.com');
    });

    it('Level 2: tenant getBrand productName + env.EMAIL_FROM_ADDRESS sets sender', async () => {
        const tenant = {
            config: { emailSender: { fromAddress: '', fromName: '', replyToAddress: '', subjectPrefix: '' } },
            getBrand: () => ({ productName: 'Acme Platform' }),
        };
        const env = { EMAIL_FROM_ADDRESS: 'platform@clodo.dev' };
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', env, tenant);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.sender.name).toBe('Acme Platform');
        expect(body.sender.email).toBe('platform@clodo.dev');
    });

    it('Level 3: env.EMAIL_FROM_NAME + env.EMAIL_FROM_ADDRESS sets sender when tenant has no emailSender', async () => {
        const tenant = { config: {}, getBrand: () => ({}) };
        const env = { EMAIL_FROM_NAME: 'My Service', EMAIL_FROM_ADDRESS: 'svc@example.com' };
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', env, tenant);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.sender.name).toBe('My Service');
        expect(body.sender.email).toBe('svc@example.com');
    });

    it('Level 4: no tenant and no env FROM vars — falls back to config fromAddress', async () => {
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', {});
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.sender.email).toBe('platform@example.com');
    });

    it('emailSender.fromAddress empty string — falls through to env FROM vars', async () => {
        const tenant = {
            config: { emailSender: { fromAddress: '', fromName: '', replyToAddress: '', subjectPrefix: '' } },
        };
        const env = { EMAIL_FROM_NAME: 'Fallback Name', EMAIL_FROM_ADDRESS: 'fallback@example.com' };
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', env, tenant);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.sender.name).toBe('Fallback Name');
        expect(body.sender.email).toBe('fallback@example.com');
    });

    it('null tenant — uses config fromAddress without error', async () => {
        await sendEmailNotification(brevoConfig, 'user@example.com', '<p>hi</p>', 'hi', null, null);
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body.sender.email).toBe('platform@example.com');
    });
});
