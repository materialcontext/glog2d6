import { breakageMigration } from "../module/systems/breakage-calculator.mjs";

const GLOG = CONFIG.GLOG
const CONTENT_VERSION = "1.4.0"

// create the system folder structure
export async function createDefaultFolders() {
    // Only run this once per world to avoid duplicates
    // Add safety check for setting existence
    let hasSetupFolders;
    try {
        hasSetupFolders = game.settings.get("glog2d6", "hasSetupDefaultFolders");
    } catch (error) {
        console.log('glog2d6 | Setting not found, assuming first run');
        hasSetupFolders = false;
    }

    if (hasSetupFolders) {
        console.log('glog2d6 | Default folders already created');
        return;
    }

    console.log('glog2d6 | Creating default item folders and items...');
    try {
        // Create folder structure
        const weaponFolder = await createFolderIfNotExists("Weapons", "Item", "#8B4513");
        const armorFolder = await createFolderIfNotExists("Armor & Shields", "Item", "#4682B4");
        const gearFolder = await createFolderIfNotExists("Equipment & Gear", "Item", "#228B22");
        const featureFolder = await createFolderIfNotExists("Class Features", "Item", "#9932CC");

        // Create subfolders for weapons
        const meleeFolder = await createFolderIfNotExists("Melee Weapons", "Item", "#A0522D", weaponFolder.id);
        const rangedFolder = await createFolderIfNotExists("Ranged Weapons", "Item", "#8B4513", weaponFolder.id);
        const ammunitionFolder = await createFolderIfNotExists("Ammunition", "Item", "#654321", weaponFolder.id);

        // Create class subfolders for features using the loaded data
        const classFolders = {};
        const featureData = GLOG.FEATURES; // Get the loaded feature data


        if (featureData && Array.isArray(featureData)) {
            for (const classData of featureData) {
                console.log('glog2d6 | Creating folder for class:', classData.name);
                classFolders[classData.name] = await createFolderIfNotExists(
                    classData.name, "Item", "#9932CC", featureFolder.id
                );
            }
        } else {
            console.warn('glog2d6 | No feature data available for folder creation');
            // Fallback: create folders for default classes
            const defaultClasses = ["Acrobat", "Assassin", "Barbarian", "Courtier", "Fighter", "Hunter", "Thief", "Wizard"];
            for (const className of defaultClasses) {
                classFolders[className] = await createFolderIfNotExists(
                    className, "Item", "#9932CC", featureFolder.id
                );
            }
        }

        console.log('glog2d6 | Created', Object.keys(classFolders).length, 'class folders');

        if (CONFIG.GLOG.WOUNDS) {
            await createWoundsTable();
        }

        if (CONFIG.GLOG.REPUTATIONS) {
            await createReputationsTable();
        }


        // Create items from data files
        await createItemsFromData(meleeFolder.id, rangedFolder.id, ammunitionFolder.id, armorFolder.id, gearFolder.id, classFolders, featureFolder.id);

        // Mark as completed - use safe setting method
        try {
            await game.settings.set("glog2d6", "hasSetupDefaultFolders", true);
        } catch (error) {
            console.warn('glog2d6 | Could not save setting, but folders created successfully');
        }

        ui.notifications.info("GLOG 2d6: Default items, features, and folders created successfully!");

    } catch (error) {
        console.error('glog2d6 | Error creating default folders:', error);
        ui.notifications.error("Failed to create default folders: " + error.message);
    }
}

async function createReputationsTable() {
    // Check if reputations table already exists
    const existingTable = game.tables.find(t => t.name === "GLOG Reputations Table");
    if (existingTable) {
        console.log('glog2d6 | Reputations table already exists');
        return existingTable;
    }

    console.log('glog2d6 | Creating reputations roll table...');

    const reputationsData = CONFIG.GLOG.REPUTATIONS?.reputations || [];
    if (reputationsData.length === 0) {
        console.warn('glog2d6 | No reputations data available for table creation');
        return;
    }

    // Create table results
    const results = reputationsData.map((reputation, index) => ({
        type: CONST.TABLE_RESULT_TYPES.TEXT,
        text: `${reputation.name}: ${reputation.description}`,
        weight: 1,
        range: [index + 1, index + 1],
        drawn: false
    }));

    // Create the roll table
    const tableData = {
        name: "GLOG Reputations Table",
        formula: `1d${reputationsData.length}`,
        replacement: false,
        displayRoll: true,
        results: results,
        folder: null
    };

    const reputationsTable = await RollTable.create(tableData);
    console.log('glog2d6 | Created reputations roll table with', results.length, 'entries');
    return reputationsTable;
}

