/**
 * Retype "Helmet" items from armor to shield.
 *
 * Paste into a Foundry script macro and run it as GM.
 *
 * Why this is not a one-line update: a document's `type` is fixed at
 * creation. Foundry will accept `item.update({ type: "shield" })` without
 * complaint and change nothing, which is the worst possible failure -- it
 * looks like it worked. The only way across is to create the replacement and
 * delete the original.
 *
 * Why it matters here: DefenseCalculator takes the FIRST equipped armour and
 * the FIRST equipped shield. A helmet typed as armour shadows the body
 * armour underneath it, so one of the two contributes nothing at all and the
 * sheet shows a defence lower than the character has earned.
 *
 * It is a dry run unless you set APPLY to true. Read the report first.
 */

const APPLY = false;
const NAME = /^helmet$/i;

const carried = {
    armorBonus: 0, encumbrancePenalty: 0, slots: 1, equipped: false,
    description: "", breakage: { level: 0 }, noisy: false, noisePenalty: 0
};

/** What the shield version of this item looks like. */
const asShield = (item) => {
    const from = item.system ?? {};
    const system = {};

    // Only the fields a shield actually has. Copying the whole armour system
    // object would drag `type: "light"` across, which means nothing on a
    // shield and would sit in the data confusing the next reader.
    for (const [key, fallback] of Object.entries(carried)) {
        system[key] = from[key] ?? fallback;
    }

    return {
        name: item.name,
        type: "shield",
        img: item.img,
        system,
        flags: { ...(item.flags ?? {}), glog2d6: { retypedFrom: "armor" } }
    };
};

const targets = [];

for (const item of game.items) {
    if (item.type === "armor" && NAME.test(item.name)) targets.push({ owner: null, item });
}
for (const actor of game.actors) {
    for (const item of actor.items) {
        if (item.type === "armor" && NAME.test(item.name)) targets.push({ owner: actor, item });
    }
}

if (!targets.length) {
    ui.notifications.info("No armour-typed helmets found. Nothing to do.");
} else {
    const lines = targets.map(({ owner, item }) =>
        `<li><b>${item.name}</b> &mdash; ${owner ? owner.name : "world items"}` +
        `${item.system?.equipped ? " (equipped)" : ""}</li>`);

    if (!APPLY) {
        ChatMessage.create({
            whisper: ChatMessage.getWhisperRecipients("GM"),
            content: `<h3>Helmets to retype (${targets.length})</h3>
                <ul>${lines.join("")}</ul>
                <p>Dry run. Set <code>APPLY = true</code> and run again to make the change.</p>`
        });
    } else {
        let done = 0;

        for (const { owner, item } of targets) {
            const data = asShield(item);

            // Create first, delete second. If the create fails the original
            // is still there; the other order can lose the item outright.
            if (owner) {
                await owner.createEmbeddedDocuments("Item", [data]);
                await owner.deleteEmbeddedDocuments("Item", [item.id]);
            } else {
                await Item.create(data);
                await item.delete();
            }
            done += 1;
        }

        ChatMessage.create({
            whisper: ChatMessage.getWhisperRecipients("GM"),
            content: `<h3>Retyped ${done} helmet${done === 1 ? "" : "s"} to shield</h3>
                <ul>${lines.join("")}</ul>
                <p>A helmet and a carried shield still cannot both count: the
                calculator takes the first equipped shield only.</p>`
        });
    }
}
