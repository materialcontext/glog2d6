/**
 * What the GM can call for, as data.
 *
 * A request is the GM naming a roll and who owes it; the players own the
 * button. Every kind of request used to be a formula except recon, which was
 * a boolean special case (`isRecon`) that forked the whole lifecycle into a
 * second system with its own chat message, its own socket and its own
 * cleanup. Here a type instead *names* what rolls it -- `rolls: "recon"` --
 * so the fork is one lookup rather than a branch, and a new kind of request
 * is a new entry rather than a new system.
 *
 * Pure: the catalogue and the sums are testable without a running game.
 */

import { initiativeModifier } from "./initiative.mjs";
import { audienceBonus, speakerModifier } from "./reaction.mjs";
import { defenseModifier } from "./contest.mjs";

/** Everything a character adds to an attack roll, as one number. */
function attackTotal(actor) {
    const attack = actor?.system?.combat?.attack ?? {};
    return (Number(attack.value) || 0) + (Number(attack.bonus) || 0);
}

export const SKILL_ATTRS = Object.freeze({
    sneak: "dex", hide: "wis", disguise: "int",
    reaction: "cha", diplomacy: "cha", intimidate: "cha"
});

/** The target a trauma save has to beat. */
/**
 * The difficulty of a save, and there is only one.
 *
 * Every save in the game is made against this number -- house rule, replacing
 * the written "the difficulty for a save is always 11". A trauma save is a
 * save, so it answers to the same constant rather than carrying its own; the
 * two were separate numbers that happened to agree, which is how they drift.
 */
export const SAVE_DC = 10;
export const TRAUMA_DC = SAVE_DC;

/**
 * The attribute a save uses when the spell does not name one.
 *
 * "Charisma is used for most saves against strange magic". Sixteen spells say
 * only "Save", so without a default the GM picked an attribute at the table
 * each time and the same spell resolved differently depending on who ran it.
 * A spell that names its own attribute -- Keep Still's "Str Save" -- overrides
 * this, which is the point of naming one.
 */
export const DEFAULT_SAVE_ATTRIBUTE = "cha";

/**
 * Which attribute this save is made with.
 *
 * @param {object} params
 * @returns {string}
 */
export function saveAttribute(params = {}) {
    const named = String(params?.attribute ?? "").toLowerCase();
    return named || DEFAULT_SAVE_ATTRIBUTE;
}

function attributeMod(actor, key) {
    return Number(actor?.system?.attributes?.[key]?.effectiveMod) || 0;
}

function activeFeatures(actor) {
    const items = actor?.items ?? [];
    return items.filter?.(i => i?.type === "feature" && i?.system?.active) ?? [];
}

/**
 * Tough, or anything a GM wrote that says it helps with trauma. Matching on
 * the name is how the shipped content spells it.
 */
export function traumaBonus(actor) {
    const helps = activeFeatures(actor).some(f => f.name === "Tough" || String(f.name ?? "").includes("Trauma"));
    return helps ? 1 : 0;
}

