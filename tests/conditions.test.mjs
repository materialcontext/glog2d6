import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
    CONDITIONS,
    CONDITIONS_BY_KEY,
    CONDITION_KINDS,
    CONDITION_LIST,
    MENTAL,
    PHYSICAL,
    axisOf,
    blocksRoll,
    conditionFor,
    conditionKeys,
    conditionSummary,
    conditionsFrom,
    effectiveValue,
    isUnreliable,
    keepsAgency,
    newlyAcquired,
    readDoubles,
    severityBonus,
    worseOf
} from "../module/systems/conditions.mjs";
import { attributeForRoll } from "../module/systems/roll-requests.mjs";
import { woundSeverity } from "../module/systems/wounds.mjs";
import { severityFor } from "../module/systems/wound-table.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = file => readFileSync(resolve(ROOT, file), "utf8");

/** An attribute block with the named stats spent to zero. */
function spent(...keys) {
    const attributes = {};
    for (const key of ["str", "dex", "con", "int", "wis", "cha"]) {
        attributes[key] = { value: 7, effectiveValue: keys.includes(key) ? 0 : 7 };
    }
    return attributes;
}

describe("the six conditions", () => {
    it("covers every primary attribute, once each", () => {
        expect(Object.keys(CONDITIONS)).toEqual(["str", "dex", "con", "int", "wis", "cha"]);
        expect(new Set(CONDITION_LIST.map(c => c.key)).size).toBe(6);
    });

    it("names them as the rules do", () => {
        expect(CONDITION_LIST.map(c => c.name)).toEqual([
            "Withered", "Trembling", "Terminal", "Vacant", "Insane", "Doomed"
        ]);
    });

    it("carries both the rule as written and what the table does about it", () => {
        for (const condition of CONDITION_LIST) {
            expect(condition.description.length).toBeGreaterThan(40);
            expect(condition.effect.length).toBeGreaterThan(20);
        }
    });

    it("pairs body and mind on the same two shapes", () => {
        // Str/Int are described in the same words, and so are Dex/Wis.
        expect(CONDITIONS.str.kind).toBe(CONDITIONS.int.kind);
        expect(CONDITIONS.dex.kind).toBe(CONDITIONS.wis.kind);
        expect(CONDITIONS.str.axis).not.toBe(CONDITIONS.int.axis);
        expect(CONDITIONS.dex.axis).not.toBe(CONDITIONS.wis.axis);
    });

    it("gives Con and Cha shapes of their own", () => {
        expect(CONDITIONS.con.kind).toBe(CONDITION_KINDS.FRAGILE);
        expect(CONDITIONS.cha.kind).toBe(CONDITION_KINDS.CURSED);
    });

    it("can be looked up either way round", () => {
        expect(conditionFor("CON").name).toBe("Terminal");
        expect(conditionFor("nonsense")).toBeNull();
        expect(CONDITIONS_BY_KEY.doomed.attribute).toBe("cha");
    });

    it("splits the attributes into a body and a mind", () => {
        expect(PHYSICAL).toEqual(["str", "dex", "con"]);
        expect(MENTAL).toEqual(["int", "wis", "cha"]);
        expect(axisOf("dex")).toBe("physical");
        expect(axisOf("wis")).toBe("mental");
        expect(axisOf("luck")).toBeNull();
    });
});

describe("when a condition applies", () => {
    it("fires at zero, not at one", () => {
        expect(conditionsFrom(spent())).toEqual([]);
        expect(conditionKeys({ ...spent(), str: { effectiveValue: 1 } })).toEqual([]);
        expect(conditionKeys({ ...spent(), str: { effectiveValue: 0 } })).toEqual(["withered"]);
    });

    it("counts anything below zero too", () => {
        expect(conditionKeys({ ...spent(), cha: { effectiveValue: -3 } })).toEqual(["doomed"]);
    });

    it("reads the reduced value, not the printed one", () => {
        expect(effectiveValue({ value: 9, effectiveValue: 0 })).toBe(0);
        // An untouched attribute has no effectiveValue written to it.
        expect(effectiveValue({ value: 9 })).toBe(9);
        // Absent is not the same as spent.
        expect(effectiveValue(undefined)).toBeNull();
    });

    it("holds more than one at once, in attribute order", () => {
        expect(conditionKeys(spent("cha", "str"))).toEqual(["withered", "doomed"]);
    });

    it("announces only what is new", () => {
        expect(newlyAcquired(["withered"], ["withered", "doomed"]).map(c => c.name)).toEqual(["Doomed"]);
        expect(newlyAcquired(["withered"], ["withered"])).toEqual([]);
        expect(newlyAcquired([], ["terminal"]).map(c => c.key)).toEqual(["terminal"]);
    });
});

