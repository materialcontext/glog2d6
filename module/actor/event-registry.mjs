// module/actor/event-registry.mjs
export class EventHandlerRegistry {
    constructor(sheet) {
        this.sheet = sheet;
        this.eventMappings = this.defineEventMappings();
    }

    defineEventMappings() {
        return [
            // Clickable elements - delegate to roll handler
            { selector: '.attribute-card.clickable', event: 'click', handler: '_onAttributeRoll' },
            { selector: '.attribute-save', event: 'click', handler: '_onSaveRoll' },
            { selector: '.combat-card.clickable', event: 'click', handler: 'handleCombatAction' },
            { selector: '.action-card.clickable', event: 'click', handler: 'handleGenericAction' },
            { selector: '.movement-display.clickable', event: 'click', handler: '_onMovementRoll' },
            { selector: '.heal-btn', event: 'click', handler: 'handleHeal' },

            // Item interactions
            { selector: '.weapon-attack-btn', event: 'click', handler: '_onWeaponAttack' },
            { selector: '.equipped-toggle', event: 'change', handler: 'handleEquipmentToggle' },

            // Spells: the dice buttons commit, the name only describes
            { selector: '.spell-md-btn', event: 'click', handler: 'handleSpellCastDice' },
            { selector: '.spell-detail-btn', event: 'click', handler: 'handleSpellDetails' },

            // UI controls
            { selector: '.rest-btn', event: 'click', handler: 'handleRest' },
            { selector: '.hp-step', event: 'click', handler: 'handleHpStep' },
            { selector: '.track-step', event: 'click', handler: 'handleTrackStep' },
            { selector: '.class-select', event: 'change', handler: 'handleClassSelect' },

            // Item management
            { selector: '.item-create', event: 'click', handler: 'handleItemCreate' },
            { selector: '.item-edit', event: 'click', handler: 'handleItemEdit' },
            { selector: '.item-delete', event: 'click', handler: 'handleItemDelete' },

            // Note Management
            { selector: '.note-card', event: 'click', handler: 'handleNoteOpen' },
            { selector: '.note-reveal', event: 'click', handler: 'handleNoteReveal' },

            // Feature and torch controls
            { selector: '.torch-btn', event: 'click', handler: 'handleTorchToggle' },
            { selector: '.torch-icon[data-action="toggle-torch"]', event: 'click', handler: 'handleTorchItemToggle' },
            { selector: '.add-class-features', event: 'click', handler: 'handleAddClassFeatures' },
            { selector: '.feature-card', event: 'click', handler: 'handleFeatureToggle' },

            // trauma and wounds
            { selector: '.trauma-save-btn', event: 'click', handler: 'handleTraumaSave' },
            { selector: '.remove-wound-btn', event: 'click', handler: 'handleRemoveWound' },
            { selector: '.advance-wound-btn', event: 'click', handler: 'handleAdvanceWound' },
            { selector: '.add-wound-btn', event: 'click', handler: 'handleAddWound' },

            // rollable featues
            { selector: '.feature-roll-btn', event: 'click', handler: 'handleFeatureRoll' },

            // reputation
            { selector: '.reputation-select', event: 'change', handler: 'handleReputationSelect' }
        ];
    }

    registerAllEventHandlers(html) {
        this.eventMappings.forEach(mapping => {
            this.registerEventHandler(html, mapping);
        });
    }

    registerEventHandler(html, { selector, event, handler }) {
        const handlerMethod = this.sheet[handler];

        if (!handlerMethod) {
            console.warn(`Handler method ${handler} not found on sheet`);
            return;
        }

        html.find(selector)[event](handlerMethod.bind(this.sheet));
    }
}

export class ActionHandlerMap {
    constructor(sheet) {
        this.sheet = sheet;
        this.actionHandlers = this.defineActionHandlers();
    }

    defineActionHandlers() {
        return {
            // Combat actions
            'attack': (event) => this.sheet.rollHandler.handleAttackRoll(event),
            'defend': (event) => this.sheet.rollHandler.handleDefenseRoll(event),
            'defend-melee': (event) => this.sheet.rollHandler.handleMeleeDefenseRoll(event),
            'defend-ranged': (event) => this.sheet.rollHandler.handleRangedDefenseRoll(event),

            // Skill actions
            'sneak': (event) => this.sheet.rollHandler.handleSneakRoll(event),
            'hide': (event) => this.sheet.rollHandler.handleHideRoll(event),
            'disguise': (event) => this.sheet.rollHandler.handleDisguiseRoll(event),
            'reaction': (event) => this.sheet.rollHandler.handleReactionRoll(event),
            'diplomacy': (event) => this.sheet.rollHandler.handleDiplomacyRoll(event),
            'intimidate': (event) => this.sheet.rollHandler.handleIntimidateRoll(event),

            // The engine: silver carried out becomes experience
            'bank-haul': (event) => this.sheet.handleBankHaul(event),

            // The status bar's drawers
            'status-group': (event) => this.sheet.handleStatusGroup(event)
        };
    }

    executeAction(actionName, event) {
        const handler = this.actionHandlers[actionName];

        if (!handler) {
            console.warn(`No handler found for action: ${actionName}`);
            return;
        }

        return handler(event);
    }
}
