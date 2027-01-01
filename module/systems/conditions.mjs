/**
 * What happens when an attribute is spent all the way down.
 *
 * A character reduced to 0 in a primary attribute does not die. Something
 * worse: they keep going, with a piece of themselves missing. Each attribute
 * has its own way of failing, and the six of them fall into four shapes --
 *
 *   incapable  STR, INT   the capacity is gone; they cannot act on that axis
 *   unreliable DEX, WIS   the control is gone; they act, but cannot be trusted to
 *   fragile    CON        the body has no margin left; every wound lands doubled
 *   cursed     CHA        fate has turned; every pair but sixes goes against them
 *
 * STR and INT are the same failure on two axes, and so are DEX and WIS, which
 * is why they are described in the same words. Body and mind break alike.
 *
 * Plain data and pure functions only -- no Foundry globals -- so the rules are
 * testable without a running client. `conditions-tracker.mjs` is the adapter.
 */

/** The shapes a collapse can take. */
export const CONDITION_KINDS = Object.freeze({
    INCAPABLE: "incapable",
    UNRELIABLE: "unreliable",
    FRAGILE: "fragile",
    CURSED: "cursed"
});

/** Which attributes answer to the body, and which to the mind. */
export const PHYSICAL = Object.freeze(["str", "dex", "con"]);
export const MENTAL = Object.freeze(["int", "wis", "cha"]);

/**
 * The axis an attribute belongs to, for working out what a condition reaches.
 *
 * @param {string} attribute
 * @returns {"physical"|"mental"|null}
 */
export function axisOf(attribute) {
    const key = String(attribute ?? "").toLowerCase();
    if (PHYSICAL.includes(key)) return "physical";
    if (MENTAL.includes(key)) return "mental";
    return null;
}

/**
 * The six conditions, one per primary attribute.
 *
 * `description` is the rule as written. `effect` is what the table does about
 * it, spelled out so the chat card can say it without the GM reaching for the
 * book.
 */
export const CONDITIONS = Object.freeze({
    str: Object.freeze({
        key: "withered",
        attribute: "str",
        name: "Withered",
        axis: "physical",
        kind: CONDITION_KINDS.INCAPABLE,
        description: "The character has lost all bodily strength and can no longer move or take any physical actions.",
        effect: "No physical action, and no movement. They can still think, watch, speak and cast."
    }),
    dex: Object.freeze({
        key: "trembling",
        attribute: "dex",
        name: "Trembling",
        axis: "physical",
        kind: CONDITION_KINDS.UNRELIABLE,
        description: "The character's bodily control is severely compromised and can no longer rely on their movement or physical actions.",
        effect: "Physical rolls are made twice and the worse result stands. On a failure the GM says what happened instead -- not the thing they meant to do."
    }),
    con: Object.freeze({
        key: "terminal",
        attribute: "con",
        name: "Terminal",
        axis: "physical",
        kind: CONDITION_KINDS.FRAGILE,
        description: "The character is constantly dying. Every wound is worse than it would be.",
        effect: "Whatever wound they take, its effects are doubled."
    }),
    int: Object.freeze({
        key: "vacant",
        attribute: "int",
        name: "Vacant",
        axis: "mental",
        kind: CONDITION_KINDS.INCAPABLE,
        description: "The character has lost all mental capacity and can no longer think of their own actions. They become a mindless drone.",
        effect: "No mental action, and no action of their own choosing. The GM says what the body does."
    }),
    wis: Object.freeze({
        key: "insane",
        attribute: "wis",
        name: "Insane",
        axis: "mental",
        kind: CONDITION_KINDS.UNRELIABLE,
        description: "The character's mental control is severely compromised and they can no longer rely on their own logic or thoughts.",
        effect: "Mental rolls are made twice and the worse result stands. On a failure the GM says what they concluded instead -- not the thing they were reasoning towards."
    }),
    cha: Object.freeze({
        key: "doomed",
        attribute: "cha",
        name: "Doomed",
        axis: "mental",
        kind: CONDITION_KINDS.CURSED,
        description: "The character has been cursed by fate. Things that can go wrong, usually do.",
        effect: "Every pair they roll goes against them except double sixes, and the GM adds a catastrophic coincidence to the failure."
    })
});

/** Every condition, in attribute order. */
export const CONDITION_LIST = Object.freeze(Object.values(CONDITIONS));

/** Look one up by the key it is stored under, e.g. "doomed". */
export const CONDITIONS_BY_KEY = Object.freeze(
    Object.fromEntries(CONDITION_LIST.map(condition => [condition.key, condition]))
);

/**
 * The condition an attribute inflicts when it bottoms out.
 *
 * @param {string} attribute
 * @returns {object|null}
 */
export function conditionFor(attribute) {
    return CONDITIONS[String(attribute ?? "").toLowerCase()] ?? null;
}

/**
 * The value an attribute is actually at, wounds and encumbrance included.
 *
 * Derived data writes `effectiveValue` only when something has reduced the
 * attribute, so an untouched one has to fall back to its own value. An
 * attribute that is not there at all has no value to read, and answers null
 * rather than 0 -- see `conditionsFrom` for why that distinction matters.
 *
 * @param {object} attr
 * @returns {number|null}
 */
