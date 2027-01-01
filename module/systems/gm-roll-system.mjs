/**
 * Requests: the GM calls for a roll, the players own the button.
 *
 * There used to be two of these -- this one and a parallel recon system,
 * reached through an `isRecon` flag -- each with its own chat message, socket
 * and cleanup. They have been folded into one lifecycle. What a request type
 * does is data (see systems/roll-requests) plus, where a type needs more than
 * a formula, a roller, a row and an `onComplete` declared here.
 *
 * Two things were broken in the old lifecycle and are fixed by the fold: the
 * buttons carried no class the handler bound to, and a player's click ran
 * `execute` against their own client, where the request does not exist. A
 * click now travels to the GM, who holds it.
 */

import { blocksRoll, doublesFace, isUnreliable, readDoubles, unintendedPrompt } from "./conditions.mjs";
import {
    FULFILMENT,
    ROLL_TYPES as REQUEST_TYPES,
    SKILL_ATTRS,
    isComplete,
    normaliseFulfilment,
    normaliseTypes,
    mayRollFor,
    requestDamage,
    rollSpec,
    succeeded, attributeForRoll} from "./roll-requests.mjs";
import { reconRow, reconSummary, rollRecon } from "./recon-system.mjs";
import { audienceBonus, reactionResult, resolveAudience } from "./reaction.mjs";
import { BREAK_RESULTS, MORALE_TRIGGERS, moraleCheck, moraleScore } from "./morale.mjs";
import { CONTEST, presentedAttack, presentedDefense, resolveContest } from "./contest.mjs";
import { firePrompt } from "./prompts.mjs";
import { actorFrom } from "./actor-ref.mjs";
import { damageSource, withTable, woundTableFor } from "./damage-source.mjs";
import { RELAY, askTheGM, listenForRelays, onlyTheGMCan } from "./gm-relay.mjs";

/** How long a request stays answerable. */
const REQUEST_LIFETIME = 3600000;

/**
 * What a type does beyond its formula. A type that rolls itself names a
 * roller; a type with more to say about a result renders its own row; a type
 * with something to tell the party afterwards supplies `onComplete`.
 */
const BEHAVIOUR = {
    recon: {
        roll: (actor) => rollRecon(actor),
        row: reconRow,
        onComplete: (request) => reconSummary([...request.results.values()])
    },
    trauma: {
        row: traumaRow,
        // The offered wounds are the outcome; a table of totals underneath
        // them would only be in the way.
        onComplete: null
    },
    // A reaction total on its own says nothing. The band is the result, so
    // the row carries it, and the ranked summary is suppressed: there is no
    // league table of how the world feels.
    reaction: { row: reactionRow, onComplete: null },
    morale: { row: moraleRow, onComplete: null },
    // The player rolled; the opponent stood on a written number. The row is
    // the outcome of that contest, not the total that produced it.
    attack: { row: (result, request) => contestRow(result, request, CONTEST.ATTACK), onComplete: null },
    defense: { row: (result, request) => contestRow(result, request, CONTEST.DEFENSE), onComplete: null }
};

export const ROLL_TYPES = Object.freeze(Object.fromEntries(
    Object.entries(REQUEST_TYPES).map(([key, config]) =>
        [key, { row: defaultRow, onComplete: rankedSummary, ...config, ...(BEHAVIOUR[key] ?? {}) }])
));

/**
 * What a condition did to this roll, said once under the line.
 *
 * The table has to be able to see it happen, or a Trembling character just
 * looks unlucky for a month.
 */
function conditionNote(result) {
    const lines = [];

    // The verdict the GM owes a sentence for, named once and plainly.
    for (const verdict of [result.unintended, result.cursedPrompt]) {
        if (verdict) lines.push(`<div class="text-small"><strong>${verdict}</strong></div>`);
    }

    // The mechanical detail sits under it, without repeating the name.
    if (result.unreliable) {
        lines.push(`<div class="text-small text-muted">Rolled twice, ${result.discarded} discarded.</div>`);
    }

    return lines.join("");
}

