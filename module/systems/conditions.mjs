/**
 * What happens when an attribute is spent all the way down.
 *
 * A character reduced to 0 in a primary attribute does not die. Something
 * worse: they keep going, with a piece of themselves missing. Each attribute
 * has its own way of failing, and the six of them fall into four shapes --
 *
 *   incapable  STR, INT   the capacity is gone; they cannot act on that axis
 *   unreliable DEX, WIS   the control is gone; they act, but cannot be trusted to
 *   fragile    CON        the body has no margin left; every wound reads worse
 *   cursed     CHA        fate has turned; their doubles go against them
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
        effect: "No physical action, and no movement. They can still think, watch and speak."
    }),
    dex: Object.freeze({
        key: "trembling",
        attribute: "dex",
        name: "Trembling",
        axis: "physical",
        kind: CONDITION_KINDS.UNRELIABLE,
        description: "The character's bodily control is severely compromised and can no longer rely on their movement or physical actions.",
        effect: "Physical rolls are made twice and the worse result stands."
    }),
    con: Object.freeze({
        key: "terminal",
        attribute: "con",
        name: "Terminal",
        axis: "physical",
        kind: CONDITION_KINDS.FRAGILE,
        description: "The character is constantly dying. Every wound is worse than it would be.",
        effect: "Every wound is read one row further down the table."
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
        effect: "Mental rolls are made twice and the worse result stands."
    }),
    cha: Object.freeze({
        key: "doomed",
        attribute: "cha",
        name: "Doomed",
        axis: "mental",
        kind: CONDITION_KINDS.CURSED,
        description: "The character has been cursed by fate. Things that can go wrong, usually do.",
        effect: "Any doubles they roll are read as snake eyes. Nothing they roll comes up sixes."
    })
});

/** Every condition, in attribute order. */
export const CONDITION_LIST = Object.freeze(Object.values(CONDITIONS));

/** Look one up by the key it is stored under, e.g. "doomed". */
export const CONDITIONS_BY_KEY = Object.freeze(
    Object.fromEntries(CONDITION_LIST.map(condition => [condition.key, condition]))
);

/** How far down the wound table Terminal pushes a result. */
export const TERMINAL_SEVERITY = 1;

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
 * @param {object[]|string[]} conditions
 * @param {string} attribute
 * @returns {{blocked: boolean, by: object|null, reason: string}}
 */
export function blocksRoll(conditions, attribute) {
    const axis = axisOf(attribute);
    const blocker = resolve(conditions).find(
        condition => condition.kind === CONDITION_KINDS.INCAPABLE && condition.axis === axis
    );
    return blocker
        ? { blocked: true, by: blocker, reason: blocker.effect }
        : { blocked: false, by: null, reason: "" };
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
 * How a Doomed character's doubles are read.
 *
 * Things that can go wrong usually do, so the dice stop being able to save
 * them: sixes no longer mean what they mean for anyone else, and every pair
 * that comes up is the bad pair.
 *
 * @param {object[]|string[]} conditions
 * @param {{doubleSixes?: boolean, snakeEyes?: boolean}} doubles
 * @returns {{doubleSixes: boolean, snakeEyes: boolean, cursed: boolean}}
 */
export function readDoubles(conditions, { doubleSixes = false, snakeEyes = false } = {}) {
    const doomed = resolve(conditions).some(condition => condition.kind === CONDITION_KINDS.CURSED);
    if (!doomed) return { doubleSixes, snakeEyes, cursed: false };
    return {
        doubleSixes: false,
        snakeEyes: Boolean(snakeEyes || doubleSixes),
        cursed: Boolean(snakeEyes || doubleSixes)
    };
}

/**
 * How much further down the wound table a condition pushes a result.
 *
 * @param {object[]|string[]} conditions
 * @returns {number}
 */
export function severityBonus(conditions) {
    return resolve(conditions).some(condition => condition.kind === CONDITION_KINDS.FRAGILE)
        ? TERMINAL_SEVERITY
        : 0;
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
 *            severityBonus: number}}
 */
export function conditionSummary(attributes = {}) {
    const conditions = conditionsFrom(attributes);
    return {
        conditions,
        keys: conditions.map(condition => condition.key),
        any: conditions.length > 0,
        agency: keepsAgency(conditions),
        severityBonus: severityBonus(conditions)
    };
}
