/**
 * OG image for social sharing — served as SVG at /og-image.png
 * Matches the AXEO brand aesthetic from assets/brand/logo-icon.svg
 */

export const OG_IMAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0D0621"/>
      <stop offset="55%" stop-color="#0A1432"/>
      <stop offset="100%" stop-color="#050E1F"/>
    </linearGradient>
    <radialGradient id="centerGlow" cx="35%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#6C3AFF" stop-opacity="0.25"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="primaryGrad" x1="0%" y1="100%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#00F5A0"/>
      <stop offset="100%" stop-color="#00B4FF"/>
    </linearGradient>
    <linearGradient id="barGrad" x1="0%" y1="100%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="#7C3AED"/>
      <stop offset="100%" stop-color="#00F5A0"/>
    </linearGradient>
    <linearGradient id="badgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00F5A0"/>
      <stop offset="100%" stop-color="#00D4FF"/>
    </linearGradient>
    <filter id="glowGreen" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feColorMatrix in="blur" type="matrix"
        values="0 0 0 0 0  1 0 0 0 0.96  0 0 0 0 0.63  0 0 0 1 0" result="greenBlur"/>
      <feMerge><feMergeNode in="greenBlur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="glowGold" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="6" result="blur"/>
      <feColorMatrix in="blur" type="matrix"
        values="0 0 0 0 1  0 0 0 0 0.84  0 0 0 0 0  0 0 0 0.8 0" result="goldBlur"/>
      <feMerge><feMergeNode in="goldBlur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="glowWhite" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="4" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="glowCyan" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="6" result="blur"/>
      <feColorMatrix in="blur" type="matrix"
        values="0 0 0 0 0  0 0 0 0 0.71  0 0 0 0 1  0 0 0 0.9 0" result="cyanBlur"/>
      <feMerge><feMergeNode in="cyanBlur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>

  <rect width="1200" height="630" fill="url(#bgGrad)"/>
  <rect width="1200" height="630" fill="url(#centerGlow)"/>

  <g opacity="0.04" stroke="#FFFFFF" stroke-width="1">
    <line x1="0" y1="126" x2="1200" y2="126"/><line x1="0" y1="252" x2="1200" y2="252"/>
    <line x1="0" y1="378" x2="1200" y2="378"/><line x1="0" y1="504" x2="1200" y2="504"/>
    <line x1="200" y1="0" x2="200" y2="630"/><line x1="400" y1="0" x2="400" y2="630"/>
    <line x1="600" y1="0" x2="600" y2="630"/><line x1="800" y1="0" x2="800" y2="630"/>
    <line x1="1000" y1="0" x2="1000" y2="630"/>
  </g>

  <text x="80" y="200" font-family="Arial Black, Helvetica Neue, Arial, sans-serif" font-size="96" font-weight="900" fill="#FFFFFF" letter-spacing="-2" filter="url(#glowWhite)">AXEO</text>

  <rect x="80" y="218" width="370" height="50" rx="25" fill="url(#badgeGrad)" filter="url(#glowGreen)"/>
  <text x="265" y="250" font-family="Arial Black, Helvetica Neue, Arial, sans-serif" font-size="22" font-weight="900" fill="#050E1F" text-anchor="middle" letter-spacing="4">VISIBILITY ENGINE</text>

  <text x="80" y="310" font-family="Arial, Helvetica Neue, sans-serif" font-size="28" fill="#C8D6E5">See what Shopify Analytics can&#x27;t.</text>
  <text x="80" y="348" font-family="Arial, Helvetica Neue, sans-serif" font-size="28" font-weight="700" fill="#00F5A0">AI-powered SEO for your store.</text>

  <g font-family="Arial, Helvetica Neue, sans-serif" font-size="16" fill="#7A8FA6">
    <text x="100" y="410"><tspan fill="#00F5A0" font-weight="700">&#x2713;</tspan>  Google Rankings &amp; PageSpeed</text>
    <text x="100" y="440"><tspan fill="#00F5A0" font-weight="700">&#x2713;</tspan>  AI Content Rewrites &amp; Schema</text>
    <text x="100" y="470"><tspan fill="#00F5A0" font-weight="700">&#x2713;</tspan>  Improvement Tracking &amp; Alerts</text>
  </g>

  <rect x="80" y="510" width="280" height="50" rx="25" fill="url(#badgeGrad)" filter="url(#glowGreen)"/>
  <text x="220" y="542" font-family="Arial Black, Helvetica Neue, Arial, sans-serif" font-size="18" font-weight="900" fill="#050E1F" text-anchor="middle" letter-spacing="1">START 9-DAY FREE TRIAL</text>

  <circle cx="830" cy="250" r="120" fill="none" stroke="url(#primaryGrad)" stroke-width="32" filter="url(#glowGreen)"/>
  <circle cx="830" cy="250" r="104" fill="#0D0621" opacity="0.7"/>
  <line x1="920" y1="340" x2="1010" y2="430" stroke="url(#primaryGrad)" stroke-width="32" stroke-linecap="round" filter="url(#glowGreen)"/>
  <circle cx="1010" cy="430" r="18" fill="#00F5A0" filter="url(#glowGreen)"/>

  <rect x="757" y="290" width="32" height="55" rx="5" fill="url(#barGrad)" filter="url(#glowGreen)"/>
  <rect x="813" y="253" width="32" height="92" rx="5" fill="url(#barGrad)" filter="url(#glowGreen)"/>
  <rect x="869" y="215" width="32" height="130" rx="5" fill="url(#barGrad)" filter="url(#glowGreen)"/>

  <polyline points="773,283 829,246 885,208" fill="none" stroke="#FFD700" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" filter="url(#glowGold)"/>
  <circle cx="885" cy="208" r="8" fill="#FFD700" filter="url(#glowGold)"/>

  <rect x="740" y="460" width="160" height="90" rx="12" fill="#1A1035" stroke="#7C3AED" stroke-width="1.5" opacity="0.9"/>
  <text x="820" y="495" font-family="Arial, sans-serif" font-size="12" fill="#7A8FA6" text-anchor="middle">SEO SCORE</text>
  <text x="820" y="535" font-family="Arial Black, Arial, sans-serif" font-size="36" font-weight="900" fill="#00F5A0" text-anchor="middle" filter="url(#glowGreen)">A+</text>

  <rect x="930" y="460" width="160" height="90" rx="12" fill="#1A1035" stroke="#00B4FF" stroke-width="1.5" opacity="0.9"/>
  <text x="1010" y="495" font-family="Arial, sans-serif" font-size="12" fill="#7A8FA6" text-anchor="middle">PAGESPEED</text>
  <text x="1010" y="535" font-family="Arial Black, Arial, sans-serif" font-size="36" font-weight="900" fill="#00B4FF" text-anchor="middle" filter="url(#glowCyan)">96</text>

  <g transform="translate(1050, 170)" filter="url(#glowGold)"><polygon points="0,-16 4,-4 16,0 4,4 0,16 -4,4 -16,0 -4,-4" fill="#FFD700"/></g>
  <g transform="translate(680, 160)" filter="url(#glowCyan)"><polygon points="0,-10 3,-3 10,0 3,3 0,10 -3,3 -10,0 -3,-3" fill="#00B4FF"/></g>
  <g transform="translate(1120, 320)" filter="url(#glowGreen)"><polygon points="0,-7 2,-2 7,0 2,2 0,7 -2,2 -7,0 -2,-2" fill="#00F5A0"/></g>
  <circle cx="650" cy="480" r="4" fill="#7C3AED" opacity="0.7"/>
  <circle cx="1100" cy="140" r="3" fill="#00B4FF" opacity="0.5"/>
</svg>`;