// Rest of the file remains the same...
/**
 * Creates a folder if it doesn't already exist
 */
async function createFolderIfNotExists(name, type, color = "#000000", parentId = null) {
    // Check if folder already exists
    const existingFolder = game.folders.find(f =>
        f.name === name &&
        f.type === type &&
        f.folder === parentId
    );

    if (existingFolder) {
        console.log(`glog2d6 | Folder "${name}" already exists`);
        return existingFolder;
    }

    // Create new folder
    const folderData = {
        name: name,
        type: type,
        color: color,
        folder: parentId,
        sort: 0
    };

    const folder = await Folder.create(folderData);
    console.log(`glog2d6 | Created folder: ${name}`);
    return folder;
}

/**
 * Creates items from the loaded JSON data and organizes them into folders
 */
async function createItemsFromData(meleeFolderId, rangedFolderId, ammunitionFolderId, armorFolderId, gearFolderId, classFolders, featureFolderId) {
    const weaponData = GLOG.WEAPONS;
    const armorData = GLOG.ARMOR;
    const torchData = GLOG.TORCHES;
    const spellData = GLOG.SPELLS;
    const featureData = GLOG.FEATURES;
    const customFeatureData = GLOG.CUSTOM_FEATURES;
    const itemsToCreate = [];


    // Process weapons
    if (weaponData.weapons) {
        for (const weapon of weaponData.weapons) {
            const folderId = weapon.system.weaponType === "ranged" ? rangedFolderId : meleeFolderId;

            itemsToCreate.push({
                name: weapon.name,
                type: "weapon",
                img: weapon.img || "icons/weapons/swords/sword-guard-worn.webp",
                system: weapon.system,
                folder: folderId,
                sort: itemsToCreate.length * 100
            });
        }
    }

    // Process ammunition
    if (weaponData.ammunition) {
        for (const ammo of weaponData.ammunition) {
            itemsToCreate.push({
                name: ammo.name,
                type: "gear",
                img: ammo.img || "icons/weapons/ammunition/arrows-flight-wood.webp",
                system: ammo.system,
                folder: ammunitionFolderId,
                sort: itemsToCreate.length * 100
            });
        }
    }

    // Process armor
    if (armorData.armor) {
        for (const armor of armorData.armor) {
            itemsToCreate.push({
                name: armor.name,
                type: "armor",
                img: armor.img || "icons/equipment/chest/breastplate-leather-brown.webp",
                system: armor.system,
                folder: armorFolderId,
                sort: itemsToCreate.length * 100
            });
        }
    }

    // Process shields
    if (armorData.shields) {
        for (const shield of armorData.shields) {
            itemsToCreate.push({
                name: shield.name,
                type: "shield",
                img: shield.img || "icons/equipment/shield/heater-steel-boss.webp",
                system: shield.system,
                folder: armorFolderId,
                sort: itemsToCreate.length * 100
            });
        }
    }

    // Process torches
    if (torchData.torches) {
        // Create torch folder
        const torchFolder = await createFolderIfNotExists("Torches & Light", "Item", "#ff8800");

        for (const torch of torchData.torches) {
            itemsToCreate.push({
                name: torch.name,
                type: "torch",
                img: torch.img || "icons/sundries/lights/torch-brown-lit.webp",
                system: torch.system,
                folder: torchFolder.id,
                sort: itemsToCreate.length * 100
            });
        }
        console.log(`glog2d6 | Added ${torchData.torches.length} torches to creation queue`);
    }

    // Process spells properly
    if (spellData.spells && spellData.spells.length > 0) {
        // Create spell folders
        const spellFolder = await createFolderIfNotExists("Spells", "Item", "#9966cc");

        // Create subfolders for spell levels
        const spellFolders = {};
        const levels = [...new Set(spellData.spells.map(s => s.system.level))].sort((a, b) => a - b);
        for (const level of levels) {
            const levelName = level === 0 ? "Cantrips (Level 0)" : `Level ${level} Spells`;
            spellFolders[level] = await createFolderIfNotExists(levelName, "Item", "#9966cc", spellFolder.id);
        }

        for (const spell of spellData.spells) {
            const spellLevel = spell.system.level || 0;
            const folderId = spellFolders[spellLevel]?.id || spellFolder.id;

            itemsToCreate.push({
                name: spell.name,
                type: "spell",
                img: spell.img || "icons/magic/symbols/runes-star-pentagon-blue.webp",
                system: spell.system,
                folder: folderId,
                sort: itemsToCreate.length * 100
            });
        }
        console.log(`glog2d6 | Added ${spellData.spells.length} spells to creation queue`);
    }

    // Process class features
    if (featureData && Array.isArray(featureData)) {
        console.log('glog2d6 | Processing', featureData.length, 'classes for features');

        for (const classData of featureData) {
            const classFolderId = classFolders[classData.name]?.id;
            if (!classFolderId) {
                console.warn(`glog2d6 | No folder found for class: ${classData.name}`);
                continue;
            }

            let sortOrder = 0;

            // Add level-0 feature
            if (classData.features && classData.features["level-0"]) {
                const levelZeroFeature = classData.features["level-0"];
                itemsToCreate.push({
                    name: `${classData.name}: ${levelZeroFeature.name}`,
                    type: "feature",
                    img: getFeatureIcon(classData.name, "level-0"),
                    system: {
                        classSource: classData.name,
                        template: "level-0",
                        level: 1,
                        description: levelZeroFeature.description,
                        active: true,
                        prerequisites: "None"
                    },
                    folder: classFolderId,
                    sort: sortOrder * 100
                });
                sortOrder++;
            }

            // Add template features A-D
            const templates = ["A", "B", "C", "D"];
            for (let i = 0; i < templates.length; i++) {
                const template = templates[i];
                const templateFeatures = classData.features?.[template];

                if (templateFeatures && Array.isArray(templateFeatures)) {
                    for (const feature of templateFeatures) {
                        itemsToCreate.push({
                            name: `${classData.name}: ${feature.name}`,
                            type: "feature",
                            img: getFeatureIcon(classData.name, template),
                            system: {
                                classSource: classData.name,
                                template: template,
                                level: i + 1,
                                description: feature.description,
                                active: true,
                                prerequisites: `${classData.name} Template ${template}`
                            },
                            folder: classFolderId,
                            sort: sortOrder * 100
                        });
                        sortOrder++;
                    }
                }
            }
        }
    }

    // Process custom (free-floating) features
    if (customFeatureData && Array.isArray(customFeatureData)) {
        console.log('glog2d6 | Processing', customFeatureData.length, 'custom features');
        for (const feature of customFeatureData) {
            itemsToCreate.push({
                name: feature.name,
                type: "feature",
                img: "icons/sundries/scrolls/scroll-bound-brown.webp",
                system: {
                    classSource: "Custom",
                    template: "X",
                    level: 1,
                    description: feature.description,
                    active: true,
                    prerequisites: "None",
                    // When it fires, and what it counts. Both optional; the
                    // system falls back to systems/feature-triggers and
                    // systems/tracks by name when they are absent.
                    trigger: feature.trigger ?? "",
                    ...(feature.track ? { track: feature.track } : {})
                },
                folder: featureFolderId,
                sort: itemsToCreate.length * 100
            });
        }
    }

    // Create all items at once
    if (itemsToCreate.length > 0) {
        console.log(`glog2d6 | Creating ${itemsToCreate.length} total items`);
        await Item.createDocuments(itemsToCreate);
        console.log(`glog2d6 | Successfully created ${itemsToCreate.length} default items and features`);
    } else {
        console.warn('glog2d6 | No items to create');
    }
}

