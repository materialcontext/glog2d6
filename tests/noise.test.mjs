import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { NOISY_TYPES, noiseBreakdown, noisyPieces, sneakPenalty } from "../module/systems/noise.mjs";

const read = path => readFileSync(resolve(import.meta.dirname, "..", path), "utf8");

const piece = (type, name, over = {}) => ({
    id: name.toLowerCase().replace(/\W+/g, "-"),
    type,
    name,
    system: { equipped: true, noisy: true, noisePenalty: 2, ...over }
});

/**
 * A house rule, and the tests say so: the core rules give armour
 * encumbrance, swimming, an endurance check for plate and plate's immunity
 * to non-crit slashing and piercing. None of them is about sound. Sneak is
 * defined as moving "without being heard", which is the hook this hangs on.
 */
describe("armour that rattles", () => {
    it("counts a noisy piece that is worn", () => {
        expect(noisyPieces([piece("armor", "Full Plate")])).toEqual([
            { id: "full-plate", name: "Full Plate", penalty: 2 }
        ]);
    });

    it("ignores armour in a sack, which is a weight problem and not a sound one", () => {
        expect(noisyPieces([piece("armor", "Full Plate", { equipped: false })])).toEqual([]);
    });

    it("ignores a piece nobody flagged", () => {
        expect(noisyPieces([piece("armor", "Padded", { noisy: false })])).toEqual([]);
    });

    it("covers shields as well as armour, and nothing else", () => {
        expect(NOISY_TYPES).toEqual(["armor", "shield"]);
        expect(noisyPieces([piece("shield", "Kite Shield")])).toHaveLength(1);
        expect(noisyPieces([piece("weapon", "Axe")])).toEqual([]);
        expect(noisyPieces([piece("gear", "Pots and Pans")])).toEqual([]);
    });

    /**
     * The flag is the GM saying it rattles. A zero penalty means "and I have
     * not decided what that costs", not "so it is silent" -- the chip still
     * appears, which is what prompts the decision.
     */
    it("keeps a flagged piece that carries no number", () => {
        const [only] = noisyPieces([piece("armor", "Chain", { noisePenalty: 0 })]);
        expect(only.penalty).toBe(0);
        expect(sneakPenalty([piece("armor", "Chain", { noisePenalty: 0 })])).toBe(0);
    });

    it("never turns a penalty into a bonus", () => {
        expect(noisyPieces([piece("armor", "Odd", { noisePenalty: -3 })])[0].penalty).toBe(0);
    });

    it("adds up everything worn", () => {
        expect(sneakPenalty([
            piece("armor", "Full Plate", { noisePenalty: 3 }),
            piece("shield", "Kite Shield", { noisePenalty: 1 })
        ])).toBe(4);
    });

    it("says where the number came from, for the tooltip", () => {
        expect(noiseBreakdown([
            piece("armor", "Full Plate", { noisePenalty: 3 }),
            piece("armor", "Quiet Mail", { noisePenalty: 0 })
        ])).toEqual([{ source: "Full Plate", value: -3 }]);
    });

    it("survives junk without throwing", () => {
        expect(noisyPieces([null, undefined, {}, { type: "armor" }])).toEqual([]);
        expect(sneakPenalty()).toBe(0);
    });
});

describe("the wiring", () => {
    it("lands on Sneak alone, not the whole stealth group", () => {
        const source = read("module/actor/systems/actor-bonus-system.mjs");
        const from = source.indexOf("    applyNoise() {");
        expect(from, "applyNoise is not in the file").toBeGreaterThan(-1);
        // To the close of that method at its own indent, and no further:
        // applyStealthBonus lives later in the file and would otherwise be
        // swept in, which is exactly the mistake this test is guarding.
        const body = source.slice(from, source.indexOf("\n    }\n", from));
        expect(body).toContain("skills?.sneak");
        expect(body).not.toContain("stealthSkills");
        expect(body).not.toContain("hide");
        expect(body).not.toContain("disguise");
    });

    /**
     * Applied after the bonuses, not through them: the stealth handler adds
     * a Thief's template bonus by assignment, so noise landing first would
     * be overwritten.
     */
    it("runs after the bonus pipeline", () => {
        const source = read("module/actor/systems/actor-bonus-system.mjs");
        const bonuses = source.indexOf("this.applyBonusesToActorData(bonuses)");
        const noise = source.indexOf("this.applyNoise()");
        expect(bonuses).toBeGreaterThan(-1);
        expect(noise).toBeGreaterThan(bonuses);
    });

    it("is on the data model for both kinds of worn thing", () => {
        const template = JSON.parse(read("template.json"));
        for (const type of NOISY_TYPES) {
            expect(template.Item[type], `${type} has no noisy flag`).toHaveProperty("noisy", false);
            expect(template.Item[type], `${type} has no penalty`).toHaveProperty("noisePenalty", 0);
        }
    });

    it("can be set on the item sheet", () => {
        for (const sheet of ["item-armor-sheet.hbs", "item-shield-sheet.hbs"]) {
            const markup = read(`templates/item/${sheet}`);
            expect(markup, `${sheet} cannot set it`).toContain('name="system.noisy"');
            expect(markup, `${sheet} cannot price it`).toContain('name="system.noisePenalty"');
        }
    });
});
