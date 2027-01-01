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
    blocksCasting,
    blocksRoll,
    conditionFor,
    conditionKeys,
    conditionSummary,
    conditionsFrom,
    doubleWoundEffects,
    doublesFace,
    doublesWounds,
    effectiveValue,
    isUnreliable,
    keepsAgency,
    newlyAcquired,
    readDoubles,
    unintendedPrompt,
    worseOf
} from "../module/systems/conditions.mjs";
import { attributeForRoll } from "../module/systems/roll-requests.mjs";
import { woundItemData } from "../module/systems/wounds.mjs";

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

    it("lets a Withered character still cast", () => {
        // A ruined body is not a ruined wizard.
        expect(blocksCasting(["withered"]).blocked).toBe(false);
        expect(blocksRoll(["withered"], "str", { casting: true }).blocked).toBe(false);
        // But the body is still stopped for everything that is not a spell.
        expect(blocksRoll(["withered"], "str").blocked).toBe(true);
    });

    it("still stops Vacant from casting", () => {
        // Nobody in there to cast it.
        expect(blocksCasting(["vacant"]).blocked).toBe(true);
        expect(blocksCasting(["vacant"]).by.name).toBe("Vacant");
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

    it("names the condition and the verdict, and nothing else", () => {
        // The sentence is the GM's to write; the card gets out of the way.
        expect(unintendedPrompt(CONDITIONS.dex)).toBe("Trembling - Failure");
        expect(unintendedPrompt(CONDITIONS.wis)).toBe("Insane - Failure");
    });

    it("still says something when handed nothing", () => {
        expect(unintendedPrompt(undefined)).toBe("Unreliable - Failure");
    });

    it("says so in the effect text, so the card carries the rider", () => {
        expect(CONDITIONS.dex.effect).toContain("On a failure the GM says");
        expect(CONDITIONS.wis.effect).toContain("On a failure the GM says");
    });
});

describe("Terminal", () => {
    it("doubles the wound rather than moving down the table", () => {
        // The GM picks or invents a trauma result from the situation far more
        // often than they read one off an index, so moving the index changed
        // nothing most nights.
        expect(doublesWounds(["terminal"])).toBe(true);
        expect(doublesWounds([])).toBe(false);
        expect(doublesWounds(["doomed", "withered"])).toBe(false);
    });

    it("doubles every number a wound carries", () => {
        const doubled = doubleWoundEffects({
            movementReduction: 5,
            multipleWounds: 1,
            reactionPenalty: 2,
            sleepDisruption: 0.5
        });
        expect(doubled).toMatchObject({
            movementReduction: 10, multipleWounds: 2, reactionPenalty: 4, sleepDisruption: 1
        });
    });

    it("doubles each stat a wound reduces", () => {
        expect(doubleWoundEffects({ statReduction: { str: 2, dex: 1 } }).statReduction)
            .toEqual({ str: 4, dex: 2 });
    });

    it("doubles the reroll dice, not the die", () => {
        expect(doubleWoundEffects({ hpReroll: "1d6" }).hpReroll).toBe("2d6");
        expect(doubleWoundEffects({ hpReroll: "d8" }).hpReroll).toBe("2d8");
        expect(doubleWoundEffects({ hpReroll: "3d6" }).hpReroll).toBe("6d6");
    });

    it("leaves what cannot be doubled alone", () => {
        const doubled = doubleWoundEffects({
            noHealing: true,
            deathOnFailure: true,
            specialRemoval: "revenge",
            hpReroll: "not a formula"
        });
        expect(doubled).toMatchObject({
            noHealing: true, deathOnFailure: true, specialRemoval: "revenge", hpReroll: "not a formula"
        });
    });

    it("flags itself, so a GM-devised result gets doubled too", () => {
        // This is the half the code cannot do: the card has to say so.
        expect(doubleWoundEffects({}).doubled).toBe(true);
        expect(doubleWoundEffects({ movementReduction: 1 }).doubled).toBe(true);
    });

    it("changes nothing it was not given", () => {
        expect(doubleWoundEffects()).toEqual({ doubled: true });
    });

    it("bakes the doubling into the wound when it is taken", () => {
        const wound = { name: "Hobbled", effects: { movementReduction: 5, noHealing: true } };
        expect(woundItemData(wound).system.effects).toMatchObject({ movementReduction: 5 });
        expect(woundItemData(wound).system.effects.doubled).toBeUndefined();

        const dying = woundItemData(wound, { doubled: true }).system.effects;
        expect(dying).toMatchObject({ movementReduction: 10, noHealing: true, doubled: true });
    });

    it("says what it does in its own words", () => {
        expect(CONDITIONS.con.effect).toContain("effects are doubled");
    });
});

