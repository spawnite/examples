import {
    mountHorse,
    mountHorseCaptain,
    mountHorseFarmer,
    mountHorseScarecrow,
    mountHorseScarecrowMillpond,
} from "@spawnite/assets/sprites";
import horseData from "@spawnite/assets/sprites/mounts/mount-horse.json";
import captainData from "@spawnite/assets/sprites/mounts/mount-horse-captain.json";
import farmerData from "@spawnite/assets/sprites/mounts/mount-horse-farmer.json";
import scarecrowData from "@spawnite/assets/sprites/mounts/mount-horse-scarecrow.json";
import scarecrowMillpondData from "@spawnite/assets/sprites/mounts/mount-horse-scarecrow-millpond.json";
import {
    ClipLoopMode,
    defineSpriteSheet,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import {
    CharacterPreset,
    readWalkClips,
    type RowWay,
} from "../kits/diorama-village/characters";
import type { ClothRamp } from "../kits/diorama-village/painters/characters";
import {
    readFigureClips,
    type FigureClip,
} from "../kits/diorama-village/painters/figure";

/** Metres one canter cycle covers, measured off the drawing, so the kit's
 *  reader plays it at the horse's own pace at any speed. */
export const horseStride = 3.5;

/** The mark a canter carries on each frame a hoof lands. */
export const hoofbeatMark = "hoofbeat";

//  Read off the drawn hooves and checked against the trunk's bob, since
//  each way was filmed on its own and starts at its own point of the
//  stride.
/** The canter's frame each way lands its first hoof on, a hind one. */
const firstHoofbeats = {
    down: 7,
    up: 1,
    left: 9,
    right: 9,
    "down-left": 5,
    "down-right": 5,
    "up-left": 13,
    "up-right": 13,
} as const satisfies Record<RowWay, number>;

/** The frames after the first hoof each of a canter's three beats lands
 *  on: a hind hoof, the other hind with a fore, and the leading fore,
 *  before all four leave the ground. */
const canterBeats = [0, 4, 8];

/** The horse sheets' texels a metre, the farmer's own. */
const horsePixelsPerMetre = 59;

/** An outfit's look, which dresses the farmer, each with a sheet of the
 *  horse that seats it. */
export type RiderPreset =
    | CharacterPreset.Farmer
    | CharacterPreset.Captain
    | CharacterPreset.Scarecrow;

/** A horse's drawn sheet: its image and its Aseprite frames. */
interface DrawnHorse {
    image: string;
    data: {
        readonly frames: Readonly<
            Record<string, { readonly duration?: number }>
        >;
    };
}

/** A rider the horse seats: a look and the colour its top is dressed
 *  in. */
export interface Rider {
    preset: RiderPreset;
    topColor: ClothRamp;
}

/** A drawn horse with one look in the saddle, and the top colour its
 *  rider is drawn in, or none where the sheet's recolour dresses the
 *  rider in each colour. */
interface RiddenHorse extends DrawnHorse {
    preset: RiderPreset;
    topColor?: ClothRamp;
}

//  The Scarecrow's colours are drawings of their own, as its character
//  sheets are, so each seats a rider of its own.
/** The horse with each look in the saddle. */
const riddenHorses: readonly RiddenHorse[] = [
    {
        preset: CharacterPreset.Farmer,
        image: mountHorseFarmer,
        data: farmerData,
    },
    {
        preset: CharacterPreset.Captain,
        image: mountHorseCaptain,
        data: captainData,
    },
    {
        preset: CharacterPreset.Scarecrow,
        topColor: "slate",
        image: mountHorseScarecrow,
        data: scarecrowData,
    },
    {
        preset: CharacterPreset.Scarecrow,
        topColor: "teal",
        image: mountHorseScarecrowMillpond,
        data: scarecrowMillpondData,
    },
];

/** The horse alone, as it canters up at a call and away at a dismount. */
const riderlessHorse: DrawnHorse = { image: mountHorse, data: horseData };

/** A horse's sheet, drawn from its image file. */
export type HorseSheet = SpriteSheet<FigureClip> & { readonly image: string };

/** The canter each way, as the walk and as the run that plays its frames,
 *  started on its first hoof with a mark on each beat, in place of the two
 *  feet the kit marks on a walk. Every way's beats then fall alike, which
 *  is what lets the engine carry the stride's phase through a turn. */
function readCanterClips(data: DrawnHorse["data"]) {
    const clips = readWalkClips(data, horseStride);
    const marks = { [hoofbeatMark]: canterBeats };
    //  Object.keys widens the table's own ways to strings.
    for (const way of Object.keys(firstHoofbeats) as RowWay[])
        for (const name of [`walk-${way}`, `run-${way}`] as const) {
            const clip = clips[name];
            const row = clip?.frames;
            if (!row) continue;
            const first = firstHoofbeats[way];
            const frames = [...row.slice(first), ...row.slice(0, first)];
            clips[name] = { ...clip, frames, marks };
        }
    return clips;
}

/** A ridden horse sheet's clips: the idle and its breath facing each
 *  way, and the canter of each of eight ways under the walk's names,
 *  which the run plays too, with its hoofbeats. The riderless horse's
 *  canter sounds nothing, so its rows take none. */
function defineRiddenSheet({ image, data }: DrawnHorse): HorseSheet {
    return {
        ...defineSpriteSheet<FigureClip>({
            image,
            data,
            pixelsPerMetre: horsePixelsPerMetre,
            clips: {
                ...readFigureClips({ walkFrames: 8 }),
                ...readCanterClips(data),
            },
        }),
        //  The drawn file, over the sheet type's image-or-texture, so a
        //  portrait can cut from it.
        image,
    };
}

const riddenSheets = new Map<RiddenHorse, HorseSheet>();

/** The sheet of the horse with `rider` in the saddle, made once a page.
 *  Throws for a colour no ridden sheet draws its look in. */
export function requireRiddenSheet({ preset, topColor }: Rider) {
    const drawn = riddenHorses.find(
        (horse) =>
            horse.preset === preset &&
            (horse.topColor === undefined || horse.topColor === topColor),
    );
    if (!drawn)
        throw new Error(
            `No ridden horse seats the ${preset} in ${topColor}: draw its sheet and add it to riddenHorses in horseSheets.ts.`,
        );
    let sheet = riddenSheets.get(drawn);
    if (!sheet) {
        sheet = defineRiddenSheet(drawn);
        riddenSheets.set(drawn, sheet);
    }
    return sheet;
}

/** The ways a coach's horse stands: side on, or facing the camera. */
export type CoachHorseWay = "left" | "down";

/** A riderless horse's clips: the idle, the walk and the run each way,
 *  the fidget each of the four ways, its head tossed once, and the toss
 *  alone each way a coach's horse stands, its start at its driver's
 *  jolt. */
export type RiderlessClip =
    FigureClip | `fidget-${FigureWay}` | `toss-${CoachHorseWay}`;

/** Each way's fidget's frames past its first, a still held 0.9 s, so the
 *  toss starts at once. */
export const coachTossFrames: Record<CoachHorseWay, string[]> = {
    left: ["fidget-left-1", "fidget-left-2", "fidget-left-3", "fidget-left-4"],
    down: ["fidget-down-1", "fidget-down-2", "fidget-down-3", "fidget-down-4"],
};

/** The four ways a figure's rows face. */
type FigureWay = "down" | "left" | "right" | "up";

/** The riderless horse's sheet: its idle, canter and fidget. */
export type RiderlessSheet = SpriteSheet<RiderlessClip> & {
    readonly image: string;
};

let riderlessSheet: RiderlessSheet | undefined;

/** The riderless horse's sheet, made once a page at its first ask, which
 *  starts its file. The owner's ride button, the called horse and a
 *  coach's horse ask as they mount, so a page that shows none never loads
 *  it. */
export function requireRiderlessSheet(): RiderlessSheet {
    if (riderlessSheet) return riderlessSheet;
    const fidgets = {} as Record<`fidget-${FigureWay}`, { loop: ClipLoopMode }>;
    for (const way of ["down", "left", "right", "up"] as const)
        //  The file's own tag of the name, played once.
        fidgets[`fidget-${way}`] = { loop: ClipLoopMode.Once };
    const { image, data } = riderlessHorse;
    riderlessSheet = {
        ...defineSpriteSheet<RiderlessClip>({
            image,
            data,
            pixelsPerMetre: horsePixelsPerMetre,
            clips: {
                ...readFigureClips({ walkFrames: 8 }),
                ...readWalkClips(data, horseStride),
                ...fidgets,
                "toss-left": {
                    frames: coachTossFrames.left,
                    loop: ClipLoopMode.Once,
                },
                "toss-down": {
                    frames: coachTossFrames.down,
                    loop: ClipLoopMode.Once,
                },
            },
        }),
        image,
    };
    return riderlessSheet;
}