export function effectiveValue(attr) {
    const effective = Number(attr?.effectiveValue);
    if (Number.isFinite(effective)) return effective;
    const base = Number(attr?.value);
    return Number.isFinite(base) ? base : null;
}

/**
 * Which conditions a character is currently under.
 *
 * Zero is the trigger, and anything that has somehow gone below it counts too.
 * More than one can be true at once: a character can be both Withered and
 * Doomed, and the table has to hold both in mind.
 *
 * A *missing* attribute inflicts nothing. Absent and spent are not the same
 * thing, and treating them alike would mean any data path that dropped an
 * attribute -- a half-built actor, a bad migration -- rendered the character
 * Vacant without a point of damage being dealt.
 *
 * @param {object} attributes  `system.attributes`.
 * @returns {object[]} The conditions, in attribute order.
 */
export function conditionsFrom(attributes = {}) {
    return CONDITION_LIST.filter(condition => {
        const value = effectiveValue(attributes?.[condition.attribute]);
        return value !== null && value <= 0;
    });
}

/** Just the keys, for storing on the actor or comparing two states. */
export function conditionKeys(attributes = {}) {
    return conditionsFrom(attributes).map(condition => condition.key);
}

/**
 * The conditions that are new since last time, so the table is told once.
 *
 * @param {string[]} before
 * @param {string[]} after
 * @returns {object[]}
 */
export function newlyAcquired(before = [], after = []) {
    const had = new Set(before);
    return after.filter(key => !had.has(key)).map(key => CONDITIONS_BY_KEY[key]).filter(Boolean);
}

/* -------------------------------------------- */
/*  What they do to a roll                      */
/* -------------------------------------------- */

/** Turn whatever we were handed into a list of condition objects. */
function resolve(conditions = []) {
    return conditions
        .map(entry => (typeof entry === "string" ? CONDITIONS_BY_KEY[entry] : entry))
        .filter(Boolean);
}

/**
 * Whether this character can attempt a roll on this attribute at all.
 *
 * Withered takes the body, Vacant takes the mind. Each stops its own axis and
 * leaves the other alone: a Withered character can still talk their way out,
 * and a Vacant one can still be pointed at a door and told to push.
 *
 * Casting is the exception to Withered. A spell is not a physical action, so
 * most of them still work with no strength at all -- which is the difference
 * between a ruined body and a ruined wizard. Pass `casting: true` for a cast.
 * The GM overrides it for a spell that genuinely demands the body; Vacant
 * still stops casting outright, because there is nobody in there to cast.
 *
 * @param {object[]|string[]} conditions
 * @param {string} attribute
 * @param {{casting?: boolean}} [context]
 * @returns {{blocked: boolean, by: object|null, reason: string}}
 */
export function blocksRoll(conditions, attribute, { casting = false } = {}) {
    const axis = axisOf(attribute);
    const blocker = resolve(conditions).find(condition => {
        if (condition.kind !== CONDITION_KINDS.INCAPABLE) return false;
        if (casting && condition.key === CONDITIONS.str.key) return false;
        return condition.axis === axis || (casting && condition.key === CONDITIONS.int.key);
    });
    return blocker
        ? { blocked: true, by: blocker, reason: blocker.effect }
        : { blocked: false, by: null, reason: "" };
}

/**
 * Whether a Withered character may cast this spell after all.
 *
 * Convenience for the cast path, which has no attribute to ask about.
 *
 * @param {object[]|string[]} conditions
 * @returns {{blocked: boolean, by: object|null, reason: string}}
 */
export function blocksCasting(conditions) {
    return blocksRoll(conditions, "str", { casting: true });
}

/**
 * Whether a roll on this attribute has to be made twice, worse result standing.
 *
 * @param {object[]|string[]} conditions
 * @param {string} attribute
 * @returns {{unreliable: boolean, by: object|null}}
 */
export function isUnreliable(conditions, attribute) {
    const axis = axisOf(attribute);
    const shaky = resolve(conditions).find(
        condition => condition.kind === CONDITION_KINDS.UNRELIABLE && condition.axis === axis
    );
    return { unreliable: Boolean(shaky), by: shaky ?? null };
}

/**
 * Pick the result that stands when a roll was made twice.
 *
 * Worse means lower, and a tie is no tie -- either copy will do.
 *
 * @param {number[]} totals
 * @returns {number}
 */
export function worseOf(totals = []) {
    const numbers = totals.map(Number).filter(Number.isFinite);
    return numbers.length ? Math.min(...numbers) : 0;
}

/**
 * What the GM is asked for when an unreliable roll fails.
 *
 * Trembling and Insane do not merely make a character worse at things. The
 * hand goes somewhere else, the reasoning arrives somewhere else: on a failure
 * the result is a different thing happening, not the intended thing failing to
 * happen. That is a sentence only the GM can write, so the system asks for it
 * rather than rolling for it.
 *
 * @param {object} by  The condition that made the roll unreliable.
 * @returns {string}
 */
