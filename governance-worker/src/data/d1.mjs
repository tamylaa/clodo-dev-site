import { HttpError } from "../utils/errors.mjs";

export async function one(db, sql, bindings = []) {
    try {
        const result = await db.prepare(sql).bind(...bindings).first();
        return result || null;
    } catch (error) {
        throw new HttpError(500, "d1_query_failed", "D1 query failed", { sql, message: error.message });
    }
}

export async function many(db, sql, bindings = []) {
    try {
        const result = await db.prepare(sql).bind(...bindings).all();
        return result.results || [];
    } catch (error) {
        throw new HttpError(500, "d1_query_failed", "D1 query failed", { sql, message: error.message });
    }
}

export async function exec(db, sql, bindings = []) {
    try {
        return await db.prepare(sql).bind(...bindings).run();
    } catch (error) {
        throw new HttpError(500, "d1_exec_failed", "D1 write failed", { sql, message: error.message });
    }
}
