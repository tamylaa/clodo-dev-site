import { describe, it, expect } from 'vitest';
import {
    buildOpenAPISpec,
    handleOpenAPISpec,
    OPENAPI_SPEC,
} from '../../src/api/openapi-spec.mjs';

describe('openapi-spec', () => {
    it('keeps the static spec available when no request is provided', () => {
        const spec = buildOpenAPISpec();
        expect(spec.info.title).toBe(OPENAPI_SPEC.info.title);
    });

    it('uses the active request host as the default server host', async () => {
        const request = new Request('https://app.clientbrand.com/api/openapi.json');
        const spec = buildOpenAPISpec(request);

        expect(spec.servers[0].variables.host.default).toBe('app.clientbrand.com');
    });

    it('serves the request-aware spec as JSON', async () => {
        const response = handleOpenAPISpec(new Request('https://portal.partner.example/api/openapi.json'));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.servers[0].variables.host.default).toBe('portal.partner.example');
    });

    it('injects tenant productName into info.title', () => {
        const tenant = {
            config: {
                branding: { productName: 'AcmeAnalytics' },
                domainControl: { docsUrl: 'https://help.acme.com', supportEmail: '' },
            },
        };
        const spec = buildOpenAPISpec(null, tenant);
        expect(spec.info.title).toBe('AcmeAnalytics API');
        expect(spec.info.contact.name).toBe('AcmeAnalytics Support');
        expect(spec.info.contact.url).toBe('https://help.acme.com/api');
    });

    it('includes branded support email when provided', () => {
        const tenant = {
            config: {
                branding: { productName: 'Zeta Platform' },
                domainControl: { docsUrl: 'https://docs.zeta.io', supportEmail: 'api@zeta.io' },
            },
        };
        const spec = buildOpenAPISpec(null, tenant);
        expect(spec.info.contact.email).toBe('api@zeta.io');
    });

    it('falls back to platform defaults when tenant config is missing', () => {
        const spec = buildOpenAPISpec(null, null);
        expect(spec.info.title).toContain('API');
        expect(spec.info.contact).toBeDefined();
    });

    it('uses request origin for contact URL when no branded docsUrl is set', () => {
        const tenant = {
            config: {
                branding: { productName: 'Sigma' },
                domainControl: { docsUrl: '', supportEmail: '' },
            },
        };
        const spec = buildOpenAPISpec(
            new Request('https://sigma.app.example/api/openapi.json'),
            tenant
        );
        expect(spec.info.contact.url).toBe('https://sigma.app.example/docs');
    });
});
