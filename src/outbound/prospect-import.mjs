import { OUTBOUND_SOURCES, PROSPECT_STATUS, DISCOVERY_LIMITS } from '../config/outbound-constants.mjs';
import { _extractDomain } from './prospect-discovery.mjs';
import { scoreDiscoveryProspect, mergeScoringIntoRawData } from './prospect-scoring.mjs';

const IMPORT_MODEL_VERSION = 'manual-import-v1';

function parseCsvLine(line) {
    const out = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
            continue;
        }
        if (ch === ',' && !inQuotes) {
            out.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    out.push(current.trim());
    return out;
}

function parseCsvProspects(csvText) {
    const lines = String(csvText || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    if (lines.length === 0) {
        return [];
    }

    const headers = parseCsvLine(lines[0]).map((header) => header.toLowerCase());
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
        const cells = parseCsvLine(lines[i]);
        const row = {};
        for (let idx = 0; idx < headers.length; idx++) {
            const key = headers[idx];
            if (!key) {
                continue;
            }
            row[key] = cells[idx] || '';
        }
        rows.push(row);
    }
    return rows;
}

function normalizeEmployeeRange(value) {
    const normalized = String(value || '').trim();
    if (!normalized) {
        return null;
    }
    if (/^\d+\s*-\s*\d+$/.test(normalized)) {
        return normalized.replace(/\s+/g, '');
    }
    if (/^\d+\+$/.test(normalized)) {
        return normalized;
    }
    const numeric = Number.parseInt(normalized, 10);
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return null;
    }
    if (numeric <= 10) return '1-10';
    if (numeric <= 50) return '11-50';
    if (numeric <= 200) return '51-200';
    if (numeric <= 500) return '201-500';
    return '500+';
}

function normalizeRecord(input, index) {
    const sourceUrl = String(input.source_url || input.url || '').trim();
    const domainInput = String(input.domain || sourceUrl || '').trim();
    const domain = _extractDomain(domainInput);
    if (!domain) {
        return {
            ok: false,
            error: `Row ${index + 1}: invalid or missing domain`,
        };
    }

    const prospect = {
        source: OUTBOUND_SOURCES.MANUAL,
        source_id: String(input.source_id || `manual-${domain}-${index + 1}`).slice(0, 120),
        domain,
        company_name: String(input.company_name || input.company || domain).trim().slice(0, 160),
        description: String(input.description || '').trim().slice(0, DISCOVERY_LIMITS.MAX_DESCRIPTION),
        industry: String(input.industry || '').trim().slice(0, 80) || null,
        employee_range: normalizeEmployeeRange(input.employee_range || input.employees),
        tech_stack: String(input.tech_stack || input.tech || '').trim() || null,
        contact_email: String(input.contact_email || input.email || '').trim().toLowerCase() || null,
        contact_name: String(input.contact_name || '').trim() || null,
        contact_title: String(input.contact_title || '').trim() || null,
        linkedin_url: String(input.linkedin_url || '').trim() || null,
        source_url: sourceUrl || `https://${domain}`,
    };

    const scorecard = scoreDiscoveryProspect(prospect);
    prospect.score = scorecard.score;
    prospect.raw_data = mergeScoringIntoRawData(
        {
            import: {
                modelVersion: IMPORT_MODEL_VERSION,
                rowIndex: index,
            },
        },
        scorecard,
        DISCOVERY_LIMITS.MAX_RAW_DATA
    );

    return {
        ok: true,
        prospect,
    };
}

async function lookupExistingDomains(env, domains, _siteId) {
    const existing = new Set();
    if (!env?.DB || domains.length === 0) {
        return existing;
    }

    for (let i = 0; i < domains.length; i += 50) {
        const chunk = domains.slice(i, i + 50);
        const placeholders = chunk.map(() => '?').join(',');
        const sql = `SELECT domain FROM lead_sources WHERE domain IN (${placeholders})`;
        const binds = chunk;
        const rows = await env.DB.prepare(sql)
            .bind(...binds)
            .all();
        for (const row of rows?.results || []) {
            existing.add(row.domain);
        }
    }
    return existing;
}

async function storeProspect(env, prospect, _siteId) {
    const run = await env.DB.prepare(
        `INSERT OR IGNORE INTO lead_sources (
      source, source_id, domain, company_name, description,
      industry, employee_range, tech_stack, contact_email,
      contact_name, contact_title, linkedin_url, source_url,
      score, status, discovery_batch, raw_data, site_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    )
        .bind(
            prospect.source,
            prospect.source_id || null,
            prospect.domain,
            prospect.company_name || null,
            prospect.description || null,
            prospect.industry || null,
            prospect.employee_range || null,
            prospect.tech_stack || null,
            prospect.contact_email || null,
            prospect.contact_name || null,
            prospect.contact_title || null,
            prospect.linkedin_url || null,
            prospect.source_url || null,
            prospect.score || 0,
            PROSPECT_STATUS.NEW,
            `manual-${Date.now()}`,
            prospect.raw_data || null
        )
        .run();

    return (run?.meta?.changes ?? 0) > 0;
}

export async function importManualProspects(env, payload = {}) {
    const format = String(payload.format || '').toLowerCase();
    const strict = payload.strict !== false;
    const dryRun = payload.dryRun === true;
    const siteId = payload.siteId || null;

    let records = [];
    if (format === 'csv' || typeof payload.csv === 'string') {
        records = parseCsvProspects(payload.csv || '');
    } else if (Array.isArray(payload.prospects)) {
        records = payload.prospects;
    } else if (Array.isArray(payload.rows)) {
        records = payload.rows;
    }

    const result = {
        ok: true,
        format: format || (typeof payload.csv === 'string' ? 'csv' : 'json'),
        dryRun,
        strict,
        total: records.length,
        imported: 0,
        duplicates: 0,
        invalid: 0,
        skipped: 0,
        errors: [],
        prospects: [],
    };

    if (records.length === 0) {
        return result;
    }

    const normalized = [];
    for (let index = 0; index < records.length; index++) {
        const row = normalizeRecord(records[index], index);
        if (!row.ok) {
            result.invalid++;
            result.errors.push(row.error);
            if (strict) {
                result.ok = false;
                return result;
            }
            continue;
        }
        normalized.push(row.prospect);
    }

    const seenInBatch = new Set();
    const deduped = [];
    for (const prospect of normalized) {
        if (seenInBatch.has(prospect.domain)) {
            result.duplicates++;
            continue;
        }
        seenInBatch.add(prospect.domain);
        deduped.push(prospect);
    }

    const existingDomains = await lookupExistingDomains(
        env,
        deduped.map((prospect) => prospect.domain),
        siteId
    );

    for (const prospect of deduped) {
        if (existingDomains.has(prospect.domain)) {
            result.duplicates++;
            continue;
        }

        result.prospects.push({
            domain: prospect.domain,
            companyName: prospect.company_name,
            score: prospect.score,
        });

        if (dryRun) {
            result.skipped++;
            continue;
        }

        const inserted = await storeProspect(env, prospect, siteId);
        if (inserted) {
            result.imported++;
        } else {
            result.duplicates++;
        }
    }

    return result;
}

export function _parseCsvProspects(csvText) {
    return parseCsvProspects(csvText);
}
