/**
 * When a feature fires.
 *
 * Most of the good features in this system are not arithmetic. They are
 * licences: ask what is falling apart here, walk through an institution
 * unchallenged, interrupt a scene with a procedural question, buy a package
 * now and decide later what is in it. None of them fires on its own. They
 * wait for a player to remember them, in a moment the referee has to have
 * built, and so they sit in a panel being text while the +2 to hit gets used
 * every round.
 *
 * A trigger is the moment a feature is for. Tag the features, and the system
 * can do the remembering: when the GM rolls reaction, the Courtier's player
 * is told Welcome Guest applies; when the party first sees a structure, the
 * Deconstructor is asked what is falling apart.
 *
 * `system.trigger` on the item is authority. DEFAULTS below cover the shipped
 * content so nothing has to be re-authored to start working.
 *
 * Pure: no Foundry globals.
 */

/**
 * The moments. Deliberately few: a trigger nobody fires is worse than no
 * trigger, so each one is a thing that visibly happens at a table.
 */
export const TRIGGERS = Object.freeze([
    { key: "settlement", label: "Arriving somewhere with people in it", note: "A town, a camp, a garrison, a house with staff." },
    { key: "conversation", label: "Opening a conversation", note: "The first exchange with someone who wants something." },
    { key: "reaction", label: "A reaction roll", note: "Fired automatically when the GM calls for one." },
    { key: "npc-social", label: "An NPC lies or threatens", note: "Roll for them in the open, the way a player would." },
    { key: "structure", label: "First sight of a structure or an organisation", note: "A building, a plan, a chain of command, a relationship." },
    { key: "encounter", label: "An encounter, before anyone acts", note: "Recon, quarry, terrain, sizing up." },
    { key: "combat-start", label: "A fight begins", note: "Declarations made before the first blow." },
    { key: "combat-end", label: "A fight ends", note: "What winning was worth beyond the corpses." },
    { key: "treasure", label: "Something unique turns up", note: "An object with a history and an owner." },
    { key: "downtime", label: "Downtime", note: "Between delves: spend, build, recover, pursue." }
]);

export const TRIGGER_KEYS = Object.freeze(TRIGGERS.map(trigger => trigger.key));

export function triggerLabel(key) {
    return TRIGGERS.find(trigger => trigger.key === key)?.label ?? "";
}

/**
 * What the shipped features are for, so an existing world works without
 * anyone editing thirteen items by hand. A feature whose own `system.trigger`
 * is set ignores this.
 */
export const DEFAULTS = Object.freeze({
    // The custom features this table actually plays
    "Adjutant": "settlement",
    "Unassuming": "settlement",
    "Just a Few Questions": "conversation",
    "Academic Debater": "conversation",
    "One Small Matter": "conversation",
    "Applied Fluid Dynamics": "structure",
    "Rakish Lieutenant": "conversation",
    "Field Promoted": "reaction",
    "Calculated Casualties": "combat-start",
    "Deconstructor": "structure",
    "Paper Tiger": "npc-social",
    "Cracks in the Walls": "structure",

    // The book's classes
    "Welcome Guest": "settlement",
    "Mr. Thus-and-Such": "settlement",
    "Always Prepared": "settlement",
    "A Motley Crew": "settlement",
    "Entourage": "settlement",
    "Never Forget a Face": "reaction",
    "Reputation for Mercy": "reaction",
    "Reputation for...": "reaction",
    "Foreign": "settlement",
    "Fast Talker": "conversation",
    "Pick-Pocket": "conversation",
    "Black Market Gossip": "treasure",
    "Tracker": "encounter",
    "Stalker": "encounter",
    "Danger Sense": "encounter",
    "Advantageous Terrain": "encounter",
    "Studied Target": "encounter",
    "Well-Planned Heist": "structure",
    "At the Gates": "structure",
    "Trapper": "structure",
    "Veteran's Eye": "combat-start",
    "Co-conspirator": "combat-start",
    "Loyal Servants": "combat-start",
    "Impress": "combat-end",
    "Tread the Jeweled Thrones": "combat-start",
    "One More Thing...": "structure",
    "One More Thing": "structure",
    "Autochthonous Spell": "downtime",
    "Wizard's Tower": "downtime",
    "Windfall": "downtime",
    "Legendary Hunt": "downtime",
    "Heist of the Century": "downtime",
    "Dramatic Infiltration": "settlement",
    "Poisoner": "downtime"
});

const isActiveFeature = item => item?.type === "feature" && item?.system?.active;

/** The moment a feature is for: what it says, or what the shipped map says. */
export function triggerFor(item) {
    const written = String(item?.system?.trigger ?? "").trim();
    if (written) return TRIGGER_KEYS.includes(written) ? written : "";
    return DEFAULTS[String(item?.name ?? "").trim()] ?? "";
}

/** One actor's features for a moment. */
export function featuresFor(actor, trigger) {
    if (!TRIGGER_KEYS.includes(trigger)) return [];
    return (actor?.items ?? []).filter(item => isActiveFeature(item) && triggerFor(item) === trigger);
}

/**
 * Who should be told, and what about.
 *
 * Returns only the actors who have something, so a moment nobody's features
 * care about is silent rather than a prompt everyone learns to dismiss.
 */
export function promptsFor(actors, trigger) {
    return (actors ?? [])
        .map(actor => ({ actor, features: featuresFor(actor, trigger) }))
        .filter(entry => entry.features.length > 0);
}

/** Every feature on an actor that is waiting for a moment to be useful. */
export function dormantFeatures(actor) {
    return (actor?.items ?? [])
        .filter(item => isActiveFeature(item) && triggerFor(item))
        .map(item => ({ name: item.name, trigger: triggerFor(item) }));
}

/** Which moments this party has anything riding on, for the GM's prep. */
export function liveTriggers(actors) {
    const live = new Set();
    for (const actor of actors ?? []) {
        for (const item of actor?.items ?? []) {
            if (isActiveFeature(item) && triggerFor(item)) live.add(triggerFor(item));
        }
    }
    return TRIGGERS.filter(trigger => live.has(trigger.key));
}
