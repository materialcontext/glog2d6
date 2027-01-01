// module/actor/systems/actor-bonus-system.ms
import { BonusCalculator } from "../../systems/bonus-calculator.mjs";
import { conditionSummary } from "../../systems/conditions.mjs";
import { noiseBreakdown, noisyPieces, sneakPenalty } from "../../systems/noise.mjs";

export class ActorBonusSystem {
    constructor(actor) {
        this.actor = actor;
        this.bonusCalculator = new BonusCalculator(actor);
    }

    calculateAndApplyAllBonuses() {
        try {
            if (this.actor.type !== "character") return;

            const bonuses = this.bonusCalculator.calculateBonuses();
            this.applyBonusesToActorData(bonuses);
            this.applyWoundPenalties();
            this.applyNoise();
        } catch (error) { // we need to keep running but be made VERY aware
            console.error(`🚨 BONUS CALCULATION FAILED FOR ${this.actor.name.toUpperCase()}! 🚨`);
            console.error('Error details:', error);
            console.error('Stack trace:', error.stack);

            if (globalThis.ui?.notifications) {
                ui.notifications.error(`Bonus calculation failed for ${this.actor.name}: ${error.message}`, { permanent: true });
            }
        }
    }

    applyBonusesToActorData(bonuses) {
        for (const [target, bonusData] of bonuses) {
            this.applyBonusToSpecificTarget(target, bonusData.total, bonusData.breakdown);
        }
    }

    applyBonusToSpecificTarget(target, totalBonus, breakdown) {
        const bonusApplier = new BonusTargetApplier(this.actor.system);
        bonusApplier.applyBonus(target, totalBonus, breakdown);
    }

    applyWoundPenalties() {
        if (!this.actor.traumaSystem) console.log("NO TRAUMA SYSTEM!!!");

        // Ensure wounds structure exists
        if (!this.actor.system.wounds) console.log("NO WOUNDS SYSTEM");

        const penalties = this.actor.traumaSystem.getWoundPenalties();

        // Apply stat penalties to effective values.
        //
        // The floor is 0, not 1. An attribute reaching 0 is the trigger for a
        // condition (systems/conditions), so clamping at 1 made that rule
        // unreachable: no amount of damage could ever spend a stat all the way
        // down.
        for (const [stat, penalty] of Object.entries(penalties.stats)) {
            if (penalty > 0) {
                const attr = this.actor.system.attributes[stat];
                const effectiveValue = Math.max(0, attr.value - penalty);
                attr.effectiveValue = effectiveValue;
                attr.effectiveMod = this.actor.attributeSystem.calculateSingleModifier(effectiveValue);
            }
        }

        // A spent attribute does not kill; it takes something away and leaves
        // the character standing. Derived so the sheet and the chat cards read
        // from one place.
        this.actor.system.conditions = conditionSummary(this.actor.system.attributes);

        // Store wound effects for UI display
        this.actor.system.wounds.effects = {
            statReductions: Object.fromEntries(Object.entries(penalties.stats).filter(([, v]) => v > 0)),
            movementReduction: penalties.movement,
            noHealing: penalties.healing,
            extendedHealing: penalties.extendedHealing,
            deathOnFailure: penalties.deathOnFailure,
            sleepDisruption: penalties.sleepDisruption,
            combatEffects: penalties.combatEffects,
            attackPenalty: penalties.attackPenalty,
            defensePenalty: penalties.defensePenalty,
            reactionPenalty: penalties.reactionPenalty
        };

        this.applyAttackPenalty(penalties.attackPenalty);
    }

