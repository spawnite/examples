import { defineProducts, SubscriberAccess } from "@spawnite/engine";

//  What Last Light sells for Spawnites and gives subscribers: outfits for
//  the lantern-keeper, each a coat and a pack on the same body, in one
//  slot, so a keeper wears one at a time, and finishes for his guns, each
//  on the revolver and the rifle at every tier, in a slot of their own.
//  Nothing here changes play: the keeper's body, its speed, his guns and
//  every rule read the same in any look, as the design page's "Looks,
//  earned and sold" sets out. The engine's standard shop sells and wears
//  them from the fields below, and opens from the menu's Shop row and the
//  inventory's Looks door.

/** The Trapper outfit's price in Spawnites, half the smallest web pack. */
export const trapperPrice = 250;

/** Each gun finish's price in Spawnites, the Trapper's. */
export const gunFinishPrice = 250;

/** The slot an outfit fills: the keeper's coat and pack together. */
export const keeperOutfitSlot = "keeperOutfit";

/** The slot a gun finish fills: every gun the keeper holds. */
export const gunFinishSlot = "gunFinish";

/** The line every look's description ends on. */
const lookOnly = "It changes your look, never your play.";

export const products = defineProducts({
    pineWarden: {
        name: "Pine Warden",
        kind: "durable",
        icon: "products/pine-warden.webp",
        subscribers: SubscriberAccess.Exclusive,
        slot: keeperOutfitSlot,
        equipVerb: "wear",
        description: `A charcoal coat, olive trousers and an antler across the pack. ${lookOnly}`,
        category: "Outfits",
        preview: { kind: "character" },
        images: [
            { src: "products/pine-warden.webp", label: "Pack" },
            { src: "products/pine-warden-front.webp", label: "Front" },
            { src: "products/pine-warden-in-play.webp", label: "In play" },
        ],
    },
    trapper: {
        name: "Trapper",
        kind: "durable",
        price: trapperPrice,
        icon: "products/trapper.webp",
        slot: keeperOutfitSlot,
        equipVerb: "wear",
        description: `A rust check wool coat and a brown leather pack with a grey-brown bedroll. ${lookOnly}`,
        category: "Outfits",
        preview: { kind: "character" },
        images: [
            { src: "products/trapper.webp", label: "Pack" },
            { src: "products/trapper-front.webp", label: "Front" },
            { src: "products/trapper-in-play.webp", label: "In play" },
        ],
    },
    emberLine: {
        name: "Ember Line",
        kind: "durable",
        price: gunFinishPrice,
        icon: "products/ember-line.webp",
        slot: gunFinishSlot,
        equipVerb: "equip",
        description: `Blackened steel, charred oak and one copper line down both guns, at every tier. ${lookOnly}`,
        category: "Gun finishes",
        images: [
            { src: "products/ember-line.webp", label: "Revolver" },
            { src: "products/ember-line-front.webp", label: "Rifle" },
            { src: "products/ember-line-in-play.webp", label: "In play" },
        ],
    },
    bone: {
        name: "Bone",
        kind: "durable",
        price: gunFinishPrice,
        icon: "products/bone.webp",
        slot: gunFinishSlot,
        equipVerb: "equip",
        description: `Pale antler panels with a carved pine on charred oak, on both guns. ${lookOnly}`,
        category: "Gun finishes",
        images: [
            { src: "products/bone.webp", label: "Revolver" },
            { src: "products/bone-front.webp", label: "Rifle" },
            { src: "products/bone-in-play.webp", label: "In play" },
        ],
    },
});

declare module "@spawnite/engine" {
    interface Register {
        products: typeof products;
    }
}
