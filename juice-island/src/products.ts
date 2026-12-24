import { defineProducts, SubscriberAccess } from "@spawnite/engine";

//  What the island sells for Spawnites and gives subscribers, each a look
//  and nothing more: an outfit for the player's own islander, in the one
//  `outfit` slot, and a boat of the player's own, in the `boat` slot,
//  which lies at anchor off whichever island its player is on. No
//  product touches the treasury, the chain or a worker's pace, so an
//  island earns the same whoever bought what. Hay Day and Township sell
//  decorations and looks beside a farm that plays the same without them.
//  The engine's standard shop sells and wears them from the fields below,
//  and opens from the menu's Shop row, or in the tap game from the More
//  sheet's Outfits and boats row.

/** The slot an outfit fills: the player's islander, hat to shoes. */
export const outfitSlot = "outfit";

/** The slot a boat fills: the player's own boat at anchor. */
export const boatSlot = "boat";

/** The line every product's description ends on. */
const lookOnly = "It changes your look, never your island's coins.";

export const products = defineProducts({
    hibiscusOutfit: {
        name: "Hibiscus outfit",
        kind: "durable",
        price: 250,
        icon: "assets/shop/hibiscus-outfit.png",
        slot: outfitSlot,
        equipVerb: "wear",
        description: `A hibiscus pink shirt, and your sun hat's crown dyed to match. ${lookOnly}`,
        category: "Outfits",
        preview: { kind: "character" },
    },
    orchidOutfit: {
        name: "Royal Orchid outfit",
        kind: "durable",
        icon: "assets/shop/orchid-outfit.png",
        subscribers: SubscriberAccess.Exclusive,
        slot: outfitSlot,
        equipVerb: "wear",
        description: `A shirt that fades from violet to orchid pink over a gold hem and navy trousers, and your sun hat's crown in violet over a gold band. ${lookOnly}`,
        category: "Outfits",
        preview: { kind: "character" },
    },
    sunsetSkiff: {
        name: "Sunset Skiff",
        kind: "durable",
        price: 400,
        icon: "assets/shop/sunset-skiff.png",
        slot: boatSlot,
        description: `A little coral sailboat under a white sail, at anchor off every island you visit while you are there. ${lookOnly}`,
        category: "Boats",
        preview: { kind: "model", src: "assets/sunset-skiff.glb" },
    },
});

declare module "@spawnite/engine" {
    interface Register {
        products: typeof products;
    }
}