    /**
     * A wound that costs you attacks costs you attacks.
     *
     * This was computed, stored and printed on the sheet for a long time
     * without ever being subtracted from anything: the status bar said
     * "Attack -1" while the FIREARM button went on reading its undamaged
     * number, and a player reasonably believed the penalty was in it.
     *
     * It lands on combat.attack.bonus rather than on the tile, because the
     * tile is not the only reader: systems/contest resolves against
     * attack.value + attack.bonus, and so does roll-requests. One
     * subtraction here and every one of them agrees.
     *
     * The breakdown gets a line too, so the tooltip shows the penalty
     * instead of the button quietly being lower than its parts explain.
     */
    applyAttackPenalty(penalty) {
        const cost = Math.max(0, Number(penalty) || 0);
        if (!cost) return;

        const attack = this.actor.system.combat?.attack;
        if (!attack) return;

        attack.bonus = (attack.bonus || 0) - cost;
        attack.bonusBreakdown = [
            ...(attack.bonusBreakdown ?? []),
            { source: "Wounds", value: -cost, type: "wound" }
        ];
    }

    /**
     * Armour that rattles, against Sneak alone.
     *
     * Applied after the bonuses rather than through the bonus pipeline
     * because it is not a feature granting something: it is kit taking it
     * away, and it has to land after the stealth handler has finished
     * adding, or a Thief's template bonus would overwrite it.
     */
    applyNoise() {
        const items = [...(this.actor.items ?? [])];
        const penalty = sneakPenalty(items);

        this.actor.system.noise = {
            pieces: noisyPieces(items),
            penalty
        };

        if (!penalty) return;

        const sneak = this.actor.system.skills?.sneak;
        if (!sneak) return;

        sneak.bonus = (sneak.bonus || 0) - penalty;
        sneak.noiseBreakdown = noiseBreakdown(items);
    }
}

class BonusTargetApplier {
    constructor(systemData) {
        this.system = systemData;
        this.targetHandlers = this.createSpecialTargetHandlers();
    }

    createSpecialTargetHandlers() {
        return {
            "skills.stealth.bonus": this.applyStealthBonus.bind(this),
            "skills.reaction.bonus": this.applyReactionBonus.bind(this),
            "spellSlots": this.applySpellSlotsBonus.bind(this),
            "magicDiceMax": this.applyMagicDiceMaxBonus.bind(this),
        };
    }

    applyBonus(target, totalBonus, breakdown) {
        const specialHandler = this.targetHandlers[target];

        if (specialHandler) {
            specialHandler(totalBonus, breakdown);
            return;
        }

        // FIXED: Properly navigate to the target property
        const pathParts = target.split(".");
        const propertyName = pathParts.pop(); // Last part is the property name
        const targetObject = pathParts.reduce((obj, key) => {
            if (!obj || !obj[key]) {
                throw new Error(`Invalid bonus target path: ${target}. Missing: ${key}`);
            }
            return obj[key];
        }, this.system);

        // CRITICAL: Verify the target object exists and is valid
        if (!targetObject || typeof targetObject !== 'object') {
            throw new Error(`FATAL: Bonus target ${target} resolved to non-object: ${typeof targetObject} (${targetObject})`);
        }

        // Apply the bonus safely
        targetObject[propertyName] = (targetObject[propertyName] || 0) + totalBonus;
        targetObject[`${propertyName}Breakdown`] = breakdown;
    }

    applyStealthBonus(totalBonus, breakdown) {
        const stealthSkills = ["sneak", "hide", "disguise"];
        for (const skill of stealthSkills) {
            this.system.skills[skill].bonus = (this.system.skills[skill].bonus || 0) + totalBonus;
            this.system.skills[skill].breakdown = breakdown;
        }
    }

    applyReactionBonus(totalBonus, breakdown) {
        const socialSkills = ["reaction", "diplomacy", "intimidate"];
        for (const skill of socialSkills) {
            this.system.skills[skill].bonus = (this.system.skills[skill].bonus || 0) + totalBonus;
            this.system.skills[skill].breakdown = breakdown;
        }
    }

    applySpellSlotsBonus(totalBonus, _breakdown) {
        this.system.spellSlots = (this.system.spellSlots || 0) + totalBonus;
    }

    applyMagicDiceMaxBonus(totalBonus, breakdown) {
        this.system.magicDiceMax = Math.max(0, (this.system.magicDiceMax || 0) + totalBonus);
        this.system.magicDiceMaxBreakdown = breakdown;
    }
}
