import {
    useCharacter,
    useEquippedProduct,
    type Entity,
} from "@spawnite/engine";
import type { ProductKeyInSlot } from "@spawnite/engine/core";
import { create } from "zustand";
import { gunFinishSlot } from "../products";
import { GunFamily } from "./gunFamily";
import { revolverModel, rifleModel, type GunModelPart } from "./gunModels";

//  A finish a keeper's guns wear, the one his player equipped: a look and
//  nothing else, drawn over the gun's own baked maps by
//  `weapons/gunFinishes.ts` on the revolver and the rifle at every
//  tier. No rule reads this file.

/** A finish on a keeper's guns. */
export enum GunFinish {
    /** The gun as its tier dresses it. */
    Plain = "plain",
    /** Blackened steel, charred oak and one copper inlay line along the
     *  gun's length. */
    EmberLine = "ember-line",
    /** Pale antler panels with a carved pine on charred oak and blue-grey
     *  steel, set with copper pins. */
    Bone = "bone",
}

/** A point on a gun's side, in its own axes as `gunModels.ts` writes
 *  them: z back from the grip and y up, in metres. */
export type SidePoint = readonly [z: number, y: number];

/** The Ember Line's copper line, inlaid down the middle of a gun's top
 *  and back, the faces the player's camera and a neighbour's see: the
 *  runs of the gun's top and back outline it follows, muzzle first, how
 *  far inside the outline a face still carries it, and half its width
 *  across the gun. */
export interface SpineLine {
    runs: readonly (readonly SidePoint[])[];
    reach: number;
    halfWidth: number;
}

/** The revolver's cylinder, which turns down with the break: its face,
 *  behind which, and its top, below which, the break carries no line, so
 *  the line runs along the barrel and the top strap over the cylinder,
 *  never on it. Read from the start and heartwood revolvers' files. */
export const revolverCylinder = { front: -0.077, top: 0.064 } as const;

/** Each gun's copper line: a band along the revolver's barrel and top
 *  strap to the frame's rear edge, wide enough to fill the top, since at
 *  15 to 40 pixels only whole parts carry, then down the frame's rear face
 *  beside the hammer, the face the owner's camera looks at, and the back
 *  strap over the butt's heel; along the rifle's barrel, pipe
 *  and receiver to the bolt's opening, then along the stock's comb and
 *  down its butt plate. Read from every tier's files, whose tops sit
 *  within the reach of these outlines. */
export const emberLines: Readonly<Record<GunFamily, SpineLine>> = {
    [GunFamily.Revolver]: {
        halfWidth: 0.011,
        reach: 0.005,
        runs: [
            [
                [-0.236, 0.069],
                [0.012, 0.069],
                [0.0157, 0.04],
                [0.0204, 0.032],
                [0.0246, 0.018],
                [0.0264, 0.0],
                [0.0304, -0.02],
                [0.0363, -0.04],
                [0.0437, -0.055],
                [0.0595, -0.063],
                [0.06, -0.07],
                [0.0516, -0.08],
                [0.035, -0.09],
            ],
        ],
    },
    [GunFamily.Rifle]: {
        halfWidth: 0.0055,
        reach: 0.0065,
        runs: [
            [
                [-0.7, 0.0505],
                [-0.41, 0.0505],
                [-0.395, 0.0565],
                [-0.068, 0.0565],
            ],
            [
                [0.05, 0.0245],
                [0.1, 0.0178],
                [0.16, 0.0128],
                [0.22, 0.0115],
                [0.26, 0.0088],
                [0.3, 0.0058],
                [0.34, -0.0006],
                [0.37, -0.0065],
                [0.398, -0.0075],
                [0.4035, -0.02],
                [0.4035, -0.14],
            ],
        ],
    },
};

/** A straight copper line on both sides of a gun, from one point to
 *  another, `halfWidth` either side of it. */
export interface SideLine {
    from: SidePoint;
    to: SidePoint;
    halfWidth: number;
}

