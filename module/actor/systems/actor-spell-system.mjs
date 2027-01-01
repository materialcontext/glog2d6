// module/actor/systems/actor-spell-system.mjs
import { blocksCasting } from "../../systems/conditions.mjs";
import { beginCast, firesImmediately } from "../../systems/casting.mjs";
import { castingConsequence, doomFor, doomStanding, mishapFor, schoolFor } from "../../systems/mishaps.mjs";

export class ActorSpellSystem {
    constructor(actor) {
        this.actor = actor;
    }

    /**
     * Fire a spell that has been held across turns.
     *
     * The countdown is over, so this skips the "does it fire now" question
     * that castSpellWithDice asks -- otherwise a held cast would begin
     * holding itself again, forever.
     */
    async fireHeldCast() {
        const cast = this.actor.system?.casting;
        const spell = this.actor.items.get(cast?.spellId);
        if (!spell) {
            await this.actor.update({ "system.casting.remaining": 0 });
            return null;
        }

        const caster = new SpellCaster(this.actor, spell, cast.dice);
        const result = await caster.fireSpell();
        await this.actor.update({ "system.casting": beginCast({}, 0) });
        return result;
    }

    async castSpellWithDice(spell, diceCount) {
        // Withered does not stop a spell. A ruined body is not a ruined
        // wizard, and casting is not a physical action -- so only Vacant,
        // which leaves nobody in there to cast, reaches this. A spell that
        // genuinely demands the body is the GM's call, not the system's.
        const stopped = blocksCasting(this.actor?.system?.conditions?.keys ?? []);
        if (stopped.blocked) {
            ui.notifications?.warn(`${this.actor.name} is ${stopped.by.name} and cannot cast.`);
            return null;
        }

        const spellCaster = new SpellCaster(this.actor, spell, diceCount);
        return spellCaster.castSpell();
    }
}

class SpellCaster {
    constructor(actor, spell, diceCount) {
        this.actor = actor;
        this.spell = spell;
        this.diceCount = diceCount;
    }

    async castSpell() {
        // A spell of more than one die does not fire the turn it is begun.
        // The dice are not rolled yet either: an interrupted spell refunds
        // everything, and there is nothing to refund if nothing was spent.
        if (!firesImmediately(this.diceCount)) return this.beginHeldCast();
        return this.fireSpell();
    }

    /** Hold the spell, and tell the table how long for. */
    async beginHeldCast() {
        const cast = beginCast(this.spell, this.diceCount, game.combat?.round ?? 0);
        await this.actor.update({ "system.casting": cast });

        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: this.actor }),
            content: `<div class="glog2d6-spell-result">
                <h3>${this.actor.name} begins casting ${this.spell.name}</h3>
                <div class="text-small text-muted">
                    ${cast.dice} MD invested &mdash; fires after ${cast.turns - 1}
                    other character${cast.turns - 1 === 1 ? "" : "s"} act.
                    Taking damage calls for an Intelligence check to hold it.
                </div>
            </div>`,
            flags: { glog2d6: { castingStarted: this.spell.id } }
        });

        return { held: true, cast };
    }

    /** Roll the dice and resolve the spell. */
    async fireSpell() {
        const rollResult = await this.rollMagicDice();
        const magicDiceResult = this.analyzeMagicDiceRoll(rollResult);

        await this.updateActorMagicDice(magicDiceResult);

        // The Ether's price, paid before the spell's own effect is read.
        const consequence = await this.resolveConsequence(magicDiceResult.results);

        await this.sendSpellResultMessage(rollResult, magicDiceResult, consequence);

        return { ...magicDiceResult, consequence };
    }

    /**
     * Roll the mishap, or take the next doom.
     *
     * Triples escalate rather than stack: a doom is already far worse than a
     * mishap, so a cast that shows three of a kind owes one doom and no
     * mishap. Four of a kind is still one doom; there is no fourth to give.
     */
    async resolveConsequence(results) {
        const { mishap, doom, face, count } = castingConsequence(results);
        if (!mishap && !doom) return null;

        const standing = doomStanding(this.actor.system);
        const school = schoolFor(CONFIG.GLOG?.MISHAPS?.schools ?? [], standing.school);

        if (doom) {
            const next = doomFor(school, standing.suffered);
            if (!next) {
                return { kind: "doom", face, count, school: school?.name, spent: true,
                         text: "Every doom has already been suffered. Whatever comes now is the GM's to name." };
            }
            await this.actor.update({ "system.dooms.suffered": standing.suffered + 1 });
            return { kind: "doom", face, count, school: school?.name, step: next.step,
                     text: next.result, escapes: school?.escapes ?? [] };
        }

        const die = new Roll("1d6");
        await die.evaluate();
        const entry = mishapFor(school, die.total);
        return { kind: "mishap", face, count, school: school?.name, roll: die.total,
                 text: entry?.result ?? "" };
    }

    async rollMagicDice() {
        const roll = new Roll(`${this.diceCount}d6`);
        await roll.evaluate();
        return roll;
    }

    analyzeMagicDiceRoll(roll) {
        const results = roll.terms[0].results.map(r => r.result);
        const exhausted = results.filter(r => r >= 4).length;
        const returned = results.length - exhausted;

        return {
            results,
            exhausted,
            returned,
            total: roll.total,
            newCurrent: Math.max(0, this.actor.system.magicDiceCurrent - exhausted)
        };
    }

    async updateActorMagicDice(magicDiceResult) {
        await this.actor.update({
            "system.magicDiceCurrent": magicDiceResult.newCurrent
        });
    }

    async sendSpellResultMessage(roll, magicDiceResult, consequence = null) {
        const messageBuilder = new SpellResultMessageBuilder(
            this.actor,
            this.spell,
            this.diceCount,
            roll,
            magicDiceResult,
            consequence
        );

        await messageBuilder.sendMessage();
    }
}

