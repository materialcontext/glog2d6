/**
 * Whether a roll is subtle, and whether a critical result reveals it.
 *
 * There used to be a table here saying which KINDS of roll were hidden:
 * Wisdom, Intellect, Charisma and Stealth always, everything else never. It
 * was a particular table's house style written into the system, and it was
 * wrong about as often as it was right -- a Wisdom check to remember a name
 * has nothing to hide, and a Strength check to force a door quietly has
 * everything. Worse, it fired on rolls the player made from their own sheet,
 * where nobody had asked for secrecy at all.
 *
 * Subtlety is a property of the moment, so the GM chooses it when they call
 * for the roll. A roll made from the sheet is public.
 *
 * This is a pure function -- no side effects, safe to call anywhere.
 */

const SUBTLE_NOTIFICATIONS = {
    stealth:   (name) => `${name} moves carefully...`,
    wisdom:    (name) => `${name} takes in their surroundings...`,
    intellect: (name) => `${name} tries to recall something...`,
    social:    (name) => `${name} makes their case...`,
};

export class SubtleRollPolicy {
    /**
     * @param {Actor} actor
     * @param {string} rollContext  names the kind of roll, for notification text
     * @param {object} [options]
     * @param {boolean} [options.requested] the GM asked for this one to be hidden
     * @returns {{ subtle: boolean, revealOnCritical: boolean, reason: string|null }}
     */
    static resolve(actor, rollContext, { requested = false } = {}) {
        const defaultSubtle = Boolean(requested);

        // Stalker sees their own stealth roll even when the GM asked for a
        // hidden one. The feature says the character always knows how
        // quietly they moved, and a GM's blanket choice for the table should
        // not quietly cancel a class feature someone spent a template on.
        if (rollContext === 'stealth') {
            const hasStalker = actor.items.some(i =>
                i.type === 'feature' &&
                i.name === 'Stalker' &&
                i.system.active
            );
            if (hasStalker) {
                return { subtle: false, revealOnCritical: false, reason: 'Stalker' };
            }
        }

        return {
            subtle: defaultSubtle,
            revealOnCritical: defaultSubtle, // only meaningful when subtle is true
            reason: null
        };
    }

    /**
     * Returns the public notification text for a subtle roll.
     * This is posted to all players so the table knows a roll occurred.
     *
     * @param {string} actorName
     * @param {string} rollContext
     * @returns {string}
     */
    static getNotification(actorName, rollContext) {
        const fn = SUBTLE_NOTIFICATIONS[rollContext] ?? ((name) => `${name} acts...`);
        return fn(actorName);
    }
}
