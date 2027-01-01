import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
    armourParts,
    featureParts,
    meaningful,
    part,
    signed,
    tooltip,
    total,
    woundPart
} from "../module/systems/breakdown.mjs";

const read = path => readFileSync(resolve(import.meta.dirname, "..", path), "utf8");

describe("what earns a line", () => {
    it("drops a part that moved nothing, because +0 explains nothing", () => {
        expect(meaningful([part("Soldier", 2), part("Acrobat Training", 0)]))
            .toEqual([part("Soldier", 2)]);
    });

    it("drops a part with no name", () => {
        expect(meaningful([part("", 3)])).toEqual([]);
    });

    it("keeps a negative one", () => {
        expect(meaningful([part("Encumbrance", -2)])).toHaveLength(1);
    });

    it("counts the zeroes in the total even though it will not print them", () => {
        expect(total([part("A", 2), part("B", 0), part("C", -1)])).toBe(1);
    });
});

describe("the tooltip", () => {
    it("leads with what rolling it does, then one line per part", () => {
        expect(tooltip("Roll Firearm", [part("Dexterity", 2), part("Soldier", 2)]))
            .toBe("Roll Firearm\n+2 Dexterity\n+2 Soldier");
    });

    it("writes a penalty with a real minus sign", () => {
        expect(tooltip("Roll Defend", [part("Encumbrance", -2)]))
            .toBe("Roll Defend\n\u22122 Encumbrance");
    });

    /** A bare title reads like the tooltip failed to load. */
    it("says so when nothing is changing the number", () => {
        expect(tooltip("Roll Sneak", [])).toBe("Roll Sneak\nNothing is changing this.");
        expect(tooltip("Roll Sneak", [part("Thievery Training", 0)]))
            .toBe("Roll Sneak\nNothing is changing this.");
    });

    it("can open on a figure that is not itself a part", () => {
        expect(tooltip("Roll Defend", [part("Dexterity", 1)], { base: 7, baseLabel: "to beat" }))
            .toBe("Roll Defend\n7 to beat\n+1 Dexterity");
    });

    it("takes a closing note that is not a number", () => {
        expect(tooltip("Roll Sneak", [], { note: "Rolled on the attribute alone." }))
            .toBe("Roll Sneak\nNothing is changing this.\nRolled on the attribute alone.");
    });

    it("signs a zero as a plus, because a sheet does", () => {
        expect(signed(0)).toBe("+0");
        expect(signed(-3)).toBe("\u22123");
    });
});

describe("where the parts come from", () => {
    /** The calculator already records the feature. That was the whole point. */
    it("names the feature that granted a bonus", () => {
        expect(featureParts([{ source: "Soldier", value: 2, type: "feature" }]))
            .toEqual([part("Soldier", 2)]);
    });

    it("falls back rather than printing an unnamed number", () => {
        expect(featureParts([{ value: 1 }])).toEqual([part("A feature", 1)]);
    });

    it("skips a feature that granted nothing", () => {
        expect(featureParts([{ source: "Acrobat Training", value: 0 }])).toEqual([]);
        expect(featureParts()).toEqual([]);
    });

    it("names each worn piece separately, so you can see which is working", () => {
        expect(armourParts([
            { type: "armor", name: "Padded Armor", system: { equipped: true, armorBonus: 1 } },
            { type: "shield", name: "Kite Shield", system: { equipped: true, armorBonus: 1 } }
        ])).toEqual([part("Padded Armor", 1), part("Kite Shield", 1)]);
    });

    it("ignores armour that is not worn, and anything that is not armour", () => {
        expect(armourParts([
            { type: "armor", name: "Spare", system: { equipped: false, armorBonus: 2 } },
            { type: "weapon", name: "Axe", system: { equipped: true, armorBonus: 2 } }
        ])).toEqual([]);
    });

    it("makes a wound penalty negative however it arrives", () => {
        expect(woundPart("Wounds", 2)).toEqual(part("Wounds", -2));
        expect(woundPart("Wounds", -2)).toEqual(part("Wounds", -2));
        expect(woundPart("Wounds", 0)).toEqual(part("Wounds", 0));
    });
});

/**
 * The In-effect panel printed the armour bonus in a column away from the
 * button that adds it. The point of the move was to put it where the number
 * it changes lives, so this checks it actually got there.
 */
describe("the wiring", () => {
    it("gives every rollable tile a tip instead of a restated label", () => {
        for (const file of ["combat-tiles", "skill-chips", "attribute-tiles"]) {
            const markup = read(`templates/actor/parts/${file}.hbs`);
            expect(markup, `${file} has no tip`).toMatch(/title="\{\{\w+\.tip\}\}"/);
        }
    });

    it("builds the Defend tip out of the worn armour", () => {
        const source = read("module/actor/data-context-builder.mjs");
        expect(source).toContain("armourParts(items)");
    });

    it("no longer has an In effect panel to put it in", () => {
        expect(read("templates/actor/parts/panel-magic.hbs")).not.toContain("inEffect");
    });
});
