import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { audienceOf, resolveAudience } from "../module/systems/reaction.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = file => readFileSync(resolve(ROOT, file), "utf8");
const has = file => existsSync(resolve(ROOT, file));

const TEMPLATE = read("templates/actor/actor-npc-sheet.hbs");
const SHEET = read("module/actor/npc-sheet.mjs");
const CSS = read("glog2d6.css");

describe("the npc type exists again", () => {
    it("is declared in both places, or it will not load", () => {
        const template = JSON.parse(read("template.json")).Actor;
        const system = JSON.parse(read("system.json")).documentTypes.Actor;
        expect(template.types).toContain("npc");
        expect(template).toHaveProperty("npc");
        expect(system).toHaveProperty("npc");
    });

    it("inherits the fields a creature fights with", () => {
        // opposition, morale and woundTable are why the type could come back:
        // the reason it was retired was that a monster could not take part in
        // a contest at all.
        const base = JSON.parse(read("template.json")).Actor.templates.base;
        for (const field of ["attributes", "hp", "saves", "initiative", "morale", "opposition", "woundTable"]) {
            expect(base, `base is missing ${field}`).toHaveProperty(field);
        }
        expect(JSON.parse(read("template.json")).Actor.npc.templates).toContain("base");
    });

    it("carries what only a creature needs", () => {
        const npc = JSON.parse(read("template.json")).Actor.npc;
        expect(npc.details).toHaveProperty("hd");
        expect(npc.details).toHaveProperty("audience");
        expect(npc.details).toHaveProperty("notes");
        expect(npc.details).toHaveProperty("school");
        expect(npc).toHaveProperty("magicDiceMax");
    });

    it("carries none of the party's bookkeeping", () => {
        // The engine and the economy belong to the players.
        const npc = JSON.parse(read("template.json")).Actor.npc;
        for (const gone of ["xp", "wealth", "inventory", "torch", "dooms", "casting"]) {
            expect(npc, `npc should not carry ${gone}`).not.toHaveProperty(gone);
        }
    });
});

describe("the hireling actor is retired", () => {
    it("leaves no sheet, template or type behind", () => {
        expect(has("module/actor/hireling-sheet.mjs")).toBe(false);
        expect(has("templates/actor/actor-hireling-sheet.hbs")).toBe(false);
        expect(JSON.parse(read("template.json")).Actor).not.toHaveProperty("hireling");
        expect(JSON.parse(read("system.json")).documentTypes.Actor).not.toHaveProperty("hireling");
    });

    it("keeps the hireling ITEM, which replaces it", () => {
        // A retainer is a line on the Lieutenant's sheet, not a character.
        expect(JSON.parse(read("system.json")).documentTypes.Item).toHaveProperty("hireling");
        expect(has("templates/item/item-hireling-sheet.hbs")).toBe(true);
    });

    it("is gone from registration and preload", () => {
        const entry = read("glog2d6.mjs");
        expect(entry).not.toContain("GLOG2D6HirelingSheet");
        expect(entry).not.toContain("actor-hireling-sheet.hbs");
        expect(entry).toContain("GLOG2D6NpcSheet");
        expect(entry).toContain("actor-npc-sheet.hbs");
    });
});

describe("the retirement migration is gone", () => {
    it("takes its tests with it", () => {
        expect(has("tests/retire-npc.test.mjs")).toBe(false);
        expect(read("scripts/initialize-content.mjs")).not.toContain("migrateRetiredNpcs");
    });
});

