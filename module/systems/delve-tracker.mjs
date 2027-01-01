/**
 * The delve clock in a running game.
 *
 * The rules in systems/delve know nothing about Foundry; the carousing rules
 * are in systems/downtime. This is the adapter: it keeps the clock in a world
 * setting, rolls the encounter die when one falls due, burns lit torches, and
 * says what is owed.
 *
 * Kept deliberately small. The GM presses one button -- a turn passed -- and
 * everything that follows from ten minutes happens.
 */

import { CAROUSE_TIERS, affordCarouse, availableActions, tierFor } from "./downtime.mjs";
import { TURN_KINDS, advance, clockReading, newDelve, overdue } from "./delve.mjs";
import { RESETS } from "./tracks.mjs";
import { resetTracks } from "./tracks-tracker.mjs";
import { firePrompt } from "./prompts.mjs";

const SETTING = "delveClock";
const gm = () => ChatMessage.getWhisperRecipients("GM").map(user => user.id);

const read = () => {
    try {
        return game.settings.get("glog2d6", SETTING) ?? newDelve();
    } catch {
        return newDelve();
    }
};

const write = state => game.settings.set("glog2d6", SETTING, state);

/** Every lit torch burns one. */
async function burnLight() {
    const burned = [];
    for (const actor of game.actors ?? []) {
        if (!actor.system?.torch?.lit) continue;
        const torch = actor.items?.get(actor.system.torch.activeTorchId);
        if (!torch?.system?.duration?.enabled) continue;

        const left = Math.max(0, Number(torch.system.duration.remaining) - 1);
        await torch.update({ "system.duration.remaining": left });
        burned.push(`${actor.name}: ${torch.name}, ${left} left${left ? "" : " — out"}`);
        if (!left) await actor.update({ "system.torch.lit": false, "system.torch.activeTorchId": null });
    }
    return burned;
}

/** Spend a turn and report what it cost. */
export async function passTurn({ kind = "move", noisy = false } = {}) {
    const step = advance(read(), { kind, noisy });
    await write(step.state);

    const lines = [`<div class="mb-2"><b>Turn ${step.turn}</b> — ${clockReading(step.state).clock} underground.</div>`];

    if (step.encounterDue) {
        const roll = await new Roll("1d6").evaluate();
        const table = game.tables?.getName("Umberhall Encounters") ?? null;
        lines.push(`<div class="mb-2">Encounter check: <b>${roll.total}</b>${table ? "" : " (1–2 is something)"}</div>`);

        const burned = await burnLight();
        if (burned.length) lines.push(`<div class="text-small text-muted">${burned.join("<br>")}</div>`);
    }

    if (step.noiseCheck) {
        const roll = await new Roll("1d6").evaluate();
        lines.push(`<div class="mb-2">Noise: <b>${roll.total}</b> — 1–2 and something heard it, arriving in 1d6 rounds. No light burns for this.</div>`);
    }

    if (overdue(step.state)) {
        lines.push(`<div class="text-small text-muted">They have gone six turns without a rest. Deprived until they take one.</div>`);
    }

    await ChatMessage.create({ whisper: gm(), speaker: { alias: "The Delve" }, content:
        `<div class="section p-10 border-primary">${lines.join("")}</div>` });

    if (step.encounterDue) await firePrompt("encounter", { note: "An encounter check just came due." });
    return step;
}

/** Start again: a new delve, a clean clock. */
export async function resetDelve() {
    await write(newDelve());

    // A delve ending is what "resets each delve" was always waiting for.
    await resetTracks(RESETS.DELVE);
    await ChatMessage.create({ whisper: gm(), speaker: { alias: "The Delve" }, content:
        `<div class="section p-10 border-primary"><b>The clock is back to zero.</b></div>` });
}

