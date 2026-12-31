import { describe, expect, it } from "vitest";

import {
    DEFAULTS,
    TRIGGERS,
    TRIGGER_KEYS,
    dormantFeatures,
    featuresFor,
    liveTriggers,
    promptsFor,
    triggerFor,
    triggerLabel
} from "../module/systems/feature-triggers.mjs";

const feature = (name, over = {}) => ({
    type: "feature",
    name,
    system: { active: true, ...over }
});

const pc = (name, features) => ({ name, items: features });

/** The party as it is actually played: everyone a soldier, plus three each. */
const ADJUTANT = pc("Adjutant", [
    feature("Soldier"), feature("Adjutant"), feature("Unassuming"), feature("Just a Few Questions")
]);
const ACADEMIC = pc("Academic", [
    feature("Soldier"), feature("One Small Matter"), feature("Academic Debater"), feature("Applied Fluid Dynamics")
]);
const LIEUTENANT = pc("Lieutenant", [
    feature("Soldier"), feature("Rakish Lieutenant"), feature("Field Promoted"), feature("Calculated Casualties")
]);
const DECONSTRUCTOR = pc("Deconstructor", [
    feature("Soldier"), feature("Deconstructor"), feature("Cracks in the Walls"), feature("Paper Tiger")
]);
const PARTY = [ADJUTANT, ACADEMIC, LIEUTENANT, DECONSTRUCTOR];

describe("the moments", () => {
    it("gives each one a label and a note the GM can act on", () => {
        for (const trigger of TRIGGERS) {
            expect(trigger.label, `${trigger.key} has no label`).toBeTruthy();
            expect(trigger.note, `${trigger.key} has no note`).toBeTruthy();
        }
    });

    it("maps every shipped default onto a moment that exists", () => {
        for (const [name, key] of Object.entries(DEFAULTS)) {
            expect(TRIGGER_KEYS, `${name} points at ${key}`).toContain(key);
        }
    });

    it("names a moment for display", () => {
        expect(triggerLabel("structure")).toContain("structure");
        expect(triggerLabel("nonsense")).toBe("");
    });
});

describe("what a feature is for", () => {
    it("takes the moment written on the item", () => {
        expect(triggerFor(feature("Anything", { trigger: "downtime" }))).toBe("downtime");
    });

    it("falls back to the shipped map, so nothing needs re-authoring", () => {
        expect(triggerFor(feature("Cracks in the Walls"))).toBe("structure");
        expect(triggerFor(feature("Field Promoted"))).toBe("reaction");
    });

    it("ignores a moment that does not exist", () => {
        expect(triggerFor(feature("Adjutant", { trigger: "nonsense" }))).toBe("");
    });

    /** A pure bonus has no moment: it is always on. */
    it("leaves the flat bonuses untriggered", () => {
        expect(triggerFor(feature("Soldier"))).toBe("");
    });
});

describe("who gets told, and when", () => {
    it("finds the Deconstructor at a structure", () => {
        const found = featuresFor(DECONSTRUCTOR, "structure").map(f => f.name);
        expect(found).toEqual(expect.arrayContaining(["Deconstructor", "Cracks in the Walls"]));
    });

    it("finds the Lieutenant on a reaction roll", () => {
        expect(featuresFor(LIEUTENANT, "reaction").map(f => f.name)).toEqual(["Field Promoted"]);
    });

    it("finds the Deconstructor when an NPC lies", () => {
        expect(featuresFor(DECONSTRUCTOR, "npc-social").map(f => f.name)).toEqual(["Paper Tiger"]);
    });

    it("says nothing for a moment nobody's features care about", () => {
        expect(promptsFor(PARTY, "treasure")).toEqual([]);
    });

    it("tells only the players who have something", () => {
        const prompted = promptsFor(PARTY, "structure").map(entry => entry.actor.name);
        expect(prompted).toEqual(["Academic", "Deconstructor"]);
    });

    it("ignores a feature that is switched off", () => {
        const off = pc("Nobody", [feature("Cracks in the Walls", { active: false })]);
        expect(featuresFor(off, "structure")).toEqual([]);
    });

    it("is safe to ask about nothing", () => {
        expect(featuresFor(null, "structure")).toEqual([]);
        expect(promptsFor(undefined, "structure")).toEqual([]);
        expect(featuresFor(DECONSTRUCTOR, "nonsense")).toEqual([]);
    });
});

describe("what the GM should build into a session", () => {
    /** The prep question: where tonight does each of these become the answer? */
    it("lists the moments this party has something riding on", () => {
        const live = liveTriggers(PARTY).map(trigger => trigger.key);
        expect(live).toEqual(expect.arrayContaining([
            "settlement", "conversation", "reaction", "npc-social", "structure", "combat-start"
        ]));
    });

    it("leaves out moments nothing in the party is waiting for", () => {
        expect(liveTriggers(PARTY).map(t => t.key)).not.toContain("treasure");
    });

    it("lists one character's waiting features with what each waits for", () => {
        expect(dormantFeatures(LIEUTENANT)).toEqual([
            { name: "Rakish Lieutenant", trigger: "conversation" },
            { name: "Field Promoted", trigger: "reaction" },
            { name: "Calculated Casualties", trigger: "combat-start" }
        ]);
    });
});