describe("the statblock", () => {
    it("prints the four numbers a contest needs", () => {
        for (const field of ["system.hp.value", "system.opposition.attack",
                             "system.opposition.defense", "system.morale.value"]) {
            expect(TEMPLATE, `missing ${field}`).toContain(`name="${field}"`);
        }
    });

    it("does not derive attack or defence", () => {
        // A creature has no class level and no armour items.
        expect(SHEET).not.toContain("calculateAttackValue");
        expect(SHEET).not.toContain("DefenseCalculator");
    });

    it("names the wound table its blows draw from", () => {
        expect(TEMPLATE).toContain('name="system.woundTable"');
    });

    it("asks what kind of audience it is", () => {
        expect(TEMPLATE).toContain('name="system.details.audience"');
    });

    it("has somewhere for what the GM knows about it", () => {
        expect(TEMPLATE).toContain('name="system.details.notes"');
    });

    it("is always editable, with no mode toggle", () => {
        // A GM builds a creature in one pass, often mid-session.
        expect(SHEET).toContain("result.editMode = true");
        expect(TEMPLATE).not.toMatch(/\{\{>\s*(band|tests|panel-)/);
        expect(TEMPLATE).not.toContain("mode-toggle");
    });

    it("carries none of the player panels", () => {
        for (const field of ["system.xp", "system.wealth", "system.inventory", "torch"]) {
            expect(TEMPLATE, `statblock should not show ${field}`).not.toContain(field);
        }
    });

    it("shows the morale guide, so 7 is a choice", () => {
        expect(TEMPLATE).toContain("moraleGuide");
        expect(SHEET).toContain("MORALE_GUIDE");
    });

    it("always offers spells and features, dice or no dice", () => {
        // A creature can be given a spell before it is given the die to cast
        // it, and its abilities are items like anyone else's.
        expect(TEMPLATE).toContain('data-type="spell"');
        expect(TEMPLATE).toContain('data-type="feature"');
        expect(TEMPLATE).not.toContain("isCaster");
        expect(TEMPLATE).toContain('name="system.magicDiceMax"');
        expect(SHEET).toContain('i.type === "feature"');
    });

    it("lets a caster NPC cast the way a PC does", () => {
        expect(SHEET).toContain("castSpellWithDice");
        expect(TEMPLATE).toContain('data-action="cast-spell"');
    });

    it("takes its size from the creature's own two shapes", () => {
        // Not from defaultOptions: a creature wears a compact and a full
        // shape like a character, each with its own frame.
        expect(SHEET).not.toMatch(/width:\s*\d/);
        const mode = read("module/actor/sheet-mode.mjs");
        expect(mode).toContain("NPC_MODE_SIZES");
        expect(mode).toMatch(/NPC_MODE_SIZES[\s\S]*?width:\s*480/);
    });

    it("styles every class it draws", () => {
        const classes = [...TEMPLATE.matchAll(/class="([^"]*glog-npc[^"]*)"/g)]
            .flatMap(m => m[1].split(/\s+/))
            .filter(c => c.startsWith("glog-npc"));
        for (const cls of new Set(classes)) {
            expect(CSS, `missing .${cls}`).toContain(`.${cls}`);
        }
    });
});

describe("the creature's compact shape", () => {
    const COMPACT = read("templates/actor/actor-npc-compact.hbs");

    it("exists and is preloaded", () => {
        expect(has("templates/actor/actor-npc-compact.hbs")).toBe(true);
        expect(read("glog2d6.mjs")).toContain("actor-npc-compact.hbs");
    });

    it("is routed to by type, not just by mode", () => {
        const mode = read("module/actor/sheet-mode.mjs");
        expect(mode).toContain("actor-${stem}-compact.hbs");
        expect(mode).toContain("hasModes");
    });

    it("keeps the four numbers a fight asks for", () => {
        for (const field of ["system.hp.value", "system.opposition.attack",
                             "system.opposition.defense", "system.morale.value"]) {
            expect(COMPACT, `compact is missing ${field}`).toContain(`name="${field}"`);
        }
    });

    it("drops what a fight does not need", () => {
        // Attributes, wound table, audience, school and notes are build-time.
        for (const field of ["system.details.notes", "system.details.audience",
                             "system.woundTable", "system.details.school"]) {
            expect(COMPACT, `compact should not carry ${field}`).not.toContain(field);
        }
    });

    it("stays editable, unlike a character's palette", () => {
        // There is no play mode for a creature the GM runs.
        expect(COMPACT).toContain("<input");
        const mode = read("module/actor/sheet-mode.mjs");
        expect(mode).toMatch(/if \(type === "npc"\) return true;/);
    });

    it("is smaller than the creature's full shape", () => {
        const mode = read("module/actor/sheet-mode.mjs");
        const block = mode.slice(mode.indexOf("NPC_MODE_SIZES"), mode.indexOf("MODE_SIZES_BY_TYPE"));
        const [compactW, fullW] = [...block.matchAll(/width:\s*(\d+)/g)].map(m => Number(m[1]));
        expect(compactW).toBeLessThan(fullW);
    });

    it("is narrower than a character's, because a statblock is less", () => {
        const mode = read("module/actor/sheet-mode.mjs");
        const npc = Number(/NPC_MODE_SIZES[\s\S]*?FULL\]: Object\.freeze\(\{ width: (\d+)/.exec(mode)[1]);
        expect(npc).toBeLessThan(1020);
    });
});

describe("a creature's audience reaches the reaction roll", () => {
    it("reads the tags off the creature", () => {
        expect(audienceOf({ system: { details: { audience: "enlisted, desperate" } } }))
            .toBe("enlisted, desperate");
        expect(audienceOf({})).toBe("");
        expect(audienceOf(undefined)).toBe("");
    });

    it("prefers what the GM typed", () => {
        const guard = { system: { details: { audience: "enlisted" } } };
        expect(resolveAudience("a nervous duchess", [guard])).toBe("a nervous duchess");
    });

    it("falls back to the creature's own tags", () => {
        // Without this the Lieutenant's best feature silently never fires.
        const guard = { system: { details: { audience: "enlisted, common" } } };
        expect(resolveAudience("", [guard])).toBe("enlisted, common");
    });

    it("merges several creatures without repeating a tag", () => {
        const a = { system: { details: { audience: "enlisted, common" } } };
        const b = { system: { details: { audience: "common, desperate" } } };
        expect(resolveAudience("", [a, b])).toBe("enlisted, common, desperate");
    });

    it("says nothing when nothing is known", () => {
        expect(resolveAudience("", [])).toBe("");
        expect(resolveAudience(undefined, [{}])).toBe("");
    });

    it("is consulted when the request is made", () => {
        expect(read("module/systems/gm-roll-system.mjs")).toContain("resolveAudience(params.audience");
    });
});
