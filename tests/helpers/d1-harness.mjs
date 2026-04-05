import { DatabaseSync } from 'node:sqlite';
import { Miniflare } from 'miniflare';

const TEST_WORKER_SCRIPT = `
export default {
  async fetch() {
    return new Response('ok');
  },
};
`;

function normalizeSqlForNodeSqlite(sql) {
    if (typeof sql !== 'string' || !sql) {
        return sql;
    }

    // Node sqlite does not accept positional binding for named placeholders.
    // D1 tests bind by argument order, so normalize :named parameters to "?".
    return sql.replace(/:[a-zA-Z_][a-zA-Z0-9_]*/g, '?');
}

function toPlainObjectRow(row) {
    if (!row || typeof row !== 'object') {
        return row ?? null;
    }
    return { ...row };
}

class NodeSqliteBoundStatement {
    constructor(statement, values = []) {
        this.statement = statement;
        this.values = values;
    }

    async run() {
        this.statement.run(...this.values);
        return { success: true };
    }

    async first() {
        const row = this.statement.get(...this.values);
        return toPlainObjectRow(row);
    }

    async all() {
        const rows = this.statement.all(...this.values);
        return {
            results: Array.isArray(rows) ? rows.map((row) => toPlainObjectRow(row)) : [],
        };
    }
}

class NodeSqlitePreparedStatement {
    constructor(database, sql) {
        const normalizedSql = normalizeSqlForNodeSqlite(sql);
        this.statement = database.prepare(normalizedSql);
    }

    bind(...values) {
        return new NodeSqliteBoundStatement(this.statement, values);
    }

    async run() {
        return new NodeSqliteBoundStatement(this.statement, []).run();
    }

    async first() {
        return new NodeSqliteBoundStatement(this.statement, []).first();
    }

    async all() {
        return new NodeSqliteBoundStatement(this.statement, []).all();
    }
}

class NodeSqliteD1Database {
    constructor() {
        this.sqlite = new DatabaseSync(':memory:');
        this.sqlite.exec('PRAGMA foreign_keys = ON');
        this.batchQueue = Promise.resolve();
    }

    prepare(sql) {
        return new NodeSqlitePreparedStatement(this.sqlite, sql);
    }

    async batch(statements = []) {
        const runBatch = async () => {
            this.sqlite.exec('BEGIN');
            try {
                const results = [];
                for (const statement of statements) {
                    if (!statement || typeof statement.run !== 'function') {
                        throw new Error('Invalid statement in db.batch()');
                    }
                    results.push(await statement.run());
                }
                this.sqlite.exec('COMMIT');
                return results;
            } catch (error) {
                try {
                    this.sqlite.exec('ROLLBACK');
                } catch {
                    // No-op: rollback best effort when transaction is already aborted.
                }
                throw error;
            }
        };

        const queued = this.batchQueue.then(runBatch, runBatch);
        this.batchQueue = queued.catch(() => { });
        return queued;
    }

    close() {
        this.sqlite.close();
    }
}

function createNodeSqliteHarness() {
    const db = new NodeSqliteD1Database();
    return {
        db,
        mf: {
            async dispose() {
                db.close();
            },
        },
    };
}

function shouldForceNodeSqliteFallback() {
    return process.env.TEST_D1_USE_NODE_SQLITE === 'true' || process.env.TEST_D1_USE_NODE_SQLITE === '1';
}

export function isLikelyWorkerdBlockedError(error) {
    const details = [
        error?.message,
        error?.stack,
        error?.cause?.message,
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

    if (!details) {
        return false;
    }

    return (
        details.includes('spawn unknown') ||
        details.includes('application control policy') ||
        details.includes('workerd') && (details.includes('eacces') || details.includes('eperm') || details.includes('blocked'))
    );
}

export async function createD1HarnessWithFallback({ bindingName = 'DB', databaseIdSuffix = 'local' } = {}) {
    if (shouldForceNodeSqliteFallback()) {
        return createNodeSqliteHarness();
    }

    try {
        const mf = new Miniflare({
            modules: true,
            script: TEST_WORKER_SCRIPT,
            compatibilityDate: '2024-01-01',
            d1Databases: {
                [bindingName]: `${bindingName}-${databaseIdSuffix}`,
            },
        });

        const db = await mf.getD1Database(bindingName);
        return { mf, db };
    } catch (error) {
        if (!isLikelyWorkerdBlockedError(error)) {
            throw error;
        }
        return createNodeSqliteHarness();
    }
}