/** The Ember Line's line along the revolver barrel's sides, as the
 *  concept draws it, so the close view and the shop's picture show the
 *  finish the owner sees: through the middle of the side flats, from the
 *  muzzle to just ahead of the cylinder. */
export const emberSideLines: Readonly<Partial<Record<GunFamily, SideLine>>> = {
    [GunFamily.Revolver]: {
        from: [-0.232, 0.042],
        to: [-0.084, 0.042],
        halfWidth: 0.0016,
    },
};

/** Where a gun part carries the Ember Line's line: whether it carries it
 *  at all, the cylinder it keeps off where it carries one, and whether it
 *  wears its copper whole on every face that faces up or back, as a part
 *  the owner's camera sees that moves alone. */
export interface PartLining {
    isLined: boolean;
    keepsOff?: typeof revolverCylinder;
    isCapped?: boolean;
}

/** The rifle's parts that carry the line: the body, and the heavy barrel
 *  a refit adds along it. Every other rifle part carries
 *  none, so no animation breaks it and a fitting a tier adds later stays
 *  unlined: the bolt, which moves alone, and each fitting over the body. */
const linedRifleModels: ReadonlySet<string> = new Set([
    rifleModel.body.model,
    rifleModel.heavyBarrel.model,
]);

/** Where `part` of a gun of `family` carries the line. The revolver's
 *  break swings down with the cylinder on it, so a part on the break
 *  carries the line only ahead of the cylinder's face or above its top. */
export function readPartLining(
    family: GunFamily,
    part: GunModelPart,
): PartLining {
    if (family === GunFamily.Rifle)
        return { isLined: linedRifleModels.has(part.model) };
    //  The hammer moves alone, so it wears its copper whole instead.
    if (part.model === revolverModel.hammer.model)
        return { isLined: false, isCapped: true };
    return part.at === revolverModel.barrelAssembly.at
        ? { isLined: true, keepsOff: revolverCylinder }
        : { isLined: true };
}

/** An antler inlay on a gun: a rounded box on its side, carried through
 *  the gun across, so it dresses every face of the wood within it, on
 *  both sides, the back and the top, with a carved pine and copper pins
 *  on its sides. */
export interface BonePanel {
    /** The box's middle on the side. */
    middle: SidePoint;
    /** The box's long axis, a unit direction in z and y. */
    along: SidePoint;
    /** Half its length along the axis and half its width across it. */
    half: SidePoint;
    /** Its corners' radius. */
    corner: number;
    /** The carved pine, where the panel carries one: its middle, the unit
     *  direction its tip points, and its height. */
    pine?: { at: SidePoint; up: SidePoint; height: number };
    /** The copper pins' middles and their radius. */
    pins: { at: readonly SidePoint[]; radius: number };
    /** The gun's y below which the antler covers steel too, so it shows
     *  outside the hand. */
    overSteelBelow?: number;
    /** Whether the antler lies only on faces that face up or back, so it
     *  dresses what the owner's camera sees and leaves the sides dark. */
    upOrBackOnly?: boolean;
}

/** The Bone's antler panels on each gun. The revolver's whole grip, with
 *  its back strap and butt cap below the frame, the pine on its sides
 *  ahead of the grip's lit seam and upright on the grip's axis; a plate
 *  over each side of the barrel and its under-lug, ahead of the cylinder,
 *  the part of the revolver the hand leaves bare and the one large enough
 *  to carry at 15 to 40 pixels; and the faces of its rear that the owner's
 *  camera sees, the back strap above the hand, the frame's rear face and
 *  the hammer's spur, from revolver.glb's and revolver-hammer.glb's
 *  outlines. The rifle's comb: its top
 *  and the upper sides of the stock from the wrist to the butt, its pine
 *  upright ahead of the braced stock's cheek rest. */
