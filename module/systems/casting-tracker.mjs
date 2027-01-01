/**
 * The adapter that makes casting time actually cost something.
 *
 * `casting.mjs` holds the arithmetic and the spell system records a held cast,
 * but nothing advanced the countdown, so a three-die spell was announced and
 * then sat there forever. This is the part that ticks.
 *
 * Two things happen to a caster standing still:
 *   - turns pass, and eventually the spell fires
 *   - somebody hits them, and they make an Intelligence check to hold it
 */

import { advanceCast, dropCast, holdCheck, isCasting } from "./casting.mjs";

/** Every actor in the fight with a spell in the air. */
function holdingCasts() {
    return (game.combat?.combatants ?? [])
        .map(c => c.actor)
        .filter(actor => actor && isCasting(actor.system));
}

/**
 * One character's turn has passed, so every held spell is a turn closer.
 *
 * The rules count casting time in turns of the round, not rounds: "a spell
 * cast with 3 magic dice fires after two other characters act". So this ticks
 * on each turn change rather than each round.
 *
 * @returns {Promise<object[]>} The actors whose spells fired.
 */
export async function tickHeldCasts() {
    if (!game.user?.isGM) return [];

    const fired = [];
    for (const actor of holdingCasts()) {
        const { cast, fires } = advanceCast(actor.system.casting);
        await actor.update({ "system.casting": cast });

        if (fires) {
            await actor.spellSystem.fireHeldCast();
            fired.push(actor);
        } else {
            await ChatMessage.create({
                speaker: ChatMessage.getSpeaker({ actor }),
                content: `<div class="text-small text-muted">${actor.name} is still casting
                    ${cast.spellName} &mdash; ${cast.remaining} turn${cast.remaining === 1 ? "" : "s"} to go.</div>`
            });
        }
    }
    return fired;
}

/**
 * Somebody hit the caster. Ask whether they keep hold of it.
 *
 * The check is against the damage taken, which is the one difficulty in this
 * book set by an event rather than by the spell. It is put to the player as a
 * roll request like any other, so the player rolls it themselves.
 *
 * @param {Actor} actor
 * @param {number} damage
 */
export async function askToHold(actor, damage) {
    if (!game.user?.isGM || !isCasting(actor?.system)) return null;

    const { attribute, target } = holdCheck(damage);
    const cast = actor.system.casting;

    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="section p-8 border-warning">
            <div class="text-warning text-bold text-upper">${cast.spellName} &mdash; hold it?</div>
            <div class="text-small">${actor.name} took ${damage} and must make an Intelligence
                check against ${target} to keep hold of the spell. Failing it drops the spell;
                nothing is consumed and every die is refunded.</div>
        </div>`
    });

    return game.glog2d6?.rollRequest?.(
        "attribute",
        [actor.id],
        { attribute, target, description: `Hold ${cast.spellName}` }
    ) ?? null;
}

/**
 * Drop a spell being held, refunding everything.
 *
 * The dice were never rolled -- they are only rolled when the spell fires --
 * so there is nothing to hand back but the caster's turns.
 *
 * @param {Actor} actor
 */
export async function dropHeldCast(actor) {
    if (!isCasting(actor?.system)) return;
    const cast = dropCast(actor.system.casting);
    await actor.update({ "system.casting": cast });

    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="text-small">${actor.name} loses hold of ${cast.spellName}.
            It is not used up, and every die is refunded.</div>`
    });
}

/** Register the hooks and the console handle. */
export function initCasting() {
    // A turn passing is what a held spell is waiting for.
    Hooks.on("updateCombat", (combat, changed) => {
        if (changed?.turn === undefined && changed?.round === undefined) return;
        tickHeldCasts();
    });

    // Losing hit points while holding a spell calls for the check. Read from
    // the update rather than the actor, so the damage is the blow just landed
    // and not whatever the total happens to be now.
    Hooks.on("preUpdateActor", (actor, changed) => {
        const next = changed?.system?.hp?.value;
        if (next === undefined || !isCasting(actor.system)) return;
        const damage = Number(actor.system.hp.value) - Number(next);
        if (damage > 0) askToHold(actor, damage);
    });

    game.glog2d6 ??= {};
    game.glog2d6.casting = {
        tick: tickHeldCasts,
        hold: askToHold,
        drop: dropHeldCast
    };
}
