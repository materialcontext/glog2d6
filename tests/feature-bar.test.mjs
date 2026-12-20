import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Handlebars from "handlebars";
import { JSDOM } from "jsdom";
import { beforeEach, describe, expect, it } from "vitest";

import {
    OBSERVER,
    barFeatures,
    featureBarView,
    focusedActor,
    mayRead
} from "../module/actor/feature-bar.mjs";
import { isScar } from "../module/actor/sheet-readouts.mjs";
import { DEFAULT_POSITION, currentFocus } from "../module/actor/feature-bar-app.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = p => readFileSync(resolve(ROOT, p), "utf8");

const feature = (name, over = {}) => ({
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    type: "feature",
    system: { active: true, description: `What ${name} does.`, classSource: "Fighter", template: "A", ...over }
});

const actor = (name, items = [], over = {}) => ({
    id: "a1",
    name,
    items,
    testUserPermission: (user, level) => level <= (over.level ?? OBSERVER),
    ...over
});

const player = { id: "u1", isGM: false };
const gm = { id: "gm", isGM: true };

/**
 * Selecting a token requires ownership -- a player cannot click a token they
 * merely observe -- so selection alone would only ever show a player their
 * own character. Targeting is the half that works from both ends of the
 * table, which is why the contest system reads it too.
 */
describe("whose features the bar shows", () => {
    const mine = actor("Mareth");
    const theirs = actor("Dire Wolf");
    const assigned = actor("Mareth");

    it("is what you have selected, first of all", () => {
        expect(focusedActor({ controlled: [mine], targeted: [theirs], assigned })).toBe(mine);
    });

    it("is what you have targeted, when you have selected nothing", () => {
        expect(focusedActor({ controlled: [], targeted: [theirs], assigned })).toBe(theirs);
    });

    it("is your own character, when you have done neither", () => {
        expect(focusedActor({ assigned })).toBe(assigned);
    });

    it("is nobody when there is nobody", () => {
        expect(focusedActor()).toBeNull();
        expect(focusedActor({ controlled: [], targeted: [], assigned: null })).toBeNull();
    });

    /** A token with no actor on it should not win the precedence. */
    it("skips a token that has no actor behind it", () => {
        expect(focusedActor({ controlled: [null, mine] })).toBe(mine);
        expect(focusedActor({ controlled: [null], targeted: [theirs] })).toBe(theirs);
    });
});

describe("who may read them", () => {
    it("is anyone who can observe the actor", () => {
        expect(mayRead(actor("Mareth"), player)).toBe(true);
    });

    it("is not someone with less than that", () => {
        expect(mayRead(actor("Mareth", [], { level: 1 }), player)).toBe(false);
    });

    it("is always the GM", () => {
        expect(mayRead(actor("Mareth", [], { level: 0 }), gm)).toBe(true);
    });

    it("is nobody, where there is nobody or nothing", () => {
        expect(mayRead(null, player)).toBe(false);
        expect(mayRead(actor("Mareth"), null)).toBe(false);
    });
});

/**
 * Scars are feature items too -- history kept as an inactive feature -- so a
 * veteran's bar would fill with what has been done to them before it showed
 * anything they can do about it.
 */
