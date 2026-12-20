import { useEffect, useRef } from "react";
import { deepEntry } from "@spawnite/assets/sounds";
import {
    AudioBusName,
    playSound,
    preloadSound,
    readRespawnCount,
    readGameSeconds,
    TransformTrait,
    useCharacter,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    readLocalPlayer,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Band, bandNames, readBand, type DeepBand } from "../gathering/bands";
import { Lesson, readLessonsSeen } from "../hud/lessons";
import {
    dropPlaceTitles,
    isLessonTaught,
    postPlaceTitle,
    readTitleSeconds,
    TitleSource,
    TitleTone,
    type PlaceTitle,
} from "../hud/placeTitle";
import { PlaceTitleView, useTaughtLessonMarks } from "../hud/PlaceTitleView";

//  The place's title on crossing the line: the Deep's name and its line on
//  each crossing in, the bowl's on each crossing out, so a player knows
//  the side they stand on in the first second. The first crossing in a
//  player makes adds what the Deep is and how a camp is cleared, once for
//  the player's record. Past the line each depth's edge names the depth
//  reached, its name alone; the day row's `DepthTag` keeps it after. The
//  PvP zone's own title, `PvpZoneLine`, shows after the Deep's where both
//  cross at once. `PlaceTitleView` draws them.

preloadSound(deepEntry);

/** Which side of the line a crossing reached. */
export enum DeepSide {
    Deep = "deep",
    Bowl = "bowl",
}

/** Each side's name, and the line under it where one shows. */
export const deepLines: {
    readonly [DeepSide.Deep]: { readonly title: string; readonly line: string };
    readonly [DeepSide.Bowl]: {
        readonly title: string;
        readonly line?: string;
    };
} = {
    [DeepSide.Deep]: {
        title: "The Deep",
        line: "Its creatures spot you up close, and hear gunshots from farther off",
    },
    [DeepSide.Bowl]: {
        title: "The valley",
    },
};

/** What a player's first crossing into the Deep adds: what it is, and how
 *  a burnt camp is cleared. */
export const firstDeepLines: readonly string[] = [
    "The burnt forest past the line. Each depth is darker, and richer.",
    "Clear a burnt camp: beat its guards, then open its chest.",
];

/** Each depth's name, alone, on crossing its edge from either side. */
export const depthLines: Readonly<Record<DeepBand, { title: string }>> = {
    [Band.First]: { title: bandNames[Band.First] },
    [Band.Second]: { title: bandNames[Band.Second] },
    [Band.Third]: { title: bandNames[Band.Third] },
    [Band.Fourth]: { title: bandNames[Band.Fourth] },
};

/** What a crossing names: the side of the line it reached, or the depth
 *  past an edge inside the Deep. */
type CrossingCue = DeepSide | DeepBand;

/** Seconds a repeat Deep entry title stays, long enough to read at a walk
 *  without extending unrelated place titles such as the PvP zone's 6 s. */
const deepEntryHoldSeconds = 8;

/** The title a crossing that names `named` posts, with the first
 *  crossing in's lines where `isFirst`. */
export function readCrossingTitle(
    named: CrossingCue,
    isFirst: boolean,
): PlaceTitle {
    const base = { source: TitleSource.Deep, tone: TitleTone.Deep };
    if (named === DeepSide.Deep)
        return isFirst
            ? {
                  ...base,
                  ...deepLines[named],
                  more: firstDeepLines,
                  lesson: Lesson.Deep,
              }
            : { ...base, ...deepLines[named], seconds: deepEntryHoldSeconds };
    if (named === DeepSide.Bowl)
        return {
            ...base,
            ...deepLines[named],
            tone: TitleTone.Plain,
        };
    return { ...base, ...depthLines[named] };
}

/** Seconds each side's title stays after a crossing, the first crossing
 *  in's, and a depth's name, by `readTitleSeconds`: the Deep carries a
 *  sentence with its own 8 s hold, and the valley and each depth are names
 *  alone. */
export const deepLineSeconds = readTitleSeconds(
    readCrossingTitle(DeepSide.Deep, false),
);
export const firstDeepSeconds = readTitleSeconds(
    readCrossingTitle(DeepSide.Deep, true),
);
export const bowlLineSeconds = readTitleSeconds(
    readCrossingTitle(DeepSide.Bowl, false),
);
export const depthLineSeconds = readTitleSeconds(
    readCrossingTitle(Band.First, false),
);

/** Seconds after a depth's name before the same edge names a depth again,
 *  either way, so a walk along an edge names it once. An estimate the play
 *  check tunes. */
export const depthRestSeconds = 20;

/** Whether the local player on `world` has yet to be shown the Deep's
 *  first lines. */
function isFirstDeep(world: World) {
    return (
        !readLessonsSeen(readLocalPlayer(world) ?? null).includes(
            Lesson.Deep,
        ) && !isLessonTaught(world, Lesson.Deep)
    );
}

/** Seconds after a swell before a crossing in plays the next, so a
 *  player stepping back and forth on the line hears it once. An
 *  estimate to tune by ear. */
