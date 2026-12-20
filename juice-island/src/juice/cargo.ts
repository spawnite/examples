import { type DeepReadonly, HumanoidSocket } from "@spawnite/engine/core";
import {
    defineCargo,
    defineCargoContainer,
    type CarrierPlacement,
    type CargoData,
    type CargoItem,
} from "@spawnite/engine/carrying";
import { trainedCapacity } from "../workers/helpers";
import { isGolden } from "./golden";
import { isPalette, Palette } from "../brand/palettes";

//  The chain: fruit picked off a tree into the
//  basket, walked into a press, pressed one by one into bottles, taken
//  from the spout and sold at the dock's counter into the island's one
//  treasury, which buys the next tree. Every clock runs from a wall-clock
//  stamp the island's record keeps, so a restart or an absence resets
//  nothing.

/** The model a bottle of `model`'s juice draws as in its dress: the
 *  plain bottle, then `-premium` for the premium glass and `-labelled`
 *  for its label. */
export function lookDressed(model: string) {
    return (item: DeepReadonly<CargoItem>) => {
        if (isGolden(item.data)) return `${model}-golden`;
        const { labelled, premium, palette } = readBottleDress(item.data);
        const label = labelled ? `-labelled${namePalette(palette)}` : "";
        return `${model}${premium ? "-premium" : ""}${label}`;
    };
}

/** A label's suffix on a bottle's model: none for Classic, the island's
 *  first label, and `-lagoon` for a fair's. */
function namePalette(palette: Palette) {
    return palette === Palette.Classic ? "" : `-${palette}`;
}

/** A fruit draws as `model`, or `model-golden` once golden. */
function lookFruit(model: string) {
    return (item: DeepReadonly<CargoItem>) =>
        isGolden(item.data) ? `${model}-golden` : model;
}

/** The most goods a basket, a hopper and a spout crate hold. */
export const basketCapacity = 12;

/** The most fruit a player's own islander carries before the player
 *  walks it to the fruit stand or a press: about three trees' worth at
 *  the ripeness a tap meets, a full lime tree's 6, an orange's harvest of
 *  4 or a mango's 8. The carry stacks of Burger Please and Chainsaw Juice
 *  King fill over a few stations and then send the player to drop off, so
 *  the choice of when to go is the player's. It is what one basket draws
 *  and what a press's two hoppers take at once with room to spare. */
export const playerBasketCapacity = 18;

/** The basket every fruit rides in, a basket's worth to a layer.
 *  Torso-sized and open to the camera above, as Chainsaw Juice King's
 *  fruit basket rides; its fruit heaps over the rim, so that camera sees
 *  how full it is. It draws a trained carrier's whole trip, heaped a
 *  layer higher, since a second basket beside it stands past the reach
 *  of the workers on its handle. */
const fruitBasket = defineCargoContainer("fruit-basket", {
    model: "fruit-basket",
    goodsPerContainer: trainedCapacity,
    floor: 0.3,
    scale: 0.7,
    //  Its handle through the fists the islander's carry clip closes
    //  before the chest, down and toward the front of the engine's anchor
    //  in front of the waist.
    grip: { position: [0, -0.106, -0.12] },
});
/** The crate the bottles ride in, the dock hand's crate at the size the
 *  dock hand carries it, so a carrier's palms meet its sides. They stand
 *  high in it, their necks over its sides, as Kenney's crate of bottles
 *  holds them. It draws a trained carrier's whole trip in one layer, since
 *  a second crate beside it stands past the reach of the palms on its
 *  walls. */
export const bottleCrate = defineCargoContainer("bottle-crate", {
    model: "crate",
    goodsPerContainer: trainedCapacity,
    floor: 0.38,
    scale: 0.45,
    //  Its sides against the palms the islander's carry-crate clip holds
    //  level before the chest, and its middle at their height.
    grip: { position: [0, 0.256, -0.1] },
});

