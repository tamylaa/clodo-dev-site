import { describe, expect, it } from "vitest";
import { normalizeAuthorityContract, validateAuthorityContract } from "../../src/contracts/authority-contract.mjs";

describe("payload compatibility", () => {
    it("accepts analytics/marketing compatible authority envelope shape", () => {
        const payload = {
            actorTenantId: "tenant-master",
            targetTenantId: "tenant-child",
            authorityMode: "observe",
            policyVersion: "v1",
            consentMode: "explicit",
            approvedBy: "ops@company.com",
            issuedAt: "2026-05-06T00:00:00.000Z",
            decisionId: "existing-decision"
        };

        const normalized = normalizeAuthorityContract(payload, "observe");
        const errors = validateAuthorityContract(normalized);
        expect(errors).toEqual([]);
    });
});
