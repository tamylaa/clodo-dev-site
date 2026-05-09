import { describe, expect, it } from "vitest";
import { handleReady } from "../../src/routes/health.mjs";

describe("ready route", () => {
    it("returns ready when dependencies are available", async () => {
        const env = {
            DB: {
                prepare: () => ({
                    first: async () => ({ ok: 1 })
                })
            },
            KV_GOVERNANCE: {
                put: async () => { },
                get: async () => "1"
            },
            GOVERNANCE_SIGNING_PRIVATE_KEY: "secret"
        };

        const result = await handleReady(env, "req-1");
        expect(result.ok).toBe(true);
        expect(result.data.checks.d1Ok).toBe(true);
        expect(result.data.checks.kvOk).toBe(true);
        expect(result.data.checks.signingOk).toBe(true);
    });
});
