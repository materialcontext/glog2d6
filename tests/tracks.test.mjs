import { describe, expect, it } from "vitest";

import {
    DEFAULT_TRACKS,
    RESETS,
    RESET_LABELS,
    TEMPLATES,
    canGain,
    canSpend,
    ceilingFor,
    pips,
    resetsOn,
    step,
    templateCount,
    trackFor,
    tracksFor,
    tracksToReset
} from "../module/systems/tracks.mjs";

const feature = (name, system = {}) => ({
    id: name.toLowerCase().replace(/\W+/g, "-"),
    type: "feature",
    name,
    system: { active: true, ...system }
});

const lieutenant = (over = []) => ({
    name: "Lieutenant",
    items: [
        feature("Soldier"),
        feature("Rakish Lieutenant", { classSource: "Custom", template: "custom" }),
        feature("Field Promoted", { classSource: "Custom", template: "custom" }),
        feature("Calculated Casualties", { classSource: "Custom", template: "custom" }),
        ...over
    ]
});

describe("the shipped tracks", () => {
    it("names a label, a reset and a note for each", () => {
        for (const [name, track] of Object.entries(DEFAULT_TRACKS)) {
            expect(track.label, `${name} has no label`).toBeTruthy();
            expect(RESET_LABELS[track.reset], `${name} resets on something unknown`).toBeTruthy();
            expect(track.note, `${name} has no note`).toBeTruthy();
        }
    });

    it("covers the features that already count something in their own text", () => {
        expect(Object.keys(DEFAULT_TRACKS)).toEqual(expect.arrayContaining([
            "Calculated Casualties", "Studied Target", "Always Prepared", "Battle Scars"
        ]));
    });

    it("says which tracks a moment clears", () => {
        expect(resetsOn(RESETS.SCENE)).toContain("Calculated Casualties");
        expect(resetsOn(RESETS.NEVER)).not.toContain("Calculated Casualties");
    });
});

describe("a track's ceiling", () => {
    it("counts the templates backing it when the feature scales", () => {
        expect(ceilingFor(TEMPLATES, lieutenant(), "Custom")).toBe(3);
    });

    it("takes a plain number as written", () => {
        expect(ceilingFor(2, lieutenant(), "Custom")).toBe(2);
    });

    it("never counts a class below one template", () => {
        expect(templateCount({ items: [] }, "Custom")).toBe(1);
    });

    it("leaves a level-0 feature out of the count", () => {
        const withZero = lieutenant([feature("Soldier Training", { classSource: "Custom", template: "level-0" })]);
        expect(templateCount(withZero, "Custom")).toBe(3);
    });

    /** An open-ended track just counts up; it draws no pips. */
    it("allows no ceiling at all", () => {
        expect(ceilingFor(0, lieutenant(), "Custom")).toBe(0);
        expect(pips({ value: 4, max: 0 })).toEqual([]);
    });
});

describe("reading a track off a feature", () => {
    it("finds the one the feature already implies, unauthored", () => {
        const track = trackFor(feature("Calculated Casualties", { classSource: "Custom", template: "custom" }), lieutenant());
        expect(track).toMatchObject({ label: "Expendable", max: 3, reset: RESETS.SCENE });
    });

    it("prefers what the item says over the shipped map", () => {
        const item = feature("Calculated Casualties", {
            classSource: "Custom",
            track: { enabled: true, label: "Volunteers", max: 2, value: 1 }
        });
        expect(trackFor(item, lieutenant())).toMatchObject({ label: "Volunteers", max: 2, value: 1 });
    });

    it("has nothing to say about a flat bonus", () => {
        expect(trackFor(feature("Soldier"))).toBeNull();
    });

    it("never reads a value above its ceiling", () => {
        const item = feature("Always Prepared", { track: { enabled: true, max: 2, value: 9 } });
        expect(trackFor(item).value).toBe(2);
    });

    it("never reads a value below nothing", () => {
        const item = feature("Always Prepared", { track: { enabled: true, max: 2, value: -3 } });
        expect(trackFor(item).value).toBe(0);
    });

    it("lists every track on a character, and nothing else", () => {
        const found = tracksFor(lieutenant()).map(entry => entry.name);
        expect(found).toEqual(["Field Promoted", "Calculated Casualties"]);
    });
});

describe("moving a track", () => {
    const track = { value: 1, max: 3 };

    it("steps up and down", () => {
        expect(step(track, 1)).toBe(2);
        expect(step(track, -1)).toBe(0);
    });

    it("stops at the ceiling and at the floor", () => {
        expect(step({ value: 3, max: 3 }, 1)).toBe(3);
        expect(step({ value: 0, max: 3 }, -1)).toBe(0);
    });

    it("keeps climbing when there is no ceiling", () => {
        expect(step({ value: 7, max: 0 }, 1)).toBe(8);
    });

    it("says whether there is anything to spend, or room to take", () => {
        expect(canSpend({ value: 0 })).toBe(false);
        expect(canSpend({ value: 1 })).toBe(true);
        expect(canGain({ value: 3, max: 3 })).toBe(false);
        expect(canGain({ value: 3, max: 0 })).toBe(true);
    });

    it("draws filled pips first", () => {
        expect(pips({ value: 2, max: 3 })).toEqual([{ filled: true }, { filled: true }, { filled: false }]);
    });
});


/**
 * A reset scope used to be a caption and nothing else: `resetsOn` was
 * exported, tested, and called by no production code, so "Resets each scene"
 * described an intention while the number sat there across a whole campaign.
 * These pin the part that decides what a moment actually clears.
 */
describe("what a moment clears on one character", () => {
    const withTrack = (name, value, over = {}) => ({
        name: "Someone",
        items: [feature(name, { track: { enabled: true, value, ...over } })]
    });

    it("clears a track whose scope matches", () => {
        const due = tracksToReset(withTrack("Calculated Casualties", 2), RESETS.SCENE);
        expect(due).toHaveLength(1);
        expect(due[0].from).toBe(2);
        expect(due[0].label).toBe("Expendable");
    });

    it("leaves a track of another scope alone", () => {
        expect(tracksToReset(withTrack("Calculated Casualties", 2), RESETS.DOWNTIME)).toEqual([]);
    });

    it("says nothing about a track already at zero", () => {
        expect(tracksToReset(withTrack("Calculated Casualties", 0), RESETS.SCENE)).toEqual([]);
    });

    it("clears nothing on never, however it is asked", () => {
        const kept = withTrack("Always Prepared", 2);
        expect(tracksToReset(kept, RESETS.NEVER)).toEqual([]);
        expect(tracksToReset(kept, null)).toEqual([]);
        expect(tracksToReset(kept, undefined)).toEqual([]);
    });

    it("reads the scope written on the feature, not just the shipped map", () => {
        const house = withTrack("A Feature Of Mine", 3, { label: "Rounds held", reset: RESETS.DELVE });
        expect(tracksToReset(house, RESETS.DELVE)).toHaveLength(1);
        expect(tracksToReset(house, RESETS.SCENE)).toEqual([]);
    });

    it("carries the item id, so the adapter knows what to write", () => {
        const [due] = tracksToReset(withTrack("Poisoner", 3), RESETS.DOWNTIME);
        expect(due.id).toBe("poisoner");
        expect(due.name).toBe("Poisoner");
    });

    it("ignores a feature that is not active", () => {
        const benched = {
            name: "Someone",
            items: [{
                id: "x", type: "feature", name: "Calculated Casualties",
                system: { active: false, track: { enabled: true, value: 2 } }
            }]
        };
        expect(tracksToReset(benched, RESETS.SCENE)).toEqual([]);
    });
});