/** Where the clock stands. */
export async function showClock() {
    const reading = clockReading(read());
    await ChatMessage.create({ whisper: gm(), speaker: { alias: "The Delve" }, content:
        `<div class="section p-10 border-primary">
            <h3 class="text-primary mb-8">Turn ${reading.turn} — ${reading.clock}</h3>
            <div class="mb-2">${reading.untilCheck} turn(s) to the next encounter check.</div>
            <div class="mb-2">${reading.restOverdue ? "A rest is overdue." : `${reading.untilRest} turn(s) before a rest is owed.`}</div>
        </div>` });
}

/**
 * Carouse: spend real money and find out what the town thinks of you now.
 *
 * Deliberately a roll with a spend attached rather than a free table pull.
 * The spend is what makes it a downtime decision instead of a flourish.
 */
export async function carouse(actor, tierKey = "properly") {
    const table = CONFIG.GLOG?.CAROUSING ?? [];
    if (!table.length) return ui.notifications.warn("No carousing table loaded.");

    const purse = Number(actor?.system?.wealth?.silver ?? 0) + Number(actor?.system?.wealth?.hauled ?? 0);
    const { tier, afford, spend } = affordCarouse(purse, tierKey);
    if (!afford) return ui.notifications.warn(`${actor.name} cannot cover ${tier.silver} silver.`);

    const roll = await new Roll("1d20").evaluate();
    const index = Math.max(1, Math.min(table.length, roll.total + tier.bonus));
    const entry = table.find(row => row.roll === index) ?? table[index - 1];

    // Spend the loose silver first, then eat into what was carried out.
    const loose = Math.min(spend, Number(actor.system.wealth?.silver ?? 0));
    await actor.update({
        "system.wealth.silver": Number(actor.system.wealth?.silver ?? 0) - loose,
        "system.wealth.hauled": Math.max(0, Number(actor.system.wealth?.hauled ?? 0) - (spend - loose))
    });

    await ChatMessage.create({ content:
        `<div class="section p-10 border-primary">
            <h3 class="text-primary mb-8">${actor.name} carouses ${tier.label.toLowerCase()}</h3>
            <div class="text-small text-muted mb-8">${spend} silver gone. Rolled ${roll.total}${tier.bonus ? ` ${tier.bonus > 0 ? "+" : ""}${tier.bonus}` : ""} \u2192 ${index}.</div>
            <div>${entry.result}</div>
        </div>` });
    return entry;
}

/** What this character could do with a phase. */
export async function showDowntime(actor) {
    const rows = availableActions(actor?.system ?? {}).map(action => `
        <div class="p-4 mb-4 section${action.available ? "" : " text-muted"}">
            <div class="text-bold">${action.label}${action.available ? "" : ` — ${action.because}`}</div>
            <div class="text-small text-muted">${action.note}</div>
        </div>`).join("");

    await ChatMessage.create({ whisper: gm(), content:
        `<div class="section p-10 border-primary">
            <h3 class="text-primary mb-8">Downtime: ${actor?.name ?? "the party"}</h3>
            ${rows}
            <div class="text-small text-muted">Carousing: ${CAROUSE_TIERS.map(t => `${t.label} ${t.silver}s`).join(" \u00b7 ")}</div>
        </div>` });
    await firePrompt("downtime", { note: "Downtime. Things that only happen between delves." });

    // Downtime for this character clears this character's downtime tracks:
    // favours called in, doses used up.
    await resetTracks(RESETS.DOWNTIME, actor ? [actor] : null);
}

export function initDelve() {
    game.settings.register("glog2d6", SETTING, {
        scope: "world", config: false, type: Object, default: newDelve()
    });

    game.glog2d6 ??= {};
    game.glog2d6.delve = {
        turn: options => passTurn(options),
        kinds: TURN_KINDS,
        tiers: CAROUSE_TIERS,
        reset: () => resetDelve(),
        clock: () => showClock(),
        carouse: (actor, tier) => carouse(actor, tier),
        downtime: actor => showDowntime(actor),
        tierFor
    };
}
