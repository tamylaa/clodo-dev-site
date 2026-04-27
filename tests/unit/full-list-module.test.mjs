import { describe, it, expect } from 'vitest';

import { getFullListCode } from '../../src/visualization/cockpit/modules/full-list.mjs';

describe('full-list module deprecation gate', () => {
    it('keeps deprecated toggle runtime-compatible without warning noise', () => {
        const code = getFullListCode();

        expect(code).toContain('window.toggleFullList = function()');
        expect(code).not.toContain('[DEPRECATED] toggleFullList is deprecated. Use mission tabs instead.');
    });
});
