import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
    DEFAULT_SCHOOL,
    MISHAP_DIE,
    TOTAL_DOOMS,
    castingConsequence,
    doomFor,
    doomStanding,
    doomsRemaining,
    largestGroup,
    mishapFor,
    riskingDoom,
    schoolFor
} from "../module/systems/mishaps.mjs";
import { DEFAULT_SAVE_ATTRIBUTE, ROLL_TYPES, SAVE_DC, saveAttribute } from "../module/systems/roll-requests.mjs";
import {
    BASE_TURNS,
    advanceCast,
    beginCast,
    castingReadout,
    castingTurns,
    dropCast,
    firesImmediately,
    holdCheck,
    holdsSpell,
    isCasting
} from "../module/systems/casting.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = file => readFileSync(resolve(ROOT, file), "utf8");
const SCHOOLS = JSON.parse(read("data/mishaps.json")).schools;

describe("the mishap and doom tables", () => {
    it("covers all five schools in the book", () => {
        expect(SCHOOLS.map(s => s.key)).toEqual([
            "orthodox", "illusionist", "necromancer", "biomancer", "alloy"
        ]);
    });

    it("gives every school six mishaps on a d6 and three dooms in order", () => {
        for (const school of SCHOOLS) {
            expect(school.mishaps.map(m => m.roll), school.name).toEqual([1, 2, 3, 4, 5, 6]);
            expect(school.dooms.map(d => d.step), school.name).toEqual([1, 2, 3]);
            for (const entry of [...school.mishaps, ...school.dooms]) {
                expect(entry.result.length, `${school.name} has an empty entry`).toBeGreaterThan(8);
            }
        }
    });

    it("follows the house rule on naming the resource", () => {
        // [dice] is the count invested; MD is the resource. So "Lose 1 casting
        // die" reads "Lose 1 MD", and Biomancer's "Magic dice only return"
        // reads "MD only return" -- which is how Alloy Wizard already had it.
        const all = JSON.stringify(SCHOOLS);
        expect(all).not.toContain("casting die");
        expect(all).not.toContain("casting dice");
        expect(all).not.toContain("Magic dice");
        expect(schoolFor(SCHOOLS, "orthodox").mishaps[3].result).toBe("Lose 1 MD.");
        expect(schoolFor(SCHOOLS, "biomancer").mishaps[0].result).toContain("MD only return");
    });

    it("keeps each school's escape routes with it", () => {
        expect(schoolFor(SCHOOLS, "orthodox").escapes[0]).toContain("heart of a dragon");
        // Biomancy is the one school the book gives no escape from.
        expect(schoolFor(SCHOOLS, "biomancer").escapes).toEqual([]);
    });
});

describe("reading the pool", () => {
    it("finds the largest group in a pool of any size", () => {
        // The old reader only looked at pools of exactly two, so a three-die
        // cast could not be read for triples and Doom could never fire.
        expect(largestGroup([4, 4, 4])).toEqual({ face: 4, count: 3 });
        expect(largestGroup([1, 6, 6, 2])).toEqual({ face: 6, count: 2 });
        expect(largestGroup([2, 5])).toEqual({ face: 5, count: 1 });
    });

    it("breaks a tie on the higher face, so a reading is stable", () => {
        expect(largestGroup([2, 2, 5, 5]).face).toBe(5);
        expect(largestGroup([5, 5, 2, 2]).face).toBe(5);
    });

    it("has nothing to say about an empty pool", () => {
        expect(largestGroup([])).toEqual({ face: null, count: 0 });
        expect(largestGroup([NaN])).toEqual({ face: null, count: 0 });
    });

    it("charges a mishap for doubles and a doom for triples", () => {
        expect(castingConsequence([3, 3])).toMatchObject({ mishap: true, doom: false });
        expect(castingConsequence([3, 3, 3])).toMatchObject({ mishap: false, doom: true });
        expect(castingConsequence([1, 4, 6])).toMatchObject({ mishap: false, doom: false });
    });

    it("escalates rather than stacking", () => {
        // Triples are a doom and not also a mishap; the doom is already far
        // worse than the mishap it replaces.
        const trip = castingConsequence([5, 5, 5]);
        expect(trip.doom && trip.mishap).toBe(false);
    });

    it("charges one doom for four of a kind, since there is no fourth to give", () => {
        expect(castingConsequence([2, 2, 2, 2])).toMatchObject({ mishap: false, doom: true, count: 4 });
    });

    it("reads two pairs as one mishap, not two", () => {
        const two = castingConsequence([3, 3, 6, 6]);
        expect(two.mishap).toBe(true);
        expect(two.count).toBe(2);
    });
});

