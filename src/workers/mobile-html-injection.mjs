function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function hasHeadDescriptor(headLower, descriptor = {}) {
    if (descriptor.name) {
        return headLower.includes(`name="${String(descriptor.name).toLowerCase()}"`);
    }
    if (descriptor.property) {
        return headLower.includes(`property="${String(descriptor.property).toLowerCase()}"`);
    }
    if (descriptor.rel) {
        return headLower.includes(`rel="${String(descriptor.rel).toLowerCase()}"`);
    }
    return false;
}

function toHeadTag(descriptor = {}) {
    if (descriptor.name) {
        return `<meta name="${escapeHtml(descriptor.name)}" content="${escapeHtml(descriptor.content || '')}">`;
    }
    if (descriptor.property) {
        return `<meta property="${escapeHtml(descriptor.property)}" content="${escapeHtml(descriptor.content || '')}">`;
    }
    if (descriptor.rel) {
        return `<link rel="${escapeHtml(descriptor.rel)}" href="${escapeHtml(descriptor.href || '')}">`;
    }
    return '';
}

/**
 * Inject partner mobile meta tags (and optional PWA registration hook) into HTML.
 */
export function injectMobileHeadElements(html, descriptors = [], options = {}) {
    const source = String(html || '');
    if (!source) {
        return source;
    }

    const closeHeadMatch = source.match(/<\/head>/i);
    const closeHeadIndex = closeHeadMatch ? closeHeadMatch.index : -1;
    if (closeHeadIndex < 0) {
        return source;
    }

    const headSection = source.slice(0, closeHeadIndex);
    const headLower = headSection.toLowerCase();
    const fragments = [];

    for (const descriptor of descriptors || []) {
        if (!descriptor || hasHeadDescriptor(headLower, descriptor)) {
            continue;
        }
        const rendered = toHeadTag(descriptor);
        if (rendered) {
            fragments.push(rendered);
        }
    }

    const shouldInjectPwaScript = Boolean(options.pwaEnabled);
    const hasPwaRegister =
        source.includes("serviceWorker.register('/sw.js')") ||
        source.includes('serviceWorker.register("/sw.js")') ||
        source.includes('/mobile-pwa-register.js');

    if (shouldInjectPwaScript && !hasPwaRegister) {
        fragments.push('<script src="/mobile-pwa-register.js" defer></script>');
    }

    if (!fragments.length) {
        return source;
    }

    return `${source.slice(0, closeHeadIndex)}\n${fragments.join('\n')}\n${source.slice(closeHeadIndex)}`;
}
