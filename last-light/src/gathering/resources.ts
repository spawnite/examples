import { defineItem } from "@spawnite/engine/inventory";
import { readItemIcon } from "../items/icons";
import { keeperToolItemHolds } from "../woodsman/toolPose";
import { Tool } from "./tool";
import {
    burnableMaterials,
    burnableTag,
    handTag,
    materialNames,
    Material,
    materials,
    materialStack,
    readMaterialStack,
    resinItem,
    replacedItems,
    retiredItems,
    toolTiers,
} from "./kinds";

//  Last Light's resources: the data in `kinds.ts`, and each material, tool
//  and fitting registered once as a bag's item. A rule that reads the data
//  alone imports `kinds.ts`.

export * from "./kinds";
export { readRiseCost } from "../lantern/ladder";

//  Each material and tool registered once, so a bag, a loot and a save
//  name it. A scene that gathers imports this file through the plugin.
for (const material of materials)
    defineItem(material, {
        ...materialNames[material],
        icon: readItemIcon(material, materialNames[material].icon),
        maxStack: readMaterialStack(material),
        tags: burnableMaterials.has(material)
            ? ["material", burnableTag]
            : ["material"],
        //  The haul stays in the bag, at risk, until it banks: no chest and
        //  no stash takes it in, so neither is a purse.
        ...(material === Material.Ember && { storable: false }),
    });

//  Resin stays registered as a retired item does, until `retired.ts` turns
//  each stack of it into embers.
defineItem(resinItem, {
    displayName: "Resin",
    icon: "droplet",
    maxStack: materialStack,
});

//  A retired item stays registered, so a bag a record kept with it loads,
//  and `dropRetiredItems` and the gathering's rule then take it out. One
//  that comes back as another gun is registered as a weapon in
//  `weapons/arms.ts`.
for (const [item, displayName] of Object.entries(retiredItems))
    if (!(item in replacedItems))
        defineItem(item, {
            displayName,
            icon: readItemIcon(item, "stone"),
            maxStack: materialStack,
        });

defineItem(Tool.Axe, {
    displayName: "Axe",
    tags: ["tool", "axe", handTag],
    //  The hatchet the woodsman swings.
    model: "wood-axe",
    icon: readItemIcon(Tool.Axe, "hatchet"),
    hold: keeperToolItemHolds[Tool.Axe],
});

defineItem(Tool.Pick, {
    displayName: "Pick",
    tags: ["tool", "pick", handTag],
    icon: readItemIcon(Tool.Pick, "pickaxe"),
    hold: keeperToolItemHolds[Tool.Pick],
});

//  Each refit registered as its tool is, so the hotbar's tools group
//  takes it. The keeper's view dresses each tier's wood in his hand
//  (`woodsman/toolLooks.ts`); each tier's picture carries its pips, and
//  the bag and the bench name it.
for (const { item, tool, displayName } of toolTiers)
    if (item !== tool)
        defineItem(item, {
            displayName,
            tags: ["tool", tool, handTag],
            hold: keeperToolItemHolds[tool],
            ...(tool === Tool.Axe
                ? { model: "wood-axe", icon: readItemIcon(item, "hatchet") }
                : { icon: readItemIcon(item, "pickaxe") }),
        });
