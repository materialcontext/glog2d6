// module/actor/systems/actor-trauma-system.mjs
import {
    SEVERITY_DIE,
    WOUND_STATES,
    aggregateWoundEffects,
    bodyPartFor,
    hpRerollFormula,
    describeBodyPartRoll,
    nextWoundState,
    normalizeWound,
    recordsBodyPart,
    scarFromWound,
    woundEntryFromItem,
    woundItemData,
    woundsFromItems,
    woundCount,
    woundRemoval
} from "../../systems/wounds.mjs";

import {
    isDocumentResult,
    ownsItsRoll,
    resultForValue,
    resultUuid,
    rollFormulaFor,
    severityFor
} from "../../systems/wound-table.mjs";
import { doublesWounds } from "../../systems/conditions.mjs";
import { TRAUMA_DC, requestDamage, rollSpec, succeeded, traumaBonus } from "../../systems/roll-requests.mjs";
import {
    anatomyTags,
    damageSource,
    describeSource,
    unknownSource,
    woundTableFor
} from "../../systems/damage-source.mjs";

export const WOUND_TABLE_NAME = "GLOG Wounds Table";
class ActorTraumaSystem {
    constructor(actor) {
        this.actor = actor;
    }

    get wounds() {
        if (!this.actor.system.wounds) {
            // This shouldn't happen with proper templates, but ensures safety
            this.actor.system.wounds = {
                count: 0,
                list: [],
                effects: {
                    statReductions: {},
                    movementReduction: 0,
                    noHealing: false,
                    attackPenalty: 0,
                    defensePenalty: 0,
                    reactionPenalty: 0
                }
            };
        }
        return this.actor.system.wounds;
    }

    async initiateTraumaSave() {
        const dialog = new TraumaSaveDialog(this.actor);
        return dialog.render(true);
    }

    /**
     * @param {number} excessDamage  Damage past what was left.
     * @param {number} [customBonus] A bonus for this save alone.
     * @param {string} [reason]      What called for it, for the card.
     */
    async rollTraumaSave(excessDamage, customBonus = 0, reason = "") {
        const traumaRoller = new TraumaSaveRoller(this.actor, excessDamage, customBonus, reason);
        return traumaRoller.execute();
    }

    /**
     * @param {number} damage   Damage in excess of what was left.
     * @param {object} [source] What hit you -- see systems/damage-source.
     */
    async applyWound(damage, source = null) {
        const woundApplier = new WoundApplier(this.actor, damage, { source });
        return woundApplier.apply();
    }

    /** The wound Items this actor is carrying, flattened for the rules. */
    get woundList() {
        return woundsFromItems(this.actor.items);
    }

    /** The document behind a flattened wound. */
    _woundItem(woundId) {
        const item = this.actor.items.get(woundId);
        return item?.type === "wound" ? item : null;
    }

    /**
     * Move a wound one step along untreated -> treated -> healing.
     */
    async advanceWound(woundId) {
        const wounds = this.woundList;
        const wound = wounds.find(w => w.id === woundId);
        if (!wound) return null;

        const state = nextWoundState(wound.state);
        if (!state) {
            ui.notifications.info(`${wound.name} is already healing.`);
            return null;
        }

        await this._woundItem(woundId)?.update({ "system.state": state });
        ui.notifications.info(`${wound.name} is now ${state}.`);
        return state;
    }

    /**
     * Clear a wound, which is gated on its recovery state, rerolls max HP and
     * leaves a scar behind.
     */
    async removeWound(woundId, { force = false } = {}) {
        const wounds = this.woundList;
        const wound = wounds.find(w => w.id === woundId);
        if (!wound) return null;

        const removal = woundRemoval(wound, wounds);
        if (!removal.allowed && !force) {
            ui.notifications.warn(`${wound.name}: ${removal.reason}`);
            return null;
        }

        await this._woundItem(woundId)?.delete();

        const reroll = await this._rerollMaxHp(wound);
        const scar = await this._leaveScar(wound);
        await this._sendRecoveryMessage(wound, reroll, scar);

        return { wound, reroll, scar };
    }

