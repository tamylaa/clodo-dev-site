import { describe, expect, it } from "vitest";
import { signDecisionToken, verifyDecisionToken } from "../../src/services/token-service.mjs";

describe("token service", () => {
    const env = {
        GOVERNANCE_SIGNING_PRIVATE_KEY: "test-secret",
        GOVERNANCE_SIGNING_KID: "kid-test"
    };

    it("signs and verifies a token", async () => {
        const token = await signDecisionToken(env, {
            decisionId: "d-1",
            actionType: "outbound",
            allowed: true,
            issuedAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 60_000).toISOString()
        });

        const result = await verifyDecisionToken(env, token);
        expect(result.valid).toBe(true);
        expect(result.payload.decisionId).toBe("d-1");
    });
});
