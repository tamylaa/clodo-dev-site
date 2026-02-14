/**
 * Cockpit Syntax Check
 * Validates that the assembled getCockpitJS() output is syntactically valid
 * Catches missing braces, unclosed strings, and other parse errors before deployment
 */

import { describe, it, expect } from 'vitest';
import { getCockpitJS } from '../../src/visualization/cockpit/cockpit-scripts.mjs';
import * as acorn from 'acorn';

describe('Cockpit Assembly Syntax Check', () => {
  it('should parse the assembled getCockpitJS() output without errors', () => {
    const jsCode = getCockpitJS();
    
    expect(() => {
      acorn.parse(jsCode, { ecmaVersion: 'latest', sourceType: 'script' });
    }).not.toThrow();
  });

  it('should produce non-empty JavaScript output', () => {
    const jsCode = getCockpitJS();
    expect(jsCode).toBeTruthy();
    expect(jsCode.length).toBeGreaterThan(1000);
  });

  it('should contain the IIFE wrapper', () => {
    const jsCode = getCockpitJS();
    expect(jsCode).toContain('(function() {');
    expect(jsCode).toContain('})();');
  });
});
