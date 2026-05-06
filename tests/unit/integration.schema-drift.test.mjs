import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    EVENT_SCHEMA,
    MARKETING_EVENT_CATALOG,
    getEventContractSnapshot,
} from '../../src/platform/event-contracts.mjs';

const currentDir = dirname(fileURLToPath(import.meta.url));
const contractFixturePath = join(currentDir, '..', 'fixtures', 'marketing-event-contract.json');
const marketingContractFixture = JSON.parse(readFileSync(contractFixturePath, 'utf8'));

describe('integration schema drift', () => {
    it('matches the expected published schema version', () => {
        expect(EVENT_SCHEMA.CURRENT_VERSION).toBe(marketingContractFixture.schemaVersion);
    });

    it('includes every marketing contract event in the analytics catalog', () => {
        for (const eventName of Object.keys(marketingContractFixture.events)) {
            expect(MARKETING_EVENT_CATALOG[eventName]).toBeDefined();
        }
    });

    it('keeps analytics required fields as a superset of the marketing contract', () => {
        const snapshot = new Map(getEventContractSnapshot().map((entry) => [entry.event, entry]));

        for (const [eventName, contract] of Object.entries(marketingContractFixture.events)) {
            const analyticsContract = snapshot.get(eventName);
            expect(analyticsContract).toBeDefined();

            const analyticsFields = new Set(analyticsContract.requiredFields || []);
            for (const requiredField of contract.requiredFields || []) {
                expect(analyticsFields.has(requiredField)).toBe(true);
            }
        }
    });
});