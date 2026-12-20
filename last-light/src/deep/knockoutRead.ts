import { outsideRespawnSeconds } from "../night/table";
import type { AudioMixer, LiveGrading } from "@spawnite/engine";
import { Color } from "three";
import { formatClock } from "../hud/clock";
import { pineFallbackReach } from "./homeRing";
import { knockoutSeconds } from "./knockout";

//  The knockout and the homecoming as the player's own page reads them:
//  going down greys the frame and muffles the effects, and standing again
//  gives both back. The values are provisional, for the Deep's play check.

/** The saturation a knocked-out player's frame sinks to: grey with a
 *  trace of colour, as Arc Raiders' and Apex's downed screens drain it
 *  (from memory), so the lamp's amber still reads. */
export const knockoutSaturation = -0.85;

/** How fast the frame greys and muffles as the player goes down, and how
 *  fast it comes back as they stand. */
export const knockoutEase = { inSeconds: 0.8, outSeconds: 0.4 } as const;

/** The effects bus's low-pass cutoff at the knockout's depth: about a
 *  room's wall away, the blows and steps still heard but dulled. */
export const muffledHertz = 650;

/** The cutoff the muffle eases from, above what anyone hears. */
export const openHertz = 20_000;

/** How far `share` moves toward 1 while `isOn`, and toward 0 while not,
 *  over `deltaSeconds`: the whole way in `inSeconds` or `outSeconds`. */
export function easeShare(
    share: number,
    isOn: boolean,
    deltaSeconds: number,
    { inSeconds, outSeconds }: { inSeconds: number; outSeconds: number },
) {
    return isOn
        ? Math.min(share + deltaSeconds / inSeconds, 1)
        : Math.max(share - deltaSeconds / outSeconds, 0);
}

/** The live grade's fields the frame writes, as `useLookGrading` gives
 *  them. */
export type FrameGrading = Pick<
    LiveGrading,
    "saturation" | "nightSaturation" | "tint"
>;

/** The shares the frame lays this frame, each 0 to 1. */
export interface FrameShares {
    /** How far the knockout's grey is in. */
    down: number;
}

/** The look's own grade under what `createFrameGrade` lays, and what it
 *  wrote last, so a look that writes its grade again, as the hour's does,
 *  becomes the new base. */
type GradeBase = FrameGrading;

/** The knockout's grade, laid over the look's own each
 *  frame and lifted to give the look's back. The live grade holds one value
 *  a field, so a value that differs from the last one written is the
 *  look's, and becomes the base.
 *  ponytail: the engine's live grade has no weighted layer, as Unity's
 *  volume weights and Unreal's post-process blend weights give; a game
 *  that lays two grades keeps its own base until the engine supports
 *  weighted layers. */
export function createFrameGrade() {
    let base: GradeBase | null = null;
    const written: GradeBase = {
        saturation: Number.NaN,
        nightSaturation: undefined,
        tint: new Color(),
    };

    const takeBase = (grading: FrameGrading) => {
        if (!base) {
            base = {
                saturation: grading.saturation,
                nightSaturation: grading.nightSaturation,
                tint: grading.tint.clone(),
            };
            return base;
        }
        if (grading.saturation !== written.saturation)
            base.saturation = grading.saturation;
        if (grading.nightSaturation !== written.nightSaturation)
            base.nightSaturation = grading.nightSaturation;
        if (!grading.tint.equals(written.tint)) base.tint.copy(grading.tint);
        return base;
    };

    const lift = (grading: FrameGrading) => {
        if (!base) return;
        const look = takeBase(grading);
        grading.saturation = look.saturation;
        grading.nightSaturation = look.nightSaturation;
        grading.tint.copy(look.tint);
        base = null;
    };

    /** The saturation `from` greys toward. */
    const grey = (from: number, { down }: FrameShares) =>
        from + (knockoutSaturation - from) * down;

    return {
        /** Lays `shares` over the look's grade; at none, gives it back. */
        lay(grading: FrameGrading, shares: FrameShares) {
            if (shares.down <= 0) {
                lift(grading);
                return;
            }
            const look = takeBase(grading);
            grading.saturation = grey(look.saturation, shares);
            grading.nightSaturation =
                look.nightSaturation === undefined
                    ? undefined
                    : grey(look.nightSaturation, shares);
            grading.tint.copy(look.tint);
            written.saturation = grading.saturation;
            written.nightSaturation = grading.nightSaturation;
            written.tint.copy(grading.tint);
        },
        /** Gives the look's grade back, as on an unmount. */
        lift,
        /** Whether a grade is laid over the look's. */
        isLaid: () => base !== null,
    };
}

