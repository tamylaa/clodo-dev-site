import { describe, it, expect } from 'vitest'
import { getDelegatedEventsCode } from '../../src/visualization/cockpit/modules/delegated-events.mjs'

/**
 * Delegated Events — Action Schema Hardening Tests (P1-5 follow-up)
 *
 * Covers:
 *   1. All named action cases are present in the switch router
 *   2. Generic function-call variants (callFn, callFnWithEl, callFnWithEvent, etc.)
 *   3. Domain-specific named actions (grToggleSignals, agentApprove, agentTogglePolicy,
 *      closeAgentDetailOverlay, switchProperty)
 *   4. Default fallback invokes window[action]
 *   5. All four event listener types are wired (click, change, input, keydown)
 *   6. Event modifier attributes (data-stop-prop, data-prevent-default)
 *   7. Argument collection schema (data-arg1..data-arg6)
 *   8. No bare eval / Function() usage in emitted code (security gate)
 *   9. Action names use camelCase or kebab-safe naming (no spaces, no special chars)
 *  10. runDataAction is exposed on window (global entry point)
 */

const NAMED_ACTIONS = [
    'callFn',
    'callFnWithEl',
    'callFnWithEvent',
    'callFnWithElAndEvent',
    'callFnWithArgsAndEl',
    'callFnWithArgsAndEvent',
    'grToggleSignals',
    'agentApprove',
    'agentTogglePolicy',
    'closeAgentDetailOverlay',
    'switchProperty',
]

// ── 1. All named actions present ─────────────────────────────────

describe('action schema — named case completeness', () => {
    it('all registered named actions have a case branch in the switch', () => {
        const code = getDelegatedEventsCode()
        for (const action of NAMED_ACTIONS) {
            expect(code, `missing case for action: ${action}`).toContain(`case '${action}'`)
        }
    })

    it('each named action case has a return statement (no fall-through)', () => {
        const code = getDelegatedEventsCode()
        for (const action of NAMED_ACTIONS) {
            // Find the case block and verify it ends with return before the next case
            const idx = code.indexOf(`case '${action}'`)
            expect(idx, `case '${action}' not found`).toBeGreaterThan(-1)
            const segment = code.slice(idx, idx + 500)
            expect(segment, `case '${action}' missing return`).toMatch(/return\s*;/)
        }
    })
})

// ── 2. Generic call variants ─────────────────────────────────────

describe('action schema — generic function-call variants', () => {
    it('callFn uses _invokeWindowFunction without element', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'callFn'")
        const segment = code.slice(idx, idx + 200)
        expect(segment).toContain('_invokeWindowFunction')
        expect(segment).toContain('false')
    })

    it('callFnWithEl uses _invokeWindowFunction with element', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'callFnWithEl'")
        const segment = code.slice(idx, idx + 200)
        expect(segment).toContain('_invokeWindowFunction')
        expect(segment).toContain('true')
    })

    it('callFnWithEvent passes event as first argument', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'callFnWithEvent'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain('[event]')
        expect(segment).toContain('.apply(window')
    })

    it('callFnWithElAndEvent passes both element and event', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'callFnWithElAndEvent'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain('[el, event]')
    })

    it('callFnWithArgsAndEl appends element after args', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'callFnWithArgsAndEl'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain('.concat([el])')
    })

    it('callFnWithArgsAndEvent appends event after args', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'callFnWithArgsAndEvent'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain('.concat([event])')
    })
})

// ── 3. Domain-specific named actions ─────────────────────────────

describe('action schema — domain-specific named actions', () => {
    it('grToggleSignals reads data-table-id from element', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'grToggleSignals'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain("getAttribute('data-table-id')")
        expect(segment).toContain('window.grToggleSignals')
    })

    it('agentApprove reads data-agent-id and calls window.agentApprove', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'agentApprove'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain("getAttribute('data-agent-id')")
        expect(segment).toContain('window.agentApprove')
    })

    it('agentTogglePolicy guards against unchecked element access', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'agentTogglePolicy'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain('Object.prototype.hasOwnProperty.call')
        expect(segment).toContain('window.agentTogglePolicy')
    })

    it('closeAgentDetailOverlay queries agent-detail-overlay by id', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'closeAgentDetailOverlay'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain("getElementById('agent-detail-overlay')")
        expect(segment).toContain("style.display = 'none'")
    })

    it('switchProperty reads value from element and calls window.switchProperty', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf("case 'switchProperty'")
        const segment = code.slice(idx, idx + 300)
        expect(segment).toContain('window.switchProperty')
        expect(segment).toContain('Object.prototype.hasOwnProperty.call')
    })
})

