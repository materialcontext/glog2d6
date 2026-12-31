import { describe, expect, it } from "vitest";

import {
    MAX_TEMPLATES,
    XP_THRESHOLDS,
    bankHaul,
    levelFor,
    progress,
    readyToLevel,
    shareOut,
    templatesFor,
    thresholdFor,
    treasureValue
} from "../module/systems/advancement.mjs";

describe("the experience table", () => {
    it("matches the base adventurer table in the book", () => {
        expect(XP_THRESHOLDS).toEqual([0, 1, 2000, 7000, 12000, 24000, 42000, 60000, 80000]);
    });

    it("keeps climbing past the printed table", () => {
        expect(thresholdFor(9)).toBeGreaterThan(thresholdFor(8));
        expect(thresholdFor(10)).toBeGreaterThan(thresholdFor(9));
    });

    it("buys the level the experience has paid for", () => {
        expect(levelFor(0)).toBe(0);
        expect(levelFor(1)).toBe(1);
        expect(levelFor(1999)).toBe(1);
        expect(levelFor(2000)).toBe(2);
        expect(levelFor(80000)).toBe(8);
    });

    it("treats nonsense as nothing earned", () => {
        expect(levelFor(undefined)).toBe(0);
        expect(levelFor(-500)).toBe(0);
        expect(levelFor("rubbish")).toBe(0);
    });
});

describe("what the sheet shows", () => {
    it("says what is still owed before the next level", () => {
        expect(progress(1500)).toMatchObject({ level: 1, next: 2000, needed: 500 });
    });

    it("reports how far along the bar should be", () => {
        expect(progress(1).percent).toBe(0);
        expect(progress(2000).percent).toBe(0);
        expect(progress(4500).percent).toBe(50);
    });

    it("knows when a character has outgrown the level written on them", () => {
        expect(readyToLevel({ xp: { value: 2000 }, details: { level: 1 } })).toBe(true);
        expect(readyToLevel({ xp: { value: 1999 }, details: { level: 1 } })).toBe(false);
    });

    /** Past four, abilities come from adventuring rather than from levelling. */
    it("stops handing out templates at four", () => {
        expect(templatesFor(3)).toBe(3);
        expect(templatesFor(4)).toBe(MAX_TEMPLATES);
        expect(templatesFor(8)).toBe(MAX_TEMPLATES);
    });
});

describe("banking a haul", () => {
    const carrying = (hauled, xp = 0) => ({ wealth: { hauled, silver: 0 }, xp: { value: xp, banked: 0 } });

    it("turns silver carried out into experience, one for one", () => {
        const result = bankHaul(carrying(1200));
        expect(result.banked).toBe(1200);
        expect(result["system.xp.value"]).toBe(1200);
    });

    it("spends the haul doing it, so it cannot be banked twice", () => {
        expect(bankHaul(carrying(1200))["system.wealth.hauled"]).toBe(0);
    });

    it("adds to what was already earned", () => {
        expect(bankHaul(carrying(900, 1500))["system.xp.value"]).toBe(2400);
    });

    it("can bank part of a haul and keep the rest", () => {
        const result = bankHaul(carrying(1000), 400);
        expect(result.banked).toBe(400);
        expect(result.remaining).toBe(600);
    });

    it("never banks more than is being carried", () => {
        expect(bankHaul(carrying(100), 9999).banked).toBe(100);
    });

    it("reports the level the banking bought", () => {
        expect(bankHaul(carrying(2000)).level).toBe(2);
    });

    /** A party that dies in the last room earned nothing. That is the point. */
    it("is worth nothing while it is still underground", () => {
        expect(bankHaul({ wealth: { hauled: 0 }, xp: { value: 0 } }).banked).toBe(0);
    });
});

describe("shares", () => {
    it("splits evenly and says what is left over", () => {
        expect(shareOut(1000, 4)).toEqual({ each: 250, remainder: 0, shares: 4 });
        expect(shareOut(1001, 4)).toEqual({ each: 250, remainder: 1, shares: 4 });
    });

    it("never divides by nobody", () => {
        expect(shareOut(100, 0).shares).toBe(1);
    });
});

describe("what a piece of treasure is worth", () => {
    it("counts its value, times how many there are", () => {
        expect(treasureValue({ system: { value: 40, quantity: 3 } })).toBe(120);
    });

    it("is worth nothing until somebody has priced it", () => {
        expect(treasureValue({ system: {} })).toBe(0);
        expect(treasureValue(null)).toBe(0);
    });
});