class SpellResultMessageBuilder {
    constructor(actor, spell, diceCount, roll, magicDiceResult, consequence = null) {
        this.actor = actor;
        this.spell = spell;
        this.diceCount = diceCount;
        this.roll = roll;
        this.magicDiceResult = magicDiceResult;
        this.consequence = consequence;
    }

    async sendMessage() {
        const content = this.buildMessageContent();

        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: this.actor }),
            content: content,
            roll: this.roll
        });
    }

    buildMessageContent() {
        const diceResultSection = this.buildDiceResultSection();
        const spellEffectSection = this.buildSpellEffectSection();

        return `
            <div class="glog2d6-spell-result">
                <h3>${this.actor.name} casts ${this.spell.name}!</h3>
                ${diceResultSection}
                ${spellEffectSection}
            </div>
        `;
    }

    buildDiceResultSection() {
        const { results, exhausted, returned, total, newCurrent } = this.magicDiceResult;
        const maxMD = this.actor.system.magicDiceMax;

        return `
        <div class="magic-dice-result">
            <strong>Magic Dice:</strong> [${results.join(', ')}] = ${total}<br>
            <strong>Dice Exhausted:</strong> ${exhausted} (rolled 4-6)<br>
            <strong>Dice Returned:</strong> ${returned} (rolled 1-3)<br>
            <strong>Remaining MD:</strong> ${newCurrent}/${maxMD}
            ${this.buildConsequenceSection()}
        </div>
    `;
    }

    /**
     * The Ether's price, said once and in full.
     *
     * The old version announced a warning per repeated face, so two pairs in
     * one pool reported two mishaps, and it invented a fourth tier of doom
     * for four of a kind that the rules do not have. It also never rolled the
     * table it was warning about.
     */
    buildConsequenceSection() {
        const c = this.consequence;
        if (!c) return "";

        const pair = `${c.count} \u00d7 ${c.face}`;

        if (c.kind === "doom") {
            const escapes = (c.escapes ?? []).length
                ? `<div class="text-small text-muted">To escape it: ${c.escapes.join(" Or: ")}</div>`
                : "";
            return `<div class="section p-10 mt-8 border-danger">
                <div class="text-danger text-bold text-upper">
                    ${c.school ?? "Wizard"} Doom${c.step ? ` ${c.step} of 3` : ""} &mdash; ${pair}
                </div>
                <div class="text-small mb-4">${c.text}</div>
                ${escapes}
            </div>`;
        }

        return `<div class="section p-8 mt-8 border-warning">
            <div class="text-warning text-bold text-upper">
                ${c.school ?? "Wizard"} Mishap ${c.roll} &mdash; ${pair}
            </div>
            <div class="text-small">${c.text}</div>
        </div>`;
    }

    buildSpellEffectSection() {
        return `
            <div class="spell-effect">
                <p><strong>Spell Effect:</strong> Use [dice] = ${this.diceCount} and [sum] = ${this.magicDiceResult.total} in spell description</p>
            </div>
        `;
    }
}
