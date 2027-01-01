/**
 * Where a number on the sheet came from.
 *
 * Every rollable thing on the character sheet shows one number: FIREARM +4,
 * DEFEND 2, Sneak +0. None of them showed what went into it. A player had to
 * know that the 4 was two from Dexterity and two from Soldier, and the only
 * place the parts appeared at all was the "In effect" panel, which listed
 * some of them in a different column from the button they changed.
 *
 * A tooltip is the right place for this: it costs no room on a sheet that
 * has none, and it is where someone looks when a number surprises them.
 *
 * The rule for what earns a line: anything that moved the number. A part
 * worth zero is left out, because "+0 from Acrobat Training" is noise
 * dressed as an explanation. A part that is the whole number -- an
 * unmodified Dexterity check -- still gets its line, so the tooltip never
 * comes back empty.
 *
 * Pure: no Foundry globals, no DOM.
 */

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/** A signed number, the way a sheet writes one. */
export const signed = value => (num(value) >= 0 ? `+${num(value)}` : `\u2212${Math.abs(num(value))}`);

/**
 * One contribution.
 *
 * @param {string} label where it came from, in the words the player knows it by
 * @param {number} value what it contributed, signed
 */
export const part = (label, value) => ({ label: String(label ?? "").trim(), value: num(value) });

/** Parts worth printing: named, and not zero. */
export function meaningful(parts = []) {
    return parts.filter(entry => entry && entry.label && num(entry.value) !== 0);
}

/** What the parts add up to. Includes the zeroes, which still count. */
export function total(parts = []) {
    return parts.reduce((sum, entry) => sum + num(entry?.value), 0);
}

/**
 * A tooltip: the headline, then one line per contribution.
 *
 * Newline-separated because that is what a `title` attribute renders, and
 * the sheet already uses `title` everywhere else.
 *
 * @param {string} title  what rolling this does, e.g. "Roll Defend"
 * @param {Array}  parts  the contributions
 * @param {object} [opts]
 * @param {number} [opts.base] a starting number that is not itself a part,
 *        such as the 7 a contest is read against
 * @param {string} [opts.baseLabel]
 * @param {string} [opts.note] a last line that is not a number
 */
export function tooltip(title, parts = [], { base = null, baseLabel = "", note = "" } = {}) {
    const lines = [String(title ?? "").trim()];

    if (base !== null && baseLabel) lines.push(`${base} ${baseLabel}`);
    for (const entry of meaningful(parts)) lines.push(`${signed(entry.value)} ${entry.label}`);

    // Nothing moved it: say so rather than showing a bare title, which reads
    // like the tooltip failed to load.
    if (lines.length === 1 && base === null) lines.push("Nothing is changing this.");
    if (note) lines.push(note);

    return lines.join("\n");
}

/**
 * Feature bonuses, as parts.
 *
 * The breakdown the bonus calculator stores is already shaped for this: each
 * entry knows the feature that granted it, which is the whole point.
 */
export function featureParts(breakdown = []) {
    return (breakdown ?? [])
        .filter(entry => entry && num(entry.value) !== 0)
        .map(entry => part(entry.source || "A feature", entry.value));
}

/**
 * One line per source, summing anything granted twice.
 *
 * A feature can contribute to the same number through more than one target:
 * Soldier grants +1 to all attacks and another +1 to firearms, so a firearm
 * tooltip assembled from both breakdowns would list "Soldier +1" twice. The
 * feature's own text says "+2 to attacks with firearms", and the tooltip
 * should agree with the feature.
 *
 * First-seen order, because that is the order the calculator found them in
 * and re-sorting would make a tooltip shuffle as bonuses change.
 */
export function mergeParts(parts = []) {
    const byLabel = new Map();

    for (const entry of parts) {
        if (!entry?.label) continue;
        byLabel.set(entry.label, (byLabel.get(entry.label) ?? 0) + num(entry.value));
    }

    return [...byLabel].map(([label, value]) => part(label, value));
}

/**
 * Wound penalties, as parts: negative by the time they arrive here, whether
 * the caller handed over 2 or -2.
 *
 * The `|| 0` is not redundant. `-Math.abs(0)` is negative zero, which is
 * equal to zero but not identical to it, so it survives a `=== 0` filter and
 * fails a deep comparison -- a quiet way for "no penalty" to behave unlike
 * every other zero on the sheet.
 */
export function woundPart(label, penalty) {
    return part(label, -Math.abs(num(penalty)) || 0);
}
