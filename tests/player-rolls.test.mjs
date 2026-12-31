import { describe, expect, it } from "vitest";

import {
    CONTEST,
    STATIC_BASE,
    presentedAttack,
    presentedDefense,
    resolveContest,
    rollingSide,
    staticTarget
} from "../module/systems/contest.mjs";
import {
    FULFILMENT,
    fieldsForTypes,
    isComplete,
    normaliseFulfilment,
    normaliseTypes,
    rollSpec,
    rollTypeOptions,
    usesField
} from "../module/systems/roll-requests.mjs";

const monster = (over = {}) => ({
    name: "Dire Wolf",
    hasPlayerOwner: false,
    system: {
        combat: { attack: { value: 3, bonus: 0 } },
        defense: { meleeTotal: 2, rangedTotal: 2, total: 2 },
        ...over
    }
});

const player = (over = {}) => ({
    id: "p1",
    name: "The Lieutenant",
    hasPlayerOwner: true,
    system: {
        combat: { attack: { value: 2, bonus: 2 } },
        defense: { meleeTotal: 3, rangedTotal: 1, total: 3 },
        attributes: { str: { effectiveMod: 1 } },
        ...over
    }
});

/* -------------------------------------------- */
/*  The player always rolls                     */
/* -------------------------------------------- */

describe("who picks up the dice", () => {
    it("is the player, whichever end of the contest they are on", () => {
        expect(rollingSide(player(), monster())).toBe(CONTEST.ATTACK);
        expect(rollingSide(monster(), player())).toBe(CONTEST.DEFENSE);
    });

    it("has nobody to prefer when both sides are players, or neither", () => {
        expect(rollingSide(player(), player())).toBeNull();
        expect(rollingSide(monster(), monster())).toBeNull();
    });
});

describe("the two numbers a creature presents", () => {
    it("derives them from the sheet when nobody wrote them down", () => {
        expect(presentedAttack(monster().system)).toBe(STATIC_BASE + 3);
        expect(presentedDefense(monster().system)).toBe(STATIC_BASE + 2);
    });

    it("measures a ranged blow against the ranged number", () => {
        const system = { defense: { meleeTotal: 5, rangedTotal: 1 } };
        expect(presentedDefense(system, "melee")).toBe(STATIC_BASE + 5);
        expect(presentedDefense(system, "firearm")).toBe(STATIC_BASE + 1);
    });

    /** A GM should be able to write "Attack 11" on a stat block and be done. */
    it("takes the number a GM wrote outright, over anything derived", () => {
        const written = monster({ opposition: { attack: 11, defense: 14 } });
        expect(presentedAttack(written.system)).toBe(11);
        expect(presentedDefense(written.system)).toBe(14);
    });

    it("falls back to the derived number when the override is left at zero", () => {
        const blank = monster({ opposition: { attack: 0, defense: 0 } });
        expect(presentedAttack(blank.system)).toBe(STATIC_BASE + 3);
    });
});

describe("resolving against a written number", () => {
    it("uses the target outright rather than adding seven to it again", () => {
        const result = resolveContest({ mode: CONTEST.ATTACK, rollTotal: 12, opponentTarget: 10 });
        expect(result.target).toBe(10);
        expect(result.hit).toBe(true);
        expect(result.margin).toBe(2);
    });

    /** A monster attacking is the player rolling a defence against its Attack. */
    it("reads a defence roll as the monster's attack missing", () => {
        const result = resolveContest({ mode: CONTEST.DEFENSE, rollTotal: 11, opponentTarget: 10 });
        expect(result.hit).toBe(false);
        expect(result.baseDamage).toBe(0);
    });

    it("reads a beaten defence as damage, by the margin", () => {
        const result = resolveContest({ mode: CONTEST.DEFENSE, rollTotal: 6, opponentTarget: 10, strMod: 0 });
        expect(result.hit).toBe(true);
        expect(result.baseDamage).toBe(4);
    });

    it("still takes a modifier when no target was written", () => {
        expect(resolveContest({ rollTotal: 10, opponentModifier: 2 }).target).toBe(staticTarget(2));
    });
});

/* -------------------------------------------- */
/*  One system for calling any roll             */
/* -------------------------------------------- */

describe("attack and defence are things the GM can call for", () => {
    it("offers them in the same catalogue as everything else", () => {
        const keys = rollTypeOptions().map(t => t.key);
        expect(keys).toEqual(expect.arrayContaining(["attack", "defense", "save", "skill", "reaction", "morale"]));
    });

    it("asks who the opponent is, so the written number can be found", () => {
        expect(usesField("attack", "opponent")).toBe(true);
        expect(usesField("defense", "opponent")).toBe(true);
    });

    it("rolls the character's own attack total", () => {
        expect(rollSpec("attack", player()).data).toEqual({ attack: 4 });
    });

    it("rolls defence against the kind of weapon coming in", () => {
        expect(rollSpec("defense", player(), { weaponType: "melee" }).data).toEqual({ defense: 3 });
        expect(rollSpec("defense", player(), { weaponType: "firearm" }).data).toEqual({ defense: 1 });
    });
});

describe("how many kinds of roll one request offers", () => {
    it("takes one type or several", () => {
        expect(normaliseTypes("save")).toEqual(["save"]);
        expect(normaliseTypes(["save", "skill"])).toEqual(["save", "skill"]);
    });

    it("drops anything it does not know, and never offers nothing", () => {
        expect(normaliseTypes(["save", "nonsense"])).toEqual(["save"]);
        expect(normaliseTypes([])).toEqual(["attribute"]);
        expect(normaliseTypes("rubbish")).toEqual(["attribute"]);
    });

    it("keeps a type once, however often it was named", () => {
        expect(normaliseTypes(["save", "save"])).toEqual(["save"]);
    });

    /** Offering a save or a skill check means asking for both their inputs. */
    it("asks for every input the offered types want, each once", () => {
        const fields = fieldsForTypes(["save", "skill"]);
        expect(fields).toContain("attribute");
        expect(fields).toContain("skill");
        expect(fields.filter(f => f === "target")).toHaveLength(1);
    });
});

describe("who has to answer", () => {
    const request = (answered, asked, fulfilment) => ({
        results: new Map(Array.from({ length: answered }, (_, i) => [`a${i}`, {}])),
        actorIds: Array.from({ length: asked }, (_, i) => `a${i}`),
        fulfilment
    });

    it("waits for everyone when everyone was asked", () => {
        expect(isComplete(request(2, 4, FULFILMENT.ALL))).toBe(false);
        expect(isComplete(request(4, 4, FULFILMENT.ALL))).toBe(true);
    });

    /** "Somebody get the door open" is answered by whoever gets there first. */
    it("is done as soon as one of them answers, when any one will do", () => {
        expect(isComplete(request(0, 4, FULFILMENT.ANY))).toBe(false);
        expect(isComplete(request(1, 4, FULFILMENT.ANY))).toBe(true);
    });

    it("treats an unspecified rule as everyone", () => {
        expect(normaliseFulfilment(undefined)).toBe(FULFILMENT.ALL);
        expect(normaliseFulfilment("nonsense")).toBe(FULFILMENT.ALL);
        expect(isComplete(request(1, 4))).toBe(false);
    });
});
