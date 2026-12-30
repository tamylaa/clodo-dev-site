import { readdirSync, statSync, mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'fs';
import { join, relative, dirname } from 'path';
import { createHash } from 'crypto';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let sharp = null;
try { sharp = require('sharp'); } catch (e) { /* sharp not installed */ }

function walk(dir, cb) {
    for (const entry of readdirSync(dir)) {
        const p = join(dir, entry);
        const stat = statSync(p);
        if (stat.isDirectory()) walk(p, cb); else cb(p);
    }
}

// Encoding every AVIF/WebP variant dominates build time, and the inputs rarely
// change. Variants are cached by source bytes + sharp and libvips version +
// encoder settings, so changing any of them encodes again. Safe to delete.
const CACHE_DIR = join('node_modules', '.cache', 'clodo-image-variants');

async function encodeVariant(source, sourceHash, format, options, width) {
    const key = createHash('sha256')
        .update([sourceHash, sharp.versions.sharp, sharp.versions.vips, format, JSON.stringify(options), width].join('|'))
        .digest('hex');
    const cached = join(CACHE_DIR, `${key}.${format}`);
    if (existsSync(cached)) return readFileSync(cached);

    const buf = await sharp(source).resize({ width })[format](options).toBuffer();
    // Write then rename, so an interrupted build cannot leave a truncated entry.
    const partial = `${cached}.${process.pid}.tmp`;
    writeFileSync(partial, buf);
    renameSync(partial, cached);
    return buf;
}

/**
 * Copies public/images to dist/images and generates AVIF/WebP variants.
 *
 * This must not write data/images/seo/images.json. That file is hand-curated
 * (alt text, captions, dimensions, roles) and read by later build steps; this
 * step used to overwrite it with bare file paths on every build, which blanked
 * hero alt text and left media slots empty.
 */
export async function optimizeImages() {
    console.log('[Images] Optimizing images and generating responsive variants...');
    const src = join('public', 'images');
    const dest = join('dist', 'images');
    let imageCount = 0;

    if (!existsSync(src)) { console.log('   ℹ️  No public/images directory found. Skipping image optimization.'); return; }

    mkdirSync(dest, { recursive: true });
    if (sharp) mkdirSync(CACHE_DIR, { recursive: true });

    const tasks = [];
    walk(src, (filePath) => {
        const rel = relative(src, filePath).replace(/\\/g, '/');
        const outBase = join(dest, rel);
        const outDir = dirname(outBase);
        mkdirSync(outDir, { recursive: true });

        imageCount++;

        // Copy original
        try { writeFileSync(join(dest, rel), readFileSync(filePath)); } catch (e) { console.warn('   ⚠️  Failed to copy image', filePath, e.message); }

        if (!sharp) return;
        const source = readFileSync(filePath);
        const sourceHash = createHash('sha256').update(source).digest('hex');

        // Generate two widths (1x and 2x) as avif + webp
        const widths = [800, 1600];
        widths.forEach(w => {
            tasks.push((async () => {
                try {
                    // AVIF first
                    try {
                        const avifBuf = await encodeVariant(source, sourceHash, 'avif', { quality: 50 }, w);
                        const avifName = rel.replace(/(\.[^.]+)$/, `-${w}w.avif`);
                        const avifOut = join(dest, avifName);
                        mkdirSync(dirname(avifOut), { recursive: true });
                        writeFileSync(avifOut, avifBuf);
                    } catch (e) {
                        // AVIF may fail on older sharp builds; continue to webp
                        console.warn('   ⚠️  sharp AVIF conversion failed for', filePath, e.message);
                    }

                    // WebP fallback
                    const buf = await encodeVariant(source, sourceHash, 'webp', { quality: 80 }, w);
                    const name = rel.replace(/(\.[^.]+)$/, `-${w}w.webp`);
                    const out = join(dest, name);
                    mkdirSync(dirname(out), { recursive: true });
                    writeFileSync(out, buf);
                } catch (e) {
                    console.warn('   ⚠️  sharp conversion failed for', filePath, e.message);
                }
            })());
        });
    });

    // Wait for all image tasks to finish
    try { await Promise.all(tasks); } catch (e) { /* ignore individual failures already logged */ }

    console.log(`   ✅ Processed ${imageCount} image file(s)`);
}