/** Where every carrier's goods ride: its first container in its hands,
 *  by the basket's handle or at the crate's sides, and the rest on its
 *  back, as a picker carries a harvest basket, since the arms reach no
 *  second container in front. A trail find rides on the back too, so the
 *  hands hold no good they have no grip for. On the back, 0.27 m down to
 *  the mid-back and a quarter turn that lays a container's narrow side on
 *  the back; the pivot stands each unit's side that faces the back, +x
 *  turned to -z, on the foot, so a crate, a basket and a cutting all rest
 *  against it. */
export const carryPlacements: readonly CarrierPlacement[] = [
    { grips: true, accepts: { containers: [fruitBasket, bottleCrate] } },
    {
        socket: HumanoidSocket.Back,
        position: [0, -0.27, -0.057],
        rotation: [0, Math.PI / 2, 0],
        pivot: [1, 0.5],
    },
];

export const lime = defineCargo("lime", {
    model: "lime",
    look: lookFruit("lime"),
    tags: ["fruit"],
    container: fruitBasket,
});
export const limeJuice = defineCargo("lime-juice", {
    model: "juice-bottle-lime",
    look: lookDressed("juice-bottle-lime"),
    tags: ["bottle"],
    container: bottleCrate,
});
export const orange = defineCargo("orange", {
    model: "orange",
    look: lookFruit("orange"),
    tags: ["fruit"],
    container: fruitBasket,
});
export const orangeJuice = defineCargo("orange-juice", {
    model: "juice-bottle-orange",
    look: lookDressed("juice-bottle-orange"),
    tags: ["bottle"],
    container: bottleCrate,
});
export const mango = defineCargo("mango", {
    model: "mango",
    look: lookFruit("mango"),
    tags: ["fruit"],
    container: fruitBasket,
});
export const mangoJuice = defineCargo("mango-juice", {
    model: "juice-bottle-mango",
    look: lookDressed("juice-bottle-mango"),
    tags: ["bottle"],
    container: bottleCrate,
});

/** A blend's bottle draws as `model`, its label always on, in the premium
 *  glass with `-premium`. */
export function lookBlend(model: string) {
    return (item: DeepReadonly<CargoItem>) => {
        if (isGolden(item.data)) return `${model}-golden`;
        const { premium, palette } = readBottleDress(item.data);
        return `${model}${premium ? "-premium" : ""}${namePalette(palette)}`;
    };
}

export const citrusTwist = defineCargo("citrus-twist", {
    model: "juice-bottle-citrus-twist",
    look: lookBlend("juice-bottle-citrus-twist"),
    tags: ["bottle"],
    container: bottleCrate,
});
export const sunrisePunch = defineCargo("sunrise-punch", {
    model: "juice-bottle-sunrise-punch",
    look: lookBlend("juice-bottle-sunrise-punch"),
    tags: ["bottle"],
    container: bottleCrate,
});
export const mangroveCooler = defineCargo("mangrove-cooler", {
    model: "juice-bottle-mangrove-cooler",
    look: lookBlend("juice-bottle-mangrove-cooler"),
    tags: ["bottle"],
    container: bottleCrate,
});
export const mangoTango = defineCargo("mango-tango", {
    model: "juice-bottle-mango-tango",
    look: lookBlend("juice-bottle-mango-tango"),
    tags: ["bottle"],
    container: bottleCrate,
});

/** What a bottle wears beyond its juice, stamped as it is pressed: its
 *  fruit's label and the premium glass. Its price reads it, and its look,
 *  save a golden bottle's, which is one model in any dress. */
export interface BottleDress {
    labelled?: boolean;
    premium?: boolean;
    /** The brand's label it was poured in, on a labelled bottle or a
     *  blend; Classic when the data names none. */
    palette?: Palette;
}

/** A bottle's dress, read from its good's data. */
export function readBottleDress(
    data: CargoData | undefined,
): Required<BottleDress> {
    return {
        labelled: data?.labelled === true,
        premium: data?.premium === true,
        palette: isPalette(data?.palette) ? data.palette : Palette.Classic,
    };
}
