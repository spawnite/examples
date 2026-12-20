import {
    defineProducts,
    SubscriberAccess,
    type FreeSwatch,
} from "@spawnite/engine";

//  What the farm sells for Spawnites: the farmer's outfit in three more
//  colours, the Captain and the Scarecrow whole, and the Scarecrow in a
//  second colour for a player who owns it, each cosmetic, worn
//  in the one `outfit` slot, so a refund or a slot left empty dresses the
//  farmer in his own blue again. Stardew Valley's tailor and Pocket Camp's
//  closet dress one character. And the horse, the one product that changes
//  play: owned, it comes at a call and carries the farmer faster, as
//  Roblox's and Fortnite's games sell a mount or a vehicle. The engine's
//  shop shows each outfit on the player's own farmer, an outfit's colours
//  as swatches on one card, each swatch's colour the drawn tunic's, as
//  test/farm/outfits.test.ts checks.

/** The slot every outfit fills. */
export const outfitSlot = "outfit";

/** The names the shop's cards give the outfits sold in several colours,
 *  which every colour's swatch names alike. */
const farmerOutfit = "Farmer's outfit";
const scarecrowOutfit = "Scarecrow's outfit";
/** The line each outfit's description ends on. */
const lookOnly = "It changes your look, never your play.";

/** The farmer's own blue, which every player has from the start: no
 *  product, the look the empty slot draws, which the shop shows first
 *  among the farmer's outfit's swatches, as `<Game shop>` takes it. */
export const freeSwatches = [
    {
        name: "Farmer's outfit in Meadow blue",
        icon: "icons/farmer-meadow.png",
        swatch: { group: farmerOutfit, label: "Meadow", color: "#4c7ba4" },
    },
] as const satisfies readonly FreeSwatch[];

export const products = defineProducts({
    farmerHarvest: {
        name: "Farmer's outfit in Harvest red",
        description: `The farmer's own shirt and trousers, dyed a deep harvest red. ${lookOnly}`,
        kind: "durable",
        price: 50,
        icon: "icons/farmer-harvest.png",
        slot: outfitSlot,
        equipVerb: "wear",
        preview: { kind: "character" },
        swatch: { group: farmerOutfit, label: "Harvest", color: "#a44c52" },
    },
    farmerTwilight: {
        name: "Farmer's outfit in Twilight plum",
        description: `The farmer's own shirt and trousers, dyed the plum of a summer dusk. ${lookOnly}`,
        kind: "durable",
        price: 50,
        icon: "icons/farmer-twilight.png",
        slot: outfitSlot,
        equipVerb: "wear",
        preview: { kind: "character" },
        swatch: { group: farmerOutfit, label: "Twilight", color: "#954ca4" },
    },
    farmerBrookside: {
        name: "Farmer's outfit in Brookside teal",
        description: `The farmer's own shirt and trousers, dyed the teal of the brook. ${lookOnly}`,
        kind: "durable",
        price: 50,
        icon: "icons/farmer-brookside.png",
        slot: outfitSlot,
        equipVerb: "wear",
        preview: { kind: "character" },
        swatch: { group: farmerOutfit, label: "Brookside", color: "#4ca4a1" },
    },
    //  Spawnite Plus subscribers' own, never sold, held while subscribed.
    farmerEvergreen: {
        name: "Farmer's outfit in Evergreen",
        kind: "durable",
        subscribers: SubscriberAccess.Exclusive,
        icon: "icons/farmer-evergreen.png",
        slot: outfitSlot,
        equipVerb: "wear",
        preview: { kind: "character" },
        swatch: { group: farmerOutfit, label: "Evergreen", color: "#49833d" },
    },
    captain: {
        name: "Captain's outfit",
        description: `A peaked cap, a navy coat with brass buttons and high boots, fit for the harbour's quay. ${lookOnly}`,
        kind: "durable",
        price: 300,
        icon: "icons/captain.png",
        slot: outfitSlot,
        equipVerb: "wear",
        preview: { kind: "character" },
    },
    scarecrow: {
        name: "Scarecrow's outfit",
        description: `A straw hat with a red flower, a patched coat and straw at the cuffs. ${lookOnly}`,
        kind: "durable",
        price: 300,
        icon: "icons/scarecrow.png",
        slot: outfitSlot,
        equipVerb: "wear",
        preview: { kind: "character" },
        swatch: {
            group: scarecrowOutfit,
            label: "Patchwork",
            color: "#6682a2",
        },
    },
    //  Worn only with the Scarecrow owned: the room wears nothing in the
    //  slot without it, and every page draws what the room streams.
    scarecrowMillpond: {
        name: "Scarecrow's outfit in Millpond teal",
        description: `The scarecrow's patched coat, dyed the teal of the millpond. ${lookOnly}`,
        kind: "durable",
        price: 50,
        icon: "icons/scarecrow-millpond.png",
        slot: outfitSlot,
        equipVerb: "wear",
        requires: "scarecrow",
        preview: { kind: "character" },
        swatch: { group: scarecrowOutfit, label: "Millpond", color: "#519493" },
    },
    //  No slot: a player owns one horse and calls it, with nothing to
    //  choose between. Its preview seats the player's farmer on it, in the
    //  outfit the player wears.
    horse: {
        name: "Horse",
        description:
            "Your own horse. It comes when you call it and carries you faster than you can run.",
        kind: "durable",
        price: 500,
        icon: "icons/horse.png",
        preview: { kind: "character" },
    },
});

declare module "@spawnite/engine" {
    interface Register {
        products: typeof products;
    }
}
