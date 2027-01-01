/**
 * Casting time: a spell takes longer the harder you push it.
 *
 * "Spells fire at the end of turn. Investing extra magic dice into a spell
 * increases the time it takes to cast. Each additional die increases casting
 * time by one turn... If the caster takes damage before completing the spell
 * they must make an Intelligence check vs damage to continue, or drop the
 * spell. Interrupted spells are not used up and all magic dice are refunded."
 *
 * This is what stops a four-die cast from being free. The dice were always the
 * stated cost; the real one is standing still for three turns in front of
 * something that is trying to kill you.
 *
 * Plain data and pure functions only -- no Foundry globals.
 */

/** A one-die spell fires at the end of the turn it was begun. */
export const BASE_TURNS = 1;

/**
 * How many turns a cast occupies.
 *
 * One die fires this turn; each die past the first adds a turn. So three dice
 * fire after two other characters have acted, which is what the rules say in
 * as many words.
 *
 * @param {number} invested
 * @returns {number}
 */
export function castingTurns(invested) {
    const dice = Math.max(1, Math.floor(Number(invested) || 1));
    return BASE_TURNS + (dice - 1);
}

/** Whether this cast resolves the moment it is begun. */
export function firesImmediately(invested) {
    return castingTurns(invested) === BASE_TURNS;
}

/**
 * A spell held across turns, as it is recorded while in progress.
 *
 * The dice are rolled when the spell *fires*, not when it is begun -- an
 * interrupted spell refunds everything, so there is nothing to refund if
 * nothing was spent yet. What is committed up front is the caster's turns.
 *
 * @param {object} spell
 * @param {number} invested
 * @param {number} [startedOn] The combat round it was begun on.
 * @returns {object}
 */
export function beginCast(spell, invested, startedOn = 0) {
    const dice = Math.max(1, Math.floor(Number(invested) || 1));
    return {
        spellId: spell?.id ?? null,
        spellName: spell?.name ?? "Spell",
        dice,
        turns: castingTurns(dice),
        remaining: castingTurns(dice),
        startedOn: Math.max(0, Math.floor(Number(startedOn) || 0)),
        interrupted: false
    };
}

/**
 * One turn passes while a spell is being held.
 *
 * @param {object} cast
 * @returns {{cast: object, fires: boolean}}
 */
export function advanceCast(cast) {
    if (!cast) return { cast: null, fires: false };
    const remaining = Math.max(0, Math.floor(Number(cast.remaining) || 0) - 1);
    return { cast: { ...cast, remaining }, fires: remaining <= 0 };
}

/**
 * The check a damaged caster makes to keep hold of the spell.
 *
 * "An Intelligence check vs damage" -- the damage taken is the number to beat,
 * which is the thirteenth way this book words a difficulty and the only one
 * that sets it from an event rather than from the spell. It is kept as written
 * because it says something true: a scratch is easy to work through and a
 * maiming is not.
 *
 * @param {number} damage
 * @returns {{attribute: string, target: number}}
 */
export function holdCheck(damage) {
    return { attribute: "int", target: Math.max(1, Math.floor(Number(damage) || 1)) };
}

/**
 * Whether a cast survives a blow.
 *
 * @param {number} checkTotal  The caster's Intelligence check result.
 * @param {number} damage
 * @returns {boolean}
 */
export function holdsSpell(checkTotal, damage) {
    return Number(checkTotal) >= holdCheck(damage).target;
}

/**
 * Drop a spell being held.
 *
 * Nothing is consumed: the spell is not used up and every die is refunded.
 * Since the dice are only rolled at the moment the spell fires, "refunded"
 * means the pool was never touched -- which is why this returns no updates
 * beyond clearing the cast.
 *
 * @param {object} cast
 * @returns {object}
 */
export function dropCast(cast) {
    return { ...(cast ?? {}), remaining: 0, interrupted: true };
}

/** Is this actor currently holding a spell? */
export function isCasting(system = {}) {
    const cast = system?.casting;
    return Boolean(cast?.spellName) && Number(cast.remaining) > 0 && !cast.interrupted;
}

/**
 * What the sheet says about a spell in progress.
 *
 * @param {object} system
 * @returns {object|null}
 */
export function castingReadout(system = {}) {
    if (!isCasting(system)) return null;
    const cast = system.casting;
    return {
        spellName: cast.spellName,
        dice: cast.dice,
        remaining: cast.remaining,
        turns: cast.turns,
        label: cast.remaining === 1
            ? `${cast.spellName} fires at end of turn`
            : `${cast.spellName} in ${cast.remaining} turns`
    };
}
