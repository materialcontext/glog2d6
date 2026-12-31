import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
    AUDIENCE_FEATURES,
    REACTION_BANDS,
    audienceBonus,
    reactionBand,
    reactionModifier,
    reactionResult,
    speakerModifier
} from "../module/systems/reaction.mjs";
import {
    BREAK_RESULTS,
    DEFAULT_MORALE,
    MORALE_TRIGGERS,
    checksMorale,
    leadershipBonus,
    moraleCheck,
    moraleScore
} from "../module/systems/morale.mjs";
import { ROLL_TYPES, rollSpec, rollTypeOptions, usesField } from "../module/systems/roll-requests.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = p => readFileSync(resolve(ROOT, p), "utf8");

const feature = name => ({ type: "feature", name, system: { active: true } });

const speaker = (over = {}) => ({
    id: "a1",
    name: "The Lieutenant",
    system: {
        attributes: { cha: { effectiveMod: 1 } },
        skills: { reaction: { bonus: 0 } },
        wounds: { effects: { reactionPenalty: 0 } },
        ...over.system
    },
    items: over.items ?? []
});

/* -------------------------------------------- */
/*  Reaction                                    */
/* -------------------------------------------- */

describe("the reaction bands", () => {
    it("covers every total a modified 2d6 can reach", () => {
        for (let total = -6; total <= 20; total++) {
            expect(reactionBand(total), `no band for ${total}`).toBeTruthy();
        }
    });

    it("puts the classic spread where B/X puts it", () => {
        expect(reactionBand(2).key).toBe("hostile");
        expect(reactionBand(5).key).toBe("unfriendly");
        expect(reactionBand(7).key).toBe("uncertain");
        expect(reactionBand(11).key).toBe("amenable");
        expect(reactionBand(12).key).toBe("helpful");
    });

    /** A heavily penalised approach is still hostile, not undefined. */
    it("stays open at both ends", () => {
        expect(reactionBand(-3).key).toBe("hostile");
        expect(reactionBand(19).key).toBe("helpful");
    });

    it("gives every band something for the GM to say and to do next", () => {
        for (const band of REACTION_BANDS) {
            expect(band.summary, `${band.key} has no summary`).toBeTruthy();
            expect(band.hint, `${band.key} has no hint`).toBeTruthy();
        }
    });
});

describe("the party's side of a reaction roll", () => {
    it("adds charisma, standing and the situation, and subtracts the wound", () => {
        expect(reactionModifier({ cha: 1, standing: 2, situation: -1, wounds: 1 })).toBe(1);
    });

    it("reads the speaker off their own sheet", () => {
        const actor = speaker({
            system: {
                attributes: { cha: { effectiveMod: 2 } },
                skills: { reaction: { bonus: 1 } },
                wounds: { effects: { reactionPenalty: 1 } }
            }
        });
        expect(speakerModifier(actor)).toEqual({ cha: 2, standing: 1, wounds: 1 });
    });

    it("falls back to the plain modifier when nothing has computed an effective one", () => {
        expect(speakerModifier({ system: { attributes: { cha: { mod: 3 } } } }).cha).toBe(3);
    });
});

describe("what a feature is worth with a particular audience", () => {
    const lieutenant = speaker({ items: [feature("Field Promoted")] });

    it("pays Field Promoted with the people it names", () => {
        expect(audienceBonus(lieutenant, "enlisted men").value).toBe(2);
        expect(audienceBonus(lieutenant, "a desperate hireling").value).toBe(2);
    });

    it("pays nothing with people it does not", () => {
        expect(audienceBonus(lieutenant, "the Heart Queen's court").value).toBe(0);
    });

    /** A modifier the table cannot see the reason for is one it stops trusting. */
    it("says why it paid", () => {
        expect(audienceBonus(lieutenant, "enlisted men").reasons[0]).toContain("Field Promoted");
    });

    it("needs no audience to be safe to call", () => {
        expect(audienceBonus(lieutenant)).toEqual({ value: 0, reasons: [] });
        expect(audienceBonus(null, "soldiers").value).toBe(0);
    });

    it("ignores a feature that is switched off", () => {
        const inactive = { type: "feature", name: "Field Promoted", system: { active: false } };
        expect(audienceBonus(speaker({ items: [inactive] }), "enlisted men").value).toBe(0);
    });

    it("counts Noble Bearing once, in standing, not twice", () => {
        const entry = AUDIENCE_FEATURES.find(f => f.feature === "Noble Bearing");
        expect(entry.value).toBe(0);
    });
});