/** The faces a 2d6 actually came up on, whatever the roll chose to analyse. */
function diceOf(roll) {
    return (roll?.terms?.[0]?.results ?? []).map(r => r?.result);
}

/** A plain result line: who rolled, what they got, whether it was enough. */
function defaultRow(result) {
    if (result.blocked) {
        return `<div class="text-small">${result.actorName}: <strong>${result.condition}</strong></div>
            <div class="text-small text-muted">${result.conditionEffect}</div>`;
    }
    const verdict = result.success === undefined ? "" : (result.success ? " &check;" : " &cross;");
    return `<div class="text-small">${result.actorName}: ${result.total}${verdict}</div>${conditionNote(result)}`;
}

/** Everyone's totals, best first -- what most requests have to say at the end. */
function rankedSummary(request) {
    const ranked = [...request.results.values()].sort((a, b) => {
        // A blocked roll has no total; it sorts last rather than as a zero.
        if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
        return b.total - a.total;
    });

    return `<div class="section p-10 border-success">
        <h3 class="text-success mb-8">${request.config.name} - Results</h3>
        ${ranked.map((r, i) => r.blocked
            ? `<div class="text-small">${r.actorName}: <strong>${r.condition}</strong></div>`
            : `<div class="text-small">${i ? "" : "&#127942;"} ${r.actorName}: ${r.total}${r.success === undefined ? "" : (r.success ? " &check;" : " &cross;")}</div>`).join("")}
    </div>`;
}

/**
 * A failed trauma save offers the wound rather than imposing one, and carries
 * the blow with it so the wound is drawn from the attacker's table and rolled
 * against the anatomy that weapon reaches.
 */
function traumaRow(result, request) {
    if (result.blocked) return defaultRow(result);
    if (result.success !== false) return defaultRow(result);

    const damage = requestDamage(request.params);
    return `${defaultRow(result)}
        <button type="button" class="btn btn-danger p-4 mb-4 w-full apply-wound-btn"
                data-actor-id="${result.actorId}"
                data-damage="${damage}"
                data-attacker="${request.params.attacker ?? ""}"
                data-weapon="${request.params.weapon ?? ""}"
                data-wound-table="${request.params.woundTable ?? ""}">
            <i class="fas fa-plus"></i> Apply Wound (${damage} damage)
        </button>`;
}

/**
 * A reaction result reads as a disposition, not a number: the band, what it
 * means, and what the party's side of it was made of, so nobody has to take
 * the modifier on trust.
 */
function reactionRow(result, request) {
    if (result.blocked) return defaultRow(result);
    const audience = request?.params?.audience ?? "";
    const { reasons } = audienceBonus(actorFrom(result.actorId), audience);
    const band = reactionResult(result.total, { audience, reasons });

    return `<div class="p-4 mb-4 section border-primary">
        <div class="text-bold mb-2">${band.label} <span class="text-muted">(${band.total}${audience ? ` vs ${audience}` : ""})</span></div>
        <div class="mb-2">${band.summary}</div>
        <div class="text-small text-muted">${band.hint}</div>
        ${reasons.length ? `<div class="text-small text-muted mt-2">${reasons.join("<br>")}</div>` : ""}
    </div>`;
}

/**
 * Morale is rolled against the creature's own score, which travels with the
 * request. Breaking is a decision the GM still makes -- the row offers the
 * ways out rather than picking one.
 */
function moraleRow(result, request) {
    if (result.blocked) return defaultRow(result);
    // A score the GM typed is an override for this one check; otherwise the
    // creature's own is what it is being asked to hold to.
    const typed = Number(request?.params?.score);
    const score = Number.isFinite(typed) && typed > 0 ? typed : moraleScore(actorFrom(result.actorId));
    const modifier = Number(request?.params?.modifier) || 0;
    const check = moraleCheck({ total: result.total, score, modifier });
    const trigger = MORALE_TRIGGERS.find(t => t.key === request?.params?.trigger);

    return `<div class="p-4 mb-4 section ${check.broke ? "border-danger" : "border-success"}">
        <div class="text-bold mb-2">${result.actorName}: ${check.label}
            <span class="text-muted">(${check.total} vs ${check.against})</span></div>
        ${trigger ? `<div class="text-small text-muted mb-2">${trigger.label}</div>` : ""}
        <div class="mb-2">${check.summary}</div>
        ${check.broke ? `<div class="text-small text-muted">${BREAK_RESULTS.map(b => `<b>${b.label}</b> &mdash; ${b.summary}`).join("<br>")}</div>` : ""}
    </div>`;
}

