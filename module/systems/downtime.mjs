/**
 * Downtime: where the haul turns into something.
 *
 * The rules reference a downtime phase twice -- a wound removed per phase, a
 * lost Autochthonous Spell recovered on a 1-in-6 -- and never define one. So
 * there was nowhere for gold to go, no way for standing to accrue, and no
 * turn in which the world moved while the party was away. Wizard's Tower,
 * Windfall, Legend and the Doom quests are all written against a phase that
 * did not exist.
 *
 * Carousing is the part that earns its keep. Per word written, a carousing
 * table does more to make a setting feel inhabited than anything else you
 * can build: the party spends real money, rolls, and comes back with a
 * rumour, a contact, an enemy or a problem that nobody authored.
 *
 * Pure: no Foundry globals.
 */

/** What can be done with a phase. One each, unless the GM says otherwise. */
export const DOWNTIME_ACTIONS = Object.freeze([
    {
        key: "bank", label: "Bank the haul",
        note: "Silver carried out becomes experience, and is spent doing it."
    },
    {
        key: "recover", label: "Heal a wound",
        note: "One per phase. Sitting an adventure out heals another."
    },
    {
        key: "carouse", label: "Carouse",
        note: "Spend, roll, and find out what the town thinks of you now."
    },
    {
        key: "requisition", label: "Requisition",
        note: "Paperwork, favours and the quartermaster. The Adjutant's phase."
    },
    {
        key: "build", label: "Build or buy",
        note: "A tower, a floor of one, a laboratory, a workshop, a bribe that keeps."
    },
    {
        key: "pursue", label: "Pursue",
        note: "A Doom, a Legendary Hunt, a Heist of the Century, a debt, a name."
    },
    {
        key: "recruit", label: "Recruit",
        note: "Hire, re-hire, or make good with the ones who ran."
    },
    {
        key: "legend", label: "Write the Legend",
        note: "One line about what you did. This is the only record anyone keeps."
    }
]);

/** What carousing costs, and what it is worth. */
export const CAROUSE_TIERS = Object.freeze([
    { key: "quiet", label: "Quietly", silver: 50, bonus: -1, note: "A back room and no witnesses." },
    { key: "properly", label: "Properly", silver: 200, bonus: 0, note: "The usual. People will remember." },
    { key: "ruinously", label: "Ruinously", silver: 500, bonus: 2, note: "They will talk about this for a season." }
]);

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

export function tierFor(key) {
    return CAROUSE_TIERS.find(tier => tier.key === key) ?? CAROUSE_TIERS[1];
}

/** Whether there is enough on hand, and what is left after. */
export function affordCarouse(silver, key) {
    const tier = tierFor(key);
    const held = Math.max(0, Math.floor(num(silver)));
    return {
        tier,
        afford: held >= tier.silver,
        spend: Math.min(held, tier.silver),
        remaining: Math.max(0, held - tier.silver)
    };
}

/**
 * A phase's worth of actions, with what each one still needs.
 *
 * Returned as data so the GM's panel can grey out what cannot be done yet
 * rather than offering it and failing.
 */
export function availableActions(system = {}) {
    const hauled = num(system?.wealth?.hauled);
    const silver = num(system?.wealth?.silver) + hauled;
    const wounds = num(system?.wounds?.count);

    return DOWNTIME_ACTIONS.map(action => {
        if (action.key === "bank") return { ...action, available: hauled > 0, because: "Nothing carried out." };
        if (action.key === "recover") return { ...action, available: wounds > 0, because: "No wounds to heal." };
        if (action.key === "carouse") {
            return { ...action, available: silver >= CAROUSE_TIERS[0].silver, because: "Not enough to spend." };
        }
        return { ...action, available: true, because: "" };
    });
}

/** How many phases a stretch of downtime is worth. */
export function phasesFor(days) {
    return Math.max(1, Math.floor(num(days) / 7));
}
