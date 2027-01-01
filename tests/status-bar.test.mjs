import { describe, expect, it } from "vitest";

import {
    COLLAPSE_AT,
    arrange,
    kitEntries,
    loadEntries,
    statusBar,
    woundEntries
} from "../module/systems/status-bar.mjs";

const rows = n => Array.from({ length: n }, (_, i) => ({ label: `P${i}`, value: "\u22121" }));

describe("what the bar collapses", () => {
    it("leaves a short group flat, because a count of one says less than the thing", () => {
        const bar = statusBar({ wounds: rows(1) });
        expect(bar.groups).toEqual([]);
        expect(bar.flat).toHaveLength(1);
        expect(bar.flat[0].label).toBe("P0 \u22121");
    });

    it("still prints two flat", () => {
        const bar = statusBar({ wounds: rows(2) });
        expect(bar.groups).toEqual([]);
        expect(bar.flat).toHaveLength(2);
    });

    it("collapses at the threshold and not before", () => {
        expect(statusBar({ wounds: rows(COLLAPSE_AT - 1) }).groups).toEqual([]);
        expect(statusBar({ wounds: rows(COLLAPSE_AT) }).groups).toHaveLength(1);
    });

    it("keeps every entry inside the group it collapsed", () => {
        const [group] = statusBar({ wounds: rows(8) }).groups;
        expect(group.count).toBe(8);
        expect(group.entries).toHaveLength(8);
        expect(group.label).toBe("8 wound penalties");
    });

    /**
     * The drawer draws the same chips the flat case would have drawn, so
     * opening a group is never a different view of the same facts.
     */
    it("draws a collapsed entry exactly as it would have drawn it flat", () => {
        const [flat] = statusBar({ wounds: rows(1) }).flat;
        const [group] = statusBar({ wounds: rows(4) }).groups;
        expect(group.entries[0]).toEqual(flat);
    });
});

describe("conditions", () => {
    const spent = [{ name: "Doomed" }, { name: "Trembling" }, { name: "Vacant" }];

    it("never collapse, however many there are", () => {
        const bar = statusBar({ conditions: spent });
        expect(bar.conditions).toHaveLength(3);
        expect(bar.groups).toEqual([]);
    });

    it("count as a burden even with nothing else wrong", () => {
        expect(statusBar({ conditions: spent }).burdened).toBe(true);
        expect(statusBar({}).burdened).toBe(false);
    });
});

describe("the entries themselves", () => {
    it("names a wound penalty and its number in one chip", () => {
        expect(woundEntries([{ label: "CON", value: "\u22122" }])[0].label).toBe("CON \u22122");
    });

    it("drops a row with no label rather than printing a bare number", () => {
        expect(woundEntries([{ label: "", value: "\u22121" }])).toEqual([]);
    });

    it("reports broken kit and damaged kit separately", () => {
        const kit = kitEntries({ broken: 2, damaged: 1 });
        expect(kit.map(e => e.label)).toEqual(["Kit \u00b7 2 broken", "Kit \u00b7 1 damaged"]);
    });

    it("says nothing about kit that is sound", () => {
        expect(kitEntries({ broken: 0, damaged: 0 })).toEqual([]);
    });

    /** The house rule: armour that rattles, carried per item, not per class. */
    it("names a noisy piece and what it costs", () => {
        const [chip] = kitEntries({ noisy: [{ name: "Full Plate", penalty: 3 }] });
        expect(chip.label).toBe("Full Plate \u00b7 noisy \u22123");
        expect(chip.detail).toBe("Sneak");
    });

    it("still names a noisy piece that carries no number", () => {
        expect(kitEntries({ noisy: [{ name: "Chain" }] })[0].label).toBe("Chain \u00b7 noisy");
    });

    it("breaks encumbrance into where it came from", () => {
        const load = loadEntries({ total: 3, fromSlots: 2, fromKit: 1 });
        expect(load.map(e => e.label)).toEqual(["Enc \u22123", "2 over on slots", "1 from equipment"]);
    });

    it("says nothing when nothing is carried over", () => {
        expect(loadEntries({ total: 0, fromSlots: 0, fromKit: 0 })).toEqual([]);
    });
});

describe("arranging sections", () => {
    it("skips a section with no entries rather than drawing an empty group", () => {
        expect(arrange([{ id: "x", label: "X", entries: [] }])).toEqual({ groups: [], flat: [], total: 0 });
    });

    it("counts everything, collapsed or not", () => {
        const out = arrange([
            { id: "a", label: "A", entries: rows(4).map(r => ({ label: r.label })) },
            { id: "b", label: "B", entries: rows(1).map(r => ({ label: r.label })) }
        ]);
        expect(out.total).toBe(5);
        expect(out.groups).toHaveLength(1);
        expect(out.flat).toHaveLength(1);
    });
});