/**
 * One row for both ends of a fight, because they are one contest.
 *
 * The player rolled. The opponent presented a written number and did not
 * roll. Which number depends only on who was swinging: the player's attack
 * meets the opponent's Defence, the player's defence meets its Attack.
 */
function contestRow(result, request, mode) {
    if (result.blocked) return defaultRow(result);
    const opponent = actorFrom(request?.params?.opponent);
    const weaponType = request?.params?.weaponType || "melee";
    const attacking = mode === CONTEST.ATTACK;

    if (!opponent) {
        return `${defaultRow(result)}
            <div class="text-small text-muted">No opponent named &mdash; the roll stands on its own.</div>`;
    }

    const target = attacking
        ? presentedDefense(opponent.system, weaponType)
        : presentedAttack(opponent.system);

    const self = actorFrom(result.actorId);
    const outcome = resolveContest({
        mode,
        rollTotal: result.total,
        opponentTarget: target,
        doubleSixes: result.doubleSixes,
        snakeEyes: result.snakeEyes,
        weaponType,
        strMod: attacking ? Number(self?.system?.attributes?.str?.effectiveMod) || 0 : 0
    });

    const verb = attacking ? "vs Defence" : "vs Attack";
    const tone = outcome.hit === attacking ? "border-success" : "border-danger";

    return `<div class="p-4 mb-4 section ${tone}">
        <div class="text-bold mb-2">${result.actorName}: ${outcome.label}
            <span class="text-muted">(${result.total} ${verb} ${target}, ${opponent.name})</span></div>
        ${outcome.hit ? `<div class="mb-2">Base damage <b>${outcome.baseDamage}</b>, before the weapon die.</div>` : ""}
    </div>`;
}

export class GMRollSystem {
    static ROLL_TYPES = ROLL_TYPES;
    static SKILL_ATTRS = SKILL_ATTRS;

    constructor() { this.rolls = new Map(); }

    /**
     * Call for a roll.
     *
     * `types` is one kind of roll or several. Several means the player
     * chooses: force the door with Strength, or pick the lock, or talk the
     * guard into opening it -- the GM says what is at stake and the table
     * decides how to meet it.
     *
     * `fulfilment` says who has to answer: everyone named, or any one of
     * them. The first is a save each; the second is "somebody deal with this".
     */
    async create(types, actorIds, params = {}, { fulfilment = FULFILMENT.ALL, subtle = false } = {}) {
        if (!game.user.isGM) throw new Error("GM only");

        const keys = Array.isArray(types) ? types : [types];
        for (const key of keys) if (!ROLL_TYPES[key]) throw new Error(`Unknown type: ${key}`);

        const options = normaliseTypes(types).map(type => ({
            type,
            config: ROLL_TYPES[type],
            name: ROLL_TYPES[type].name
        }));

        const roll = {
            id: foundry.utils.randomID(),
            options,
            fulfilment: normaliseFulfilment(fulfilment),
            // The GM said to keep this one from the table. Unlike a sheet
            // roll, the dice here are evaluated on the GM's own client, so
            // this is real secrecy and not only a hidden message.
            subtle: Boolean(subtle),
            // The first option is also the request's own type, so everything
            // written against a single-type request still reads.
            type: options[0].type,
            config: options[0].config,
            params,
            actorIds,
            results: new Map(),
            timestamp: Date.now()
        };
        this.rolls.set(roll.id, roll);
        await this._createMessage(roll);

        // A reaction roll is a moment, not just a roll: anyone whose features
        // bend one is told so while it is still being made.
        if (options.some(option => option.type === "reaction")) {
            // A creature carries its own audience tags; the GM only types them
            // when speaking to something that is not on the table.
            const targeted = [...(game.user?.targets ?? [])].map(t => t.actor).filter(Boolean);
            const audience = resolveAudience(params.audience, targeted);
            if (audience !== params.audience) {
                roll.params = { ...roll.params, audience };
                params = roll.params;
            }
            await firePrompt("reaction", { note: audience ? `Speaking to: ${audience}` : "" });
        }
        return roll.id;
    }

