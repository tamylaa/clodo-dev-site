/** Sends the website fix-up request without leaving the page. Without JavaScript the form posts normally. */
(() => {
    const form = document.getElementById('fix-form');
    const status = document.getElementById('fix-status');
    if (!form || !status) return;

    // The audit links here with ?site=, so nobody has to type the address twice
    const site = new URLSearchParams(location.search).get('site');
    if (site) form.elements.namedItem('site').value = site.slice(0, 200);

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        status.textContent = 'Sending…';
        try {
            const response = await fetch(form.action, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify(Object.fromEntries(new FormData(form))),
            });
            const result = await response.json().catch(() => ({}));
            if (response.status === 400 && result.error) {
                // Something to correct, so the reader can try again
                status.textContent = result.error;
                return;
            }
            if (!response.ok) throw new Error(result.error || 'Something went wrong on our side.');
            form.reset();
            status.textContent = 'Thank you. We will reply by email within two working days.';
        } catch (error) {
            status.textContent = `${error.message} Please write to product@clodo.dev instead.`;
        } finally {
            button.disabled = false;
        }
    });
})();
