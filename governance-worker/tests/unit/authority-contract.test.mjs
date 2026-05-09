import { describe, expect, it } from "vitest";
import { normalizeAuthorityContract, validateAuthorityContract } from "../../src/contracts/authority-contract.mjs";

describe("authority contract", () => {
    it("normalizes with defaults", () => {
        const normalized = normalizeAuthorityContract({ actorTenantId: "a", targetTenantId: "b" }, "observe");
        expect(normalized.authorityMode).toBe("observe");
        expect(normalized.consentMode).toBe("none");
    });

    it("returns validation errors for invalid payload", () => {
        const errors = validateAuthorityContract({ actorTenantId: null, targetTenantId: null, authorityMode: "bad", consentMode: "bad" });
        expect(errors.length).toBeGreaterThan(0);
    });
});
