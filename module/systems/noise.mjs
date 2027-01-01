/**
 * Armour that rattles.
 *
 * A house rule, and worth saying so plainly: the core rules give armour four
 * penalties -- encumbrance, swimming, an endurance check for plate, and
 * plate's immunity to non-crit slashing and piercing -- and none of them is
 * about sound. Sneak, though, is defined as moving "without being heard", so
 * the hook was already there and only the rule was missing.
 *
 * It is carried per item rather than derived from the armour's weight class,
 * because the interesting cases are the exceptions: mail that has been
 * wrapped, a suit of plate that is quiet because it is not really plate, a
 * shield that bangs against everything. A rule keyed to "heavy" cannot say
 * any of that; a flag on the piece can.
 *
 * Only Sneak. Hide is about being seen and Disguise about being read, and
 * neither gets worse because you clank.
 *
 * Pure: no Foundry globals.
 */

/** Only worn things make worn-thing noise. */
export const NOISY_TYPES = Object.freeze(["armor", "shield"]);

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * The equipped pieces currently making noise.
 *
 * Equipped, because armour in a sack is a weight problem and not a sound
 * one. A piece flagged noisy with no penalty set still counts: the flag is
 * the GM saying it rattles, and a zero there means "it rattles, and I have
 * not decided what that costs yet" rather than "it is silent".
 */
export function noisyPieces(items = []) {
    return items
        .filter(item =>
            NOISY_TYPES.includes(item?.type)
            && item?.system?.equipped
            && item?.system?.noisy)
        .map(item => ({
            id: item.id,
            name: String(item.name ?? "Armour"),
            penalty: Math.max(0, num(item.system.noisePenalty))
        }));
}

/** What the lot of it costs a Sneak check. */
export function sneakPenalty(items = []) {
    return noisyPieces(items).reduce((total, piece) => total + piece.penalty, 0);
}

/** Where that number came from, for the Sneak tooltip. */
export function noiseBreakdown(items = []) {
    return noisyPieces(items)
        .filter(piece => piece.penalty > 0)
        .map(piece => ({ source: piece.name, value: -piece.penalty }));
}
