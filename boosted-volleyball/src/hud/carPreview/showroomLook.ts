import { paintColors, type CarBodyKey, type PaintKey } from "../../car/carLook";
import {
    findCarSkin,
    readCarPlumeColor,
    readSkinPlumeCore,
    readSkinPlumeKind,
} from "../../views/carEffects/carSkins";
import { keyBodies, readKeyBody, CarBody } from "../../views/car/carBodies";
import {
    apexGtSetup,
    doorSetup,
    nightTideSetup,
    type ShowroomSetup,
    stockSetup,
} from "./showroomSetup";
import { courtColors } from "../../views/court/courtMaterials";
import { sidePaint, stripeColor } from "../../views/car/sidePaint";

//  The showroom car's look for a skin, a paint, a number and a side, as
//  the game draws the car: the side's color takes the body, the lobby's
//  being orange, and the paint takes the marks and the trim.

/** Which side's look the preview shows: orange, the lobby's side, first. */
export enum PreviewScheme {
    Orange = "orange",
    Blue = "blue",
}

/** Whether `key` names a body: the stock car or a car skin. */
export function isCarBodyKey(key: string): key is CarBodyKey {
    return Object.hasOwn(keyBodies, key);
}

/** What the showroom previews. */
export interface PreviewLook {
    bodyKey: CarBodyKey;
    paint: PaintKey;
    number: number;
    scheme: PreviewScheme;
}

/** The showroom car's model and colors. */
export interface ShowroomLook {
    body: CarBody;
    bodyColor: string;
    paintColor: string;
    markColor: string;
    number: number;
    decalColor: string;
    skin: ReturnType<typeof findCarSkin>;
    glowColor: ReturnType<typeof readCarPlumeColor>;
    plumeCore: ReturnType<typeof readSkinPlumeCore>;
    plumeKind: ReturnType<typeof readSkinPlumeKind>;
}

/** The showroom car for `look`: the body its key draws, as a match draws
 *  the car that wears it. */
export function readShowroomLook(look: PreviewLook): ShowroomLook {
    const paintColor = paintColors[look.paint];
    const isOrange = look.scheme === PreviewScheme.Orange;
    const body = readKeyBody(look.bodyKey);
    const skin = findCarSkin(body);
    return {
        body,
        skin,
        bodyColor: isOrange ? sidePaint.orange : sidePaint.blue,
        paintColor,
        markColor: paintColor,
        number: look.number,
        decalColor: stripeColor,
        glowColor: readCarPlumeColor(
            skin,
            isOrange ? courtColors.orange : courtColors.blue,
        ),
        plumeKind: readSkinPlumeKind(skin),
        plumeCore: readSkinPlumeCore(skin),
    };
}

/** Both pages use the body’s shot unless the item has one of its own. */
export function readBodySetup(key: CarBodyKey) {
    switch (readKeyBody(key)) {
        case CarBody.NightTide:
            return nightTideSetup;
        case CarBody.ApexGt:
            return apexGtSetup;
        default:
            return stockSetup;
    }
}

const { yawDegrees } = doorSetup;
const doorSetups: Record<CarBodyKey, ShowroomSetup> = {
    stock: doorSetup,
    nightTide: { ...nightTideSetup, yawDegrees },
    predator: { ...apexGtSetup, yawDegrees },
};

/** The shot that turns the door to the player, for its number and paint. */
export function readDoorSetup(key: CarBodyKey) {
    return doorSetups[key];
}