/** The effects bus's cutoff at a knockout's `share`: evenly in octaves
 *  from `openHertz` to `muffledHertz`, as the ear hears pitch. */
export function readMuffleHertz(share: number) {
    return openHertz * (muffledHertz / openHertz) ** share;
}

/** Seconds the cutoff glides to each frame's value over, so a frame's step
 *  never clicks. */
const cutoffGlideSeconds = 0.02;

/** A low-pass on the effects bus of `mixer`, put on while its share is
 *  above none and taken off at none and on `dispose`, so a standing
 *  player's sound passes no filter at all. Nothing on a page with no
 *  mixer. */
export function createMuffle(mixer: AudioMixer | null) {
    let filter: BiquadFilterNode | null = null;
    let takeOff: (() => void) | null = null;
    const dispose = () => {
        takeOff?.();
        takeOff = null;
        filter = null;
    };
    return {
        set(share: number) {
            if (!mixer) return;
            if (share <= 0) {
                dispose();
                return;
            }
            const hertz = readMuffleHertz(share);
            if (!filter) {
                filter = mixer.context.createBiquadFilter();
                filter.type = "lowpass";
                filter.frequency.value = hertz;
                takeOff = mixer.buses.effects.addEffect(filter);
                return;
            }
            filter.frequency.setTargetAtTime(
                hertz,
                mixer.context.currentTime,
                cutoffGlideSeconds,
            );
        },
        dispose,
    };
}

/** Where a knocked-out player stands again, as the downed panel names it. */
export enum ComeBackPlace {
    /** Their group's home lantern, burning. */
    Home = "home",
    /** The Pine, while their home burns no light or they keep none. */
    Pine = "pine",
    /** The valley's spawn, for a player in no group. */
    Spawn = "spawn",
}

/** Where the respawn the rules set, `point`, stands the player: the Pine's
 *  stand at `pine`, their home, or with none set, the spawn. */
export function readComeBackPlace(
    point: { position: { x: number; z: number } } | null,
    pine: { x: number; z: number },
): ComeBackPlace {
    if (!point) return ComeBackPlace.Spawn;
    const away = Math.hypot(
        point.position.x - pine.x,
        point.position.z - pine.z,
    );
    //  A blocked home's respawn searches round the Pine's stand too.
    return away <= pineFallbackReach ? ComeBackPlace.Pine : ComeBackPlace.Home;
}

/** Each place as the downed panel's line names it. */
const placeNames: Readonly<Record<ComeBackPlace, string>> = {
    [ComeBackPlace.Home]: "at your home lantern",
    [ComeBackPlace.Pine]: "at the Pine",
    [ComeBackPlace.Spawn]: "where newcomers start",
};

/** What the knocked-out screen shows: its title, who dealt the knockout,
 *  the clock to standing again and its share of the whole wait, where the
 *  player stands, the rescue and the cargo's bag while one lies where the
 *  player fell. */
export interface DownedScreen {
    title: string;
    /** "by" and the player who dealt the knockout, or null. */
    downer: string | null;
    clock: string;
    /** The wait left, from 1 as the knockout lands to 0 as it ends. */
    share: number;
    place: string;
    rescue: string;
    bag: string | null;
    /** That the knockout cancelled the craft queue, or null. */
    crafts: string | null;
    /** Whether the panel offers Give up: not to a defender dead outside
     *  on a ward night, whose stand at home is set, nor to one a home
     *  night holds in its arena. */
    canGiveUp: boolean;
}

