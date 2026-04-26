import { describe, it, expect } from 'vitest'
import { getDelegatedEventsCode } from '../../src/visualization/cockpit/modules/delegated-events.mjs'

describe('getDelegatedEventsCode', () => {
    it('includes advanced function call action modes', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("case 'callFnWithEvent'")
        expect(code).toContain("case 'callFnWithElAndEvent'")
        expect(code).toContain("case 'callFnWithArgsAndEl'")
        expect(code).toContain("case 'callFnWithArgsAndEvent'")
    })

    it('supports delegated keydown actions', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain("document.addEventListener('keydown'")
        expect(code).toContain("[data-keydown-action]")
        expect(code).toContain("getAttribute('data-keydown-action')")
    })

    it('limits action argument collection to six data attributes', () => {
        const code = getDelegatedEventsCode()
        expect(code).toContain('for (var i = 1; i <= 6; i++)')
    })
})