    /**
     * Every wound promises a max-HP reroll on removal, which nothing used to
     * honour. The roll is always reported; it is only written when it strictly
     * beats the current maximum, so it can never cost a character hit points.
     */
    async _rerollMaxHp(wound) {
        const formula = hpRerollFormula(wound);
        if (!formula) return null;

        const roll = new Roll(formula);
        await roll.evaluate();

        const current = Number(this.actor.system.hp?.max) || 0;
        const applied = roll.total > current;
        if (applied) await this.actor.update({ "system.hp.max": roll.total });

        return { formula, total: roll.total, previous: current, applied };
    }

    /** A healed wound leaves an inactive feature rather than nothing. */
    async _leaveScar(wound) {
        try {
            const [scar] = await this.actor.createEmbeddedDocuments("Item", [scarFromWound(wound)]);
            return scar ?? null;
        } catch (error) {
            console.error("glog2d6 | Could not create scar for", wound?.name, error);
            return null;
        }
    }

    async _sendRecoveryMessage(wound, reroll, scar) {
        const parts = [`<div class="text-small mb-4"><strong>Recovered:</strong> ${wound.name}</div>`];

        if (reroll) {
            const verdict = reroll.applied
                ? `max HP raised to <strong>${reroll.total}</strong>`
                : `rolled ${reroll.total}, keeping ${reroll.previous}`;
            parts.push(`<div class="text-small mb-4"><strong>Max HP ${reroll.formula}:</strong> ${verdict}</div>`);
        }

        if (scar) parts.push(`<div class="text-small"><strong>Left behind:</strong> ${scar.name}</div>`);

        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: this.actor }),
            content: `
                <div class="glog2d6-roll section p-10 wound-recovery">
                    <h3 class="mb-8">${this.actor.name} recovers</h3>
                    <div class="p-8 section">${parts.join("")}</div>
                </div>
            `
        });
    }

    getWoundPenalties() {
        return aggregateWoundEffects(this.woundList, CONFIG.GLOG.WOUNDS?.wounds || []);
    }
}

class TraumaSaveDialog extends FormApplication {
    constructor(actor) {
        super();
        this.actor = actor;
    }

    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            id: "trauma-save-dialog",
            classes: ["glog2d6"],
            title: "Trauma Save",
            template: "systems/glog2d6/templates/dialogs/trauma-save.hbs",
            width: 400,
            height: "auto"
        });
    }

    getData() {
        const conMod = this.actor.system.attributes.con.effectiveMod;
        const traumaBonuses = this._getTraumaBonuses();

        return {
            actor: this.actor,
            conMod: conMod,
            traumaBonuses: traumaBonuses,
            totalBonus: conMod + traumaBonuses,
            woundsPreview: this._getWoundsPreview()
        };
    }

    _getTraumaBonuses() {
        return traumaBonus(this.actor);
    }

    _getWoundsPreview() {
        const woundsData = CONFIG.GLOG.WOUNDS?.wounds || [];
        return woundsData.map((wound, index) => ({
            damage: index + 1,
            name: wound.name,
            shortDesc: this._getShortDescription(wound)
        }));
    }

    _getShortDescription(wound) {
        const effects = wound.effects;
        if (effects.statReduction) {
            const stats = Object.keys(effects.statReduction).join('/').toUpperCase();
            return `${stats} penalty`;
        }
        if (effects.movementReduction) return `movement ${effects.movementReduction}'`;
        if (effects.noHealing) return 'no healing';
        if (effects.multipleWounds) return `${effects.multipleWounds} wounds`;
        return 'special effect';
    }

    async _updateObject(event, formData) {
        const excessDamage = parseInt(formData.excessDamage) || 1;
        const customBonus = parseInt(formData.customBonus) || 0;

        await this.actor.traumaSystem.rollTraumaSave(excessDamage, customBonus);
    }
}