    /** The option a player picked, or the only one there is. */
    _option(request, type) {
        return request.options.find(option => option.type === type) ?? request.options[0];
    }

    /**
     * Roll one actor's part of a request. Runs on the GM's client, because
     * that is where the request lives -- so the permission asked about is the
     * clicking user's, not the running client's.
     */
    async execute(rollId, actorId, user = game.user, type = null) {
        const roll = this.rolls.get(rollId);
        if (!roll || roll.results.has(actorId)) throw new Error("Invalid roll state");

        const actor = game.actors.get(actorId);
        if (!mayRollFor(actor, user)) throw new Error("No permission");

        const option = this._option(roll, type);
        const result = { ...(await this._roll(roll, actor, option)), option: option.type };
        roll.results.set(actorId, result);
        await this._updateMessage(roll);
        await this._whisperResult(roll, option, result);

        if (isComplete(roll)) {
            await this._complete(roll);
            this.rolls.delete(roll.id);
        }
        return result;
    }

    async _roll(request, actor, option = request.options?.[0]) {
        if (option.config.roll) return option.config.roll(actor, request.params);

        // A spent attribute bends the roll before the dice are thrown. See
        // systems/conditions: Withered and Vacant stop it outright, Trembling
        // and Insane make it go twice, Doomed turns its doubles against it.
        const conditions = actor?.system?.conditions?.keys ?? [];
        const attribute = attributeForRoll(option.type, request.params);
        const blocked = blocksRoll(conditions, attribute);

        if (blocked.blocked) {
            return {
                actorId: actor.id,
                actorName: actor.name,
                total: null,
                blocked: true,
                condition: blocked.by.name,
                conditionEffect: blocked.reason,
                doubleSixes: false,
                snakeEyes: false,
                success: false,
                roll: null
            };
        }

        const { formula, data } = rollSpec(option.type, actor, request.params);
        const { unreliable, by } = isUnreliable(conditions, attribute);

        const rollObj = actor.createRoll(formula, data, option.type);
        await rollObj.evaluate();

        // Cannot be relied on: it goes twice and the worse one stands.
        let standing = rollObj;
        let shadow = null;
        if (unreliable) {
            shadow = actor.createRoll(formula, data, option.type);
            await shadow.evaluate();
            if (Number(shadow.total) < Number(rollObj.total)) standing = shadow;
        }

        // Doomed needs the face, not the flag: 3-3 is a pair the roll itself
        // does not think is special, and for them it is.
        const doubles = readDoubles(conditions, {
            doubleSixes: Boolean(standing.isCriticalHit),
            snakeEyes: Boolean(standing.isCriticalFailure),
            face: doublesFace(diceOf(standing))
        });

        const success = succeeded(option.type, standing.total, request.params);

        return {
            actorId: actor.id,
            actorName: actor.name,
            total: standing.total,
            // Doubles speak before the total does in a contest, so they have
            // to survive the trip from the roll to the row.
            doubleSixes: doubles.doubleSixes,
            snakeEyes: doubles.snakeEyes,
            cursed: doubles.cursed,
            cursedPrompt: doubles.prompt,
            ...(unreliable
                ? {
                    unreliable: true,
                    condition: by.name,
                    discarded: shadow === standing ? rollObj.total : shadow.total,
                    // A failed unreliable roll is a different thing happening,
                    // not the intended thing failing. Only the GM can say what.
                    unintended: success === false ? unintendedPrompt(by) : ""
                }
                : {}),
            success,
            roll: standing
        };
    }

    async _createMessage(roll) {
        const message = await ChatMessage.create({
            content: this._buildContent(roll),
            flags: { glog2d6: { rollRequest: roll.id, type: roll.type, actorIds: roll.actorIds } }
        });
        roll.messageId = message.id;
    }