describe("paying the price", () => {
    it("rolls a mishap off the school's own table", () => {
        expect(mishapFor(schoolFor(SCHOOLS, "necromancer"), 5).result).toContain("zombies");
        expect(mishapFor(schoolFor(SCHOOLS, "alloy"), 6).result).toContain("1,000lbs");
    });

    it("clamps a mishap roll to the die", () => {
        expect(mishapFor(schoolFor(SCHOOLS, "orthodox"), 0).roll).toBe(1);
        expect(mishapFor(schoolFor(SCHOOLS, "orthodox"), 99).roll).toBe(MISHAP_DIE);
    });

    it("takes dooms in order rather than rolling them", () => {
        const school = schoolFor(SCHOOLS, "orthodox");
        expect(doomFor(school, 0).result).toContain("for 1 day");
        expect(doomFor(school, 1).result).toContain("for 3 days");
        expect(doomFor(school, 2).result).toContain("permanently");
    });

    it("runs out after the third", () => {
        expect(doomFor(schoolFor(SCHOOLS, "orthodox"), TOTAL_DOOMS)).toBeNull();
        expect(doomsRemaining(3)).toBe(0);
        expect(doomsRemaining(0)).toBe(3);
    });

    it("falls back to Orthodox rather than leaving a caster unpunished", () => {
        expect(schoolFor(SCHOOLS, "not-a-school").key).toBe(DEFAULT_SCHOOL);
        expect(schoolFor(SCHOOLS, undefined).key).toBe(DEFAULT_SCHOOL);
        expect(schoolFor([], "orthodox")).toBeNull();
    });

    it("knows when a caster has broken the two-die discipline", () => {
        // One of the three escapes is never using more than two at a time.
        expect(riskingDoom(2)).toBe(false);
        expect(riskingDoom(3)).toBe(true);
    });

    it("sums up where a caster stands with the Ether", () => {
        expect(doomStanding({ details: { school: "alloy" }, dooms: { suffered: 2 } }))
            .toEqual({ school: "alloy", suffered: 2, remaining: 1, undone: false });
        expect(doomStanding({}).school).toBe(DEFAULT_SCHOOL);
        expect(doomStanding({ dooms: { suffered: 3 } }).undone).toBe(true);
    });
});

describe("casting time", () => {
    it("fires a one-die spell the turn it is begun", () => {
        expect(castingTurns(1)).toBe(BASE_TURNS);
        expect(firesImmediately(1)).toBe(true);
    });

    it("adds a turn for every die past the first", () => {
        // "a spell cast with 3 magic dice fires after two other characters act"
        expect(castingTurns(3)).toBe(3);
        expect(castingTurns(4)).toBe(4);
        expect(firesImmediately(3)).toBe(false);
    });

    it("treats a nonsense investment as one die", () => {
        expect(castingTurns(0)).toBe(1);
        expect(castingTurns(-5)).toBe(1);
        expect(castingTurns(undefined)).toBe(1);
    });

    it("counts a held spell down to the turn it fires", () => {
        let cast = beginCast({ id: "s1", name: "Fireball" }, 3, 2);
        expect(cast).toMatchObject({ dice: 3, turns: 3, remaining: 3, startedOn: 2 });

        let step = advanceCast(cast);
        expect(step.fires).toBe(false);
        step = advanceCast(step.cast);
        expect(step.fires).toBe(false);
        step = advanceCast(step.cast);
        expect(step.fires).toBe(true);
        expect(step.cast.remaining).toBe(0);
    });

    it("survives being advanced with nothing in progress", () => {
        expect(advanceCast(null)).toEqual({ cast: null, fires: false });
    });
});

describe("holding a spell through a blow", () => {
    it("sets the difficulty from the damage taken", () => {
        // An Intelligence check vs damage: a scratch is easy to work through
        // and a maiming is not.
        expect(holdCheck(6)).toEqual({ attribute: "int", target: 6 });
        expect(holdCheck(0).target).toBe(1);
    });

    it("holds on a result that meets the damage", () => {
        expect(holdsSpell(6, 6)).toBe(true);
        expect(holdsSpell(5, 6)).toBe(false);
    });

    it("refunds everything when dropped", () => {
        // The spell is not used up and all magic dice are refunded -- which
        // costs nothing to honour, because the dice are only rolled when the
        // spell fires.
        const dropped = dropCast(beginCast({ name: "Fireball" }, 3));
        expect(dropped).toMatchObject({ interrupted: true, remaining: 0 });
        expect(isCasting({ casting: dropped })).toBe(false);
    });
});

describe("what the sheet says about a spell in progress", () => {
    it("says nothing when nothing is being cast", () => {
        expect(castingReadout({})).toBeNull();
        expect(isCasting({})).toBe(false);
    });

    it("counts down, then says it fires", () => {
        const cast = beginCast({ name: "Fireball" }, 3);
        expect(castingReadout({ casting: cast }).label).toBe("Fireball in 3 turns");
        expect(castingReadout({ casting: { ...cast, remaining: 1 } }).label)
            .toBe("Fireball fires at end of turn");
    });
});