/**
 * Get appropriate icon for features based on class and template
 */
function getFeatureIcon(className, _template) {
    const classIcons = {
        "Fighter": "icons/skills/melee/blade-tip-chipped-blood-red.webp",
        "Wizard": "icons/magic/symbols/runes-star-pentagon-blue.webp",
        "Thief": "icons/skills/social/theft-pickpocket-bribery-brown.webp",
        "Barbarian": "icons/skills/melee/strike-hammer-destructive-orange.webp",
        "Hunter": "icons/weapons/bows/bow-recurve-yellow.webp",
        "Acrobat": "icons/skills/movement/feet-winged-boots-brown.webp",
        "Assassin": "icons/weapons/daggers/dagger-curved-poison-green.webp",
        "Courtier": "icons/skills/social/diplomacy-handshake.webp"
    };

    return classIcons[className] || "icons/sundries/scrolls/scroll-bound-brown.webp";
}

async function createWoundsTable() {
    // Check if wounds table already exists
    const existingTable = game.tables.find(t => t.name === "GLOG Wounds Table");
    if (existingTable) {
        console.log('glog2d6 | Wounds table already exists');
        return existingTable;
    }

    console.log('glog2d6 | Creating wounds roll table...');

    const woundsData = CONFIG.GLOG.WOUNDS?.wounds || [];
    if (woundsData.length === 0) {
        console.warn('glog2d6 | No wounds data available for table creation');
        return;
    }

    // Create table results
    // The wound id is stored as a flag so a draw maps back to its entry even
    // if a GM rewrites the text or reorders the table.
    const results = woundsData.map((wound, index) => ({
        type: CONST.TABLE_RESULT_TYPES.TEXT,
        text: `${wound.name}: ${wound.description}`,
        weight: 1,
        range: [index + 1, index + 1],
        drawn: false,
        flags: { glog2d6: { woundId: wound.id } }
    }));

    // Create the roll table
    const tableData = {
        name: "GLOG Wounds Table",
        formula: `1d${woundsData.length}`,
        replacement: false,
        displayRoll: true,
        results: results,
        folder: null
    };

    const woundsTable = await RollTable.create(tableData);
    console.log('glog2d6 | Created wounds roll table with', results.length, 'entries');
    return woundsTable;
}

