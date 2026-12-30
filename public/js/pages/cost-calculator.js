/** Monthly compute cost of Cloudflare Workers and AWS Lambda, for /pricing */
(function () {
    'use strict';

    const form = document.getElementById('cost-calculator');
    if (!form) return;

    // List prices, December 2026. The same formulas are explained on /clodo-vs-lambda#cost
    function workersCost(requests, cpuMs) {
        return 5 + Math.max(0, requests - 10e6) * 0.30 / 1e6 + Math.max(0, requests * cpuMs - 30e6) * 0.02 / 1e6;
    }

    function lambdaCost(requests, ms, gb) {
        return Math.max(0, requests - 1e6) * 0.20 / 1e6 + Math.max(0, requests * ms / 1000 * gb - 400000) * 0.0000166667;
    }

    const read = function (id) { return Math.max(0, parseFloat(document.getElementById(id).value) || 0); };
    const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

    function update() {
        const requests = read('calc-requests') * 1e6;
        document.getElementById('calc-workers').textContent = usd.format(workersCost(requests, read('calc-cpu')));
        document.getElementById('calc-lambda').textContent = usd.format(lambdaCost(requests, read('calc-duration'), read('calc-memory')));
    }

    form.addEventListener('input', update);
    form.addEventListener('submit', function (event) { event.preventDefault(); });
    update();
})();
