import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
    LIGHT_BURNS,
    MINUTES_PER_TURN,
    TURNS_PER_CHECK,
    TURNS_PER_REST,
    TURN_KINDS,
    advance,
    clockReading,
    lightIsOut,
    lightRemaining,
    newDelve,
    overdue
} from "../module/systems/delve.mjs";
import {
    CAROUSE_TIERS,
    DOWNTIME_ACTIONS,
    affordCarouse,
    availableActions,
    phasesFor,
    tierFor
} from "../module/systems/downtime.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const CAROUSING = JSON.parse(readFileSync(resolve(ROOT, "data/carousing.json"), "utf8")).carousing;

/** Walk the clock forward n turns, returning every step. */
function run(turns, options = {}) {
    let state = newDelve();
    const steps = [];
    for (let i = 0; i < turns; i++) {
        const step = advance(state, options);
        state = step.state;
        steps.push(step);
    }
    return { state, steps };
}

describe("the dungeon turn", () => {
    it("is ten minutes, and the check comes every three", () => {
        expect(MINUTES_PER_TURN).toBe(10);
        expect(TURNS_PER_CHECK * MINUTES_PER_TURN).toBe(30);
    });

    it("calls for an encounter check every half hour and not between", () => {
        const { steps } = run(6);
        expect(steps.map(step => step.encounterDue)).toEqual([false, false, true, false, false, true]);
    });

    it("keeps the clock", () => {
        const { state } = run(9);
        expect(clockReading(state)).toMatchObject({ turn: 9, minutes: 90, clock: "01:30" });
    });

    it("says how long until the next check", () => {
        expect(clockReading(run(1).state).untilCheck).toBe(2);
        expect(clockReading(run(3).state).untilCheck).toBe(TURNS_PER_CHECK);
    });

    /** Light burns on the scheduled check and not on a noise check. */
    it("burns light only on the scheduled check", () => {
        const { steps, state } = run(6);
        expect(steps.filter(step => step.burnLight)).toHaveLength(2);
        expect(state.lightBurned).toBe(2);
    });

    it("gives a noise check no light cost of its own", () => {
        const noisy = advance(newDelve(), { kind: "force", noisy: true });
        expect(noisy.noiseCheck).toBe(true);
        expect(noisy.burnLight).toBe(false);
        expect(noisy.state.lightBurned).toBe(0);
    });

    it("names what a turn can be spent on, searching among them", () => {
        expect(TURN_KINDS.map(kind => kind.key)).toContain("search");
        for (const kind of TURN_KINDS) expect(kind.note).toBeTruthy();
    });
});

describe("resting", () => {
    it("owes a rest after six turns", () => {
        expect(overdue(run(TURNS_PER_REST - 1).state)).toBe(false);
        expect(overdue(run(TURNS_PER_REST).state)).toBe(true);
    });

    it("clears the debt when they actually rest", () => {
        let state = run(TURNS_PER_REST).state;
        expect(overdue(state)).toBe(true);
        state = advance(state, { kind: "rest" }).state;
        expect(overdue(state)).toBe(false);
    });

    it("still spends the turn resting", () => {
        const before = run(2).state;
        expect(advance(before, { kind: "rest" }).turn).toBe(3);
    });
});

describe("light", () => {
    it("burns down at the rate the rules give", () => {
        expect(LIGHT_BURNS).toMatchObject({ candle: 4, torch: 2, lamp: 2 });
        expect(lightRemaining("torch", 1)).toBe(1);
        expect(lightIsOut("torch", 2)).toBe(true);
        expect(lightIsOut("candle", 2)).toBe(false);
    });

    it("treats anything unfamiliar as a torch", () => {
        expect(lightRemaining("lantern-of-ages", 0)).toBe(2);
    });

    it("never goes below nothing", () => {
        expect(lightRemaining("torch", 99)).toBe(0);
    });
});

describe("downtime", () => {
    it("offers somewhere for the money and the wounds to go", () => {
        expect(DOWNTIME_ACTIONS.map(a => a.key)).toEqual(expect.arrayContaining([
            "bank", "recover", "carouse", "build", "pursue", "legend"
        ]));
    });

    it("greys out what cannot be done yet", () => {
        const broke = availableActions({ wealth: { hauled: 0, silver: 0 }, wounds: { count: 0 } });
        expect(broke.find(a => a.key === "bank").available).toBe(false);
        expect(broke.find(a => a.key === "recover").available).toBe(false);
        expect(broke.find(a => a.key === "carouse").available).toBe(false);
    });

    it("opens up once there is a haul and a wound", () => {
        const flush = availableActions({ wealth: { hauled: 900, silver: 0 }, wounds: { count: 2 } });
        expect(flush.find(a => a.key === "bank").available).toBe(true);
        expect(flush.find(a => a.key === "recover").available).toBe(true);
        expect(flush.find(a => a.key === "carouse").available).toBe(true);
    });

    it("counts a phase a week", () => {
        expect(phasesFor(6)).toBe(1);
        expect(phasesFor(21)).toBe(3);
    });
});

describe("carousing", () => {
    it("costs real money, which is what makes it a decision", () => {
        for (const tier of CAROUSE_TIERS) expect(tier.silver).toBeGreaterThan(0);
        expect(tierFor("ruinously").silver).toBeGreaterThan(tierFor("quiet").silver);
    });

    it("pays better the harder you spend", () => {
        expect(tierFor("ruinously").bonus).toBeGreaterThan(tierFor("quiet").bonus);
    });

    it("will not let you spend what you do not have", () => {
        expect(affordCarouse(10, "properly").afford).toBe(false);
        expect(affordCarouse(500, "properly")).toMatchObject({ afford: true, spend: 200, remaining: 300 });
    });

    it("falls back to the middle tier for anything unrecognised", () => {
        expect(tierFor("nonsense").key).toBe("properly");
    });

    it("has a result for every face of the die, each one an event", () => {
        expect(CAROUSING).toHaveLength(20);
        expect(CAROUSING.map(row => row.roll)).toEqual([...Array(20)].map((_, i) => i + 1));
        for (const row of CAROUSING) expect(row.result.length).toBeGreaterThan(40);
    });
});