export const bonePanels: Readonly<Record<GunFamily, readonly BonePanel[]>> = {
    [GunFamily.Revolver]: [
        {
            middle: [0.03, -0.05],
            along: [0.305, -0.952],
            half: [0.065, 0.04],
            corner: 0.008,
            overSteelBelow: 0,
            pine: {
                at: [0.0082, -0.0369],
                up: [-0.305, 0.952],
                height: 0.026,
            },
            pins: {
                at: [
                    [0.0245, -0.0632],
                    [0.0061, -0.006],
                ],
                radius: 0.0014,
            },
        },
        {
            middle: [-0.1565, 0.042],
            along: [1, 0],
            half: [0.0615, 0.019],
            corner: 0.006,
            overSteelBelow: 1,
            pins: {
                at: [
                    [-0.208, 0.042],
                    [-0.105, 0.042],
                ],
                radius: 0.0016,
            },
        },
        {
            middle: [0.02, 0.035],
            along: [0, 1],
            half: [0.04, 0.018],
            corner: 0.004,
            overSteelBelow: 1,
            upOrBackOnly: true,
            pins: { at: [], radius: 0 },
        },
    ],
    [GunFamily.Rifle]: [
        {
            middle: [0.205, 0.0025],
            along: [0.9958, -0.0915],
            half: [0.15, 0.02],
            corner: 0.01,
            pine: { at: [0.125, 0.0072], up: [0.0915, 0.9958], height: 0.015 },
            pins: {
                at: [
                    [0.07, 0.0118],
                    [0.33, -0.0085],
                ],
                radius: 0.0016,
            },
        },
    ],
};

/** A finish the store sells, by its product. */
export type SoldGunFinish = ProductKeyInSlot<typeof gunFinishSlot>;

/** The finish each product puts on the guns. */
const soldFinishes: Record<SoldGunFinish, GunFinish> = {
    emberLine: GunFinish.EmberLine,
    bone: GunFinish.Bone,
};

/** The finish an address's `?gunFinish=` names, where `isOpen` lets the
 *  page read it, and none otherwise, so the guns wear their player's. A
 *  value no finish has is refused with the ones there are, so a mistyped
 *  profile never prices plain. */
export function readGunFinishQuery(
    search: string,
    isOpen: boolean,
): GunFinish | null {
    const value = new URLSearchParams(search).get("gunFinish");
    if (!isOpen || value === null) return null;
    const finishes: readonly string[] = Object.values(GunFinish);
    if (!finishes.includes(value))
        throw new Error(
            `?gunFinish=${value} is no finish; give one of ${finishes.join(", ")}.`,
        );
    return value as GunFinish;
}

/** The finish every keeper's guns open in: the address's `?gunFinish=` on
 *  a development page and one opened with `?profile`, so a profile prices
 *  a finish with no play tool, and the one each player wears otherwise. */
function readPageFinish() {
    if (typeof window === "undefined") return null;
    const { search } = window.location;
    return readGunFinishQuery(
        search,
        import.meta.env.DEV || new URLSearchParams(search).has("profile"),
    );
}

/** The finishes this page shows over the ones the players wear: the local
 *  player's own guns', and every other keeper's, which the play tools set
 *  so a frame or a draw count needs no purchase. None for the worn one. */
export const usePageGunFinishes = create<{
    local: GunFinish | null;
    others: GunFinish | null;
}>()(() => {
    const finish = readPageFinish();
    return { local: finish, others: finish };
});

/** Dresses the local player's guns in `finish` on this page alone, or in
 *  the one the player wears for null. */
export function setLocalGunFinish(finish: GunFinish | null) {
    usePageGunFinishes.setState({ local: finish });
}

/** Dresses every other keeper's guns in `finish` on this page alone, or
 *  in the ones their players wear for null. */
export function setOthersGunFinish(finish: GunFinish | null) {
    usePageGunFinishes.setState({ others: finish });
}

/** The finish `character`'s guns wear on this page: a play tool's pick,
 *  else the one its player wears, else plain. */
export function useGunFinish(character: Entity): GunFinish {
    const isLocal = useCharacter() === character;
    const picked = usePageGunFinishes((state) =>
        isLocal ? state.local : state.others,
    );
    const worn = useEquippedProduct(character, gunFinishSlot);
    return picked ?? (worn ? soldFinishes[worn] : GunFinish.Plain);
}
