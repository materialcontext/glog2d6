/**
 * The status bar: everything currently costing you something, on one line.
 *
 * This replaces the "In effect" panel, which had three problems. It printed
 * movement, which the band already prints with its own "was". It printed the
 * armour bonus in a column away from the Defend button that adds it. And it
 * was a list, so it grew without limit in exactly the situation -- a badly
 * hurt character in a fight -- where the sheet can least afford to move.
 *
 * So: a fixed-height bar, and a rule about what may collapse.
 *
 * Conditions never collapse. A spent attribute is the one thing on the sheet
 * that changes what a character may attempt at all, and burying it behind a
 * click to save 60px would be trading the wrong thing for space.
 *
 * Everything else collapses into one token per kind, carrying a count, once
 * there are COLLAPSE_AT of them. Below that the count would be a lie dressed
 * as a summary -- "1 wound penalty" is longer than "CON -1" and tells you
 * less -- so a short group prints flat.
 *
 * Pure: no Foundry globals, no DOM.
 */

/** Fewer than this in a group and the group is not worth making. */
export const COLLAPSE_AT = 3;

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const text = value => String(value ?? "").trim();

/**
 * One entry as the bar draws it.
 *
 * `label` is what a chip says on its own; inside a drawer the same entry is
 * drawn the same way, so a player who opens a group sees the chips they
 * would have seen had it never collapsed.
 */
const entry = (label, { impaired = true, detail = "" } = {}) => ({
    label: text(label),
    impaired: Boolean(impaired),
    detail: text(detail)
});

/** Wound penalties, as the bar's entries. */
export function woundEntries(rows = []) {
    return rows
        .filter(row => text(row?.label))
        .map(row => entry(`${row.label} ${row.value}`.trim(), { detail: text(row.value) }));
}

/**
 * Worn armour and shields: what they are worth and what shape they are in.
 *
 * Breakage is the only thing here that belongs in the bar. The defence bonus
 * itself moved to the Defend button's tooltip, where the number it changes
 * actually lives.
 */
export function kitEntries({ broken = 0, damaged = 0, noisy = [] } = {}) {
    const rows = [];
    if (num(broken) > 0) rows.push(entry(`Kit · ${num(broken)} broken`));
    if (num(damaged) > 0) rows.push(entry(`Kit · ${num(damaged)} damaged`, { impaired: true }));

    for (const piece of noisy) {
        const penalty = num(piece?.penalty);
        rows.push(entry(penalty > 0 ? `${piece.name} · noisy \u2212${penalty}` : `${piece.name} · noisy`,
            { detail: "Sneak" }));
    }
    return rows;
}

/** Encumbrance, and where it came from. */
export function loadEntries({ total = 0, fromSlots = 0, fromKit = 0 } = {}) {
    if (num(total) <= 0) return [];

    const rows = [entry(`Enc \u2212${num(total)}`)];
    if (num(fromSlots) > 0) rows.push(entry(`${num(fromSlots)} over on slots`));
    if (num(fromKit) > 0) rows.push(entry(`${num(fromKit)} from equipment`));
    return rows;
}

/**
 * Sort the entries into what collapses and what does not.
 *
 * A section keeps its own entries whether or not it collapsed, because the
 * drawer draws the same chips either way.
 *
 * @param {Array<{id:string,label:string,entries:Array}>} sections
 * @returns {{groups:Array, flat:Array, total:number}}
 */
export function arrange(sections = []) {
    const groups = [];
    const flat = [];
    let total = 0;

    for (const section of sections) {
        const entries = (section?.entries ?? []).filter(Boolean);
        if (!entries.length) continue;
        total += entries.length;

        if (entries.length >= COLLAPSE_AT) {
            groups.push({
                id: text(section.id),
                label: text(section.label) || `${entries.length} more`,
                count: entries.length,
                entries
            });
        } else {
            flat.push(...entries);
        }
    }

    return { groups, flat, total };
}

/**
 * The whole bar.
 *
 * XP and haul are not here. They are two named fields with edit inputs and
 * a bank action on one of them, so routing them through a generic list of
 * {key, value} bought nothing and cost the template its clarity. They are
 * written directly in status-bar.hbs.
 *
 * @param {object} input
 * @param {Array}  input.conditions spent attributes, always drawn in full
 * @param {Array}  input.wounds     woundEffectRows output
 * @param {object} input.kit        { broken, damaged, noisy }
 * @param {object} input.load       { total, fromSlots, fromKit }
 */
export function statusBar({
    conditions = [], wounds = [], kit = {}, load = {}
} = {}) {
    const wounded = woundEntries(wounds);
    const { groups, flat, total } = arrange([
        { id: "wounds", label: `${wounded.length} wound penalties`, entries: wounded },
        { id: "kit", label: "Kit", entries: kitEntries(kit) },
        { id: "load", label: "Encumbrance", entries: loadEntries(load) }
    ]);

    return {
        conditions,
        groups,
        flat,
        // What the bar is worth drawing for at all: with nothing in any of
        // these the character is simply unencumbered and unhurt, and the bar
        // still shows the resources, which are always worth a glance.
        burdened: total > 0 || conditions.length > 0,
        total
    };
}
