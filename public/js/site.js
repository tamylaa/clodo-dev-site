/**
 * Small page behaviours that every page needs: copy buttons on code blocks and
 * the theme toggle. Kept apart from main.js, which some pages do not load.
 */
(function () {
    'use strict';

    // ── Copy buttons ────────────────────────────────────────────────
    /** A block that shows a prompt copies only its commands, without the output */
    function textToCopy(code) {
        const lines = code.textContent.split('\n');
        if (!lines.some(function (line) { return line.startsWith('$ '); })) return code.textContent.trimEnd();
        const commands = [];
        lines.forEach(function (line, i) {
            const continued = i > 0 && lines[i - 1].endsWith('\\');
            if (line.startsWith('$ ')) commands.push(line.slice(2));
            else if (continued) commands.push(line);
        });
        return commands.join('\n');
    }

    document.querySelectorAll('.ck-code').forEach(function (figure) {
        const code = figure.querySelector('code');
        if (!code || !navigator.clipboard || figure.querySelector('.ck-copy')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ck-copy';
        button.textContent = 'Copy';
        button.addEventListener('click', function () {
            navigator.clipboard.writeText(textToCopy(code)).then(
                function () { button.textContent = 'Copied'; },
                function () { button.textContent = 'Press Ctrl+C'; }
            );
            setTimeout(function () { button.textContent = 'Copy'; }, 2000);
        });
        figure.appendChild(button);
    });

    // ── Theme toggle ────────────────────────────────────────────────
    const toggle = document.getElementById('theme-toggle');
    if (toggle && !window.initTheme && !toggle.dataset.bound) {
        toggle.dataset.bound = 'true';
        const root = document.documentElement;
        const reflect = function () { toggle.setAttribute('aria-pressed', String(root.getAttribute('data-theme') === 'dark')); };
        reflect();
        toggle.addEventListener('click', function () {
            const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-theme', next);
            root.style.colorScheme = next;
            try { localStorage.setItem('clodo-theme', next); } catch (e) { /* private mode: keep it for this page only */ }
            reflect();
        });
    }
})();