export const ROLL_TYPES = Object.freeze({
    attribute: {
        name: "Attribute Check",
        fields: ["attribute", "target"],
        formula: "2d6 + @mod",
        data: (actor, { attribute }) => ({ mod: attributeMod(actor, attribute) })
    },
    save: {
        name: "Save",
        fields: ["attribute"],
        dc: SAVE_DC,
        formula: "2d6 + @mod + @save",
        data: (actor, params) => {
            const attribute = saveAttribute(params);
            return {
                mod: attributeMod(actor, attribute),
                save: Number(actor?.system?.saves?.[attribute]?.bonus) || 0
            };
        }
    },
    skill: {
        name: "Skill Check",
        fields: ["skill", "target"],
        formula: "2d6 + @mod + @skill",
        data: (actor, { skill }) => ({
            mod: attributeMod(actor, SKILL_ATTRS[skill] ?? "cha"),
            skill: Number(actor?.system?.skills?.[skill]?.bonus) || 0
        })
    },
    // Shares systems/initiative with the combat tracker, so the two cannot
    // drift into disagreeing about what initiative is.
    initiative: {
        name: "Initiative",
        fields: [],
        formula: "2d6 + @initiative",
        data: (actor) => ({ initiative: initiativeModifier(actor?.system) })
    },
    /**
     * The GM calls for the save; failing it offers the wound rather than
     * imposing one, and the blow that caused it rides along so the wound is
     * rolled on the attacker's table and against the right anatomy.
     */
    trauma: {
        name: "Trauma Save",
        fields: ["damage", "attacker", "woundTable"],
        formula: "2d6 + @con + @trauma",
        dc: TRAUMA_DC,
        data: (actor) => ({ con: attributeMod(actor, "con"), trauma: traumaBonus(actor) })
    },
    /**
     * The player rolls their attack against the opponent's written Defence.
     * The opponent never rolls; see systems/contest.
     */
    attack: {
        name: "Attack Roll",
        fields: ["opponent", "weaponType", "description"],
        formula: "2d6 + @attack",
        data: (actor) => ({ attack: attackTotal(actor) })
    },
    /**
     * The player rolls their defence against the opponent's written Attack.
     * This is how a monster attacks: by the player rolling.
     */
    defense: {
        name: "Defence Roll",
        fields: ["opponent", "weaponType", "description"],
        formula: "2d6 + @defense",
        data: (actor, { weaponType = "melee" } = {}) => ({
            defense: defenseModifier(actor?.system ?? {}, weaponType)
        })
    },
    recon: {
        name: "Recon Check",
        fields: ["location"],
        rolls: "recon"
    },
    /**
     * Rolled for the NPC, about the NPC. The character asked for is the one
     * doing the talking, so their Charisma, their standing and whatever their
     * features are worth with this audience are the modifier -- never the
     * roll. See systems/reaction for why that distinction is the point.
     */
    reaction: {
        name: "Reaction Roll",
        fields: ["audience", "situation"],
        formula: "2d6 + @speaker + @situation + @audience",
        data: (actor, { situation = 0, audience = "" } = {}) => {
            const speaker = speakerModifier(actor);
            return {
                speaker: speaker.cha + speaker.standing - speaker.wounds,
                situation: Number(situation) || 0,
                audience: audienceBonus(actor, audience).value
            };
        }
    },
    /**
     * Rolled against the creature's own Morale, so the target travels with
     * the request rather than being a DC the GM types. Over the score and
     * they break.
     */
    morale: {
        name: "Morale Check",
        fields: ["trigger", "modifier", "score"],
        formula: "2d6",
        data: () => ({})
    }
});

export function rollType(type) {
    return ROLL_TYPES[type] ?? null;
}

/** The types a request dialog offers, in the order they are declared. */
export function rollTypeOptions() {
    return Object.entries(ROLL_TYPES).map(([key, config]) => ({
        key,
        name: config.name,
        fields: config.fields ?? []
    }));
}

/** Whether a type wants a given input. Drives which groups the dialog shows. */
export function usesField(type, field) {
    return (rollType(type)?.fields ?? []).includes(field);
}

/**
 * What to roll for one actor, or null for a type that rolls itself. Keeping
 * this separate from the rolling is what lets the sums be checked without
 * dice.
 */
export function rollSpec(type, actor, params = {}) {
    const config = rollType(type);
    if (!config || config.rolls) return null;
    return { formula: config.formula, data: config.data(actor, params) };
}

/**
 * Which attribute a request leans on, whatever its formula looks like.
 *
 * The conditions in systems/conditions reach a roll through its attribute, so
 * something has to say that a firearm attack is Dexterity's problem and a
 * trauma save is Constitution's. A type that is nobody's own nerve -- morale,
 * which is rolled for troops rather than by the character -- answers null and
 * is left alone.
 *
 * @param {string} type
 * @param {object} [params]
 * @returns {string|null}
 */
