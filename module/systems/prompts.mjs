/**
 * Telling players their features apply, at the moment they apply.
 *
 * The rules in systems/feature-triggers know nothing about Foundry. This is
 * the adapter: it finds the party, asks which of them have something waiting
 * for this moment, and whispers each of them a card naming it.
 *
 * Whispered, not public: a prompt is a reminder to one player, and a public
 * one would be the referee playing their character for them.
 */

import { TRIGGERS, promptsFor, triggerLabel } from "./feature-triggers.mjs";

/** Characters a player owns -- the party, as far as a prompt is concerned. */
export function partyActors() {
    return [...(game.actors ?? [])].filter(actor => actor?.type === "character" && actor.hasPlayerOwner);
}

/** Who to whisper a card about this actor to: their owners, and the GM. */
function recipients(actor) {
    const owners = (game.users ?? []).filter(user => actor.testUserPermission?.(user, "OWNER"));
    const gms = ChatMessage.getWhisperRecipients("GM");
    return [...new Set([...owners, ...gms].map(user => user.id))];
}

/**
 * Fire a moment.
 *
 * @param {string} trigger one of systems/feature-triggers TRIGGERS
 * @param {object} [options]
 * @param {string} [options.note] what the GM is describing, shown in the card
 * @param {Actor[]} [options.actors] who to consider; the party by default
 * @returns {number} how many players were told
 */
export async function firePrompt(trigger, { note = "", actors = null } = {}) {
    const prompted = promptsFor(actors ?? partyActors(), trigger);
    if (!prompted.length) return 0;

    for (const { actor, features } of prompted) {
        await ChatMessage.create({
            whisper: recipients(actor),
            speaker: { alias: triggerLabel(trigger) },
            content: `<div class="section p-10 border-primary">
                <h3 class="text-primary mb-8">${actor.name}</h3>
                ${note ? `<div class="text-small mb-8">${note}</div>` : ""}
                ${features.map(feature => `
                    <div class="p-4 mb-4 section">
                        <div class="text-bold mb-2">${feature.name}</div>
                        <div class="text-small">${feature.system?.description ?? ""}</div>
                    </div>`).join("")}
                <div class="text-small text-muted">This applies now. Use it or do not.</div>
            </div>`
        });
    }
    return prompted.length;
}

/**
 * The GM's prep answer to "where tonight does this feature become the
 * answer?" -- every moment the party has something riding on, and who.
 */
export async function promptAudit() {
    const actors = partyActors();
    const rows = TRIGGERS.map(trigger => {
        const prompted = promptsFor(actors, trigger.key);
        if (!prompted.length) return "";
        const who = prompted
            .map(({ actor, features }) => `<b>${actor.name}</b>: ${features.map(f => f.name).join(", ")}`)
            .join("<br>");
        return `<div class="p-4 mb-4 section">
            <div class="text-bold mb-2">${trigger.label}</div>
            <div class="text-small text-muted mb-2">${trigger.note}</div>
            <div class="text-small">${who}</div>
        </div>`;
    }).filter(Boolean).join("");

    await ChatMessage.create({
        whisper: ChatMessage.getWhisperRecipients("GM"),
        content: `<div class="section p-10 border-primary">
            <h3 class="text-primary mb-8">What this party is waiting for</h3>
            ${rows || "<div class=\"text-small text-muted\">Nothing in the party is waiting on a moment.</div>"}
            <div class="text-small text-muted">Build one of these into tonight and somebody's sheet comes alive.</div>
        </div>`
    });
}

/** Register the prompt API and the moments that fire on their own. */
export function initPrompts() {
    game.glog2d6 ??= {};
    game.glog2d6.prompt = (trigger, options) => firePrompt(trigger, options);
    game.glog2d6.promptAudit = () => promptAudit();
    game.glog2d6.triggers = TRIGGERS;
}
