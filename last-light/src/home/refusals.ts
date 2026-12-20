import { commandRefusalLines, Refusal } from "@spawnite/engine/core";
import {
    BuildRefusal,
    buildRefusalLines,
    type BuildRefusalResult,
} from "@spawnite/engine/building";
import { downedLine } from "../deep/downed";
import { materialNames, type ShortMaterialNeed } from "./materials";
import { Material, type Cost } from "./pieces";

//  Every short line a player reads when the room or preview refuses a
//  placement or a take-down, the bottom notice shown when refund materials
//  overflow to the ground, and the formatted refund label shown on an aimed
//  piece.

/** Fixed refusal lines for home take-downs. */
export enum TakeDownRefusalLine {
    HoldsPieces = "Take down what it holds first",
    NotEmpty = "Empty it first",
    DuringNight = "Wait for your home's night to end",
    Returning = "Wait for this piece to return",
    NotMember = "Only this home's members take it down",
    NoCharacter = "Wait until your character stands",
    NotAPiece = "Aim at a piece of your home",
}

/** The lines a turn of a placed piece is refused with, beside the home's
 *  access and night lines a take-down shares. */
export enum TurnRefusalLine {
    InPlace = "A piece turns only where it stands",
    Unturned = "It stands the same every way",
    NotMember = "Only this home's members turn it",
    HoldsPieces = "Turning it would drop what it holds",
    TurnOnly = "A turn changes only the way it faces",
}

/** The lines a door's fit or take-out is refused with, beside the home's
 *  night and return lines a take-down shares. */
export enum DoorRefusalLine {
    /** A door aimed anywhere but at a standing doorway. */
    Fits = "A door fits a doorway",
    HasDoor = "This doorway has its door",
    NotMember = "Only this home's members fit its doors",
    /** A plain take-down aimed at a door, which comes out of its doorway
     *  through the home's take-out instead. */
    TakeOut = "A door comes out of its doorway",
}

/** A player's door anywhere but a standing doorway's place. */
export const doorFitsRefusal: BuildRefusalResult = {
    refusal: BuildRefusal.Invalid,
    detail: DoorRefusalLine.Fits,
};

/** A plain take-down of a door, refused so the doorway stays standing
 *  and the refund stays the door's share. */
export const doorTakeOutRefusal: BuildRefusalResult = {
    refusal: BuildRefusal.Invalid,
    detail: DoorRefusalLine.TakeOut,
};

/** Notice shown when take-down refund materials could not fit in the bag. */
export const refundDroppedLine =
    "Bag full. Leftover materials dropped at your feet.";

/** One short line for every engine, building and home refusal code. */
export const homeCommandRefusalLines: Readonly<Record<string, string>> = {
    ...commandRefusalLines,
    ...buildRefusalLines,
    [Refusal.Downed]: downedLine,
    "not-a-piece": TakeDownRefusalLine.NotAPiece,
};

/** A refusal answer or judgement to turn into one short line for a player. */
export interface RefusalLineInput {
    refusal: string;
    detail?: string | null;
}

/** One short line for any placement or take-down refusal: the refusal's own
 *  detail first, then the home's, building kit's or engine's line for its
 *  code. */
export function readHomeRefusalLine(result: RefusalLineInput): string {
    return (
        (result.detail && result.detail.length > 0 ? result.detail : null) ??
        homeCommandRefusalLines[result.refusal] ??
        "Can't do that here"
    );
}

/** One short line naming a missing material and how many more are needed. */
export function formatMissingMaterialLine(short: ShortMaterialNeed): string {
    const name = materialNames[short.material];
    return short.have === 0
        ? `Need ${short.missing} ${name}`
        : `Need ${short.missing} more ${name}`;
}

/** One short line listing every material returned by a take-down, such as
 *  `"+3 Wood"` or `"+40 Wood, +10 Iron"`. */
export function formatRefundLine(cost: Cost): string {
    const parts: string[] = [];
    for (const material of Object.values(Material)) {
        const count = cost[material] ?? 0;
        if (count > 0) parts.push(`+${count} ${materialNames[material]}`);
    }
    return parts.join(", ");
}
