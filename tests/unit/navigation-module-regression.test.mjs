import { describe, it, expect } from 'vitest';

import { getNavigationCode } from '../../src/visualization/cockpit/modules/navigation.mjs';

describe('navigation module regression guards', () => {
    it('only intercepts nav clicks when data-view is present', () => {
        const code = getNavigationCode();
        expect(code).toContain('const view = this.getAttribute(\'data-view\');');
        expect(code).toContain('if (!view) { return; }');
        expect(code).toContain('e.preventDefault();');
    });
});