class TraumaSaveRoller {
    constructor(actor, excessDamage, customBonus = 0, reason = "") {
        this.actor = actor;
        // Sanitised here rather than trusted: this used to take whatever the
        // caller passed, and one caller passed a sentence, which travelled
        // all the way to the wound button's damage.
        this.excessDamage = requestDamage({ damage: excessDamage });
        this.customBonus = customBonus;
        this.reason = reason;
    }

    async execute() {
        const { formula, data } = this._spec();
        const roll = this.actor.createRoll(formula, data, 'trauma');
        await roll.evaluate();

        const success = succeeded("trauma", roll.total);
        await this._createChatMessage(roll, success);

        return { roll, success };
    }

    /**
     * The same save the GM calls for, with room for a bonus this one time.
     * Shared with systems/roll-requests so a character rolling their own
     * trauma save and a GM calling for one cannot come to different sums.
     */
    _spec() {
        const { formula, data } = rollSpec("trauma", this.actor);
        return {
            formula: `${formula} + @custom`,
            data: { ...data, custom: this.customBonus }
        };
    }

    async _createChatMessage(roll, success) {
        const breakdown = this._buildBreakdown();
        const resultText = success ? "SUCCESS" : "FAILURE";
        const resultClass = success ? "text-success" : "text-danger";

        const content = `
            <div class="glog2d6-roll section p-10" style="border-left: 4px solid var(--danger);">
                <h3 class="text-danger mb-8">${this.actor.name} - Trauma Save</h3>
                <div class="p-8 section mb-8" style="background: linear-gradient(135deg, #fff8f8 0%, white 100%);">
                    <div class="text-small mb-4"><strong>Roll:</strong> ${this._formatRollDisplay(roll)}</div>
                    <div class="text-small mb-4"><strong>Total:</strong> ${roll.total}</div>
                    <div class="text-small mb-4"><strong>Target:</strong> ${TRAUMA_DC}</div>
                    <div class="text-small mb-4"><strong>Result:</strong> <span class="${resultClass} text-bold">${resultText}</span></div>
                    <div class="text-small"><strong>Excess Damage:</strong> ${this.excessDamage}</div>
                    ${this.reason ? `<div class="text-small text-muted mt-4">${this.reason}</div>` : ''}
                    ${breakdown}
                </div>
                ${success ? '' : this._applyWoundButton()}
            </div>
        `;

        return ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: this.actor }),
            content: content,
            roll: roll,
            flags: {
                glog2d6: {
                    traumaSave: true,
                    actorId: this.actor.id,
                    excessDamage: this.excessDamage,
                    rollId: roll._id
                }
            }
        });
    }

    _buildBreakdown() {
        const rollData = this._spec().data;
        const parts = [];

        if (rollData.con !== 0) {
            parts.push(`Constitution: ${rollData.con >= 0 ? '+' : ''}${rollData.con}`);
        }

        if (rollData.trauma > 0) {
            parts.push(`Trauma Bonus: +${rollData.trauma}`);
        }

        if (rollData.custom !== 0) {
            parts.push(`Custom: ${rollData.custom >= 0 ? '+' : ''}${rollData.custom}`);
        }

        return parts.length > 0 ? `<div class="text-small text-muted mt-4">${parts.join(', ')}</div>` : '';
    }

    _formatRollDisplay(roll) {
        const diceResults = roll.terms[0]?.results?.map(r => r.result) || [];
        return `[${diceResults.join(', ')}]`;
    }

    /**
     * A failed save offers the wound; it never imposes one. The button used
     * to be patched into the message a tenth of a second after it was posted,
     * which is a race for the sake of nothing -- the card knows it failed
     * while it is being built.
     */
    _applyWoundButton() {
        return `
        <button type="button" class="btn btn-danger p-8 mt-8 apply-wound-btn w-full"
                data-actor-id="${this.actor.id}"
                data-damage="${this.excessDamage}"
                data-attacker=""
                data-wound-table="">
            <i class="fas fa-plus"></i> Apply Wound (${this.excessDamage} damage)
        </button>`;
    }
}