export async function migrateContent() {
    if (!game.user.isGM) return;

    let storedVersion;
    try {
        storedVersion = game.settings.get("glog2d6", "contentVersion");
    } catch {
        storedVersion = null;
    }

    if (storedVersion === CONTENT_VERSION) {
        console.log("glog2d6 | Content up to date, no migration needed");
        return;
    }

    console.log(`glog2d6 | Migrating content from ${storedVersion ?? "none"} to ${CONTENT_VERSION}`);

    try {
        await createMissingContent();
        await migrateBreakage();
        await migrateRetiredNpcs();
        await game.settings.set("glog2d6", "contentVersion", CONTENT_VERSION);
        console.log(`glog2d6 | Content migration complete`);
        ui.notifications.info("glog2d6: New content added. Check Class Features for updates.");
    } catch (error) {
        console.error("glog2d6 | Content migration failed:", error);
        ui.notifications.error("glog2d6: Content migration failed. Check the console.");
    }
}

/**
 * Put every breakable item on the uniform condition track (maxLevel 2).
 *
 * Armor used to ship `maxLevel: 1`, which made "broken" mean level 1 to
 * `breakEquippedItem` but level 2 to the sheet and the inventory list. Levels
 * themselves carry over unchanged; only `maxLevel` and out-of-range levels move.
 */
async function migrateBreakage() {
    let migrated = 0;

    const worldUpdates = [];
    for (const item of game.items) {
        const update = breakageMigration(item);
        if (update) worldUpdates.push({ _id: item.id, ...update });
    }
    if (worldUpdates.length) {
        await Item.updateDocuments(worldUpdates);
        migrated += worldUpdates.length;
    }

    for (const actor of game.actors) {
        const ownedUpdates = [];
        for (const item of actor.items) {
            const update = breakageMigration(item);
            if (update) ownedUpdates.push({ _id: item.id, ...update });
        }
        if (ownedUpdates.length) {
            await actor.updateEmbeddedDocuments("Item", ownedUpdates);
            migrated += ownedUpdates.length;
        }
    }

    if (migrated) console.log(`glog2d6 | Normalised breakage on ${migrated} items`);
    return migrated;
}

/**
 * Carry the retired `npc` actors over to `character`.
 *
 * The npc type held hit points, attributes and nothing else -- no attack, no
 * defence -- so a monster could not take part in a contest at all. Retiring it
 * makes the character sheet the only sheet, which is what the rules wanted all
 * along: a monster is a character the GM runs.
 *
 * An actor whose type a system no longer declares does not load. It is still
 * in the database, and Foundry keeps its id in `invalidDocumentIds` and will
 * hand back its source, so the conversion still has everything it needs --
 * it just cannot go through the usual collection.
 *
 * A document's type cannot be updated, so each one is recreated. The id is
 * kept, because every token on every scene points at it.
 */