describe("losing the capacity: Withered and Vacant", () => {
    it("stops its own axis", () => {
        expect(blocksRoll(["withered"], "str").blocked).toBe(true);
        expect(blocksRoll(["withered"], "dex").blocked).toBe(true);
        expect(blocksRoll(["vacant"], "int").blocked).toBe(true);
        expect(blocksRoll(["vacant"], "wis").blocked).toBe(true);
    });

    it("leaves the other axis alone", () => {
        // Withered can still talk their way out; Vacant can still be pointed
        // at a door and told to push.
        expect(blocksRoll(["withered"], "cha").blocked).toBe(false);
        expect(blocksRoll(["vacant"], "str").blocked).toBe(false);
    });

    it("says which condition stopped it and why", () => {
        const stopped = blocksRoll(["withered"], "dex");
        expect(stopped.by.name).toBe("Withered");
        expect(stopped.reason).toContain("No physical action");
    });

    it("takes the player's agency only for Vacant", () => {
        expect(keepsAgency(["withered"])).toBe(true);
        expect(keepsAgency(["vacant"])).toBe(false);
        expect(keepsAgency([])).toBe(true);
    });

    it("blocks nothing for an attribute it does not know", () => {
        expect(blocksRoll(["withered"], "luck").blocked).toBe(false);
        expect(blocksRoll(["withered"], undefined).blocked).toBe(false);
    });
});

describe("losing the control: Trembling and Insane", () => {
    it("makes its own axis unreliable and not the other", () => {
        expect(isUnreliable(["trembling"], "str").unreliable).toBe(true);
        expect(isUnreliable(["trembling"], "wis").unreliable).toBe(false);
        expect(isUnreliable(["insane"], "cha").unreliable).toBe(true);
        expect(isUnreliable(["insane"], "dex").unreliable).toBe(false);
    });

    it("keeps the worse of two rolls", () => {
        expect(worseOf([9, 4])).toBe(4);
        expect(worseOf([4, 9])).toBe(4);
        expect(worseOf([7, 7])).toBe(7);
    });

    it("has nothing to keep when nothing was rolled", () => {
        expect(worseOf([])).toBe(0);
        expect(worseOf([NaN, undefined])).toBe(0);
    });

    it("does not stop the roll happening", () => {
        expect(blocksRoll(["trembling"], "dex").blocked).toBe(false);
        expect(blocksRoll(["insane"], "wis").blocked).toBe(false);
    });
});

describe("Terminal", () => {
    it("reads every wound one row further down", () => {
        expect(severityBonus(["terminal"])).toBe(1);
        expect(severityBonus([])).toBe(0);
        expect(severityBonus(["doomed", "withered"])).toBe(0);
    });

    it("actually moves the wound the table looks up", () => {
        const healthy = woundSeverity(6, 4, 12, 0, 0);
        const terminal = woundSeverity(6, 4, 12, 0, severityBonus(["terminal"]));
        expect(terminal).toBe(healthy + 1);
    });

    it("stacks with wounds already carried", () => {
        expect(woundSeverity(6, 4, 12, 2, 1)).toBe(woundSeverity(6, 4, 12, 0, 0) + 3);
    });

    it("still cannot run off the end of the table", () => {
        expect(woundSeverity(12, 12, 12, 5, 1)).toBe(12);
    });

    it("pushes a table that owns its own roll too", () => {
        const table = { formula: "1d12 + @excess" };
        const plain = severityFor(table, { total: 8, damage: 4, entryCount: 12, carried: 0 });
        const dying = severityFor(table, { total: 8, damage: 4, entryCount: 12, carried: 0, conditionBonus: 1 });
        expect(dying).toBe(plain + 1);
    });

    it("leaves an unconditioned lookup exactly as it was", () => {
        const table = { formula: "" };
        expect(severityFor(table, { total: 6, damage: 4, entryCount: 12, carried: 1 }))
            .toBe(severityFor(table, { total: 6, damage: 4, entryCount: 12, carried: 1, conditionBonus: 0 }));
    });
});

describe("Doomed", () => {
    it("reads any pair as snake eyes", () => {
        expect(readDoubles(["doomed"], { doubleSixes: true })).toMatchObject({
            doubleSixes: false, snakeEyes: true, cursed: true
        });
        expect(readDoubles(["doomed"], { snakeEyes: true })).toMatchObject({
            doubleSixes: false, snakeEyes: true, cursed: true
        });
    });

    it("invents no doubles where none were rolled", () => {
        expect(readDoubles(["doomed"], {})).toMatchObject({
            doubleSixes: false, snakeEyes: false, cursed: false
        });
    });

    it("leaves everyone else's doubles as they fell", () => {
        expect(readDoubles([], { doubleSixes: true })).toMatchObject({
            doubleSixes: true, snakeEyes: false, cursed: false
        });
        expect(readDoubles(["withered", "terminal"], { doubleSixes: true }).doubleSixes).toBe(true);
    });
});

