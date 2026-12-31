/**
 * The form the GM fills in to call for a roll.
 *
 * Which inputs a request needs is a property of the request type, so the
 * dialog shows and reads them from that list rather than from a chain of
 * `if (type === ...)`. Adding a kind of request adds a row to the catalogue;
 * the form follows.
 *
 * Pure: the parts that decide what is shown and what is submitted are driven
 * from a root element, so they can be exercised without a running game.
 */

import { ROLL_TYPES, rollTypeOptions } from "../systems/roll-requests.mjs";

/** Asked for by every kind of request. */
export const ALWAYS = Object.freeze(["description"]);

/**
 * The inputs a request uses: one type's, or the union of several.
 *
 * A request that offers a save *or* a skill check has to ask for both the
 * attribute and the skill, because which one is read depends on what the
 * player picks when the buttons arrive.
 */
export function fieldsFor(types) {
    const wanted = Array.isArray(types) ? types : [types];
    const seen = [];
    for (const type of wanted) {
        for (const field of ROLL_TYPES[type]?.fields ?? []) {
            if (!seen.includes(field)) seen.push(field);
        }
    }
    for (const field of ALWAYS) if (!seen.includes(field)) seen.push(field);
    return seen;
}

/** What the type control holds, as a list, however the browser gave it. */
export function selectedTypes(value) {
    const list = (Array.isArray(value) ? value : [value])
        .map(type => String(type ?? ""))
        .filter(type => Boolean(ROLL_TYPES[type]));
    return list.length ? [...new Set(list)] : [];
}

const NUMERIC = new Set(["target", "damage", "situation", "modifier", "score"]);

/**
 * The parameters of a submitted request: what this type asked for, and
 * nothing else. A stale attribute left behind by switching type away from an
 * attribute check should not travel with a recon check.
 */
export function requestParams(types, data = {}) {
    const params = {};

    for (const field of fieldsFor(types)) {
        const value = data[field];
        if (value === undefined || value === null || value === "") continue;

        if (NUMERIC.has(field)) {
            const number = parseInt(value, 10);
            if (Number.isFinite(number)) params[field] = number;
            continue;
        }
        params[field] = value;
    }

    return params;
}

/**
 * Show the groups the chosen type uses, and hide the rest.
 *
 * @param {HTMLElement} root
 * @returns {() => void} a refresh, called once before returning
 */
export function wireRequestFields(root) {
    const select = root.querySelector("[name=type]");
    const groups = [...root.querySelectorAll("[data-field]")];

    const chosen = () => (select?.multiple
        ? [...select.selectedOptions].map(option => option.value)
        : [select?.value]);

    const refresh = () => {
        const shown = new Set(fieldsFor(chosen()));
        for (const group of groups) group.hidden = !shown.has(group.dataset.field);
    };

    select?.addEventListener("change", refresh);
    refresh();
    return refresh;
}

/** The type choices, for the template. */
export function typeChoices() {
    return rollTypeOptions();
}
