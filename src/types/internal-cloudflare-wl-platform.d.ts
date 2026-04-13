declare module '@internal/cloudflare-wl-platform/tenancy' {
    export type DeployMode = 'saas' | 'dedicated';

    export interface TenantRegistrationData {
        hostname?: string;
        domain?: string;
        name?: string;
        tier?: string;
    }

    export interface TenantContextOptions {
        siteId: string;
        domain: string;
        displayName: string;
        env: Record<string, unknown>;
        config?: unknown;
        deployMode: DeployMode;
    }

    export class TenantContext {
        siteId: string;
        domain: string;
        displayName: string;
        env: Record<string, unknown>;
        config: unknown;
        deployMode: DeployMode;

        constructor(options: TenantContextOptions);
        withSiteId(newSiteId: string): TenantContext;
        getBrand(): unknown;
        getBranding(): Record<string, unknown>;
        getProductName(): string;
        getSiteUrl(): string;
        isFeatureEnabled(featureName: string): boolean;
        getCredential(secretName: string): unknown;
        getAppUrl(): string;
        getOAuthConfig(provider?: string): Record<string, unknown> | null;
        isOAuthEnabled(provider?: string): boolean;
        toJSON(): Record<string, unknown>;
    }

    export function getDeployMode(env: Record<string, unknown>): DeployMode;
    export function resolveTenantContext(
        request: Request,
        env: Record<string, unknown>,
        options?: { skipConfig?: boolean }
    ): Promise<TenantContext>;
    export function resolveTenantContextForSite(
        env: Record<string, unknown>,
        siteId: string
    ): Promise<TenantContext>;
    export function listAllTenants(env: Record<string, unknown>): Promise<string[]>;
    export function registerTenant(
        env: Record<string, unknown>,
        siteId: string,
        registrationData?: TenantRegistrationData
    ): Promise<void>;
    export function unregisterTenant(env: Record<string, unknown>, siteId: string): Promise<void>;
}

declare module '@internal/cloudflare-wl-platform/domain' {
    export const DOMAIN_CONTROL_STATUS: {
        UNCONFIGURED: string;
        PENDING_DNS: string;
        PROVISIONING: string;
        ACTIVE: string;
        ERROR: string;
        [key: string]: string;
    };

    export const EMAIL_AUTH_STATUS: {
        UNCONFIGURED: string;
        PENDING_DNS: string;
        VERIFYING: string;
        ACTIVE: string;
        ERROR: string;
        [key: string]: string;
    };

    export const DOMAIN_CONTROL_STATUS_VALUES: readonly string[];
    export const EMAIL_AUTH_STATUS_VALUES: readonly string[];

    export function normalizeHostname(value?: string): string;
    export function normalizeUrl(value?: string): string;
    export function toHttpsOrigin(hostname?: string): string;
    export function normalizeEmailDomain(value?: string): string;

    export function resolveDomainControl(config?: Record<string, unknown>): {
        appHostname: string;
        appOrigin: string;
        docsUrl: string;
        helpCenterUrl: string;
        supportPortalUrl: string;
        supportEmail: string;
        sendingDomain: string;
        dnsTarget: string;
        domainStatus: string;
        sslStatus: string;
        emailAuthStatus: string;
        notes: string;
    };

    export const DomainRoutingService: {
        extractRoutingIdentity(domainControl?: Record<string, unknown>): {
            appHostname: string;
            appOrigin: string;
            domainStatus: string;
            sslStatus: string;
            dnsTarget: string;
        };
        isHostnameActive(domainControl?: Record<string, unknown>): boolean;
        isSslActive(domainControl?: Record<string, unknown>): boolean;
    };

    export const DomainBrandingService: {
        extractBrandingConfig(domainControl?: Record<string, unknown>): {
            docsUrl: string;
            helpCenterUrl: string;
            supportPortalUrl: string;
            supportEmail: string;
            statusPageUrl: string;
            incidentReportingUrl: string;
            onboardingUrl: string;
            sendingDomain: string;
            emailAuthStatus: string;
            notes: string;
        };
        isBrandedEmailReady(domainControl?: Record<string, unknown>): boolean;
    };
}