describe("a reaction result", () => {
    it("reads as a disposition rather than a total", () => {
        const result = reactionResult(10, { audience: "enlisted men", reasons: ["Field Promoted +2"] });
        expect(result).toMatchObject({ total: 10, key: "amenable", label: "Amenable", audience: "enlisted men" });
        expect(result.reasons).toHaveLength(1);
    });
});

/* -------------------------------------------- */
/*  Morale                                      */
/* -------------------------------------------- */

describe("a morale check", () => {
    it("breaks on a roll over the score and holds on one under", () => {
        expect(moraleCheck({ total: 9, score: 7 }).broke).toBe(true);
        expect(moraleCheck({ total: 5, score: 7 }).held).toBe(true);
    });

    it("holds on exactly the score", () => {
        expect(moraleCheck({ total: 7, score: 7 }).held).toBe(true);
    });

    /** No modifier should make a side unbreakable, or hopeless. */
    it("always breaks on twelve and always holds on two", () => {
        expect(moraleCheck({ total: 12, score: 12 }).broke).toBe(true);
        expect(moraleCheck({ total: 2, score: 2 }).held).toBe(true);
    });

    it("applies a modifier to the score, not to the roll", () => {
        const check = moraleCheck({ total: 9, score: 7, modifier: 2 });
        expect(check.against).toBe(9);
        expect(check.held).toBe(true);
    });

    it("defaults to ordinary when nobody wrote a score", () => {
        expect(moraleScore({ system: {} })).toBe(DEFAULT_MORALE);
        expect(moraleScore(null)).toBe(DEFAULT_MORALE);
    });

    it("reads a score written either as a number or as a value", () => {
        expect(moraleScore({ system: { morale: 9 } })).toBe(9);
        expect(moraleScore({ system: { morale: { value: 11 } } })).toBe(11);
    });

    it("does not bother rolling for something that never breaks", () => {
        expect(checksMorale({ system: { morale: 12 } })).toBe(false);
        expect(checksMorale({ system: { morale: 9 } })).toBe(true);
    });

    it("offers a way out for a side that broke", () => {
        expect(BREAK_RESULTS.map(b => b.key)).toContain("surrender");
        for (const result of BREAK_RESULTS) expect(result.summary).toBeTruthy();
    });

    it("names when to check, because a check nobody makes is no rule", () => {
        expect(MORALE_TRIGGERS.map(t => t.key)).toEqual(
            expect.arrayContaining(["first-blood", "half", "leader"])
        );
    });
});

describe("leadership over people who break", () => {
    it("pays Field Promoted on a morale roll", () => {
        expect(leadershipBonus(speaker({ items: [feature("Field Promoted")] }))).toBe(2);
    });

    it("pays nothing to anyone else", () => {
        expect(leadershipBonus(speaker({ items: [feature("Adjutant")] }))).toBe(0);
    });
});

/* -------------------------------------------- */
/*  Wired into the request catalogue            */
/* -------------------------------------------- */

describe("the oracles are things the GM can call for", () => {
    it("offers both in the request dialog", () => {
        const keys = rollTypeOptions().map(t => t.key);
        expect(keys).toContain("reaction");
        expect(keys).toContain("morale");
    });

    it("asks a reaction roll who is listening and what the situation is worth", () => {
        expect(usesField("reaction", "audience")).toBe(true);
        expect(usesField("reaction", "situation")).toBe(true);
    });

    it("rolls the party's whole side as the modifier", () => {
        const actor = speaker({
            system: {
                attributes: { cha: { effectiveMod: 1 } },
                skills: { reaction: { bonus: 1 } },
                wounds: { effects: { reactionPenalty: 0 } }
            },
            items: [feature("Field Promoted")]
        });
        const spec = rollSpec("reaction", actor, { situation: 2, audience: "enlisted men" });
        expect(spec.data).toEqual({ speaker: 2, situation: 2, audience: 2 });
    });

    /** Morale is rolled against the creature's own score, never a typed DC. */
    it("rolls morale bare, because the score travels with the request", () => {
        expect(ROLL_TYPES.morale.formula).toBe("2d6");
        expect(ROLL_TYPES.morale.dc).toBeUndefined();
        expect(rollSpec("morale", speaker()).data).toEqual({});
    });

    it("renders a band and a verdict rather than a league table of totals", () => {
        const source = read("module/systems/gm-roll-system.mjs");
        expect(source).toContain("reaction: { row: reactionRow, onComplete: null }");
        expect(source).toContain("morale: { row: moraleRow, onComplete: null }");
    });
});
