/**
 * Morale: whether a creature keeps fighting.
 *
 * Without this, every fight is a commitment to mutual extermination, so a
 * sensible party never starts one and combat quietly stops happening. Morale
 * gives violence a known exit. Most fights should end in flight, surrender or
 * parley, and the thing that ran away is an NPC who remembers them.
 *
 * The GM rolls 2d6 against the creature's Morale. Over it and they break. The
 * triggers matter as much as the roll: a check nobody remembers to make is the
 * same as no rule at all, so the triggers are named here and the combat
 * tracker can ask for them.
 *
 * Pure: no Foundry globals.
 */

/** What a Morale score means, for the GM writing one on a stat block. */
export const MORALE_GUIDE = Object.freeze([
    { score: 2, label: "Will not fight", example: "Servants, the pressed, anything that has already decided to live." },
    { score: 5, label: "Shaky", example: "Bandits a long way from home, conscripts, hungry animals." },
    { score: 7, label: "Ordinary", example: "The default. Soldiers, guards, a predator in its own ground." },
    { score: 9, label: "Steady", example: "Veterans, household troops, anything defending its young." },
    { score: 11, label: "Fanatic", example: "Zealots, the sworn, a thing that believes it cannot lose." },
    { score: 12, label: "Never breaks", example: "Mindless, bound, or already dead. Do not roll." }
]);

export const DEFAULT_MORALE = 7;

/**
 * When to check. Once per trigger per side per fight, which is what keeps it
 * from becoming a roll every round.
 */
export const MORALE_TRIGGERS = Object.freeze([
    { key: "first-blood", label: "First casualty on their side", note: "The moment one of them goes down." },
    { key: "half", label: "Reduced to half strength", note: "Counted in bodies, not hit points." },
    { key: "leader", label: "Their leader falls or flees", note: "Check at a penalty if the party saw it happen." },
    { key: "terror", label: "Something frightening happens", note: "Magic they cannot answer, a weapon they cannot match." },
    { key: "alone", label: "Last one standing", note: "Almost nothing passes this." }
]);

/** How a side that broke gets out. */
export const BREAK_RESULTS = Object.freeze([
    { key: "rout", label: "Rout", summary: "They run, dropping what slows them. They do not stop at the door." },
    { key: "withdraw", label: "Fighting withdrawal", summary: "They give ground together, still armed, and will be somewhere else later." },
    { key: "surrender", label: "Surrender", summary: "They throw down and expect terms. They are now a problem with opinions." },
    { key: "parley", label: "Parley", summary: "They want to talk. Roll reaction for what they open with." }
]);

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/** A creature's Morale, defaulting to ordinary when nobody wrote one. */
export function moraleScore(actor) {
    const written = actor?.system?.morale;
    const score = Number(written?.value ?? written);
    return Number.isFinite(score) && score > 0 ? score : DEFAULT_MORALE;
}

/**
 * Who, on the party's side, is talking the hirelings round.
 *
 * Field Promoted is worth +2 on morale rolls for enlisted men, hirelings and
 * desperate people, which only means anything once morale is rolled at all.
 */
export function leadershipBonus(actor) {
    const held = (actor?.items ?? [])
        .filter(item => item?.type === "feature" && item?.system?.active)
        .map(item => String(item.name ?? ""));
    return held.some(name => name.includes("Field Promoted")) ? 2 : 0;
}

/**
 * Resolve a check. Rolling *over* the score breaks; 12 always breaks and 2
 * always holds, so no modifier makes a side unbreakable or hopeless.
 */
export function moraleCheck({ total = 0, score = DEFAULT_MORALE, modifier = 0 } = {}) {
    const roll = num(total);
    const against = num(score) + num(modifier);
    const broke = roll === 12 ? true : roll === 2 ? false : roll > against;
    return {
        total: roll,
        score: num(score),
        modifier: num(modifier),
        against,
        broke,
        held: !broke,
        label: broke ? "Breaks" : "Holds",
        summary: broke
            ? "They are done. Pick how they get out, and remember who ran."
            : "They stay in it, and they have now seen what the party will do."
    };
}

/** Whether a creature is worth rolling for at all. */
export function checksMorale(actor) {
    return moraleScore(actor) < 12;
}