    async _updateMessage(roll) {
        await game.messages.get(roll.messageId)?.update({ content: this._buildContent(roll) });
    }

    /**
     * What the party learns once the request is answered.
     *
     * With several kinds of roll offered, each kind sums up its own results:
     * ranking a save against a skill check would be comparing two different
     * questions.
     */
    async _complete(roll) {
        for (const option of roll.options) {
            const results = new Map(
                [...roll.results].filter(([, result]) => (result.option ?? roll.type) === option.type)
            );
            if (!results.size) continue;

            const content = option.config.onComplete?.({ ...roll, config: option.config, results });
            if (!content) continue;

            // The summary names totals and who passed, so on a hidden
            // request it is the answer and goes where the answer goes.
            await ChatMessage.create(roll.subtle
                ? {
                    content,
                    whisper: ChatMessage.getWhisperRecipients("GM").map(user => user.id),
                    blind: true,
                    flags: { glog2d6: { rollRequest: roll.id, subtleResult: true } }
                }
                : { content });
        }
    }

    /**
     * The result, to the GM alone, when the card is not showing it.
     *
     * Blind as well as whispered: ChatMessage#visible is true for a
     * message's own author, and the author here is the GM, so whisper alone
     * would be enough -- but the request can be executed on behalf of a
     * player, and blind costs nothing and closes that.
     */
    async _whisperResult(roll, option, result) {
        if (!roll.subtle) return;

        await ChatMessage.create({
            content: `<div class="section p-10 border-primary">
                <div class="text-small text-bold text-upper text-muted mb-4">${option.name} &mdash; hidden</div>
                ${option.config.row(result, roll)}
            </div>`,
            whisper: ChatMessage.getWhisperRecipients("GM").map(user => user.id),
            blind: true,
            flags: { glog2d6: { rollRequest: roll.id, subtleResult: true } }
        });
    }

    _buildContent(roll) {
        const actors = roll.actorIds.map(id => game.actors.get(id)).filter(Boolean);
        const several = roll.options.length > 1;

        const rows = actors.map(actor => {
            const result = roll.results.get(actor.id);
            // The card is one message read by everyone, so a hidden request
            // says only that the roll happened. The GM reads the number in
            // the whisper beside it.
            if (result && roll.subtle) {
                return `<div class="mb-4 text-small text-muted">${actor.name} rolled.</div>`;
            }
            if (result) return this._option(roll, result.option).config.row(result, roll);

            const buttons = roll.options.map(option => `
                <button type="button" class="btn btn-primary p-4 roll-request-btn"
                        data-roll-id="${roll.id}" data-actor-id="${actor.id}" data-option="${option.type}"
                        ${actor.isOwner ? "" : "disabled"}>${several ? option.name : actor.name}</button>`).join("");

            return several
                ? `<div class="mb-4"><div class="text-small text-bold mb-2">${actor.name}</div>
                       <div class="flex flex-gap-4">${buttons}</div></div>`
                : `<div class="mb-4 w-full">${buttons}</div>`;
        }).join("");

        return `<div class="section p-10 border-primary">
            <h3 class="text-primary mb-8">${roll.options.map(o => o.name).join(" or ")}</h3>
            ${this._describe(roll)}
            ${roll.params.description ? `<div class="text-small mb-8">${roll.params.description}</div>` : ""}
            ${rows}
            <div class="text-center text-small text-muted">${this._tally(roll)}</div>
        </div>`;
    }

    /** How far along the request is, in the terms its fulfilment uses. */
    _tally(roll) {
        if (roll.fulfilment === FULFILMENT.ANY) {
            return roll.results.size
                ? "Answered"
                : `Any one of ${roll.actorIds.length}`;
        }
        return `${roll.results.size}/${roll.actorIds.length}`;
    }