declare module '@internal/cloudflare-wl-platform/brand' {
    export interface Brand {
        productName: string;
        tagline: string;
        logoGlyph: string;
        logoUrl: string;
        faviconUrl: string;
        ogImageUrl: string;
        primaryColor: string;
        secondaryColor: string;
        accentColor: string;
        accentHoverColor: string;
        accentBgColor: string;
        successColor: string;
        errorColor: string;
        warningColor: string;
        fontFamily: string;
        fontCssImport: string;
        fontUrl: string;
        customCss: string;
        customJs: string;
        allowUnsafeCustomJs: boolean;
        customJsCspPolicy?: string;
        siteUrl: string;
        docsUrl: string;
        helpCenterUrl: string;
        supportPortalUrl: string;
        appHostname?: string;
        supportEmail: string;
        feedbackEmail: string;
        socialHandle: string;
        socialUrl: string;
        sendingDomain?: string;
        dnsTarget?: string;
        domainStatus?: string;
        sslStatus?: string;
        emailAuthStatus?: string;
        emailFromName: string;
        emailFromAddr: string;
        emailReplyTo: string;
        emailHeaderGradient: string;
        dashboardTitle: string;
        reportFooter: string;
        copyrightHolder: string;
        userAgent: string;
        [key: string]: unknown;
    }

    export const PLATFORM_DEFAULTS: Readonly<Brand>;

    export function resolveBrand(
        env?: Record<string, unknown>,
        tenant?: unknown,
        runtimeBranding?: Record<string, unknown> | null
    ): Readonly<Brand>;
    export function brandCSSOverrides(brand?: Brand): string;
    export function getBrandFaviconHref(brand?: Brand): string;
    export function getBrandOgImageUrl(brand?: Brand, fallback?: string): string;
    export function brandScriptOverrides(brand?: Brand): string;
    export function renderBrandLogo(brand: Brand, className?: string): string;
    export function buildCustomJsCspMetaTag(brand?: Brand): string;
}

declare module '@internal/cloudflare-wl-platform/config' {
    export function configKey(siteId: string): string;
    export function configRevisionPrefix(siteId: string): string;
    export function loadConfig(
        env: Record<string, unknown>,
        siteId: string,
        options?: { strict?: boolean; skipCache?: boolean; cacheTtlMs?: number }
    ): Promise<Record<string, unknown>>;
    export function saveConfig(
        env: Record<string, unknown>,
        siteId: string,
        config: Record<string, unknown>,
        options?: { merge?: boolean; maxRetries?: number; audit?: Record<string, unknown> }
    ): Promise<Record<string, unknown>>;
    export function clearConfigCache(env?: Record<string, unknown> | null, siteId?: string | null): void;
    export function listConfigRevisions(
        env: Record<string, unknown>,
        siteId: string,
        options?: { limit?: number }
    ): Promise<Record<string, unknown>[]>;
    export function getConfigRevision(
        env: Record<string, unknown>,
        siteId: string,
        revisionId: string,
        options?: { searchLimit?: number }
    ): Promise<Record<string, unknown> | null>;
    export function restoreConfigRevision(
        env: Record<string, unknown>,
        siteId: string,
        revisionId: string,
        options?: { restoreMode?: 'before' | 'after'; searchLimit?: number; audit?: Record<string, unknown> }
    ): Promise<Record<string, unknown>>;
    export function sanitizeConfigRevisionForDisplay(
        revision?: Record<string, unknown>
    ): Record<string, unknown>;
    export function scheduleAuditRevision(
        env: Record<string, unknown>,
        siteId: string,
        snapshot: Record<string, unknown>,
        ctx: { waitUntil?: (promise: Promise<unknown>) => void } | null,
        options?: {
            before?: Record<string, unknown> | null;
            validation?: Record<string, unknown>;
            audit?: Record<string, unknown>;
            merge?: boolean;
        }
    ): Promise<void>;
    export function loadConfigFromEnv(env: Record<string, unknown>): Record<string, unknown>;
}

declare module '@internal/cloudflare-wl-platform/email' {
    export function resolveSenderIdentity(
        tenant?: unknown,
        env?: Record<string, unknown>
    ): {
        fromName: string;
        fromAddress: string;
        replyTo: string;
        subjectPrefix: string;
    };
    export function sendEmailNotification(options?: Record<string, unknown>): Promise<Record<string, unknown>>;
}

declare module '@internal/cloudflare-wl-platform/billing' {
    export function createBillingAdapter(tenant?: unknown, env?: Record<string, unknown>): Record<string, unknown>;
}

declare module '@internal/cloudflare-wl-platform/guards' {
    export function brandScatterGuardPlugin(options?: Record<string, unknown>): unknown;
}