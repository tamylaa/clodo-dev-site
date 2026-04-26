import { describe, it, expect, vi, beforeEach } from 'vitest'

let lastStreamOptions = null

vi.mock('../../src/visualization/cockpit/cockpit-html-refactored.mjs', () => ({
    buildCockpitHTML: vi.fn(() => '<html></html>'),
    streamCockpitHTML: vi.fn((_earlyMeta, _computeFn, options = {}) => {
        lastStreamOptions = options
        return new Response('ok', {
            status: options.status || 200,
            headers: {
                'Content-Type': 'text/html; charset=utf-8',
                ...(options.headers || {})
            }
        })
    })
}))

import { streamRenderCockpit } from '../../src/visualization/cockpit/cockpit-renderer.mjs'

describe('streamRenderCockpit nonce CSP', () => {
    beforeEach(() => {
        lastStreamOptions = null
    })

    it('adds nonce-based CSP when enableNonceCsp is true', () => {
        const response = streamRenderCockpit({}, {}, {
            enableNonceCsp: true,
            headers: { 'Cache-Control': 'public, max-age=60' }
        })

        const csp = response.headers.get('Content-Security-Policy') || ''
        expect(csp).toContain("script-src 'self' 'nonce-")
        expect(csp).not.toContain("script-src 'self' 'unsafe-inline'")
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
        expect(typeof lastStreamOptions?.cspNonce).toBe('string')
        expect(lastStreamOptions?.cspNonce?.length).toBeGreaterThan(10)
    })

    it('does not inject CSP when enableNonceCsp is false', () => {
        const response = streamRenderCockpit({}, {}, {
            headers: { 'Cache-Control': 'private, max-age=30' }
        })

        expect(response.headers.get('Content-Security-Policy')).toBeNull()
        expect(lastStreamOptions?.cspNonce).toBeNull()
    })
})
