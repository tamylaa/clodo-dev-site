import { describe, it, expect, vi } from 'vitest';
import vm from 'vm';

import { getExportCode } from '../../src/visualization/cockpit/modules/export.mjs';
import { getThemeCode } from '../../src/visualization/cockpit/modules/theme.mjs';

function createClassList() {
    return {
        _classes: new Set(),
        add(name) {
            this._classes.add(name);
        },
        remove(name) {
            this._classes.delete(name);
        },
        contains(name) {
            return this._classes.has(name);
        },
    };
}

function createElement(id, ownerDocument, tagName = 'DIV') {
    return {
        id,
        tagName,
        attrs: {},
        style: {},
        children: [],
        classList: createClassList(),
        ownerDocument,
        offsetParent: {},
        setAttribute(name, value = '') {
            this.attrs[name] = String(value);
        },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
        },
        hasAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name);
        },
        removeAttribute(name) {
            delete this.attrs[name];
        },
        appendChild(child) {
            this.children.push(child);
            child.parentNode = this;
        },
        focus() {
            this.ownerDocument.activeElement = this;
        },
        contains(target) {
            return target === this || this.children.includes(target);
        },
        querySelectorAll(selector) {
            if (selector.includes('button')) {
                return this.children.filter((child) => child.tagName === 'BUTTON');
            }
            return [...this.children];
        },
        closest(selector) {
            if (selector === '.topbar-overflow' && this.id === 'overflow-menu') {
                return this;
            }
            return null;
        },
    };
}

function createExportContext() {
    const listeners = new Map();
    const document = {
        activeElement: null,
        body: null,
        getElementById(id) {
            return elementsById.get(id) || null;
        },
        addEventListener(type, handler) {
            listeners.set(type, handler);
        },
        removeEventListener(type, handler) {
            if (listeners.get(type) === handler) {
                listeners.delete(type);
            }
        },
        querySelector() {
            return null;
        },
        querySelectorAll() {
            return [];
        },
    };

    const body = createElement('body', document, 'BODY');
    body.classList = createClassList();
    body.children = [];
    document.body = body;

    const elementsById = new Map();
    const register = (element) => {
        if (element.id) {
            elementsById.set(element.id, element);
        }
        body.appendChild(element);
        return element;
    };

    const trigger = createElement('export-trigger', document, 'BUTTON');
    const topbar = register(createElement('topbar', document));
    const overflowMenu = register(createElement('overflow-menu', document));
    overflowMenu.style.display = 'block';
    const footer = register(createElement('footer', document));
    const exportMenu = register(createElement('export-menu', document));
    exportMenu.style.display = 'none';
    exportMenu.setAttribute('aria-hidden', 'true');
    const exportButton = createElement('export-action', document, 'BUTTON');
    const cancelButton = createElement('export-cancel', document, 'BUTTON');
    exportMenu.appendChild(exportButton);
    exportMenu.appendChild(cancelButton);
    document.activeElement = trigger;

    const context = vm.createContext({
        document,
        window: {
            document,
            print: vi.fn(),
            location: { href: 'https://visibility.clodo.dev/my?refresh=1' },
            navigator: { clipboard: { writeText: vi.fn(async () => { }) } },
        },
        D: {
            consolidatedData: { rows: [] },
            opportunities: [],
            tenantInfo: { domain: 'example.com' },
            authContext: { isAuthenticated: false },
        },
        console,
        setTimeout(fn) {
            fn();
            return 1;
        },
        clearTimeout() { },
        Blob,
        URL,
    });

    return { context, document, topbar, footer, exportMenu, overflowMenu, trigger, listeners };
}

