/**
 * What the Ether charges for a spell: Mishaps on doubles, Dooms on triples.
 *
 * The written rules are plain about this and every table is authored -- six
 * mishaps and three dooms for each of the five schools -- and nothing rolled
 * any of it. This is the part that makes casting a decision rather than a
 * button, because the cost of reaching for a fourth die is not the die.
 *
 * A note on the reading of doubles. On 2d6 this system treats doubles as
 * fortune: double sixes a crit, snake eyes a fumble. On magic dice they are
 * the Ether noticing you. That contrast is deliberate -- magic is structured
 * as if it came from outside the rules, and it is allowed to break them.
 *
 * Plain data and pure functions only -- no Foundry globals. `casting.mjs` and
 * the spell system are the adapters.
 */

/** A mishap is rolled on a d6; a doom is taken in order, never rolled. */
export const MISHAP_DIE = 6;
export const TOTAL_DOOMS = 3;

/** Every school in the book. Orthodox is the one a caster has by default. */
export const DEFAULT_SCHOOL = "orthodox";

/**
 * How many dice share the most-repeated face.
 *
 * The old `GLOG2D6Roll._isD6Roll` only looked at pools of exactly two, so a
 * three-die cast could not be read for triples even in principle. Doom would
 * never have fired. This counts the largest group in a pool of any size.
 *
 * @param {number[]} dice
 * @returns {{face: number|null, count: number}}
 */
export function largestGroup(dice = []) {
    const faces = dice.map(Number).filter(Number.isFinite);
    if (!faces.length) return { face: null, count: 0 };

    const tally = new Map();
    for (const face of faces) tally.set(face, (tally.get(face) ?? 0) + 1);

    let best = { face: null, count: 0 };
    for (const [face, count] of tally) {
        // Ties go to the higher face, so a reading is stable rather than
        // dependent on the order the dice happened to come back in.
        if (count > best.count || (count === best.count && face > best.face)) best = { face, count };
    }
    return best;
}

/**
 * What a cast owes, read off the dice alone.
 *
 * Triples are a Doom *and not also a mishap*: the rules escalate rather than
 * stack, and a doom is already the worse of the two by a wide margin. Four of
 * a kind is still one doom; there is no fourth doom to give.
 *
 * @param {number[]} dice
 * @returns {{mishap: boolean, doom: boolean, face: number|null, count: number}}
 */
export function castingConsequence(dice = []) {
    const { face, count } = largestGroup(dice);
    return {
        mishap: count === 2,
        doom: count >= 3,
        face,
        count
    };
}

/* -------------------------------------------- */
/*  Tables                                      */
/* -------------------------------------------- */

/**
 * Find a school's tables in the loaded content.
 *
 * Falls back to Orthodox, which is the generic school, rather than throwing:
 * a caster with no school recorded should still pay for their doubles.
 *
 * @param {object[]} schools  CONFIG.GLOG.MISHAPS.schools
 * @param {string} key
 * @returns {object|null}
 */
export function schoolFor(schools = [], key = DEFAULT_SCHOOL) {
    const wanted = String(key ?? "").toLowerCase();
    return schools.find(s => s.key === wanted)
        ?? schools.find(s => s.key === DEFAULT_SCHOOL)
        ?? null;
}

/**
 * The mishap a d6 landed on.
 *
 * @param {object} school
 * @param {number} dieResult
 * @returns {object|null}
 */
export function mishapFor(school, dieResult) {
    const roll = Math.min(Math.max(Math.floor(Number(dieResult) || 1), 1), MISHAP_DIE);
    return school?.mishaps?.find(m => m.roll === roll) ?? null;
}

/**
 * The next doom this caster has coming.
 *
 * Dooms are taken in order -- first, second, third -- so what a caster suffers
 * depends on how many they have already suffered, not on a die.
 *
 * @param {object} school
 * @param {number} alreadySuffered
 * @returns {object|null} null once all three are spent.
 */
export function doomFor(school, alreadySuffered = 0) {
    const step = Math.floor(Number(alreadySuffered) || 0) + 1;
    if (step > TOTAL_DOOMS) return null;
    return school?.dooms?.find(d => d.step === step) ?? null;
}

/** Whether this caster has anything left to lose. */
export function doomsRemaining(alreadySuffered = 0) {
    return Math.max(0, TOTAL_DOOMS - Math.floor(Number(alreadySuffered) || 0));
}

/**
 * Whether a caster is holding to the two-die discipline that avoids Doom.
 *
 * The rules offer it as one of three escapes: "never use more than two casting
 * dice at a time, forever limiting your magical power". Worth surfacing,
 * because it is a real strategy a player can choose and the sheet is where
 * they would see whether they have broken it.
 *
 * @param {number} invested
 * @returns {boolean}
 */
export function riskingDoom(invested) {
    return Math.floor(Number(invested) || 0) >= TOTAL_DOOMS;
}

/**
 * Everything a caster's standing with the Ether amounts to.
 *
 * @param {object} system
 * @returns {{school: string, suffered: number, remaining: number, undone: boolean}}
 */
export function doomStanding(system = {}) {
    const suffered = Math.floor(Number(system?.dooms?.suffered) || 0);
    return {
        school: String(system?.details?.school || DEFAULT_SCHOOL),
        suffered,
        remaining: doomsRemaining(suffered),
        undone: suffered >= TOTAL_DOOMS
    };
}