describe("a save with no attribute named", () => {
    it("falls to Charisma, as most saves against strange magic do", () => {
        expect(DEFAULT_SAVE_ATTRIBUTE).toBe("cha");
        expect(saveAttribute({})).toBe("cha");
        expect(saveAttribute({ attribute: "" })).toBe("cha");
    });

    it("lets a spell that names one override it", () => {
        // Keep Still's "Str Save" is a deliberate departure.
        expect(saveAttribute({ attribute: "str" })).toBe("str");
        expect(saveAttribute({ attribute: "STR" })).toBe("str");
    });

    it("builds a save roll even when the GM named nothing", () => {
        const actor = { system: { attributes: { cha: { mod: 2 } }, saves: { cha: { bonus: 1 } } } };
        expect(() => ROLL_TYPES.save.data(actor, {})).not.toThrow();
        expect(ROLL_TYPES.save.data(actor, {}).save).toBe(1);
    });

    it("still answers to the one difficulty", () => {
        expect(ROLL_TYPES.save.dc).toBe(SAVE_DC);
    });
});

describe("the delay actually counting down", () => {
    it("ticks on a turn change and fires at zero", () => {
        // casting.mjs had the arithmetic and nothing called it, so a held
        // spell was announced and then sat there forever.
        const source = read("module/systems/casting-tracker.mjs");
        expect(source).toContain('Hooks.on("updateCombat"');
        expect(source).toContain("advanceCast(actor.system.casting)");
        expect(source).toContain("fireHeldCast()");
    });

    it("asks for the hold check off the blow just landed", () => {
        const source = read("module/systems/casting-tracker.mjs");
        expect(source).toContain('Hooks.on("preUpdateActor"');
        // Read from the update, not from the actor: the damage is this blow,
        // not whatever the total happens to be now.
        expect(source).toContain("Number(actor.system.hp.value) - Number(next)");
    });

    it("fires a held cast without beginning to hold it again", () => {
        const source = read("module/actor/systems/actor-spell-system.mjs");
        expect(source).toContain("fireHeldCast");
        // fireSpell, not castSpell -- otherwise it would hold itself forever.
        expect(source).toMatch(/fireHeldCast\(\)[\s\S]{0,700}caster\.fireSpell\(\)/);
    });

    it("is registered", () => {
        expect(read("glog2d6.mjs")).toContain("initCasting()");
    });
});

describe("the wiring", () => {
    it("rolls the table instead of only warning about it", () => {
        const source = read("module/actor/systems/actor-spell-system.mjs");
        expect(source).toContain("resolveConsequence");
        expect(source).toContain("mishapFor(school");
        expect(source).toContain("doomFor(school");
        // The old version announced a warning per repeated face and invented
        // a doom the rules do not have.
        expect(source).not.toContain("QUAD DOOM");
        expect(source).not.toContain("checkForMishapsAndDooms");
    });

    it("holds a multi-die spell instead of firing it at once", () => {
        const source = read("module/actor/systems/actor-spell-system.mjs");
        expect(source).toContain("firesImmediately(this.diceCount)");
        expect(source).toContain("beginHeldCast");
    });

    it("records the school, the dooms spent and the spell in progress", () => {
        const template = JSON.parse(read("template.json")).Actor.character;
        expect(template.details).toHaveProperty("school");
        expect(template.dooms).toEqual({ suffered: 0 });
        expect(template.casting).toHaveProperty("remaining");
    });

    it("loads the tables into CONFIG", () => {
        expect(read("data/data-loader.mjs")).toContain("glog.MISHAPS");
    });

    it("uses one notation for the dice invested, and one for a tier", () => {
        // [dice] is the count invested and [sum] their total; a listed
        // differential effect labels its tiers 1D..4D. Nothing else.
        const text = ["data/spells-1-25.json", "data/spells-26-50.json",
                      "data/spells-51-75.json", "data/spells-76-100.json"]
            .flatMap(f => JSON.parse(read(f)).spells)
            .flatMap(s => [s.system.description, s.system.range, s.system.duration])
            .join(" ");

        const tokens = new Set(text.match(/\[[a-z]+\]/g) ?? []);
        expect([...tokens].sort()).toEqual(["[dice]", "[sum]"]);

        // The old spellings are gone: a singular token, and number words in
        // brackets standing in for a tier.
        for (const gone of ["[die]", "[one]", "[two]", "[three]", "[four]"]) {
            expect(text, `${gone} is still in the spell text`).not.toContain(gone);
        }
    });

    it("keeps singular 'die' only where it is the verb", () => {
        const spells = ["data/spells-1-25.json", "data/spells-26-50.json",
                        "data/spells-51-75.json", "data/spells-76-100.json"]
            .flatMap(f => JSON.parse(read(f)).spells);
        const uses = spells.flatMap(s => s.system.description.match(/.{0,12}\bdie\b/g) ?? []);
        // "If you die while undead are under your control" -- and nothing else.
        expect(uses).toHaveLength(1);
        expect(uses[0]).toContain("If you die");
    });

    it("keeps the components field as it stands", () => {
        // Retained on purpose, whatever it means elsewhere.
        const spells = JSON.parse(read("data/spells-1-25.json")).spells;
        expect(spells.every(s => "components" in s.system)).toBe(true);
    });
});