describe("which features belong in the row", () => {
    it("is what the character can do right now", () => {
        const row = barFeatures([feature("Tricky"), feature("Nimble")]);
        expect(row.map(f => f.name)).toEqual(["Tricky", "Nimble"]);
    });

    it("leaves out what has been switched off", () => {
        expect(barFeatures([feature("Tricky", { active: false })])).toEqual([]);
    });

    it("leaves out scars, however they say so", () => {
        const row = barFeatures([
            feature("Tricky"),
            feature("Hobbled", { template: "scar", active: true }),
            { id: "s2", name: "Scar: Concussed", type: "feature", system: { active: true } }
        ]);

        expect(row.map(f => f.name)).toEqual(["Tricky"]);
    });

    /** The badge and the bar must not disagree about what a scar is. */
    it("uses the same test the badge uses", () => {
        expect(isScar({ name: "Scar: Concussed", system: {} })).toBe(true);
        expect(isScar(feature("Tricky"))).toBe(false);
    });

    /**
     * "Battle Scars" is a real Fighter feature in the shipped data. A test
     * for the word rather than the prefix would throw it out of every
     * Fighter's bar, and call it a scar on their sheet.
     */
    it("keeps a feature that merely has the word in its name", () => {
        const battleScars = feature("Battle Scars");

        expect(isScar(battleScars)).toBe(false);
        expect(barFeatures([battleScars]).map(f => f.name)).toEqual(["Battle Scars"]);

        const shipped = JSON.parse(read("data/features.json")).classes
            .flatMap(c => Object.values(c.features))
            .flatMap(v => (Array.isArray(v) ? v : [v]))
            .filter(f => /scar/i.test(f.name));

        expect(shipped.map(f => f.name)).toEqual(["Battle Scars"]);
        for (const f of shipped) {
            expect(isScar({ name: f.name, system: { active: true } }), f.name).toBe(false);
        }
    });

    it("leaves out anything that is not a feature", () => {
        expect(barFeatures([
            { id: "w", type: "weapon", system: { active: true } },
            { id: "s", type: "spell", system: { active: true } },
            feature("Tricky")
        ]).map(f => f.name)).toEqual(["Tricky"]);
    });

    it("carries what a chip needs and what its tooltip needs", () => {
        expect(barFeatures([feature("Tricky")])[0]).toEqual({
            id: "tricky", name: "Tricky", description: "What Tricky does.", badge: "Fighter A"
        });
    });

    it("copes with an empty character", () => {
        expect(barFeatures([])).toEqual([]);
        expect(barFeatures()).toEqual([]);
    });
});

/**
 * Null rather than an empty bar: a stub floating over the map, naming an
 * actor and listing nothing, is worse than no bar at all.
 */
describe("whether there is a bar at all", () => {
    it("there is, for an observable character with something to show", () => {
        expect(featureBarView(actor("Mareth", [feature("Tricky")]), player))
            .toMatchObject({ name: "Mareth", actorId: "a1" });
    });

    it("there is not, for an actor this user may not read", () => {
        expect(featureBarView(actor("Mareth", [feature("Tricky")], { level: 1 }), player)).toBeNull();
    });

    it("there is not, for a character with nothing active to show", () => {
        expect(featureBarView(actor("Mareth", [feature("Tricky", { active: false })]), player)).toBeNull();
        expect(featureBarView(actor("Mareth", []), player)).toBeNull();
    });

    it("there is not, when nobody is in focus", () => {
        expect(featureBarView(null, player)).toBeNull();
    });
});


/* -------------------------------------------- */
/*  Reading the canvas                          */
/* -------------------------------------------- */

describe("what the bar reads off the canvas", () => {
    const mine = actor("Mareth");
    const wolf = actor("Dire Wolf");

    beforeEach(() => {
        globalThis.canvas = { tokens: { controlled: [] } };
        game.user = { id: "u1", isGM: false, targets: new Set(), character: null };
    });

    it("prefers the token you have selected", () => {
        canvas.tokens.controlled = [{ actor: mine }];
        game.user.targets = new Set([{ actor: wolf }]);

        expect(currentFocus()).toBe(mine);
    });

    /** Selecting needs ownership; targeting does not, so it reaches further. */
    it("falls to what you have targeted", () => {
        game.user.targets = new Set([{ actor: wolf }]);
        expect(currentFocus()).toBe(wolf);
    });

    it("falls to your own character last", () => {
        game.user.character = mine;
        expect(currentFocus()).toBe(mine);
    });

    it("finds nobody on an empty canvas", () => {
        expect(currentFocus()).toBeNull();

        globalThis.canvas = undefined;
        expect(currentFocus()).toBeNull();
    });

    /** A token placed with no actor behind it must not win the precedence. */
    it("steps over a token with no actor", () => {
        canvas.tokens.controlled = [{ actor: null }];
        game.user.targets = new Set([{ actor: wolf }]);

        expect(currentFocus()).toBe(wolf);
    });
});

/* -------------------------------------------- */
/*  The row as it renders                       */
/* -------------------------------------------- */

function render(view) {
    const hbs = Handlebars.create();
    return new JSDOM(hbs.compile(read("templates/actor/feature-bar.hbs"))(view)).window.document;
}

