/**
 * The adapter for systems/conditions: notice when one lands, and say so.
 *
 * A condition is derived, not stored, so nothing would ever announce it. That
 * matters more here than for most derived data: the moment a Constitution
 * reaches 0 is a moment the whole table should feel, and a quietly appearing
 * badge on one sheet is not that. The rules stay in conditions.mjs; this file
 * only watches documents and writes chat.
 */

import { CONDITIONS_BY_KEY, conditionKeys, newlyAcquired } from "./conditions.mjs";

/** Where the last known set is kept, so only changes are announced. */
const FLAG_SCOPE = "glog2d6";
const FLAG_KEY = "conditions";

/** What an actor was under when we last looked. */
function remembered(actor) {
    const stored = actor?.getFlag?.(FLAG_SCOPE, FLAG_KEY);
    return Array.isArray(stored) ? stored : [];
}

/**
 * Announce a condition the way it deserves: the rule as written, then what the
 * table does about it.
 */
async function announce(actor, condition) {
    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="section p-10 border-danger">
            <h3 class="text-danger mb-8">${actor.name} is ${condition.name}</h3>
            <div class="text-small mb-8">${condition.description}</div>
            <div class="text-small text-muted">
                <strong>${condition.attribute.toUpperCase()} 0.</strong> ${condition.effect}
            </div>
        </div>`,
        flags: { glog2d6: { condition: condition.key, actorId: actor.id } }
    });
}

/**
 * Compare what an actor is under now against what they were under, announce
 * whatever is new, and remember the result.
 *
 * Only the GM writes, so four connected clients do not post the same card four
 * times.
 *
 * @param {Actor} actor
 * @returns {Promise<object[]>} The conditions that were newly announced.
 */
export async function syncConditions(actor) {
    if (!actor || actor.type !== "character") return [];
    if (!game.user?.isGM) return [];

    const current = conditionKeys(actor.system?.attributes ?? {});
    const before = remembered(actor);
    if (current.length === before.length && current.every((key, i) => key === before[i])) return [];

    const fresh = newlyAcquired(before, current);
    for (const condition of fresh) await announce(actor, condition);

    // Recoveries are worth a line too, but a quiet one: getting a point of an
    // attribute back is good news and does not need a banner.
    const lifted = before.filter(key => !current.includes(key));
    if (lifted.length) {
        const names = lifted.map(key => CONDITIONS_BY_KEY[key]?.name).filter(Boolean).join(", ");
        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor }),
            content: `<div class="text-small text-success">${actor.name} is no longer ${names}.</div>`
        });
    }

    await actor.setFlag(FLAG_SCOPE, FLAG_KEY, current);
    return fresh;
}

/** Register the hooks and the console handle. */
export function initConditions() {
    // Attributes move through updates to the actor and through wounds, which
    // are items, so both ends have to be watched.
    Hooks.on("updateActor", (actor) => { syncConditions(actor); });
    for (const hook of ["createItem", "updateItem", "deleteItem"]) {
        Hooks.on(hook, (item) => { if (item?.actor) syncConditions(item.actor); });
    }

    game.glog2d6 ??= {};
    game.glog2d6.conditions = {
        sync: syncConditions,
        all: CONDITIONS_BY_KEY,
        of: (actor) => conditionKeys(actor?.system?.attributes ?? {})
    };
}
