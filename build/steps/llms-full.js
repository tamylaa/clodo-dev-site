/**
 * Write dist/llms-full.txt: the text of every indexable page as Markdown.
 *
 * AI assistants read this in one request instead of rendering 48 pages. It is
 * made from the finished HTML, so it always says what the site says.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { distFileFor, htmlToText, loadSeoData, pageUrl } from './page-seo.js';

const inline = html => htmlToText(html
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<a\b[^>]*\bhref="(\/[^"]*|https?:[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) =>
        (htmlToText(text).trim() ? `[${text}](${href.startsWith('/') ? pageUrl(href) : href})` : ' ')))
    .replace(/\s+/g, ' ').trim();

const decode = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');

/** Convert the main content of a page to Markdown */
export function htmlToMarkdown(html) {
    const main = /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(html)?.[1] ?? '';
    const blocks = [];
    let text = main
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style|svg|nav|form|noscript|button|template|aside)\b[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, code) => {
            blocks.push('```\n' + decode(code).trim() + '\n```');
            return `\n\n@@BLOCK${blocks.length - 1}@@\n\n`;
        })
        .replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, table) => {
            const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
                .map(r => [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => inline(c[1]).replace(/\|/g, '\\|')));
            if (!rows.length) return ' ';
            const line = cells => `| ${cells.join(' | ')} |`;
            blocks.push([line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n'));
            return `\n\n@@BLOCK${blocks.length - 1}@@\n\n`;
        })
        // One level is added, because the page title is the ## heading of its section
        .replace(/<h([1-5])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, t) => `\n\n${level === '1' ? '' : `${'#'.repeat(Number(level) + 1)} ${inline(t)}`}\n\n`)
        .replace(/<summary\b[^>]*>([\s\S]*?)<\/summary>/gi, (_, t) => `\n\n**${inline(t)}**\n\n`)
        .replace(/<li\b[^>]*>([\s\S]*?)(?=<li\b|<\/li>|<\/ul>|<\/ol>)/gi, (_, t) => `\n- ${inline(t)}\n`)
        .replace(/<(p|figcaption|blockquote|dt|dd)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, tag, t) => `\n\n${inline(t)}\n\n`);
    text = text.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n(?:- *\n)+/g, '\n')
        .replace(/(\n- [^\n]+)\n+(?=- )/g, '$1\n').replace(/\n{3,}/g, '\n\n').trim();
    return text.replace(/@@BLOCK(\d+)@@/g, (_, i) => blocks[Number(i)]);
}

export function writeLlmsFull() {
    const { pages } = loadSeoData();
    const parts = Object.entries(pages)
        .filter(([path]) => !['/components', '/subscribe'].includes(path))
        .map(([path, meta]) => `## ${meta.title}\n\nURL: ${pageUrl(path)}\nUpdated: ${meta.updated}\n\n${htmlToMarkdown(readFileSync(join('dist', distFileFor(path)), 'utf8'))}`);
    const out = `# Clodo: full text of www.clodo.dev\n\n> The short version, with a list of pages, is at https://www.clodo.dev/llms.txt\n\n${parts.join('\n\n---\n\n')}\n`;
    writeFileSync(join('dist', 'llms-full.txt'), out, 'utf8');
    console.log(`[SEO] llms-full.txt written: ${parts.length} pages, ${Math.round(out.length / 1024)} KB`);
}
