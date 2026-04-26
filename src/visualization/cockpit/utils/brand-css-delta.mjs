/**
 * Build a compact tenant brand CSS payload by keeping only CSS custom-property deltas.
 *
 * This is intentionally conservative: if no custom properties are found,
 * callers can fall back to the original stylesheet.
 */
export function extractBrandTokenDeltaCSS(rawCss) {
    if (typeof rawCss !== 'string' || rawCss.trim().length === 0) {
        return '';
    }

    const customPropertyPattern = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+);/g;
    const tokenMap = new Map();
    let match = customPropertyPattern.exec(rawCss);

    while (match) {
        const name = match[1].trim();
        const value = match[2].trim();
        if (name && value) {
            tokenMap.set(name, value);
        }
        match = customPropertyPattern.exec(rawCss);
    }

    if (tokenMap.size === 0) {
        return '';
    }

    const declarations = Array.from(tokenMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, value]) => `${name}:${value};`)
        .join('');

    return `:root{${declarations}}`;
}
