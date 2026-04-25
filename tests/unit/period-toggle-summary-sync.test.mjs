import { describe, it, expect } from 'vitest';
import vm from 'vm';
import { getPeriodToggleCode } from '../../src/visualization/cockpit/modules/period-toggle.mjs';

function makeMockElement(tag) {
    return {
        tag,
        attrs: {},
        textContent: '',
        innerHTML: '',
        disabled: false,
        className: '',
        classList: {
            _classes: new Set(),
            add(c) { this._classes.add(c); },
            remove(c) { this._classes.delete(c); },
            toggle(c, force) {
                if (force === undefined) {
                    if (this._classes.has(c)) {
                        this._classes.delete(c);
                    } else {
                        this._classes.add(c);
                    }
                } else if (force) {
                    this._classes.add(c);
                } else {
                    this._classes.delete(c);
                }
            },
        },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] ?? null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
    };
}

function buildDailySeries() {
    const days = [];
    const start = new Date('2026-01-01T00:00:00Z');
    for (let index = 0; index < 56; index += 1) {
        const date = new Date(start.getTime() + index * 86400000);
        const inCurrentWindow = index >= 28;
        days.push({
            date: date.toISOString().slice(0, 10),
            impressions: inCurrentWindow ? 125 : 100,
            clicks: 2,
            position: 8,
        });
    }
    return days;
}

function makeContext() {
    const elements = {
        '.lede-headline': makeMockElement('div'),
        '.lede-diagnosis': makeMockElement('div'),
        '.lede-period': makeMockElement('div'),
        '.lede-numbers': makeMockElement('div'),
        '.pulse-lede': makeMockElement('section'),
        '.narrative-stack': makeMockElement('section'),
        '.ns-headline': makeMockElement('div'),
        '.ns-subline': makeMockElement('div'),
        '.ns-severity': makeMockElement('span'),
        '.lede-badge': makeMockElement('div'),
    };
    const periodBtn7 = makeMockElement('button');
    periodBtn7.getAttribute = (key) => (key === 'data-period' ? '7d' : null);
    const periodBtn28 = makeMockElement('button');
    periodBtn28.getAttribute = (key) => (key === 'data-period' ? '28d' : null);

    const document = {
        querySelector(selector) {
            return elements[selector] || null;
        },
        querySelectorAll(selector) {
            if (selector === '.period-btn') {
                return [periodBtn7, periodBtn28];
            }
            return [];
        },
        getElementById() {
            return null;
        },
    };

    const localStorage = {
        store: new Map(),
        getItem(key) {
            return this.store.has(key) ? this.store.get(key) : null;
        },
        setItem(key, value) {
            this.store.set(key, String(value));
        },
    };

    const context = vm.createContext({
        document,
        localStorage,
        window: {
            document,
            localStorage,
            addEventListener() { },
            showToast() { },
        },
        D: {
            diagnosis: {
                templateId: 'no-significant-change',
                severity: 'on_track',
                headlineText: 'No significant changes this period',
                diagnosisText: 'Steady baseline.',
            },
            kpiTrend: {
                hasData: true,
                days: buildDailySeries(),
            },
            indexingResults: null,
            scatter: { points: [] },
            page1ZeroClickCount: 0,
        },
        console,
        Math,
        Date,
        Array,
        Object,
        String,
        Number,
        parseFloat,
        parseInt,
        isNaN,
        setTimeout,
        clearTimeout,
    });

    return { context, elements };
}

describe('period toggle narrative summary sync', () => {
    it('refreshes the visible narrative summary for the 28d snippet-gap diagnosis', () => {
        const { context, elements } = makeContext();

        vm.runInContext(getPeriodToggleCode(), context);
        vm.runInContext("window.switchPeriod('28d')", context);

        expect(elements['.narrative-stack'].attrs['data-severity']).toBe('watch_this');
        expect(elements['.ns-headline'].textContent).toContain('Impressions grew 25% but clicks didn\'t follow');
        expect(elements['.ns-subline'].textContent).toContain('search appearances');
        expect(elements['.ns-subline'].textContent).toContain('snippet gap');
        expect(elements['.ns-subline'].textContent).toContain('20 minutes');
        expect(elements['.ns-severity'].textContent).toBe('Watch this');
        expect(elements['.ns-severity'].attrs['aria-label']).toBe('Watch this');
    });
});