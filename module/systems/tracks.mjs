/**
 * Tracks: the countable thing a feature is about.
 *
 * The Wizard is the only class in this system where the fantasy *is* the
 * mechanic, and the reason is structural. A wizard has a resource they spend
 * (magic dice), a dial they set themselves (how many to invest), and a clock
 * that fills from play (doubles, then triples, then your career ends). Nobody
 * has to remember to roleplay that; the dice do it.
 *
 * Nothing else has any of the three, and yet six features are *written* with
 * the structure already in them -- the Assassin's facts about a mark, the
 * Hunter's facts about a quarry, the Thief's two Unlabeled Packages, the
 * Fighter's scars, the Lieutenant's Expendables. They are all counts that
 * accrue or get spent, and none of them is anywhere on the sheet, so they are
 * all kept in somebody's head and mostly forgotten.
 *
 * A track is one component: a label, a count, a ceiling, and when it resets.
 *
 * Pure: no Foundry globals.
 */

/** When a track goes back to where it started. */
export const RESETS = Object.freeze({
    SCENE: "scene",
    DELVE: "delve",
    DOWNTIME: "downtime",
    NEVER: "never"
});

export const RESET_LABELS = Object.freeze({
    scene: "Resets each scene",
    delve: "Resets each delve",
    downtime: "Resets in downtime",
    never: "Kept"
});

/** `max: TEMPLATES` means "as many as you have templates of this class". */
export const TEMPLATES = "templates";

/**
 * The features that are already written as a track, and what theirs counts.
 *
 * Taken from the feature text as it stands, not invented: each of these says
 * a number in its own description and then leaves the player to remember it.
 */
export const DEFAULT_TRACKS = Object.freeze({
    "Calculated Casualties": {
        label: "Expendable", max: TEMPLATES, reset: RESETS.SCENE,
        note: "Each takes \u22121 on saves. Everyone else gets +1 for each still standing."
    },
    "Field Promoted": {
        label: "Hirelings kept", max: TEMPLATES, reset: RESETS.NEVER,
        note: "Your limit, raised by one per Lieutenant or Fighter template."
    },
    "Studied Target": {
        label: "Facts on the mark", max: TEMPLATES, reset: RESETS.NEVER,
        note: "Spend one for +1. Three known is an Assassination."
    },
    "Tracker": {
        label: "Facts on the quarry", max: 0, reset: RESETS.NEVER,
        note: "One more each time you meet it."
    },
    "Always Prepared": {
        label: "Unlabeled Packages", max: 2, reset: RESETS.NEVER,
        note: "Bought now, decided later."
    },
    "Battle Scars": {
        label: "Scars", max: TEMPLATES, reset: RESETS.NEVER,
        note: "+1 max HP each, regained at the start and end of every fight."
    },
    "Poisoner": {
        label: "Doses in hand", max: 0, reset: RESETS.DOWNTIME,
        note: "A week and a few tens of silver apiece."
    },
    "Adjutant": {
        label: "Favours outstanding", max: 0, reset: RESETS.DOWNTIME,
        note: "What the institution has done for you, and will want back."
    },
    "Cracks in the Walls": {
        label: "Things falling apart", max: 0, reset: RESETS.DELVE,
        note: "What you have been told is breaking, and has not broken yet."
    }
});

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const clamp = (value, max) => {
    const floor = Math.max(0, Math.floor(num(value)));
    return max > 0 ? Math.min(floor, max) : floor;
};

/** How many templates of this feature's class the character holds. */
export function templateCount(actor, classSource) {
    if (!classSource) return 1;
    const held = (actor?.items ?? []).filter(item =>
        item?.type === "feature"
        && item?.system?.active
        && item?.system?.classSource === classSource
        && item?.system?.template !== "level-0");
    return Math.max(1, held.length);
}

/** A track's ceiling: a number, or however many templates back it. */
export function ceilingFor(max, actor, classSource) {
    if (max === TEMPLATES) return templateCount(actor, classSource);
    return Math.max(0, Math.floor(num(max)));
}

/**
 * The track on a feature, or null.
 *
 * What the item says wins; otherwise the shipped map, so the six features
 * already written as tracks work without anyone editing them.
 */
export function trackFor(item, actor = null) {
    const system = item?.system ?? {};
    const written = system.track;
    const fallback = DEFAULT_TRACKS[String(item?.name ?? "").trim()];

    if (written?.enabled) {
        return {
            label: String(written.label || fallback?.label || item?.name || "Track"),
            value: clamp(written.value, ceilingFor(written.max ?? 0, actor, system.classSource)),
            max: ceilingFor(written.max ?? 0, actor, system.classSource),
            reset: written.reset ?? fallback?.reset ?? RESETS.NEVER,
            note: written.note ?? fallback?.note ?? ""
        };
    }

    if (!fallback) return null;

    const max = ceilingFor(fallback.max, actor, system.classSource);
    return {
        label: fallback.label,
        value: clamp(written?.value, max),
        max,
        reset: fallback.reset,
        note: fallback.note
    };
}

/** Every track on a character, for the sheet. */
export function tracksFor(actor) {
    return (actor?.items ?? [])
        .filter(item => item?.type === "feature" && item?.system?.active)
        .map(item => ({ id: item.id, name: item.name, track: trackFor(item, actor) }))
        .filter(entry => entry.track !== null);
}

/** Move a track, within its ceiling. Returns the new value. */
export function step(track, by) {
    return clamp(num(track?.value) + num(by), num(track?.max));
}

/** Whether there is anything left to spend. */
export function canSpend(track) {
    return num(track?.value) > 0;
}

/** Whether there is room to add. */
export function canGain(track) {
    const max = num(track?.max);
    return max <= 0 || num(track?.value) < max;
}

/** The pips a track draws, filled first. */
export function pips(track) {
    const max = num(track?.max);
    if (max <= 0) return [];
    return Array.from({ length: max }, (_, index) => ({ filled: index < num(track?.value) }));
}

/** Which tracks a moment clears. */
export function resetsOn(scope) {
    return Object.entries(DEFAULT_TRACKS)
        .filter(([, track]) => track.reset === scope)
        .map(([name]) => name);
}

/**
 * Which of one character's tracks a moment clears, and what they stood at.
 *
 * `resetsOn` answers this of the shipped map alone, which is not enough to
 * act on: a track written by hand on a feature has a reset scope too, and a
 * track already at zero is not worth reporting as cleared. This answers it of
 * an actual character, so the adapter has both the ids to write and the
 * numbers to tell the table about.
 *
 * `never` clears nothing, whatever is asked.
 */
export function tracksToReset(actor, scope) {
    if (!scope || scope === RESETS.NEVER) return [];
    return tracksFor(actor)
        .filter(entry => entry.track.reset === scope && num(entry.track.value) > 0)
        .map(entry => ({
            id: entry.id,
            name: entry.name,
            label: entry.track.label,
            from: num(entry.track.value)
        }));
}
