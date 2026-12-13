/**
 * What the floating feature bar shows, and whose.
 *
 * Pure: no Foundry globals, so the two questions worth getting right -- which
 * actor is in focus, and which of their features belong in a row -- are
 * testable without a running client. The window, the dragging and the
 * tooltips are the adapter over this.
 */

import { featureBadge, isScar } from "./sheet-readouts.mjs";

/** Foundry's ownership levels, named where they are used as rules. */
export const OBSERVER = 2;

/**
 * Whose features to show.
 *
 * Selecting a token requires ownership -- a player cannot click a token they
 * merely observe -- so selection alone would only ever show a player their
 * own character. Targeting is the half of the pair that works from both ends
 * of the table, which is why the contest system reads it too; and falling
 * back to the user's own character keeps the bar from being empty for no
 * reason.
 *
 * @param {object} focus
 * @param {object[]} [focus.controlled] actors of the tokens under control
 * @param {object[]} [focus.targeted]   actors of the tokens being targeted
 * @param {object}   [focus.assigned]   the user's own character
 * @returns {object|null}
 */
export function focusedActor({ controlled = [], targeted = [], assigned = null } = {}) {
    return [...controlled].find(Boolean)
        ?? [...targeted].find(Boolean)
        ?? assigned
        ?? null;
}

/**
 * Whether this user may read that actor's features.
 *
 * UI only, and deliberately so: Foundry sends actor data to every client
 * whatever their permission, unlike the journal pages the quest log hides
 * behind ownership. This keeps the bar from showing what a player has no
 * business reading; it does not keep them from the console.
 */
export function mayRead(actor, user) {
    if (!actor || !user) return false;
    if (user.isGM) return true;
    return Boolean(actor.testUserPermission?.(user, OBSERVER));
}

/**
 * The features that belong in the row: what this character can do right now.
 *
 * Scars are feature items too -- history kept as an inactive feature -- so a
 * veteran's bar would fill with what has been done to them before it showed
 * anything they can do about it.
 */
export function barFeatures(items = []) {
    return [...items]
        .filter(item => item?.type === "feature")
        .filter(item => item?.system?.active)
        .filter(item => !isScar(item))
        .map(item => ({
            id: item.id,
            name: item.name ?? "",
            description: String(item.system?.description ?? "").trim(),
            badge: featureBadge(item)
        }));
}

/**
 * Everything the bar needs, or null when there is nothing to show.
 *
 * Null rather than an empty bar: a stub floating over the map, naming an
 * actor and listing nothing, is worse than no bar at all.
 */
export function featureBarView(actor, user) {
    if (!mayRead(actor, user)) return null;

    const features = barFeatures(actor.items ?? []);
    if (!features.length) return null;

    return { actorId: actor.id, name: actor.name ?? "", features };
}