class WoundApplier {
    constructor(actor, damage, options = {}) {
        this.actor = actor;
        this.damage = damage;

        // What hit you, not what you happen to be holding. This used to read
        // the victim's own equipped weapon, so being shot while carrying a
        // sword rolled melee anatomy.
        this.source = options.source ?? unknownSource();
    }

    async apply() {
        const table = CONFIG.GLOG.WOUNDS?.wounds || [];
        if (!table.length) {
            ui.notifications.error("No wound table is loaded.");
            return [];
        }

        // Every unhealed wound already on the body reads one row worse. A
        // wound taken a moment ago is one of them, so the second of a "take 2
        // wounds instead of 1" lands harder than the first -- which is what
        // that entry was always reaching for.
        let carried = this._carriedWounds();

        const rolled = [await this._rollWound(table, carried)];

        // The worst entries declare `multipleWounds`, which nothing read before.
        const extra = woundCount(rolled[0].entry) - 1;
        for (let i = 0; i < extra; i++) {
            rolled.push(await this._rollWound(table, ++carried));
        }

        const wounds = rolled.map(r => r.wound);
        await this._addWoundsToActor(wounds);
        await this._sendWoundChatMessage(rolled);

        return wounds;
    }

    /**
     * Roll one wound. Damage sets the band and the die sets the position in it,
     * so the same damage no longer always produces the same wound.
     */
    async _rollWound(table, carried = 0) {
        const worldTable = this._worldTable();

        // A table that says how damage enters its formula is rolled as written
        // and read against its own ranges; anything else keeps the severity
        // the system has always computed. See systems/wound-table.
        const roll = new Roll(rollFormulaFor(worldTable), { excess: this.damage });
        await roll.evaluate();

        const severity = severityFor(worldTable, {
            total: roll.total,
            damage: this.damage,
            entryCount: table.length,
            carried
        });
        const entry = await this._entryFor(severity, table, worldTable);

        // Where the blow landed, rolled once: the card always says so, and the
        // wound keeps it only if the wound is about location at all.
        const location = await this._rollBodyPart();

        return {
            entry,
            severity,
            roll,
            location,
            carried,
            detail: this._rollDetail(worldTable, roll, carried),
            wound: await this._createWoundInstance(entry, severity, location)
        };
    }

    /**
     * How the severity was arrived at, in the table's own terms. A table that
     * owns its roll already counted the damage, so saying so twice would read
     * as though it had been added again.
     */
    _rollDetail(worldTable, roll, carried = 0) {
        const rolled = ownsItsRoll(worldTable)
            ? `${roll.formula} = ${roll.total}`
            : `d${SEVERITY_DIE} ${roll.total} + ${this.damage} damage`;

        return carried > 0
            ? `${rolled}, +${carried} already hurt`
            : rolled;
    }

    /**
     * Prefer the world's roll table so a GM editing it actually changes play.
     * Falls back to the shipped data when the table is missing or unrecognised.
     */
    /** The world table this blow draws from, by uuid or by name. */
    _worldTable() {
        const ref = woundTableFor(this.source, { fallback: WOUND_TABLE_NAME });
        return game.tables?.get(ref)
            ?? game.tables?.find(t => t.uuid === ref)
            ?? game.tables?.find(t => t.name === ref)
            ?? null;
    }

    async _entryFor(severity, table, worldTable = this._worldTable()) {
        const result = resultForValue(worldTable?.results ?? [], severity);

        if (result) {
            // A result pointing at a wound Item is the whole entry: the GM
            // authored it, so nothing needs matching back to the shipped list.
            const authored = await this._authoredEntry(result);
            if (authored) return authored;

            const tagged = result.getFlag?.("glog2d6", "woundId");
            const byFlag = tagged && table.find(entry => entry.id === tagged);
            if (byFlag) return byFlag;

            const label = String(result.text ?? result.name ?? result.description ?? "").split(":")[0].trim();
            const byName = label && table.find(entry => entry.name.toLowerCase() === label.toLowerCase());
            if (byName) return byName;
        }

        return table[severity - 1] ?? table.at(-1);
    }

