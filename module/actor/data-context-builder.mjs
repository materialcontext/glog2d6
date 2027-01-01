// module/actor/data-context-builder.mjs
import { decorateWounds, woundsFromItems } from "../systems/wounds.mjs";
import { hasAvailableClassFeatures } from './handlers/feature-handlers.mjs';
import { analyzeEquippedWeapons, hasFeature } from '../utils/actor-analysis.mjs';
import {
    classOptions,
    classDisplayName,
    effectiveClassKey,
    isCustomClass,
    selectedClassOption
} from './class-identity.mjs';
import {
    attackTiles,
    attributeTiles,
    castingOptions,
    defenseTiles,
    encumbranceNote,
    hpBar,
    wornKit,
    inflictedWoundTable,
    magicDiceFields,
    magicDicePips,
    partitionItems,
    skillChips,
    woundEffectRows
} from './sheet-readouts.mjs';
import { DEFAULT_SHEET_MODE, SHEET_MODES, modeToggleLabel, normalizeMode } from './sheet-mode.mjs';
import { progress, readyToLevel } from '../systems/advancement.mjs';
import { RESET_LABELS, canGain, canSpend, pips, tracksFor } from '../systems/tracks.mjs';
import { statusBar } from '../systems/status-bar.mjs';
import {
    armourParts, featureParts, part, tooltip, woundPart
} from '../systems/breakdown.mjs';
import { conditionSummary } from '../systems/conditions.mjs';

/** A missing slot count is zero, not NaN printed into the status bar. */
const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

export class DataContextBuilder {
    constructor(actor) {
        this.actor = actor;
    }

    buildCompleteContext(baseContext, { mode = DEFAULT_SHEET_MODE } = {}) {
        const enhancer = new ContextEnhancer(this.actor, baseContext)
            .addBasicData()
            .addModeData(mode)
            .addEditModeData();

        if (CONFIG.GLOG?.CLASSES && CONFIG.GLOG?.FEATURES) {
            enhancer.addClassData().addFeatureData();
        } else {
            enhancer.addUnconfiguredClassData();
        }

        return enhancer
            .addWeaponAnalysis()
            .addAcrobatTraining()
            .addWoundData()
            .addViewModels()
            .getContext();
    }

    /**
     * The context a sheet can still render when CONFIG.GLOG never loaded, and
     * the one the hireling sheet uses because it has no class or features.
     */
    _buildSafeContext(baseContext) {
        return new ContextEnhancer(this.actor, baseContext)
            .addBasicData()
            .addModeData(SHEET_MODES.FULL)
            .addEditModeData()
            .addUnconfiguredClassData()
            .addWeaponAnalysis()
            .addAcrobatTraining()
            .addWoundData()
            .addViewModels()
            .getContext();
    }
}

class ContextEnhancer {
    constructor(actor, context) {
        this.actor = actor;
        this.context = context;
    }

    addBasicData() {
        this.context.rollData = this.actor.getRollData();
        this.context.system = this.actor.system;
        this.context.flags = this.actor.flags;
        return this;
    }

    addModeData(mode) {
        const resolved = normalizeMode(mode);
        this.context.mode = resolved;
        this.context.isCompact = resolved === SHEET_MODES.COMPACT;
        this.context.modeToggleLabel = modeToggleLabel(resolved);
        return this;
    }

    addEditModeData() {
        // Compact is a palette, not an editor -- it has nothing to type into,
        // so it never renders the edit-mode variant of anything.
        const flagged = this.actor.getFlag("glog2d6", "editMode") === true;
        this.context.editMode = flagged && !this.context.isCompact;
        return this;
    }

    addClassData() {
        const classNames = this.classNames();
        const details = this.actor.system?.details ?? {};

        this.context.availableClasses = classNames;
        this.context.classOptions = classOptions(classNames);
        this.context.selectedClass = selectedClassOption(details, classNames);
        this.context.isCustomClass = isCustomClass(this.context.selectedClass);
        this.context.classKey = effectiveClassKey(details, classNames);
        this.context.classDisplay = classDisplayName(details);
        return this;
    }

    /**
     * No class list to choose from, so the dropdown would be a lie: the sheet
     * falls back to a plain custom name.
     */
    addUnconfiguredClassData() {
        const details = this.actor.system?.details ?? {};

        this.context.availableClasses = [];
        this.context.classOptions = classOptions([]);
        this.context.selectedClass = selectedClassOption(details, []);
        this.context.isCustomClass = true;
        this.context.classKey = "";
        this.context.classDisplay = classDisplayName(details);
        this.context.hasAvailableFeatures = false;
        return this;
    }

    addFeatureData() {
        this.context.hasAvailableFeatures = this.checkForAvailableFeatures();
        return this;
    }

    addWeaponAnalysis() {
        this.context.weaponAnalysis = analyzeEquippedWeapons(this.actor.items);
        return this;
    }

    addAcrobatTraining() {
        this.context.hasAcrobatTraining = hasFeature(this.actor.items, "Acrobat Training");
        return this;
    }

    addWoundData() {
        this.context.wounds = decorateWounds(woundsFromItems(this.actor.items ?? []));
        return this;
    }