    /** The GM's framing of the request, in the words the type uses. */
    _describe(roll) {
        const shown = { attribute: "Attribute", skill: "Skill", target: "Target", location: "Location", damage: "Damage" };
        const parts = Object.entries(roll.params)
            .filter(([key, value]) => value && shown[key])
            .map(([key, value]) => `${shown[key]}: ${value}`);

        if (roll.type === "trauma") {
            const blow = blowFrom(roll.params);
            if (blow.actorName) parts.push(`From: ${blow.actorName}`);
            parts.push(`Table: ${woundTableFor(blow)}`);
        }

        return parts.length ? `<div class="text-small text-muted mb-8">${parts.join(" | ")}</div>` : "";
    }
}

export function initGMRolls() {
    game.glog2d6 ??= {};
    game.glog2d6.gmRollSystem = new GMRollSystem();

    // Registered before anything that reads `game.user` or `game.socket`, so
    // a convenience helper or a missing socket can never take the buttons
    // down with it -- which is exactly how the recon buttons died twice.
    Hooks.on("renderChatMessageHTML", (msg, html) => {
        $(html).find("[data-roll-id]").click(async event => {
            event.preventDefault();
            const { rollId, actorId, option } = event.currentTarget.dataset;
            try {
                await requestRoll(rollId, actorId, option);
                event.currentTarget.disabled = true;
                event.currentTarget.textContent = "Rolled";
            } catch (error) {
                ui.notifications.error(error.message);
            }
        });
    });

    Hooks.on("chatMessage", (log, msg) => {
        if (msg === "/gmroll") { game.glog2d6.rollRequest(); return false; }
    });

    // Answering a request is the GM's to do: the request lives in their
    // memory, so a player executing it locally found nothing there.
    onlyTheGMCan(RELAY.EXECUTE_REQUEST, (data, user) =>
        game.glog2d6.gmRollSystem.execute(data.rollId, data.actorId, user, data.option ?? null));

    // Calling for a save is the GM's too, but a blow that lands during a
    // player's own roll has to be able to ask for one.
    onlyTheGMCan(RELAY.CALL_TRAUMA, (data) =>
        game.glog2d6.gmRollSystem.create("trauma", data.actorIds, data.params ?? {}));

    // `game.user` and the socket belong to a connected game rather than to
    // init, so they are claimed here rather than above.
    Hooks.once("ready", () => {
        listenForRelays();

        if (!game.user.isGM) return;

        // Each type is callable from a macro: game.glog2d6.trauma(ids, {...}).
        for (const type of Object.keys(ROLL_TYPES)) {
            game.glog2d6[type] = (actors, params) => game.glog2d6.gmRollSystem.create(type, actors, params);
        }

        // The whole party, for the check that is usually asked of everyone.
        game.glog2d6.quickRecon = () => {
            const party = game.actors.filter(a => a.type === "character").map(a => a.id);
            return party.length ? game.glog2d6.recon(party) : ui.notifications.warn("No characters found");
        };
    });

    setInterval(() => {
        const cutoff = Date.now() - REQUEST_LIFETIME;
        for (const [id, roll] of game.glog2d6.gmRollSystem.rolls) {
            if (roll.timestamp < cutoff) game.glog2d6.gmRollSystem.rolls.delete(id);
        }
    }, 600000);
}

/**
 * The blow a trauma request was called for: who struck, and which table the
 * wound is drawn from. A table the GM named outright wins over the attacker's
 * own, because naming one is the GM saying what this particular blow was.
 */
export function blowFrom(params = {}) {
    // By uuid where there is one: a monster on the canvas is not the sheet in
    // the sidebar, and its weapon and wound table are its own.
    const attacker = actorFrom(params.attacker);
    const weapon = params.weapon ? attacker?.items?.get(params.weapon) : null;

    return withTable(damageSource({ actor: attacker, item: weapon }), params.woundTable);
}

/** Answer a request, from whichever client clicked the button. */
export async function requestRoll(rollId, actorId, option = null) {
    return askTheGM(RELAY.EXECUTE_REQUEST, { rollId, actorId, option });
}

/**
 * Call for a trauma save because a blow landed, rather than because the GM
 * opened the dialog. The player whose defence was beaten still rolls it.
 */
export async function callForTraumaSave(actorIds, params = {}) {
    return askTheGM(RELAY.CALL_TRAUMA, { actorIds, params });
}