export const swellRestSeconds = 20;

/** The swell's level on the effects bus: its body at about -32 dBFS RMS
 *  from the file's -22.7, under a walk's steps. An estimate to tune by
 *  ear. */
const swellVolume = 0.32;

/** What the line last read: the character it read and the respawn count
 *  it read on it, the band that life stood in, null before its first
 *  read, what its last crossing named and its game seconds, and the game
 *  seconds each depth's edge last named a depth at, by the band it
 *  starts. */
interface Crossing {
    character: Entity | null;
    respawns: number;
    band: Band | null;
    crossed: CrossingCue | null;
    atSeconds: number;
    edgeNamedAt: Partial<Record<DeepBand, number>>;
}

/** Forgets what `seen` read, so the next read is a spawn's. */
function forgetCrossing(
    seen: Crossing,
    character: Entity | null,
    respawns: number,
) {
    seen.character = character;
    seen.respawns = respawns;
    seen.band = null;
    seen.crossed = null;
}

/** What a step from `from` to `to` names: the side on crossing the line,
 *  the depth reached on crossing an edge past it, or null for no
 *  crossing. */
function readCrossed(from: Band, to: Band): CrossingCue | null {
    if (from === to) return null;
    if (to === Band.Woods) return DeepSide.Bowl;
    if (from === Band.Woods) return DeepSide.Deep;
    return to;
}

/** The last crossing as one key, which changes only as one happens. */
function readCrossingKey({ crossed, atSeconds }: Crossing) {
    return crossed === null ? null : `${crossed} ${atSeconds}`;
}

/** The side's name over the local player's view for a few seconds after
 *  each crossing of the line, the depth's after each crossing of a depth's
 *  edge, and the Deep's swell on a crossing in. A spawn crosses nothing,
 *  and neither does a respawn: what the line read is forgotten while no
 *  character stands, once another takes its place, and as its respawn
 *  count changes. */
export function DeepLine() {
    const character = useCharacter();
    const crossingRef = useRef<Crossing>({
        character: null,
        respawns: 0,
        band: null,
        crossed: null,
        atSeconds: 0,
        edgeNamedAt: {},
    });
    const world = useWorld();
    useTaughtLessonMarks();
    //  The world's game seconds at the last swell, or null before one.
    const swellRef = useRef<number | null>(null);
    //  The last crossing as one key, which changes only as one happens.
    const crossing = useWorldRead((read) => {
        const seen = crossingRef.current;
        const at = character?.get(TransformTrait)?.position;
        if (!character || !at) {
            forgetCrossing(seen, null, 0);
            //  A knocked-out or unspawned character stands nowhere.
            dropPlaceTitles(read, TitleSource.Deep);
            return null;
        }
        const respawns = readRespawnCount(character);
        if (character !== seen.character || respawns !== seen.respawns) {
            //  A respawn or another character stands somewhere new: the
            //  place a title named is behind it.
            if (seen.character !== null)
                dropPlaceTitles(read, TitleSource.Deep);
            forgetCrossing(seen, character, respawns);
        }
        const band = readBand(at.x, at.z);
        const from = seen.band;
        const crossed = from === null ? null : readCrossed(from, band);
        seen.band = band;
        if (crossed === null) return readCrossingKey(seen);
        const now = readGameSeconds(read);
        if (typeof crossed === "number") {
            //  A jump past a depth, as a teleport makes, walked no edge:
            //  a shown depth's name goes, and no edge's rest starts.
            if (from !== null && Math.abs(crossed - from) > 1) {
                if (typeof seen.crossed === "number") {
                    seen.crossed = null;
                    dropPlaceTitles(read, TitleSource.Deep);
                }
                return readCrossingKey(seen);
            }
            //  The edge crossed, by the deeper band it starts.
            const edge = Math.max(crossed, from ?? crossed) as DeepBand;
            const namedAt = seen.edgeNamedAt[edge];
            if (namedAt !== undefined && now - namedAt < depthRestSeconds) {
                //  A depth's name the player has stepped back out of goes.
                if (typeof seen.crossed === "number") {
                    seen.crossed = null;
                    dropPlaceTitles(read, TitleSource.Deep);
                }
                return readCrossingKey(seen);
            }
            seen.edgeNamedAt[edge] = now;
        }
        seen.crossed = crossed;
        seen.atSeconds = now;
        postPlaceTitle(
            read,
            readCrossingTitle(
                crossed,
                crossed === DeepSide.Deep && isFirstDeep(read),
            ),
            now,
        );
        return readCrossingKey(seen);
    });
    useEffect(() => {
        const { crossed, atSeconds } = crossingRef.current;
        if (crossing === null || crossed !== DeepSide.Deep) return;
        const last = swellRef.current;
        if (last !== null && atSeconds - last < swellRestSeconds) return;
        swellRef.current = atSeconds;
        playSound(deepEntry, {
            volume: swellVolume,
            bus: AudioBusName.Effects,
        });
    }, [crossing, world]);
    return <PlaceTitleView source={TitleSource.Deep} />;
}
