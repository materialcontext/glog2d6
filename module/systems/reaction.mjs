/**
 * The reaction roll: how a creature feels about the party before anyone acts.
 *
 * This is a roll the GM makes *for the NPC*, not a social skill the player
 * presents. That distinction is the whole point of it. A persuasion check asks
 * how good the character is; a reaction roll asks what the world already
 * thought, and the referee finds out at the same moment the table does.
 *
 * The party's side of it is a modifier, not the roll: the spokesman's Charisma,
 * their standing (a Reputation feature), and whatever the situation is worth.
 * Features that bend reaction for a particular audience -- Field Promoted with
 * enlisted men, Reputation for Mercy with soldiers -- add here too, through
 * `audience`.
 *
 * Pure: no Foundry globals. The bands and the arithmetic are testable alone.
 */

/**
 * The 2d6 bands. Open at both ends so a heavily modified roll still lands
 * somewhere: anything at or below 2 is the worst outcome, anything at or
 * above 12 the best.
 */
export const REACTION_BANDS = Object.freeze([
    {
        key: "hostile", max: 2, label: "Hostile",
        summary: "Attacks, or does the nearest thing to attacking that it can.",
        hint: "No negotiation from this. It has already decided."
    },
    {
        key: "unfriendly", max: 5, label: "Unfriendly",
        summary: "Wants them gone. Threatens, refuses, raises the alarm, names a price nobody would pay.",
        hint: "A real concession might move this one band. Nothing less will."
    },
    {
        key: "uncertain", max: 8, label: "Uncertain",
        summary: "Wary and undecided. Will talk, will not commit, and is watching what they do next.",
        hint: "This is where play happens. What the party does now decides it."
    },
    {
        key: "amenable", max: 11, label: "Amenable",
        summary: "Interested. Will deal, guide, trade or let them pass, on terms.",
        hint: "Wants something in return, and will say what if asked."
    },
    {
        key: "helpful", max: Infinity, label: "Helpful",
        summary: "Takes their side for now. Offers what it has, including things nobody asked for.",
        hint: "Not loyalty. Goodwill, which can be spent and can be lost."
    }
]);

/** Standard situational modifiers, offered in the dialog so they get used. */
export const REACTION_MODIFIERS = Object.freeze([
    { key: "none", label: "Nothing in particular", value: 0 },
    { key: "gift", label: "Offered a gift or tribute", value: 2 },
    { key: "courteous", label: "Approached openly and courteously", value: 1 },
    { key: "intruding", label: "Caught intruding, or trespassing", value: -1 },
    { key: "armed", label: "Weapons drawn", value: -2 },
    { key: "bloodied", label: "Visibly come from killing its kind", value: -4 }
]);

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/** Which band a total falls in. */
export function reactionBand(total) {
    const score = num(total);
    return REACTION_BANDS.find(band => score <= band.max) ?? REACTION_BANDS.at(-1);
}

/**
 * The party's side of the roll, as one number.
 *
 * `cha` is the spokesman's modifier, `standing` their recorded reaction bonus
 * (a Reputation feature writes this), `situation` whatever the GM picked, and
 * `audience` the bonus a feature grants against this particular kind of
 * listener. Wounds subtract: a smashed face is worth a point against you, and
 * the wound system already records that as `reactionPenalty`.
 */
export function reactionModifier({ cha = 0, standing = 0, situation = 0, audience = 0, wounds = 0 } = {}) {
    return num(cha) + num(standing) + num(situation) + num(audience) - num(wounds);
}

/** Read the speaking character's own contribution off their sheet. */
export function speakerModifier(actor) {
    const system = actor?.system ?? {};
    return {
        cha: num(system.attributes?.cha?.effectiveMod ?? system.attributes?.cha?.mod),
        standing: num(system.skills?.reaction?.bonus),
        wounds: num(system.wounds?.effects?.reactionPenalty)
    };
}

/**
 * Features that bend a reaction roll for a particular audience.
 *
 * Written against the shipped feature text rather than a tag, because that is
 * how the content spells it today. `audience` is free text the GM types -- the
 * match is deliberately loose, so "enlisted men" and "an enlisted sergeant"
 * both find Field Promoted.
 */
export const AUDIENCE_FEATURES = Object.freeze([
    {
        feature: "Field Promoted", value: 2,
        matches: ["enlisted", "hireling", "soldier", "ranker", "desperate", "common"],
        note: "rough but authentic leadership"
    },
    {
        feature: "Reputation for Mercy", value: 1,
        matches: ["fighter", "soldier", "officer", "warrior", "martial", "captain"],
        note: "they have heard how you treat the beaten"
    },
    {
        feature: "Welcome Guest", value: 1,
        matches: ["lord", "merchant", "host", "noble", "innkeeper"],
        note: "you are expected somewhere, and they can tell"
    },
    {
        feature: "Noble Bearing", value: 0,
        matches: [],
        note: "already counted in your recorded standing"
    }
]);

/**
 * What the speaker's features are worth against this audience, and why.
 *
 * Returns the total and the reasons, because a modifier the table cannot see
 * the reason for is a modifier the table stops trusting.
 */
/**
 * The words a creature answers to, for reaction rolls.
 *
 * A monster carries its own audience tags on its sheet, so the GM does not
 * retype "enlisted, desperate" every time somebody talks to the same guard.
 * Free text, matched on words: `audienceBonus` only asks whether the string
 * contains them.
 *
 * @param {Actor} actor
 * @returns {string}
 */
export function audienceOf(actor) {
    return String(actor?.system?.details?.audience ?? "").trim();
}

/**
 * Work out who is being spoken to, preferring what the GM typed.
 *
 * Without this, a creature's own tags never reach a reaction roll and Field
 * Promoted silently never fires against it -- the Lieutenant's best feature
 * doing nothing, with nothing on screen to say why.
 *
 * @param {string} typed  What the GM wrote in the request, if anything.
 * @param {Actor[]} targets  The creatures being spoken to.
 * @returns {string}
 */
export function resolveAudience(typed, targets = []) {
    const named = String(typed ?? "").trim();
    if (named) return named;

    const tags = targets.map(audienceOf).filter(Boolean);
    return [...new Set(tags.join(", ").split(",").map(t => t.trim()).filter(Boolean))].join(", ");
}

export function audienceBonus(actor, audience = "") {
    const wanted = String(audience).toLowerCase();
    if (!wanted) return { value: 0, reasons: [] };

    const held = new Set(
        (actor?.items ?? [])
            .filter(item => item?.type === "feature" && item?.system?.active)
            .map(item => String(item.name ?? ""))
    );

    const reasons = [];
    let value = 0;
    for (const entry of AUDIENCE_FEATURES) {
        if (!entry.value) continue;
        if (![...held].some(name => name.includes(entry.feature))) continue;
        if (!entry.matches.some(word => wanted.includes(word))) continue;
        value += entry.value;
        reasons.push(`${entry.feature} +${entry.value} (${entry.note})`);
    }
    return { value, reasons };
}

/** The whole result, ready to render. */
export function reactionResult(total, { audience = "", reasons = [] } = {}) {
    const band = reactionBand(total);
    return {
        total: num(total),
        key: band.key,
        label: band.label,
        summary: band.summary,
        hint: band.hint,
        audience: String(audience),
        reasons
    };
}