    addViewModels() {
        const system = this.actor.system ?? {};
        const items = Array.from(this.actor.items ?? []);

        this.context.attackTiles = attackTiles({
            combat: system.combat,
            weaponAnalysis: this.context.weaponAnalysis
        });
        this.context.defenseTiles = defenseTiles({
            defense: system.defense,
            hasAcrobatTraining: this.context.hasAcrobatTraining
        });
        // Every rollable number says where it came from. The parts were
        // always computed -- the bonus calculator records the feature that
        // granted each one -- and were simply never shown next to the
        // button they change. See systems/breakdown.
        const effects = system.wounds?.effects ?? {};
        const dex = num(system.attributes?.dex?.effectiveMod ?? system.attributes?.dex?.mod);

        this.context.combatTiles = [
            ...this.context.attackTiles.map(tile => ({
                ...tile,
                kind: "attack",
                tip: tooltip(`Roll ${tile.label}`, [
                    part("Attribute", num(tile.value) - num(system.combat?.attack?.bonus)
                        + num(effects.attackPenalty)),
                    ...featureParts(system.combat?.attack?.bonusBreakdown),
                    woundPart("Wounds", effects.attackPenalty)
                ])
            })),
            ...this.context.defenseTiles.map(tile => ({
                ...tile,
                kind: "defend",
                // The armour bonus used to live in the "In effect" panel, a
                // column away from the button that adds it. This is where it
                // belongs.
                tip: tooltip(`Roll ${tile.label}`, [
                    part("Dexterity", Math.max(0, dex)),
                    ...armourParts(items),
                    part("Encumbrance", -num(system.inventory?.encumbrance)),
                    woundPart("Wounds", effects.defensePenalty)
                ])
            }))
        ];

        this.context.hpBar = hpBar(system.hp?.value, system.hp?.max);

        // What the party is actually playing for. Without these two on the
        // sheet the only quantities a player watches move are combat ones,
        // and a table optimises for what it can see.
        this.context.xpBar = progress(system.xp?.value);
        this.context.readyToLevel = readyToLevel(system);
        this.context.haul = Math.max(0, Math.floor(Number(system.wealth?.hauled) || 0));

        // An attribute spent to 0 costs a capacity, not a life. Recomputed
        // here rather than trusted from the document, so the sheet agrees with
        // the attributes it is drawing next to it.
        this.context.conditions = conditionSummary(system.attributes);

        // The counts six features already ask a player to keep in their head.
        this.context.tracks = tracksFor(this.actor).map(entry => ({
            ...entry,
            pips: pips(entry.track),
            canSpend: canSpend(entry.track),
            canGain: canGain(entry.track),
            resetLabel: RESET_LABELS[entry.track.reset] ?? ""
        }));

        this.context.attributeTiles = attributeTiles(system.attributes).map(tile => ({
            ...tile,
            tip: tooltip(`Roll ${tile.label}`, [
                part(`${tile.label} ${tile.value}`, tile.mod),
                woundPart("Wounds", tile.mod - tile.effectiveMod)
            ])
        }));

        this.context.skillChips = skillChips(system.skills).map(chip => {
            const skill = system.skills?.[chip.key] ?? {};
            return {
                ...chip,
                tip: tooltip(`Roll ${chip.label}`, [
                    ...featureParts(skill.breakdown),
                    ...featureParts(skill.noiseBreakdown)
                ], {
                    note: chip.bonus === 0 && !(skill.breakdown ?? []).length
                        ? "Rolled on the attribute alone."
                        : ""
                })
            };
        });
        this.context.magicDice = magicDicePips(system.magicDiceCurrent, system.magicDiceMax);

        // The field edits what was granted by hand, not the derived total --
        // see sheet-readouts/magicDiceFields.
        this.context.magicDicePool = magicDiceFields({
            granted: this.actor._source?.system?.magicDiceMax,
            total: system.magicDiceMax,
            current: system.magicDiceCurrent
        });
        this.context.castingOptions = castingOptions(system.magicDiceCurrent);
        this.context.encumbranceNote = encumbranceNote(system.inventory);
        this.context.woundEffects = woundEffectRows(system.wounds?.effects);

        // The foot of the sheet: everything currently costing you something,
        // on one line that never changes height. See systems/status-bar for
        // what collapses and why conditions never do.
        this.context.statusBar = statusBar({
            resources: [
                { key: "XP", value: this.context.xpBar.xp, sub: `/${this.context.xpBar.next}`,
                  title: `${this.context.xpBar.xp} experience. ${this.context.xpBar.needed} more to level.` },
                { key: "HAUL", value: this.context.haul, sub: "s",
                  title: "Silver carried out, not yet banked." },
                { key: "SLOTS", value: num(system.inventory?.used), sub: `/${num(system.inventory?.max)}`,
                  title: "Inventory slots filled." }
            ],
            conditions: this.context.conditions.conditions,
            wounds: this.context.woundEffects,
            kit: { ...wornKit(items), noisy: system.noise?.pieces ?? [] },
            load: {
                total: num(system.inventory?.encumbrance),
                fromSlots: num(system.inventory?.slotEncumbrance),
                fromKit: num(system.inventory?.equipmentEncumbrance)
            }
        });
        this.context.inflictsFrom = inflictedWoundTable({ items, system });
        this.context.itemsByKind = partitionItems(items);
        return this;
    }

    getContext() {
        return this.context;
    }

    classNames() {
        return (CONFIG.GLOG?.CLASSES ?? []).map(cls => cls.name).filter(Boolean);
    }

    checkForAvailableFeatures() {
        try {
            return hasAvailableClassFeatures(this.actor);
        } catch (error) {
            console.warn('Error checking available features:', error);
            return false;
        }
    }
}