export function attributeForRoll(type, params = {}) {
    switch (type) {
        case "attribute":
        case "save":
            return String(params.attribute ?? "").toLowerCase() || null;
        case "skill":
            return SKILL_ATTRS[params.skill] ?? "cha";
        case "initiative":
        case "defense":
            return "dex";
        case "trauma":
            return "con";
        case "attack":
            // A blade is strength's to swing; a trigger is not.
            return ["ranged", "firearm", "explosive"].includes(params.weaponType) ? "dex" : "str";
        case "recon":
            return "wis";
        case "reaction":
            return "cha";
        default:
            return null;
    }
}

/**
 * Whether a total passed. A type can carry its own target -- a trauma save is
 * always against 10 -- and the GM can name one for anything else.
 */
export function succeeded(type, total, params = {}) {
    const dc = rollType(type)?.dc ?? (params.target ? Number(params.target) : null);
    if (!Number.isFinite(dc) || dc === null) return undefined;
    return Number(total) >= dc;
}

/** The damage a trauma save is being made against, never below one. */
export function requestDamage(params = {}) {
    const damage = Math.floor(Number(params.damage));
    return Number.isFinite(damage) && damage > 0 ? damage : 1;
}

/**
 * Who has to answer before a request is done.
 *
 * `all` is a roll each -- everyone saves against the gas. `any` is a question
 * put to the party: somebody get the door open, and whoever is best placed
 * picks it up. Without `any` the GM has to guess in advance which character
 * will try, which is the referee making the players' decision for them.
 */
export const FULFILMENT = Object.freeze({ ALL: "all", ANY: "any" });

export const FULFILMENT_LABELS = Object.freeze({
    all: "Everyone rolls",
    any: "Any one of them"
});

export function normaliseFulfilment(value) {
    return value === FULFILMENT.ANY ? FULFILMENT.ANY : FULFILMENT.ALL;
}

/** One type or several, always as a list of keys this system knows. */
export function normaliseTypes(types) {
    const list = (Array.isArray(types) ? types : [types])
        .map(type => String(type ?? ""))
        .filter(type => Boolean(ROLL_TYPES[type]));
    return list.length ? [...new Set(list)] : ["attribute"];
}

/**
 * Every input the offered types want, each asked for once.
 *
 * A request that offers a save *or* a skill check needs both the attribute
 * and the skill, because which one matters depends on what the player picks.
 */
export function fieldsForTypes(types) {
    const seen = [];
    for (const type of normaliseTypes(types)) {
        for (const field of rollType(type)?.fields ?? []) {
            if (!seen.includes(field)) seen.push(field);
        }
    }
    return seen;
}

/**
 * Whether this viewer is kept from the answer.
 *
 * Subtlety used to be a property of the KIND of roll: a table in
 * dice/subtle-roll-policy said Wisdom, Intellect, Charisma and Stealth were
 * always hidden and everything else never was. That is a ruling about a
 * particular table's style baked into the system, and it was wrong as often
 * as it was right -- a Wisdom check to remember a name has nothing to hide,
 * and a Strength check to force a door quietly has everything.
 *
 * It belongs to the moment instead, so the GM says so when they call for
 * the roll.
 */
export function hidesResult(request, viewer = {}) {
    return Boolean(request?.subtle) && !viewer?.isGM;
}

/** Whether the request has been answered. */
export function isComplete(request) {
    const answered = request?.results?.size ?? 0;
    if (normaliseFulfilment(request?.fulfilment) === FULFILMENT.ANY) return answered >= 1;
    return answered >= (request?.actorIds?.length ?? 0);
}

/**
 * Whether a user may roll for an actor.
 *
 * Requests are executed on the GM's client, because that is where the request
 * lives -- so ownership has to be asked about the user who clicked rather
 * than about whoever is running the code.
 */
export function mayRollFor(actor, user) {
    if (!actor || !user) return false;
    if (user.isGM) return true;
    return Boolean(actor.testUserPermission?.(user, "OWNER"));
}