describe("the bar as it renders", () => {
    const view = featureBarView(
        actor("Mareth of the Ford", [feature("Tricky"), feature("Nimble", { template: "B" })]),
        player
    );

    it("gives every feature a chip that says what it is", () => {
        const chips = [...render(view).querySelectorAll(".glog-fb-chip")];

        expect(chips.map(c => c.querySelector(".glog-fb-name").textContent.trim()))
            .toEqual(["Tricky", "Nimble"]);
        expect(chips.map(c => c.querySelector(".glog-fb-badge").textContent.trim()))
            .toEqual(["Fighter A", "Fighter B"]);
    });

    /**
     * Descriptions run to a couple of hundred characters, which is prose
     * rather than a label -- so they go through Foundry's own tooltip, which
     * handles placement and screen edges, not a `title` attribute.
     */
    it("hangs the full text off a tooltip rather than a title", () => {
        const chip = render(view).querySelector(".glog-fb-chip");

        expect(chip.dataset.tooltip).toBe("What Tricky does.");
        expect(chip.getAttribute("title")).toBeNull();
    });

    it("names whose features these are", () => {
        expect(render(view).querySelector(".glog-fb-who").textContent.trim())
            .toBe("Mareth of the Ford");
    });

    it("carries the id a click needs to open the feature", () => {
        expect(render(view).querySelector(".glog-fb-chip").dataset).toMatchObject({
            action: "openFeature", featureId: "tricky"
        });
    });
});

describe("the system wires it up", () => {
    const app = read("module/actor/feature-bar-app.mjs");
    const entry = read("glog2d6.mjs");

    /** A setting must exist before anything reads it. */
    it("registers before init can yield", () => {
        const init = /Hooks\.once\('init'[\s\S]*?\n\}\);/.exec(entry)[0];

        expect(init.indexOf("initFeatureBar()"), "never called from init").toBeGreaterThan(-1);
        expect(init.indexOf("initFeatureBar()"), "sits behind an await")
            .toBeLessThan(init.indexOf("await "));
    });

    it("follows selection, targeting, and anything that changes the features", () => {
        for (const hook of ["controlToken", "targetToken", "updateItem", "deleteItem", "createItem"]) {
            expect(app, `${hook} is never watched`).toContain(`"${hook}"`);
        }
    });

    /** One person's preference, not the world's. */
    it("remembers where it was dragged, per user", () => {
        expect(app).toContain("game.user.setFlag(FLAG_SCOPE, POSITION_FLAG");
        expect(app).toContain('scope: "client"');
    });

    /** A title bar would cost more height than the row it sits above. */
    it("has no frame to drag by, so it drags by itself", () => {
        expect(app).toContain("frame: false");
        expect(app).toContain('addEventListener("pointerdown"');
        expect(read("templates/actor/feature-bar.hbs")).not.toContain("window-header");
    });

    /** Clicking a chip must not read as a drag of no distance. */
    it("leaves anything clickable out of the drag surface", () => {
        expect(app).toContain('event.target.closest("[data-action]")');
    });

    /**
     * The bug: the chips scrolled sideways to keep the bar's height fixed,
     * and a vertical wheel does not scroll a horizontally overflowing box --
     * so a character with more features than fit had some that could not be
     * reached at all. Wrapping costs a changing height and is worth it.
     */
    it("wraps the chips to further rows instead of hiding them sideways", () => {
        const css = read("glog2d6.css");
        const chips = /\.glog-feature-bar \.glog-fb-chips \{([^}]*)\}/.exec(css)[1];

        expect(chips).toMatch(/flex-wrap:\s*wrap/);
        expect(chips, "sideways overflow is unreachable by wheel").not.toMatch(/overflow-x:\s*auto|overflow-x:\s*scroll/);
    });

    /**
     * The ceiling before the bar becomes a wall. Past it the overflow is
     * vertical, which the wheel does answer -- the whole reason this
     * direction works where sideways did not.
     */
    it("caps its height, and scrolls the way a wheel can reach", () => {
        const chips = /\.glog-feature-bar \.glog-fb-chips \{([^}]*)\}/.exec(read("glog2d6.css"))[1];

        expect(chips).toMatch(/max-height:\s*\d+px/);
        expect(chips).toMatch(/overflow-y:\s*auto/);
    });

    /** The scene navigation runs along the top; the controls down the left. */
    it("defaults clear of the controls and below the scene navigation", () => {
        expect(DEFAULT_POSITION.left).toBeGreaterThan(100);
        expect(DEFAULT_POSITION.top).toBeGreaterThanOrEqual(50);
    });
});