describe("Doomed", () => {
    it("reads a pair off the dice, whatever the roll thought of it", () => {
        expect(doublesFace([3, 3])).toBe(3);
        expect(doublesFace([6, 6])).toBe(6);
        expect(doublesFace([3, 4])).toBeNull();
        expect(doublesFace([5])).toBeNull();
        expect(doublesFace([])).toBeNull();
    });

    it("turns every pair but sixes against them", () => {
        for (const face of [1, 2, 3, 4, 5]) {
            const read = readDoubles(["doomed"], { face });
            expect(read, `face ${face}`).toMatchObject({ doubleSixes: false, snakeEyes: true, cursed: true });
        }
    });

    it("leaves double sixes alone -- fate is not the dice being rigged", () => {
        expect(readDoubles(["doomed"], { doubleSixes: true, face: 6 })).toMatchObject({
            doubleSixes: true, snakeEyes: false, cursed: false
        });
    });

    it("leaves the same reminder when it turns", () => {
        expect(readDoubles(["doomed"], { face: 4 }).prompt).toBe("Doomed - Failure");
        expect(readDoubles(["doomed"], { doubleSixes: true, face: 6 }).prompt).toBe("");
    });

    it("reads nothing into a roll that was not a pair", () => {
        // Number(null) is 0 and passes Number.isFinite, so a missing face used
        // to read as a pair of zeroes and curse every ordinary roll.
        for (const face of [null, undefined, ""]) {
            expect(readDoubles(["doomed"], { face }), String(face)).toMatchObject({
                doubleSixes: false, snakeEyes: false, cursed: false
            });
        }
        expect(readDoubles(["doomed"], {}).cursed).toBe(false);
    });

    it("falls back to the flags when no face was handed over", () => {
        // Snake eyes are a pair of ones, and still bad.
        expect(readDoubles(["doomed"], { snakeEyes: true })).toMatchObject({ snakeEyes: true, cursed: true });
        expect(readDoubles(["doomed"], { doubleSixes: true })).toMatchObject({
            doubleSixes: true, cursed: false
        });
    });

    it("leaves everyone else's doubles as they fell", () => {
        expect(readDoubles([], { doubleSixes: true, face: 6 })).toMatchObject({
            doubleSixes: true, snakeEyes: false, cursed: false
        });
        expect(readDoubles(["withered", "terminal"], { face: 3 }).cursed).toBe(false);
    });

    it("says what it does in its own words", () => {
        expect(CONDITIONS.cha.effect).toContain("except double sixes");
        expect(CONDITIONS.cha.effect).toContain("catastrophic coincidence");
    });

    it("reads as a reminder, not as a field to fill in", () => {
        // Static text in the card; the GM answers it at the table.
        expect(read("module/systems/gm-roll-system.mjs")).not.toContain("<input");
    });
});

describe("the summary a sheet reads", () => {
    it("says nothing is wrong when nothing is", () => {
        expect(conditionSummary(spent())).toMatchObject({
            keys: [], any: false, agency: true, doublesWounds: false
        });
    });

    it("gathers every consequence in one object", () => {
        const summary = conditionSummary(spent("con", "int"));
        expect(summary).toMatchObject({ any: true, agency: false, doublesWounds: true });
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

    it("doubles a Terminal character's wound as it is created", () => {
        expect(read("module/actor/systems/actor-trauma-system.mjs"))
            .toContain("woundItemData(wound, { doubled })");
    });

    it("leaves the severity lookup out of it", () => {
        // Terminal acts on what the wound does, not on which wound it is.
        expect(read("module/systems/wound-table.mjs")).not.toContain("conditionBonus");
        expect(read("module/systems/wounds.mjs")).not.toContain("conditionBonus");
    });

    it("lets a Withered caster through the spell path", () => {
        expect(read("module/actor/systems/actor-spell-system.mjs")).toContain("blocksCasting(");
    });

    it("hands the dice face to Doomed", () => {
        expect(read("module/systems/gm-roll-system.mjs")).toContain("face: doublesFace(diceOf(standing))");
    });

    it("prints both prompts the GM owes the table", () => {
        const source = read("module/systems/gm-roll-system.mjs");
        expect(source).toContain("unintendedPrompt(by)");
        expect(source).toContain("result.cursedPrompt");
    });

    it("puts them on the sheet, and registers the tracker", () => {
        expect(read("module/actor/data-context-builder.mjs")).toContain("conditionSummary(system.attributes)");
        // In the status bar at the foot of the sheet, with everything else
        // currently costing you something -- not in the band, which is one
        // fixed 52px row, and no longer heading the character column.
        expect(read("templates/actor/parts/status-bar.hbs")).toContain("statusBar.conditions");
        expect(read("templates/actor/parts/band.hbs")).not.toContain("conditions.any");
        expect(read("templates/actor/parts/panel-character.hbs")).not.toContain("conditions.any");
        expect(read("glog2d6.mjs")).toContain("initConditions()");
    });

    it("styles every class the status bar draws", () => {
        const css = read("glog2d6.css");
        for (const cls of ["glog-status-chip", "is-condition", "glog-status-cond-name",
                           "glog-status-cond-attr", "is-incapable", "is-unreliable",
                           "is-fragile", "is-cursed"]) {
            expect(css, `missing .${cls}`).toContain(`.${cls}`);
        }
    });

    /**
     * Every kind a condition can have needs a colour of its own, or the chip
     * says nothing beyond its name. This catches a seventh kind being added
     * to systems/conditions without the stylesheet hearing about it.
     */
    it("gives every kind its own colour", () => {
        const css = read("glog2d6.css");
        for (const kind of Object.values(CONDITION_KINDS)) {
            expect(css, `no colour for .is-${kind}`).toContain(`.glog-status-chip.is-${kind}`);
        }
    });
});
