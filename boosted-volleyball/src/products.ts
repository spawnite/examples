import { defineProducts, SubscriberAccess } from "@spawnite/engine/core";

/** The paid appearance slots. A car skin includes its own boost look. */
export const bodySlot = "body";
export const pointEffectSlot = "pointEffect";

/** The catalog shared by the page, the room and the manifest. */
export const products = defineProducts({
    nightTide: {
        name: "Night Tide",
        description:
            "A wave of sea foam follows your boost while you have Spawnite Plus.",
        kind: "durable",
        subscribers: SubscriberAccess.Exclusive,
        slot: bodySlot,
        icon: "icons/night-tide.jpg",
    },
    predator: {
        name: "Predator",
        description: "Twin exhausts leave two trails of fire when you boost.",
        kind: "durable",
        price: 300,
        slot: bodySlot,
        icon: "icons/predator.jpg",
    },
    pearlBloom: {
        name: "Pearl Bloom",
        description: "A glowing pearl bursts into petals when you score.",
        kind: "durable",
        price: 150,
        slot: pointEffectSlot,
        icon: "icons/pearl-bloom.jpg",
    },
});

declare module "@spawnite/engine" {
    interface Register {
        products: typeof products;
    }
}