export async function migrateRetiredNpcs() {
    const stranded = [];

    for (const id of game.actors.invalidDocumentIds ?? []) {
        const broken = game.actors.getInvalid(id, { strict: false });
        const source = broken?._source ?? broken?.toObject?.();
        if (source?.type === "npc") stranded.push(source);
    }

    if (!stranded.length) return 0;

    let carried = 0;
    for (const source of stranded) {
        // Printed before anything is deleted, so a failure below leaves the
        // actor recoverable by hand rather than only regrettable.
        console.log(`glog2d6 | Carrying over retired NPC ${source.name}`, JSON.stringify(source));

        try {
            await Actor.deleteDocuments([source._id]);
            await Actor.createDocuments([{ ...source, type: "character" }], { keepId: true });
            carried += 1;
        } catch (error) {
            console.error(`glog2d6 | Could not carry over ${source.name}; its data is logged above`, error);
        }
    }

    console.log(`glog2d6 | Carried ${carried} of ${stranded.length} NPCs onto the character sheet`);
    if (carried) {
        ui.notifications.info(`glog2d6: ${carried} NPC${carried === 1 ? "" : "s"} moved onto the character sheet.`);
    }

    return carried;
}

async function createMissingContent() {
    const existingItemNames = new Set(game.items.map(i => i.name));

    const featureFolder = game.folders.find(f => f.name === "Class Features" && f.type === "Item");
    if (!featureFolder) {
        console.warn("glog2d6 | Class Features folder not found, skipping migration");
        return;
    }

    const itemsToCreate = [];

    // Check custom features
    const customFeatureData = GLOG.CUSTOM_FEATURES;
    if (customFeatureData && Array.isArray(customFeatureData)) {
        for (const feature of customFeatureData) {
            if (!existingItemNames.has(feature.name)) {
                console.log(`glog2d6 | Queuing missing custom feature: ${feature.name}`);
                itemsToCreate.push({
                    name: feature.name,
                    type: "feature",
                    img: "icons/sundries/scrolls/scroll-bound-brown.webp",
                    system: {
                        classSource: "Custom",
                        template: "X",
                        level: 1,
                        description: feature.description,
                        active: true,
                        prerequisites: "None",
                        trigger: feature.trigger ?? "",
                        ...(feature.track ? { track: feature.track } : {})
                    },
                    folder: featureFolder.id,
                    sort: 0
                });
            }
        }
    }

    // Check class features
    const featureData = GLOG.FEATURES;
    if (featureData && Array.isArray(featureData)) {
        for (const classData of featureData) {
            const classFolderId = game.folders.find(
                f => f.name === classData.name && f.type === "Item" && f.folder === featureFolder.id
            )?.id;

            if (!classFolderId) continue;

            if (classData.features?.["level-0"]) {
                const f = classData.features["level-0"];
                const name = `${classData.name}: ${f.name}`;
                if (!existingItemNames.has(name)) {
                    itemsToCreate.push({
                        name,
                        type: "feature",
                        img: getFeatureIcon(classData.name, "level-0"),
                        system: { classSource: classData.name, template: "level-0", level: 1, description: f.description, active: true, prerequisites: "None" },
                        folder: classFolderId,
                        sort: 0
                    });
                }
            }

            for (let i = 0; i < 4; i++) {
                const template = ["A", "B", "C", "D"][i];
                for (const f of classData.features?.[template] ?? []) {
                    const name = `${classData.name}: ${f.name}`;
                    if (!existingItemNames.has(name)) {
                        itemsToCreate.push({
                            name,
                            type: "feature",
                            img: getFeatureIcon(classData.name, template),
                            system: { classSource: classData.name, template, level: i + 1, description: f.description, active: true, prerequisites: `${classData.name} Template ${template}` },
                            folder: classFolderId,
                            sort: 0
                        });
                    }
                }
            }
        }
    }

    if (itemsToCreate.length > 0) {
        console.log(`glog2d6 | Creating ${itemsToCreate.length} missing items`);
        await Item.createDocuments(itemsToCreate);
    } else {
        console.log("glog2d6 | No missing items found");
    }
}