export function unintendedPrompt(by) {
    if (by?.axis === "mental") {
        return "They reached a conclusion. It is not the one they were reasoning towards -- say what they now believe.";
    }
    return "Their body did something. It is not what they intended -- say what it did instead.";
}

/**
 * Which face a pair came up on, or null if the dice were not a pair.
 *
 * @param {number[]} dice
 * @returns {number|null}
 */
export function doublesFace(dice = []) {
    const faces = dice.map(Number).filter(Number.isFinite);
    if (faces.length !== 2 || faces[0] !== faces[1]) return null;
    return faces[0];
}

/**
 * How a Doomed character's doubles are read.
 *
 * Things that can go wrong usually do -- but fate is not the same as the dice
 * being rigged. Double sixes still save them; every *other* pair goes against
 * them, so a Doomed character rolling 3-3 takes the snake-eyes reading they
 * would not otherwise have taken. When it turns, the GM owes the table a
 * catastrophic coincidence: the failure does not merely fail, it collides with
 * something else that was already going wrong.
 *
 * @param {object[]|string[]} conditions
 * @param {{doubleSixes?: boolean, snakeEyes?: boolean, face?: number|null}} doubles
 * @returns {{doubleSixes: boolean, snakeEyes: boolean, cursed: boolean, prompt: string}}
 */
export function readDoubles(conditions, { doubleSixes = false, snakeEyes = false, face = null } = {}) {
    const doomed = resolve(conditions).some(condition => condition.kind === CONDITION_KINDS.CURSED);
    // `Number(null)` is 0 and passes Number.isFinite, so a missing face has to
    // be tested for as a missing face rather than coerced.
    const given = face === null || face === undefined || face === "" ? null : Number(face);
    const pair = Number.isFinite(given) ? given : (doubleSixes ? 6 : snakeEyes ? 1 : null);

    // Sixes are still sixes, and a roll that is not a pair is nobody's omen.
    if (!doomed || pair === null || pair === 6) {
        return { doubleSixes, snakeEyes, cursed: false, prompt: "" };
    }

    return {
        doubleSixes: false,
        snakeEyes: true,
        cursed: true,
        prompt: "Doomed: add a catastrophic coincidence. Something else that was already going wrong arrives now."
    };
}

/**
 * Whether this character's wounds land doubled.
 *
 * @param {object[]|string[]} conditions
 * @returns {boolean}
 */
export function doublesWounds(conditions) {
    return resolve(conditions).some(condition => condition.kind === CONDITION_KINDS.FRAGILE);
}

/**
 * Double a wound's effects.
 *
 * Terminal used to push the lookup a row further down the table, which was
 * wrong for the way the table is actually run: a GM picks or invents a trauma
 * result from the situation far more often than they read one off an index, so
 * moving the index changed nothing most nights. Doubling what the wound *does*
 * applies to a result however it was arrived at.
 *
 * Numbers double. Booleans cannot, and a flag that is already true is already
 * as bad as it gets. `hpReroll` doubles its dice count, which is the same
 * thought written in dice. Strings the GM wrote are left alone and reported:
 * `doubled` tells the card to say so, which is what makes a GM-devised result
 * double too.
 *
 * @param {object} effects
 * @returns {object}
 */
export function doubleWoundEffects(effects = {}) {
    const doubled = { ...effects, doubled: true };

    for (const key of ["movementReduction", "multipleWounds", "reactionPenalty", "sleepDisruption"]) {
        if (Number.isFinite(Number(effects?.[key]))) doubled[key] = Number(effects[key]) * 2;
    }

    if (effects?.statReduction && typeof effects.statReduction === "object") {
        doubled.statReduction = Object.fromEntries(
            Object.entries(effects.statReduction).map(([stat, value]) => [stat, (Number(value) || 0) * 2])
        );
    }

    // "1d6" becomes "2d6": twice the reroll, not twice the die.
    const reroll = String(effects?.hpReroll ?? "");
    const match = reroll.match(/^(\d*)d(\d+)$/);
    if (match) doubled.hpReroll = `${(Number(match[1]) || 1) * 2}d${match[2]}`;

    return doubled;
}

/**
 * Whether the player still chooses what this character does.
 *
 * Only Vacant takes that away. Withered leaves them present and thinking; the
 * body is what stopped, not the person.
 *
 * @param {object[]|string[]} conditions
 * @returns {boolean}
 */
export function keepsAgency(conditions) {
    return !resolve(conditions).some(condition => condition.key === CONDITIONS.int.key);
}

/**
 * Everything a sheet or a chat card needs to say about a character's state.
 *
 * @param {object} attributes
 * @returns {{conditions: object[], keys: string[], any: boolean, agency: boolean,
 *            doublesWounds: boolean}}
 */
export function conditionSummary(attributes = {}) {
    const conditions = conditionsFrom(attributes);
    return {
        conditions,
        keys: conditions.map(condition => condition.key),
        any: conditions.length > 0,
        agency: keepsAgency(conditions),
        doublesWounds: doublesWounds(conditions)
    };
}
