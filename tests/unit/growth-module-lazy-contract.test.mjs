import { describe, it, expect } from 'vitest'

import { getGrowthCode } from '../../src/visualization/cockpit/modules/growth.mjs'

describe('growth module lazy contract', () => {
    it('exposes growth loading through loadGrowthPlan without re-wrapping switchView', () => {
        const code = getGrowthCode()

        expect(code).toContain('window.loadGrowthPlan = _loadGrowthPlan;')
        expect(code).not.toContain('window.switchView = function(view)')
    })
})