describe("the summary a sheet reads", () => {
    it("says nothing is wrong when nothing is", () => {
        expect(conditionSummary(spent())).toMatchObject({
            keys: [], any: false, agency: true, severityBonus: 0
        });
    });

    it("gathers every consequence in one object", () => {
        const summary = conditionSummary(spent("con", "int"));
        expect(summary).toMatchObject({ any: true, agency: false, severityBonus: 1 });
        expect(summary.keys).toEqual(["terminal", "vacant"]);
        expect(summary.conditions.map(c => c.name)).toEqual(["Terminal", "Vacant"]);
    });

    it("inflicts nothing on an actor whose attributes are missing", () => {
        // A half-built actor is not a Vacant one. Absent is not spent.
        expect(() => conditionSummary()).not.toThrow();
        expect(conditionSummary({}).keys).toEqual([]);
        expect(conditionSummary({ str: {} }).keys).toEqual([]);
    });
});

describe("reaching a roll", () => {
    it("knows which attribute each request leans on", () => {
        expect(attributeForRoll("attribute", { attribute: "WIS" })).toBe("wis");
        expect(attributeForRoll("save", { attribute: "con" })).toBe("con");
        expect(attributeForRoll("initiative")).toBe("dex");
        expect(attributeForRoll("defense")).toBe("dex");
        expect(attributeForRoll("trauma")).toBe("con");
        expect(attributeForRoll("recon")).toBe("wis");
        expect(attributeForRoll("reaction")).toBe("cha");
    });

    it("reads a skill through its own attribute", () => {
        expect(attributeForRoll("skill", { skill: "sneak" })).toBe("dex");
        expect(attributeForRoll("skill", { skill: "disguise" })).toBe("int");
        expect(attributeForRoll("skill", { skill: "whatever" })).toBe("cha");
    });

    it("puts a blade in the arm and a trigger in the hand", () => {
        expect(attributeForRoll("attack", { weaponType: "melee" })).toBe("str");
        expect(attributeForRoll("attack", { weaponType: "thrown" })).toBe("str");
        expect(attributeForRoll("attack", { weaponType: "firearm" })).toBe("dex");
        expect(attributeForRoll("attack", { weaponType: "ranged" })).toBe("dex");
    });

    it("leaves alone what is nobody's own nerve", () => {
        // Morale is rolled for troops, not by the character.
        expect(attributeForRoll("morale")).toBeNull();
        expect(attributeForRoll("unheard-of")).toBeNull();
    });
});

describe("the wiring", () => {
    it("lets an attribute actually reach zero", () => {
        // The floor used to be 1, which made the whole rule unreachable.
        const source = read("module/actor/systems/actor-bonus-system.mjs");
        expect(source).toContain("Math.max(0, attr.value - penalty)");
        expect(source).not.toContain("Math.max(1, attr.value - penalty)");
    });

    it("keeps encumbrance from inflicting one", () => {
        // A pack can be put down; a spent Dexterity cannot.
        expect(read("module/actor/systems/actor-attribute-system.mjs"))
            .toContain("Math.max(1, originalValue - encumbrancePenalty)");
    });

    it("bends the roll before the dice are thrown", () => {
        const source = read("module/systems/gm-roll-system.mjs");
        expect(source).toContain("blocksRoll(conditions, attribute)");
        expect(source).toContain("isUnreliable(conditions, attribute)");
        expect(source).toContain("readDoubles(conditions,");
    });

    it("reads Terminal into the wound roll", () => {
        expect(read("module/actor/systems/actor-trauma-system.mjs"))
            .toContain("conditionBonus: severityBonus(");
    });

    it("puts them on the sheet, and registers the tracker", () => {
        expect(read("module/actor/data-context-builder.mjs")).toContain("conditionSummary(system.attributes)");
        expect(read("templates/actor/parts/band.hbs")).toContain("conditions.any");
        expect(read("glog2d6.mjs")).toContain("initConditions()");
    });

    it("styles every class the band draws", () => {
        const css = read("glog2d6.css");
        for (const cls of ["glog-conditions", "glog-condition", "glog-condition-name",
                           "glog-condition-attr", "is-incapable", "is-unreliable", "is-cursed"]) {
            expect(css, `missing .${cls}`).toContain(`.${cls}`);
        }
    });
});
