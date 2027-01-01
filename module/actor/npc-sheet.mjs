// module/actor/npc-sheet.mjs
import { GLOG2D6ActorSheet } from "./actor-sheet.mjs";
import { DataContextBuilder } from './data-context-builder.mjs';
import { ItemManagementHandler } from './handlers/item-management-handler.mjs';
import { DEFAULT_SCHOOL } from '../systems/mishaps.mjs';
import { MORALE_GUIDE } from '../systems/morale.mjs';

/**
 * The sheet for a creature the GM runs.
 *
 * It is a statblock, not a character sheet with things taken away. The
 * difference that matters is where the combat numbers come from: a character
 * derives attack from its class level and defence from the armour in its
 * inventory, and a monster has neither. So an NPC *prints* both, into
 * `system.opposition`, which the contest already reads before it derives
 * anything.
 *
 * Deliberately absent, because the engine and the economy are the party's:
 * XP and haul, class and templates, features and tracks, skills, inventory
 * slots and encumbrance, torch, rest and downtime, the wound recovery track,
 * and the play/edit toggle -- a GM builds a monster in one pass, often
 * mid-session, so every field is live.
 *
 * Magic is the one player subsystem that crosses over, because caster NPCs
 * get the real machinery. The block stays hidden until the GM gives the
 * creature a die.
 */
export class GLOG2D6NpcSheet extends GLOG2D6ActorSheet {
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["glog2d6", "sheet", "actor", "glog-npc"],
            width: 520,
            height: 680,
            tabs: []
        });
    }

    get template() {
        return "systems/glog2d6/templates/actor/actor-npc-sheet.hbs";
    }

    /** Only what a statblock needs: items for spells, and a context. */
    initializeMixinsAndComponents() {
        this.itemManager = new ItemManagementHandler(this);
        this.dataContextBuilder = new DataContextBuilder(this.actor);
    }

    _ensureComponentsInitialized() {
        if (this._componentsInitialized) return;
        this.initializeMixinsAndComponents();
        this._componentsInitialized = true;
    }

    async getData() {
        this._ensureComponentsInitialized();

        const context = await foundry.appv1.sheets.ActorSheet.prototype.getData.call(this);
        const result = this.dataContextBuilder._buildSafeContext(context);

        result.spells = this.actor.items.filter(i => i.type === "spell");
        result.isCaster = Number(this.actor.system?.magicDiceMax) > 0;
        result.school = this.actor.system?.details?.school || DEFAULT_SCHOOL;

        // What the morale number means, so the GM is not guessing at 7.
        result.moraleGuide = MORALE_GUIDE;

        // Always editable: there is no play mode for a creature the GM runs.
        result.editMode = true;

        return result;
    }

    /**
     * The parent's listeners lean on components this sheet does not build,
     * so this goes straight to the grandparent and registers its own.
     */
    activateListeners(html) {
        foundry.appv1.sheets.ActorSheet.prototype.activateListeners.call(this, html);
        if (!this.isEditable) return;

        html.find('.item-create').click(this.handleItemCreate.bind(this));
        html.find('.item-delete').click(this.handleItemDelete.bind(this));
        html.find('.item-edit').click(this.handleItemEdit.bind(this));
        html.find('[data-action="cast-spell"]').click(this.handleCastSpell.bind(this));
    }

    async handleItemCreate(event) {
        return this.itemManager.handleItemCreate(event);
    }

    async handleItemDelete(event) {
        return this.itemManager.handleItemDelete(event);
    }

    async handleItemEdit(event) {
        const id = event.currentTarget.closest('[data-item-id]')?.dataset.itemId;
        this.actor.items.get(id)?.sheet.render(true);
    }

    /** A caster NPC casts the way a PC does, mishaps and all. */
    async handleCastSpell(event) {
        event.preventDefault();
        const row = event.currentTarget.closest('[data-item-id]');
        const spell = this.actor.items.get(row?.dataset.itemId);
        if (!spell) return;

        const dice = Number(event.currentTarget.dataset.dice) || 1;
        await this.actor.castSpellWithDice(spell, dice);
    }
}
