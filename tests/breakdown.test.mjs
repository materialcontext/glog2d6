import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
    featureParts,
    mergeParts,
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

describe("merging what one feature granted twice", () => {
    /**
     * Soldier grants +1 to all attacks and another +1 to firearms. Its own
     * text says "+2 to attacks with firearms", so the tooltip says +2 once
     * rather than +1 twice.
     */
    it("sums a source that appears in two breakdowns", () => {
        expect(mergeParts([part("Soldier", 1), part("Soldier", 1)]))
            .toEqual([part("Soldier", 2)]);
    });

    it("keeps separate sources apart", () => {
        expect(mergeParts([part("Level 2", 2), part("Soldier", 1)]))
            .toEqual([part("Level 2", 2), part("Soldier", 1)]);
    });

    it("keeps first-seen order, so a tooltip does not shuffle", () => {
        expect(mergeParts([part("B", 1), part("A", 1), part("B", 1)]).map(e => e.label))
            .toEqual(["B", "A"]);
    });

    it("drops anything unnamed rather than merging it into a blank line", () => {
        expect(mergeParts([part("", 3), null, undefined])).toEqual([]);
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

    /**
     * The first cut subtracted the parts it could name from the total and
     * labelled the remainder "Attribute". Equipping a rifle grew the
     * remainder, so the tooltip reported that an attribute had risen --
     * doubly wrong, because attack comes from class level and no attribute
     * touches it. Nothing may be reconstructed by subtraction again.
     */
    it("never labels a leftover", () => {
        const source = read("module/actor/data-context-builder.mjs");
        const tips = source.slice(source.indexOf("this.context.combatTiles = ["),
                                  source.indexOf("this.context.hpBar"));
        expect(tips).not.toContain('part("Attribute"');
        expect(tips).not.toMatch(/num\(tile\.value\)\s*-/);
    });

    it("takes the Defend parts from the calculator rather than the item list", () => {
        const source = read("module/actor/data-context-builder.mjs");
        expect(source).toContain("system.defense?.sources");
        // Only the first equipped armour and shield count, and breakage
        // reduces them, so the sheet cannot work this out from the items.
        expect(source).not.toContain("armourParts");
    });

    it("adds the firearm-only bonus to the firearm tile alone", () => {
        const source = read("module/actor/data-context-builder.mjs");
        expect(source).toContain("tile.includesFirearm");
        expect(read("module/actor/sheet-readouts.mjs")).toContain("includesFirearm: true");
    });

    it("builds attack from the class level, which is where it comes from", () => {
        const source = read("module/actor/data-context-builder.mjs");
        expect(source).toContain("`Level ${level}`");
        expect(read("module/actor/systems/actor-combat-system.mjs"))
            .toContain("this.actor.system.combat.attack.value = level;");
    });

    it("no longer has an In effect panel to put it in", () => {
        expect(read("templates/actor/parts/panel-magic.hbs")).not.toContain("inEffect");
    });
});