/** How a home night holds a downed defender: alone, with the night's one
 *  get-up still to come, or in a group a teammate's touch gets up. */
export enum NightDown {
    SoloGetUp = "solo-get-up",
    Solo = "solo",
    Group = "group",
}

/** The downed screen's lines for a defender a home night holds. */
const nightDownLines: Readonly<
    Record<NightDown, { place: string; rescue: string }>
> = {
    [NightDown.SoloGetUp]: {
        place: "You get up in a moment, once a night",
        rescue: "Get back to the lantern",
    },
    [NightDown.Solo]: {
        place: "Your get-up is spent tonight",
        rescue: "The night is lost",
    },
    [NightDown.Group]: {
        place: "You get up when the wave ends",
        rescue: "A friend beside you can get you up",
    },
};

/** The screen's line for a knockout that cancelled the craft queue, on
 *  every screen and while its bag lies or after it goes. */
const readCraftsLine = (isQueueCancelled: boolean) =>
    isQueueCancelled ? "Your crafts were cancelled" : null;

/** The knocked-out screen's parts for a knockout with `seconds` left. */
export function readDownedScreen({
    downerName,
    seconds,
    place,
    bagMinutes,
    isFallen = false,
    night = null,
    isQueueCancelled = false,
}: {
    /** The player who dealt the knockout, or null. */
    downerName: string | null;
    /** Seconds left of the knockout. */
    seconds: number;
    place: ComeBackPlace;
    /** Whole minutes left of the player's cargo bag, or null for none. */
    bagMinutes: number | null;
    /** Dead outside on the player's own ward night, or in the Pine's
     *  fight: no touch, no give-up, the stand counting down. */
    isFallen?: boolean;
    /** How a home night holds the player, or null for none. */
    night?: NightDown | null;
    /** Whether the knockout cancelled the craft queue, whose cargo the
     *  bag holds. */
    isQueueCancelled?: boolean;
}): DownedScreen {
    if (night) {
        const lines = nightDownLines[night];
        return {
            title: "Down",
            downer: null,
            clock: "",
            share: 1,
            place: lines.place,
            rescue: lines.rescue,
            bag: null,
            crafts: readCraftsLine(isQueueCancelled),
            canGiveUp: false,
        };
    }
    //  A fall that stands at the Pine: one in its fight (M-8), or one
    //  outside whose home went dark during the wait, so the title names
    //  no cause and the rescue names the stand.
    const isAtPine = place === ComeBackPlace.Pine;
    return {
        title: isFallen
            ? isAtPine
                ? "Fallen"
                : "Fallen outside the light"
            : "Knocked out",
        downer: downerName ? `by ${downerName}` : null,
        clock: formatClock(seconds),
        //  A fall outside counts its own stand's seconds down.
        share: Math.min(
            Math.max(
                seconds / (isFallen ? outsideRespawnSeconds : knockoutSeconds),
                0,
            ),
            1,
        ),
        place: `Back ${placeNames[place]}`,
        //  No key: the revive's F is the rescuer's, and their screen shows
        //  it, as Apex's and Arc Raiders' downed screens leave it out (from
        //  memory).
        rescue: isFallen
            ? `You stand ${isAtPine ? "at the Pine" : "at home"} with half your health`
            : "A friend beside you can get you up",
        canGiveUp: !isFallen,
        bag:
            bagMinutes === null
                ? null
                : `Your cargo lies in a bag where you fell, for ${bagMinutes} more ${bagMinutes === 1 ? "minute" : "minutes"}`,
        crafts: readCraftsLine(isQueueCancelled),
    };
}

/** Whole minutes left of the cargo bag the knockout dropped, which goes
 *  at the Unix second `goesAt`, at the Unix second `now`, or null for no
 *  bag or one gone. */
export function readBagMinutesLeft(goesAt: number | null, now: number) {
    if (goesAt === null || goesAt <= now) return null;
    return Math.ceil((goesAt - now) / 60);
}
