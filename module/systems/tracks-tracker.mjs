/**
 * Making a track's reset scope mean something.
 *
 * `systems/tracks` has always said when each track resets -- "Resets each
 * scene", "Resets in downtime" -- and the sheet has always printed it. But
 * nothing ever cleared one, so the line was a caption describing an intent
 * rather than a rule, and a Lieutenant's Expendables quietly carried across
 * every scene of a campaign. This is the adapter that makes the caption true.
 *
 * The rules stay pure: `tracksToReset` decides what a moment clears and what
 * it stood at, and everything Foundry-shaped lives here.
 *
 * A reset is announced rather than silent. A track is a number the table was
 * already failing to remember; clearing it without a word would be a second
 * way to lose it.
 */

import { RESETS, tracksToReset } from "./tracks.mjs";
import { partyActors } from "./prompts.mjs";

/** The GM, for a whisper. */
const gm = () => ChatMessage.getWhisperRecipients("GM");

const SCOPE_LABELS = Object.freeze({
    [RESETS.SCENE]: "The scene ends",
    [RESETS.DELVE]: "The delve ends",
    [RESETS.DOWNTIME]: "Downtime"
});

/**
 * Clear every track of this scope, across these characters.
 *
 * @param {string} scope one of systems/tracks RESETS
 * @param {Actor[]} [actors] who to clear; the party by default
 * @returns {number} how many tracks were cleared
 */
export async function resetTracks(scope, actors = null) {
    if (!scope || scope === RESETS.NEVER) return 0;

    const lines = [];
    let cleared = 0;

    for (const actor of actors ?? partyActors()) {
        const due = tracksToReset(actor, scope);
        if (!due.length) continue;

        // One update for the actor, not one per feature: a character with
        // four Expendables and three scars should not fire seven writes.
        await actor.updateEmbeddedDocuments("Item", due.map(entry => ({
            _id: entry.id,
            "system.track.enabled": true,
            "system.track.value": 0
        })));

        cleared += due.length;
        lines.push(`<div class="mb-2"><b>${actor.name}</b>: ${due
            .map(entry => `${entry.label} (was ${entry.from})`).join(", ")}</div>`);
    }

    if (!cleared) return 0;

    await ChatMessage.create({
        whisper: gm(),
        speaker: { alias: "Trackers" },
        content: `<div class="section p-10 border-primary">
            <h3 class="text-primary mb-8">${SCOPE_LABELS[scope] ?? "Reset"}</h3>
            ${lines.join("")}
        </div>`
    });

    return cleared;
}

/**
 * A fight ending is the only thing this system has that means "scene over".
 *
 * It is not a perfect match -- scenes end without a fight, and the GM can
 * clear those by hand -- but it is the one moment the software can see, and
 * a track that resets each scene is wrong more often if it never resets at
 * all than if it resets a little late.
 */
export function initTracks() {
    Hooks.on("deleteCombat", async () => {
        if (!game.user?.isGM) return;
        await resetTracks(RESETS.SCENE);
    });
}
