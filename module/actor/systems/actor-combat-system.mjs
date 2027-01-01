import { BreakageCalculator } from "../../systems/breakage-calculator.mjs";

export class ActorCombatSystem {
    constructor(actor) {
        this.actor = actor;
    }

    calculateCombatStats() {
        if (this.actor.type !== "character") return;

        this.calculateAttackValue();
        this.calculateDefenseValues();
    }

    calculateAttackValue() {
        const level = this.actor.system.details.level || 1;

        // Ensure structure exists
        if (!this.actor.system.combat) this.actor.system.combat = {};
        if (!this.actor.system.combat.attack) {
            this.actor.system.combat.attack = { value: 0, bonus: 0, breakdown: [] };
        }

        this.actor.system.combat.attack.value = level;

        console.log(`Attack calculation for ${this.actor.name}: Base = ${level} (level)`);
    }

    calculateDefenseValues() {
        const defenseCalculator = new DefenseCalculator(this.actor);
        const defenseData = defenseCalculator.calculateAll();

        this.actor.system.defense = defenseData;
    }
}

class DefenseCalculator {
    constructor(actor) {
        this.actor = actor;
        this.items = actor.items;
        this.system = actor.system;
    }

    calculateAll() {
        const armorData = this.calculateArmorBonuses();
        const dexBonus = this.calculateDexterityBonus();
        const specialBonuses = this.getSpecialDefenseBonuses();

        // A wound that costs you defence costs you defence. Stored and
        // printed for a long time without ever being subtracted, so the
        // status bar read "Defence -1" beside a button that had not moved.
        //
        // Safe here because defence is calculated after the bonus system
        // has run, which is what fills in wounds.effects.
        const wound = Math.max(0, Number(this.system.wounds?.effects?.defensePenalty) || 0);

        return {
            armor: armorData.armor,
            shield: armorData.shield,
            dexBonus: dexBonus,
            // What went into the number, named, for the Defend tooltip.
            //
            // Reported here rather than reconstructed by the sheet, because
            // the sheet would get it wrong: only the FIRST equipped armour
            // and the FIRST equipped shield count, and breakage reduces what
            // each is worth. A tooltip that added up every worn piece at its
            // printed bonus would disagree with the button above it.
            sources: armorData.sources
                .concat(dexBonus > 0 ? [{ label: "Dexterity", value: dexBonus }] : [])
                .concat(wound ? [{ label: "Wounds", value: -wound }] : []),
            meleeBonus: specialBonuses.melee,
            rangedBonus: specialBonuses.ranged,
            meleeTotal: armorData.total + dexBonus + specialBonuses.melee - wound,
            rangedTotal: armorData.total + dexBonus + specialBonuses.ranged - wound,
            total: armorData.total + dexBonus - wound, // Backwards compatibility
            woundPenalty: wound,
            armorEncumbrance: armorData.encumbrance
        };
    }

    calculateArmorBonuses() {
        const armorBonus = this.getEquippedArmorBonus();
        const shieldBonus = this.getEquippedShieldBonus();
        const armorEncumbrance = this.getArmorEncumbrance();

        const worn = this.items.find(item => item.type === "armor" && item.system.equipped);
        const held = this.items.find(item => item.type === "shield" && item.system.equipped);

        // Named at the value they are actually contributing, which is not
        // the value printed on the item once it has taken breakage.
        const sources = [];
        if (worn && armorBonus) sources.push({ label: worn.name || "Armour", value: armorBonus });
        if (held && shieldBonus) sources.push({ label: held.name || "Shield", value: shieldBonus });

        return {
            armor: armorBonus,
            shield: shieldBonus,
            total: armorBonus + shieldBonus,
            encumbrance: armorEncumbrance,
            sources
        };
    }

    calculateDexterityBonus() {
        const dexMod = this.system.attributes.dex.effectiveMod;
        return dexMod > 0 ? dexMod : 0;
    }

    getSpecialDefenseBonuses() {
        return {
            melee: this.system.defense?.meleeBonus || 0,
            ranged: this.system.defense?.rangedBonus || 0
        };
    }

    getEquippedArmorBonus() {
        const armor = this.items.find(item => item.type === "armor" && item.system.equipped);
        if (!armor) return 0;

        const originalBonus = armor.system.armorBonus || 0;
        const breakageLevel = armor.system.breakage?.level || 0;
        return BreakageCalculator.calculateArmorBonus(originalBonus, breakageLevel);
    }

    getEquippedShieldBonus() {
        const shield = this.items.find(item => item.type === "shield" && item.system.equipped);
        if (!shield) return 0;

        const originalBonus = shield.system.armorBonus || 0;
        const breakageLevel = shield.system.breakage?.level;
        return BreakageCalculator.calculateArmorBonus(originalBonus, breakageLevel);
    }

    getArmorEncumbrance() {
        const armor = this.items.find(item => item.type === "armor" && item.system.equipped);
        return armor?.system.encumbrancePenalty || 0;
    }
}
