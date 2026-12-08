#!/usr/bin/env node
// Renders the share card site/og.png (1200x630) from a plain SVG with sharp. Brand card only, no art.
import sharp from 'sharp';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#000"/>
<rect x="80" y="80" width="120" height="120" fill="none" stroke="#fff" stroke-width="8"/>
<rect x="116" y="116" width="48" height="48" fill="#BFE3FF"/>
<text x="80" y="370" fill="#fff" font-family="IBM Plex Mono, DejaVu Sans Mono, monospace" font-size="96" font-weight="600">appcaster</text>
<text x="80" y="450" fill="#d0d0d0" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="40">What people make and mint in Ethereum IMD apps</text>
<rect x="0" y="560" width="1200" height="70" fill="#f0f0f0"/>
</svg>`;
await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(new URL('../site/og.png', import.meta.url).pathname);
console.log('og.png written');