    /** The wound Item a document result points at, if it resolves to one. */
    async _authoredEntry(result) {
        if (!isDocumentResult(result)) return null;

        const uuid = resultUuid(result);
        if (!uuid) return null;

        try {
            const document = await fromUuid(uuid);
            return document?.type === "wound" ? woundEntryFromItem(document) : null;
        } catch (error) {
            console.warn("glog2d6 | Could not resolve wound table result", uuid, error);
            return null;
        }
    }

    /**
     * @param {object} woundEntry
     * @param {number} severity
     * @param {string} location  where the blow landed.
     */
    async _createWoundInstance(woundEntry, severity, location) {
        // Only a wound whose own text asks where it landed keeps an answer.
        // Stamping every wound with one made a concussion read as "took it in
        // the arm", and the anatomy table has no head to place it in.
        const placed = recordsBodyPart(woundEntry);

        const wound = {
            id: foundry.utils.randomID(),
            typeId: woundEntry.id,
            name: woundEntry.name,
            description: placed
                ? describeBodyPartRoll(woundEntry.description, location)
                : woundEntry.description,
            damage: this.damage,
            severity,
            state: WOUND_STATES.UNTREATED,
            bodyPart: placed ? location : "",
            dateAcquired: new Date().toISOString(),
            effects: { ...woundEntry.effects }
        };

        if (woundEntry.effects.specialRoll === 'maimed') {
            wound.maimedResult = await this._rollMaimedResult();
        }

        return wound;
    }

    /**
     * Unhealed wounds already on the body. A healed one was removed and left
     * a scar, so there is nothing of it left to make the next blow worse.
     */
    _carriedWounds() {
        return woundsFromItems(this.actor.items).length;
    }

    /** Where a blow lands, biased by what struck you. */
    async _rollBodyPart() {
        const roll = new Roll("1d6");
        await roll.evaluate();
        return bodyPartFor(roll.total, anatomyTags(this.source));
    }

    async _rollMaimedResult() {
        const roll = new Roll("1d6");
        await roll.evaluate();
        const results = CONFIG.GLOG.WOUNDS?.maimedResults || [];
        return results[roll.total - 1] ?? "Roll on the maimed table";
    }

    /** Wounds are documents, so taking one is creating one. */
    async _addWoundsToActor(wounds) {
        // Terminal: a body with no margin left takes every wound doubled,
        // whichever wound it turned out to be. Applied at creation so the
        // wound stays doubled afterwards.
        const doubled = doublesWounds(this.actor?.system?.conditions?.keys ?? []);
        await this.actor.createEmbeddedDocuments("Item", wounds.map(wound => woundItemData(wound, { doubled })));
    }

    async _sendWoundChatMessage(rolled) {
        const cards = rolled.map(({ wound, severity, detail, location }) => `
            <div class="p-8 section mb-8">
                <div class="text-small mb-4">
                    <strong>${wound.name}</strong>
                    <span class="text-muted">&mdash; struck in the ${String(location ?? "").toLowerCase()}</span>
                </div>
                <div class="text-small text-muted mb-4">
                    Severity ${severity} (${detail})
                </div>
                <div class="text-small">${wound.description}</div>
                ${wound.effects.rerollStat
                    ? `<div class="text-small text-danger mt-4">Reroll your ${wound.effects.rerollStat.toUpperCase()}.</div>`
                    : ""}
            </div>
        `).join("");

        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: this.actor }),
            content: `
                <div class="glog2d6-roll section p-10 wound-applied">
                    <h3 class="mb-8">${this.actor.name} &mdash; ${rolled.length > 1 ? "Wounds" : "Wound"} Applied</h3>
                    ${cards}
                </div>
            `
        });
    }
}

export { ActorTraumaSystem, TraumaSaveDialog };
