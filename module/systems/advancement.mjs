/**
 * Experience, and where it comes from.
 *
 * The rules say "you gain 1 XP for every gold you obtain through adventurous
 * means" and then never mention money again, and the actor had neither an XP
 * field nor a coin field. So the only quantities that moved on a sheet were
 * combat quantities, and a table optimises for what it can see move.
 *
 * Restoring it restores three things at once: the players set their own
 * difficulty by choosing how much they go after, avoiding a fight becomes a
 * scoring play rather than a favour the referee grants, and treasure stops
 * being set dressing.
 *
 * Two deliberate choices beyond the book:
 *
 *  - XP is earned on silver *carried out*, not silver seen. That is what
 *    makes the retreat tense and encumbrance a decision.
 *  - XP is credited when the haul is banked in downtime, not on pickup. It
 *    gives gold a sink and a reason to come back to town, and it means the
 *    party that dies in the last room earned nothing, which is the point.
 *
 * Pure: no Foundry globals.
 */

/** The thresholds from the base adventurer table. Index is the level. */
export const XP_THRESHOLDS = Object.freeze([0, 1, 2000, 7000, 12000, 24000, 42000, 60000, 80000]);

/** Levels past the table keep climbing at the last gap the table showed. */
const BEYOND = 20000;

export const MAX_TEMPLATES = 4;

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const floor = value => Math.max(0, Math.floor(num(value)));

/** What a given level costs to reach. */
export function thresholdFor(level) {
    const wanted = Math.max(0, Math.floor(num(level)));
    if (wanted < XP_THRESHOLDS.length) return XP_THRESHOLDS[wanted];
    return XP_THRESHOLDS.at(-1) + (wanted - XP_THRESHOLDS.length + 1) * BEYOND;
}

/** The level an amount of experience has bought. */
export function levelFor(xp) {
    const earned = floor(xp);
    let level = 0;
    while (thresholdFor(level + 1) <= earned) level++;
    return level;
}

/** What is still owed before the next level, and how far along they are. */
export function progress(xp) {
    const earned = floor(xp);
    const level = levelFor(earned);
    const from = thresholdFor(level);
    const to = thresholdFor(level + 1);
    const span = Math.max(1, to - from);
    return {
        xp: earned,
        level,
        next: to,
        needed: Math.max(0, to - earned),
        percent: Math.min(100, Math.round(((earned - from) / span) * 100))
    };
}

/** Whether the sheet's level has fallen behind what was earned. */
export function readyToLevel(system = {}) {
    return levelFor(system?.xp?.value) > num(system?.details?.level);
}

/**
 * Templates owed at a level, capped at four. Past level four a character
 * gains abilities by adventuring rather than by levelling, which is what the
 * cap is there to say.
 */
export function templatesFor(level) {
    return Math.min(MAX_TEMPLATES, Math.max(0, Math.floor(num(level))));
}

/**
 * Banking a haul: silver carried out becomes experience, one for one, and
 * the silver is spent doing it.
 *
 * Returns the whole new state rather than a delta, so a caller can write it
 * straight back and nothing has to be added up twice.
 */
export function bankHaul(system = {}, amount = null) {
    const held = floor(system?.wealth?.hauled);
    const banking = amount === null ? held : Math.min(held, floor(amount));
    const xp = floor(system?.xp?.value) + banking;

    return {
        banked: banking,
        remaining: held - banking,
        xp,
        level: levelFor(xp),
        "system.xp.value": xp,
        "system.xp.banked": floor(system?.xp?.banked) + banking,
        "system.wealth.hauled": held - banking,
        "system.wealth.silver": floor(system?.wealth?.silver) + 0
    };
}

/** Split a haul between however many shares the party agreed. */
export function shareOut(total, shares) {
    const count = Math.max(1, Math.floor(num(shares)));
    const amount = floor(total);
    const each = Math.floor(amount / count);
    return { each, remainder: amount - each * count, shares: count };
}

/**
 * What a piece of treasure is worth as experience.
 *
 * Coin is worth its face. Anything else is worth what somebody will pay,
 * which is a question for play and not for a table, so an item carries its
 * own value and is worth nothing until it has one.
 */
export function treasureValue(item) {
    const system = item?.system ?? {};
    const value = num(system.value);
    const quantity = Math.max(1, Math.floor(num(system.quantity ?? 1)));
    return floor(value * quantity);
}
