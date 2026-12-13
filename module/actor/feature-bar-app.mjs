/**
 * The floating feature bar, in a running game.
 *
 * The rules are in feature-bar, which knows nothing about Foundry. This is
 * the adapter: what is selected or targeted, where the bar sits, and the
 * tooltips.
 *
 * It is frameless. A title bar on something this small costs more height than
 * the content, so the bar is dragged by its own body and remembers where it
 * was left in the user's own flags -- a position is one person's preference,
 * not the world's.
 */

import { featureBarView, focusedActor } from "./feature-bar.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export const FLAG_SCOPE = "glog2d6";
export const POSITION_FLAG = "featureBarPosition";
export const SETTING_ENABLED = "featureBar";

/** Clear of the scene controls to the left and the scene navigation above. */
export const DEFAULT_POSITION = Object.freeze({ left: 130, top: 60 });

/** The actors behind a set of tokens, in order, without the gaps. */
function actorsOf(tokens = []) {
    return [...tokens].map(token => token?.actor).filter(Boolean);
}

/** Who the bar is about right now, read off the canvas. */
export function currentFocus() {
    return focusedActor({
        controlled: actorsOf(canvas?.tokens?.controlled),
        targeted: actorsOf(game.user?.targets),
        assigned: game.user?.character ?? null
    });
}

export class FeatureBar extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
        id: "glog-feature-bar",
        classes: ["glog2d6", "glog-feature-bar"],
        // Frameless: no header, no resize handle, nothing but the row.
        window: { frame: false, positioned: true },
        actions: { openFeature: FeatureBar.#onOpenFeature }
    };

    static PARTS = {
        bar: { template: "systems/glog2d6/templates/actor/feature-bar.hbs" }
    };

    async _prepareContext() {
        return featureBarView(currentFocus(), game.user) ?? { features: [] };
    }

    _onRender(context, options) {
        super._onRender?.(context, options);
        this.#rememberWhereItIsDragged();
    }

    /**
     * Dragging, by the bar's own body rather than a header it does not have.
     * Anything clickable is left alone, so opening a feature is not a drag of
     * zero distance.
     */
    #rememberWhereItIsDragged() {
        const root = this.element;
        let from = null;

        root.addEventListener("pointerdown", event => {
            if (event.target.closest("[data-action]")) return;
            from = { x: event.clientX, y: event.clientY, left: this.position.left, top: this.position.top };
            root.setPointerCapture(event.pointerId);
        });

        root.addEventListener("pointermove", event => {
            if (!from) return;
            this.setPosition({
                left: from.left + (event.clientX - from.x),
                top: from.top + (event.clientY - from.y)
            });
        });

        root.addEventListener("pointerup", async event => {
            if (!from) return;
            from = null;
            root.releasePointerCapture(event.pointerId);
            await game.user.setFlag(FLAG_SCOPE, POSITION_FLAG, {
                left: Math.round(this.position.left),
                top: Math.round(this.position.top)
            });
        });
    }

    static async #onOpenFeature(event, target) {
        const actor = currentFocus();
        actor?.items?.get(target.dataset.featureId)?.sheet?.render(true);
    }
}

/* -------------------------------------------- */
/*  Showing and hiding it                       */
/* -------------------------------------------- */

let bar = null;

/** Whether this user wants the bar at all. */
function wanted() {
    try {
        return game.settings.get(FLAG_SCOPE, SETTING_ENABLED) !== false;
    } catch {
        return true;
    }
}

/**
 * Put the bar where it belongs, or take it away.
 *
 * Hiding rather than emptying: a stub floating over the map, naming an actor
 * and listing nothing, is worse than no bar at all.
 */
export async function refreshFeatureBar() {
    const show = wanted() && Boolean(featureBarView(currentFocus(), game.user));

    if (!show) {
        await bar?.close();
        bar = null;
        return null;
    }

    if (bar?.rendered) {
        await bar.render();
        return bar;
    }

    bar ??= new FeatureBar();
    await bar.render({ force: true, position: { ...DEFAULT_POSITION, ...(savedPosition() ?? {}) } });
    return bar;
}

function savedPosition() {
    const saved = game.user?.getFlag?.(FLAG_SCOPE, POSITION_FLAG);
    return Number.isFinite(saved?.left) && Number.isFinite(saved?.top) ? saved : null;
}

/**
 * Registered during init, and touching no live game state while doing it --
 * a setting must exist before anything reads it.
 */
export function initFeatureBar() {
    game.settings.register(FLAG_SCOPE, SETTING_ENABLED, {
        name: "Feature Bar",
        hint: "Show a floating row of the selected character's features.",
        scope: "client",
        config: true,
        type: Boolean,
        default: true,
        onChange: () => refreshFeatureBar()
    });

    // What is selected, what is targeted, and anything that changes what a
    // character can do.
    for (const hook of ["controlToken", "targetToken", "updateActor",
                        "createItem", "updateItem", "deleteItem", "canvasReady"]) {
        Hooks.on(hook, () => refreshFeatureBar());
    }

    Hooks.once("ready", () => refreshFeatureBar());
}
