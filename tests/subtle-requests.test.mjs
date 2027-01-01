import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { hidesResult } from "../module/systems/roll-requests.mjs";
import { SubtleRollPolicy } from "../module/dice/subtle-roll-policy.mjs";

const read = path => readFileSync(resolve(import.meta.dirname, "..", path), "utf8");

const GM = { isGM: true };
const PLAYER = { isGM: false };

/**
 * Subtlety used to be a property of the KIND of roll: a table in
 * dice/subtle-roll-policy said Wisdom, Intellect, Charisma and Stealth were
 * hidden and everything else was not. That is one table's house style
 * written into the system, and it fired on rolls a player made from their
 * own sheet, where nobody had asked for secrecy at all.
 */
describe("who is kept from the answer", () => {
    it("keeps a player from a hidden request", () => {
        expect(hidesResult({ subtle: true }, PLAYER)).toBe(true);
    });

    it("never keeps the GM from it", () => {
        expect(hidesResult({ subtle: true }, GM)).toBe(false);
    });

    it("hides nothing on an ordinary request", () => {
        expect(hidesResult({ subtle: false }, PLAYER)).toBe(false);
        expect(hidesResult({}, PLAYER)).toBe(false);
        expect(hidesResult(undefined, PLAYER)).toBe(false);
    });

    it("treats a missing viewer as not the GM", () => {
        expect(hidesResult({ subtle: true })).toBe(true);
    });
});

describe("what the kind of roll decides", () => {
    const actor = { items: [] };

    /** Nothing. That was the whole bug. */
    it("no longer makes a Wisdom check secret on its own", () => {
        expect(SubtleRollPolicy.resolve(actor, "wisdom").subtle).toBe(false);
    });

    it("no longer makes Intellect, Charisma or Stealth secret either", () => {
        for (const context of ["intellect", "social", "stealth"]) {
            expect(SubtleRollPolicy.resolve(actor, context).subtle, context).toBe(false);
        }
    });

    it("hides one when the GM asked for it, whatever kind it is", () => {
        for (const context of ["attack", "save", "strength", "wisdom"]) {
            expect(SubtleRollPolicy.resolve(actor, context, { requested: true }).subtle, context).toBe(true);
        }
    });

    it("reveals a hidden roll on a critical, and has nothing to reveal otherwise", () => {
        expect(SubtleRollPolicy.resolve(actor, "save", { requested: true }).revealOnCritical).toBe(true);
        expect(SubtleRollPolicy.resolve(actor, "save").revealOnCritical).toBe(false);
    });

    /**
     * Stalker says the character always knows how quietly they moved. A
     * GM's blanket choice for the table should not quietly cancel a class
     * feature somebody spent a template on.
     */
    it("lets Stalker see their own stealth roll even when the GM hid it", () => {
        const stalker = { items: [{ type: "feature", name: "Stalker", system: { active: true } }] };
        const out = SubtleRollPolicy.resolve(stalker, "stealth", { requested: true });
        expect(out.subtle).toBe(false);
        expect(out.reason).toBe("Stalker");
    });

    it("ignores an inactive Stalker", () => {
        const benched = { items: [{ type: "feature", name: "Stalker", system: { active: false } }] };
        expect(SubtleRollPolicy.resolve(benched, "stealth", { requested: true }).subtle).toBe(true);
    });

    it("still has notification text for a hidden roll", () => {
        expect(SubtleRollPolicy.getNotification("Jules", "wisdom")).toContain("Jules");
        expect(SubtleRollPolicy.getNotification("Jules", "nonsense")).toContain("Jules");
    });
});

describe("the wiring", () => {
    it("has no table of always-hidden kinds left to drift", () => {
        expect(read("module/dice/subtle-roll-policy.mjs")).not.toContain("SUBTLE_DEFAULTS");
    });

    it("offers the GM a checkbox on the request form", () => {
        expect(read("templates/dialogs/roll-request.hbs")).toContain('name="subtle"');
    });

    it("carries the checkbox through to the request", () => {
        expect(read("module/dialogs/roll-request-dialog.mjs")).toContain("subtle: Boolean(data.subtle)");
        expect(read("module/systems/gm-roll-system.mjs")).toContain("subtle: Boolean(subtle)");
    });

    /**
     * The card is one message read by everyone, so a hidden request can
     * only say that the roll happened; the number goes to the GM beside it.
     */
    it("redacts the card and whispers the result", () => {
        const source = read("module/systems/gm-roll-system.mjs");
        expect(source).toContain("if (result && roll.subtle)");
        expect(source).toContain("_whisperResult");
        const whisper = source.slice(source.indexOf("async _whisperResult("));
        expect(whisper.slice(0, whisper.indexOf("\n    }\n"))).toContain("blind: true");
    });

    it("sends the closing summary the same way as the rolls it summarises", () => {
        const source = read("module/systems/gm-roll-system.mjs");
        // To the end of _complete, not to a name that also appears earlier:
        // _createMessage calls this._buildContent, so slicing to that ran
        // backwards and silently produced an empty string.
        const from = source.indexOf("async _complete(");
        const complete = source.slice(from, source.indexOf("\n    }\n", from));
        expect(complete).toContain("roll.subtle");
        expect(complete).toContain("blind: true");
    });

    it("leaves a sheet roll public unless something asked otherwise", () => {
        expect(read("module/actor/actor.mjs")).toContain("requested: builderOptions.subtle");
    });
});
