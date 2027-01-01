// module/dialogs/roll-request-dialog.mjs
import { ROLL_TYPES, SKILL_ATTRS, DEFAULT_SAVE_ATTRIBUTE} from "../systems/roll-requests.mjs";
import { REACTION_MODIFIERS } from "../systems/reaction.mjs";
import { MORALE_GUIDE, MORALE_TRIGGERS } from "../systems/morale.mjs";
import { actorChoices, selectedActorIds, wireActorPicker } from "./actor-picker.mjs";
import { requestParams, selectedTypes, typeChoices, wireRequestFields } from "./request-form.mjs";
import { FULFILMENT_LABELS } from "../systems/roll-requests.mjs";

const ATTRIBUTES = ["str", "dex", "con", "int", "wis", "cha"];
/** Which of an opponent's two defences a blow is measured against. */
const WEAPON_TYPES = ["melee", "ranged", "firearm", "thrown", "explosive"];

/**
 * One dialog for everything the GM can call for.
 *
 * There were two -- a plain one for group rolls and a better one for recon --
 * which is how recon ended up with a character filter and nothing else did.
 * The type now decides which inputs appear, so a trauma save is asked for the
 * same way a save is.
 */
export class RollRequestDialog extends FormApplication {
    /** @param {string} [type] the kind of request to open on. */
    constructor(type = "attribute") {
        super();
        this.type = type;
    }

    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            id: "glog-roll-request",
            classes: ["glog2d6"],
            title: "Call For a Roll",
            template: "systems/glog2d6/templates/dialogs/roll-request.hbs",
            width: 400,
            height: "auto"
        });
    }

    getData() {
        return {
            types: typeChoices(),
            attributes: ATTRIBUTES,
            // Built here rather than compared in the template: this dialog's
            // Handlebars has neither an `eq` nor a `selectOptions` helper.
            attributeChoices: ATTRIBUTES.map(a => ({
                key: a,
                label: a.toUpperCase(),
                selected: a === DEFAULT_SAVE_ATTRIBUTE
            })),
            // Prefilled for a save; the GM can still pick another.
            defaultAttribute: DEFAULT_SAVE_ATTRIBUTE,
            skills: Object.keys(SKILL_ATTRS),
            actors: actorChoices(game.actors),
            attackers: this._attackers(),
            tables: game.tables?.map(table => table.name) ?? [],
            situations: REACTION_MODIFIERS,
            triggers: MORALE_TRIGGERS,
            moraleGuide: MORALE_GUIDE,
            opponents: this._attackers(),
            weaponTypes: WEAPON_TYPES,
            fulfilments: FULFILMENT_LABELS
        };
    }

    /**
     * Anything that could have struck someone. Monsters are characters the GM
     * runs, so the ones nobody plays are listed first -- that is as close to
     * "the world's monsters" as the data now gets.
     */
    _attackers() {
        return [...game.actors]
            .filter(actor => actor?.name)
            .sort((a, b) => (a.hasPlayerOwner === b.hasPlayerOwner
                ? a.name.localeCompare(b.name)
                : a.hasPlayerOwner ? 1 : -1))
            .map(actor => ({ id: actor.id, name: actor.name }));
    }

    activateListeners(html) {
        super.activateListeners(html);
        const root = html[0] ?? html;

        const select = root.querySelector("[name=type]");
        if (select) {
            for (const option of select.options) option.selected = option.value === this.type;
        }

        wireRequestFields(root);
        wireActorPicker(root);
    }

    async _updateObject(event, data) {
        const actorIds = selectedActorIds(data);
        if (!actorIds.length) return ui.notifications.warn("Select at least one character");

        const types = selectedTypes(data.type);
        if (!types.length) return ui.notifications.warn("Pick at least one kind of roll");

        try {
            await game.glog2d6.gmRollSystem.create(
                types, actorIds, requestParams(types, data),
                { fulfilment: data.fulfilment, subtle: Boolean(data.subtle) }
            );
            const named = types.map(type => ROLL_TYPES[type].name).join(" or ");
            ui.notifications.info(`${named} called for`);
        } catch (error) {
            ui.notifications.error(error.message);
        }
    }
}