// ── 4. Default fallback ──────────────────────────────────────────

describe('action schema — default fallback', () => {
    it('default case invokes window[action] as a function', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain('var fn = window[action]')
        expect(code).toContain('typeof fn === \'function\'')
        expect(code).toContain('fn()')
    })
})

// ── 5. All four event listener types ─────────────────────────────

describe('event listener wiring', () => {
    it('wires click listener on document', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("document.addEventListener('click'")
        expect(code).toContain('[data-action]')
    })

    it('wires change listener on document', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("document.addEventListener('change'")
        expect(code).toContain('[data-change-action]')
    })

    it('wires input listener on document', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("document.addEventListener('input'")
        expect(code).toContain('[data-input-action]')
    })

    it('wires keydown listener on document', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("document.addEventListener('keydown'")
        expect(code).toContain('[data-keydown-action]')
    })

    it('uses closest() to find the delegated element (bubbling support)', () => {
        const code = getDelegatedEventsCode()
        const closestCount = (code.match(/\.closest\(/g) || []).length
        // Should appear at least once per listener type (4 listeners)
        expect(closestCount).toBeGreaterThanOrEqual(4)
    })
})

// ── 6. Event modifier attributes ─────────────────────────────────

describe('event modifier attributes', () => {
    it('respects data-stop-prop="true" to stop propagation', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("getAttribute('data-stop-prop')")
        expect(code).toContain("event.stopPropagation()")
    })

    it('respects data-prevent-default="true" to prevent default', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("getAttribute('data-prevent-default')")
        expect(code).toContain("event.preventDefault()")
    })
})

// ── 7. Argument collection schema ────────────────────────────────

describe('argument collection schema', () => {
    it('collects data-arg1 through data-arg6 (exactly 6 slots)', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain('for (var i = 1; i <= 6; i++)')
        expect(code).toContain("'data-arg' + i")
    })

    it('_collectActionArgs uses hasAttribute guard before getAttribute', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf('_collectActionArgs')
        const body = code.slice(idx, idx + 300)
        expect(body).toContain('el.hasAttribute')
        expect(body).toContain('el.getAttribute')
    })
})

// ── 8. Security gate — no eval or Function() ────────────────────

describe('security — no unsafe dynamic code execution', () => {
    it('does not use eval() in emitted code', () => {
        const code = getDelegatedEventsCode()
        // Only match standalone eval call (not 'preventDefault' or 'removeEventListener' etc.)
        expect(code).not.toMatch(/\beval\s*\(/)
    })

    it('does not use new Function() in emitted code', () => {
        const code = getDelegatedEventsCode()
        expect(code).not.toMatch(/new\s+Function\s*\(/)
    })
})

// ── 9. Action name safety ────────────────────────────────────────

describe('action name safety', () => {
    it('all named action strings are camelCase or hyphen-safe (no spaces or special chars)', () => {
        for (const action of NAMED_ACTIONS) {
            expect(action).toMatch(/^[a-zA-Z][a-zA-Z0-9\-]*$/)
        }
    })
})

// ── 10. runDataAction global entry point ─────────────────────────

describe('runDataAction global registration', () => {
    it('assigns runDataAction to window', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain('window.runDataAction = function')
    })

    it('guards against empty/null action in runDataAction', () => {
        const code = getDelegatedEventsCode()
        const idx = code.indexOf('window.runDataAction = function')
        const body = code.slice(idx, idx + 200)
        expect(body).toContain('if (!action)')
        expect(body).toContain('return')
    })
})
