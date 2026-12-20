import type models from "../models.json";
import type { Triple } from "./gunKeys";

//  Each gun's parts as model files, built by `models/guns_kit.py` in the
//  gun's own axes: x to its right, y up and z back from the grip, which
//  stands at the origin, as `gunHolds.json` writes them. A moving part is a file of its own whose
//  origin is its pivot, so the view stands each part's origin on its pivot
//  and turns the part there.

/** A part of a gun drawn from its own model file: the model, and where
 *  its origin, the part's pivot, stands in the gun's axes. */
export interface GunModelPart {
    model: keyof typeof models;
    at: Triple;
}

/** The first revolver, a top-break: its frame and grip, which stay in the
 *  hand, the barrel with the cylinder, which turn down about the hinge's
 *  pin under the frame's front to break it open, and the hammer on its
 *  pin behind the breech. Its shot leaves from `muzzle` with the hinge
 *  shut. */
export const revolverModel = {
    frame: { model: "revolver", at: [0, 0, 0] },
    barrelAssembly: { model: "revolver-break", at: [0, 0.0071, -0.0758] },
    /** The hammer, drawn down as it falls on a shot. */
    hammer: { model: "revolver-hammer", at: [0, 0.0325, 0.0094] },
    /** Radians the barrel turns about the hinge through a reload: down,
     *  so the cylinder's back rises to the eye. */
    openRadians: -1.1,
    /** Radians the hammer turns back about its pin to full cock, its spur
     *  toward the shooter's thumb: about 40 degrees, as a single action's
     *  travels. An estimate the shots read. */
    cockRadians: 0.7,
    muzzle: [0, 0.048, -0.2354],
    cylinderBack: [0, 0.0347, -0.0242],
} as const satisfies {
    frame: GunModelPart;
    barrelAssembly: GunModelPart;
    hammer: GunModelPart;
    openRadians: number;
    cockRadians: number;
    muzzle: Triple;
    cylinderBack: Triple;
};

/** The long gun, one rifle refitted up the bench's path: the bare single
 *  shot's body, its bolt, which runs back and turns about the bore from
 *  its pivot at `bolt.at` in `gunParts.ts`, and the parts each refit adds,
 *  each standing on the gun's origin, as `rifleFits` shows them. Its shot
 *  leaves from `muzzle` at every tier. */
export const rifleModel = {
    body: { model: "blackwood-rifle", at: [0, 0, 0] },
    bolt: { model: "blackwood-rifle-bolt", at: [0, 0.034, 0] },
    /** The loading kit's cartridge cuff on the stock's right side. */
    loadingKit: { model: "rifle-loading-kit", at: [0, 0, 0] },
    /** The rifled barrel's second brass band on the pipe. */
    secondBand: { model: "rifle-band", at: [0, 0, 0] },
    /** The charger bridge over the action, which every tier's stripper
     *  clip stands in. */
    chargerBridge: { model: "rifle-charger-bridge", at: [0, 0, 0] },
    /** The magazine refit's box and floor plate under the action. */
    magazine: { model: "rifle-magazine", at: [0, 0, 0] },
    /** The scope: a short brass tube and its resin lens on the rail. */
    scope: { model: "rifle-resin-sight", at: [0, 0, 0] },
    /** The braced stock's steel brace and cheek rest. */
    brace: { model: "rifle-brace", at: [0, 0, 0] },
    /** The heavy shroud round the pipe and the barrel, to its own brake. */
    heavyBarrel: { model: "rifle-heavy-barrel", at: [0, 0, 0] },
    muzzle: [0, 0.034, -0.72],
    /** Where the spent case leaves the open action, and the way it flies:
     *  out to the right, up and a little back. */
    ejection: { at: [0.012, 0.052, -0.025], way: [1, 0.9, 0.25] },
    /** The rounds the right hand carries through a reload, stacked down
     *  the gun's y from the top round, whose middle stands `fromHand` off
     *  the hand's point, under its thumb: their step in a stripper clip
     *  and a case's length. */
    rounds: {
        fromHand: [-0.04, 0.03, -0.03],
        step: 0.014,
        caseLength: 0.05,
    },
} as const satisfies {
    body: GunModelPart;
    bolt: GunModelPart;
    loadingKit: GunModelPart;
    secondBand: GunModelPart;
    chargerBridge: GunModelPart;
    magazine: GunModelPart;
    scope: GunModelPart;
    brace: GunModelPart;
    heavyBarrel: GunModelPart;
    muzzle: Triple;
    ejection: { at: Triple; way: Triple };
    rounds: { fromHand: Triple; step: number; caseLength: number };
};
