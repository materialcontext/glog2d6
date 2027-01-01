import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { ActorCombatSystem } from "../module/actor/systems/actor-combat-system.mjs";

const read = path => readFileSync(resolve(import.meta.dirname, "..", path), "utf8");

/**
 * attackPenalty and defensePenalty were computed, stored and printed on the
 * sheet for a long time without ever being subtracted from anything. The
 * status bar said "Attack -1" while the FIREARM button went on reading its
 * undamaged number, so a player reasonably believed the penalty was in it.
 *
 * These pin the subtraction, and pin it in the one place every reader of
 * the number goes through.
 */

const actorWith = ({ defensePenalty = 0, dex = 1, armour = [] } = {}) => ({
    name: "Someone",
    items: armour,
    system: {
        attributes: { dex: { effectiveMod: dex } },
        defense: { meleeBonus: 0, rangedBonus: 0 },
        wounds: { effects: { defensePenalty } }
    }
});

const armour = (type, name, bonus, level = 0) => ({
    type, name, system: { equipped: true, armorBonus: bonus, breakage: { level }, encumbrancePenalty: 0 }
});

const defenceOf = (actor) => {
    new ActorCombatSystem(actor).calculateDefenseValues();
    return actor.system.defense;
};

describe("a wound that costs you defence", () => {
    it("comes off the total", () => {
        const unhurt = defenceOf(actorWith({ armour: [armour("armor", "Padded", 1)] }));
        const hurt = defenceOf(actorWith({ defensePenalty: 1, armour: [armour("armor", "Padded", 1)] }));
        expect(unhurt.total).toBe(2);
        expect(hurt.total).toBe(1);
    });

    it("comes off the split totals too, so Acrobat Training is not a loophole", () => {
        const hurt = defenceOf(actorWith({ defensePenalty: 2, armour: [armour("armor", "Padded", 1)] }));
        expect(hurt.meleeTotal).toBe(0);
        expect(hurt.rangedTotal).toBe(0);
    });

    it("shows up in the sources, so the tooltip explains the lower number", () => {
        const hurt = defenceOf(actorWith({ defensePenalty: 1, armour: [armour("armor", "Padded", 1)] }));
        expect(hurt.sources).toContainEqual({ label: "Wounds", value: -1 });
    });

    it("says nothing in the sources when there is no wound", () => {
        const fine = defenceOf(actorWith({ armour: [armour("armor", "Padded", 1)] }));
        expect(fine.sources.map(s => s.label)).not.toContain("Wounds");
    });

    it("never turns into a bonus", () => {
        const odd = defenceOf(actorWith({ defensePenalty: -3, armour: [armour("armor", "Padded", 1)] }));
        expect(odd.total).toBe(2);
    });
});

describe("what the Defend tooltip is built from", () => {
    /**
     * Only the first equipped armour and the first equipped shield count.
     * A helmet typed as armour shadows the body armour under it, which is
     * why the sources are reported by the calculator rather than worked out
     * by the sheet from the item list.
     */
    it("counts one armour and one shield, not every worn thing", () => {
        const two = defenceOf(actorWith({
            dex: 0,
            armour: [armour("armor", "Helmet", 1), armour("armor", "Padded Armor", 1)]
        }));
        expect(two.total).toBe(1);
        expect(two.sources.map(s => s.label)).toEqual(["Helmet"]);
    });

    it("lets a shield stack with an armour", () => {
        const both = defenceOf(actorWith({
            dex: 0,
            armour: [armour("armor", "Padded Armor", 1), armour("shield", "Helmet", 1)]
        }));
        expect(both.total).toBe(2);
        expect(both.sources.map(s => s.label)).toEqual(["Padded Armor", "Helmet"]);
    });

    /** Named at what it is contributing, not at what is printed on it. */
    it("reports a broken piece at its reduced value", () => {
        const broken = defenceOf(actorWith({ dex: 0, armour: [armour("armor", "Padded", 2, 2)] }));
        expect(broken.sources[0]?.value ?? 0).toBe(broken.total);
    });

    it("leaves a negative dexterity out rather than subtracting it", () => {
        const clumsy = defenceOf(actorWith({ dex: -2, armour: [armour("armor", "Padded", 1)] }));
        expect(clumsy.total).toBe(1);
        expect(clumsy.sources.map(s => s.label)).not.toContain("Dexterity");
    });
});

describe("a wound that costs you attacks", () => {
    /**
     * It lands on combat.attack.bonus because the tile is not the only
     * reader: systems/contest resolves against attack.value + attack.bonus,
     * and so does roll-requests.
     */
    it("lands where every reader of the number will see it", () => {
        const source = read("module/actor/systems/actor-bonus-system.mjs");
        const body = source.slice(source.indexOf("    applyAttackPenalty("));
        expect(body.slice(0, body.indexOf("\n    }\n"))).toContain("attack.bonus");

        for (const file of ["module/systems/contest.mjs", "module/systems/roll-requests.mjs"]) {
            expect(read(file), `${file} reads a different number`).toMatch(/attack\??\.?\w*\.value/);
        }
    });

    it("adds a line to the breakdown, so the tooltip explains the drop", () => {
        const source = read("module/actor/systems/actor-bonus-system.mjs");
        expect(source).toContain('source: "Wounds"');
        expect(source).toContain("bonusBreakdown");
    });

    it("is applied, not merely stored", () => {
        const source = read("module/actor/systems/actor-bonus-system.mjs");
        expect(source).toContain("this.applyAttackPenalty(penalties.attackPenalty)");
    });
});