function createThemeContext(currentSiteUrl = 'sc-domain:current.example.com') {
    const assigned = vi.fn();
    const tracked = vi.fn();
    const context = vm.createContext({
        document: {
            readyState: 'complete',
            documentElement: {
                attrs: {},
                getAttribute(name) {
                    return this.attrs[name] || null;
                },
                setAttribute(name, value) {
                    this.attrs[name] = String(value);
                },
                removeAttribute(name) {
                    delete this.attrs[name];
                },
            },
            addEventListener() { },
            querySelector() {
                return null;
            },
        },
        window: {
            requestAnimationFrame(callback) {
                callback();
            },
            addEventListener() { },
            removeEventListener() { },
            location: {
                href: 'https://visibility.clodo.dev/my?refresh=1&days=90',
                assign: assigned,
            },
            localStorage: {
                getItem() {
                    return null;
                },
                setItem() { },
            },
            navigator: {},
            trackCockpitNav: tracked,
        },
        localStorage: {
            getItem() {
                return null;
            },
            setItem() { },
        },
        D: {
            meta: {
                activePropertySiteUrl: currentSiteUrl,
            },
        },
        fetch: vi.fn(),
        Blob,
        URL,
        console,
    });

    return { context, assigned, tracked };
}

describe('cockpit export dialog behavior', () => {
    it('locks scroll, isolates background, and restores focus on close', () => {
        const { context, document, topbar, footer, exportMenu, overflowMenu, trigger } = createExportContext();

        expect(() => vm.runInContext(getExportCode(), context)).not.toThrow();
        vm.runInContext('window.openExportMenu()', context);

        expect(document.body.style.overflow).toBe('hidden');
        expect(document.body.classList.contains('export-menu-open')).toBe(true);
        expect(topbar.hasAttribute('inert')).toBe(true);
        expect(footer.hasAttribute('inert')).toBe(true);
        expect(exportMenu.hasAttribute('inert')).toBe(false);
        expect(exportMenu.style.display).toBe('flex');
        expect(exportMenu.getAttribute('aria-hidden')).toBe('false');
        expect(overflowMenu.style.display).toBe('none');
        expect(document.activeElement).toBe(exportMenu.children[0]);

        vm.runInContext('window.closeExportMenu()', context);

        expect(document.body.style.overflow).toBe('');
        expect(document.body.classList.contains('export-menu-open')).toBe(false);
        expect(topbar.hasAttribute('inert')).toBe(false);
        expect(footer.hasAttribute('inert')).toBe(false);
        expect(exportMenu.style.display).toBe('none');
        expect(exportMenu.getAttribute('aria-hidden')).toBe('true');
        expect(document.activeElement).toBe(trigger);
    });

    it('preserves pre-existing inert elements when closing', () => {
        const { context, topbar } = createExportContext();
        topbar.setAttribute('inert', '');

        vm.runInContext(getExportCode(), context);
        vm.runInContext('window.openExportMenu()', context);
        vm.runInContext('window.closeExportMenu()', context);

        expect(topbar.hasAttribute('inert')).toBe(true);
    });
});

describe('cockpit property switch behavior', () => {
    it('navigates to a new site selection and strips refresh param', () => {
        const { context, assigned, tracked } = createThemeContext();

        expect(() => vm.runInContext(getThemeCode(), context)).not.toThrow();
        context.window.trackCockpitNav = tracked;
        vm.runInContext("window.switchProperty('sc-domain:next.example.com')", context);

        expect(tracked).toHaveBeenCalledWith('property-selector', 'sc-domain:next.example.com', 'header');
        expect(assigned).toHaveBeenCalledTimes(1);
        const nextUrl = assigned.mock.calls[0][0];
        expect(nextUrl).toContain('site=sc-domain%3Anext.example.com');
        expect(nextUrl).toContain('days=90');
        expect(nextUrl).not.toContain('refresh=1');
    });

    it('does nothing when the selected property is unchanged', () => {
        const { context, assigned, tracked } = createThemeContext('sc-domain:same.example.com');

        vm.runInContext(getThemeCode(), context);
        vm.runInContext("window.switchProperty('sc-domain:same.example.com')", context);

        expect(tracked).not.toHaveBeenCalled();
        expect(assigned).not.toHaveBeenCalled();
    });
});
