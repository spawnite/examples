import { useFrame } from "@react-three/fiber";
import { characterCoachDriver } from "@spawnite/assets/sprites";
import driverData from "@spawnite/assets/sprites/characters/character-coach-driver.json";
import {
    box,
    CharacterTrait,
    CoverClearing,
    defaultCharacterCapsule,
    Entity,
    readGameSeconds,
    TransformTrait,
    useCharacter,
    useWorld,
    useWorldRead,
    Views,
    type ColliderOptions,
    type Position,
} from "@spawnite/engine";
import {
    ClipLoopMode,
    defineSpriteSheet,
    Sprite,
    SpriteShadowCasting,
} from "@spawnite/engine/2d";
import { Fragment, useMemo, useRef, useState, use } from "react";
import type { Mesh } from "three";
import {
    Coach,
    coachHorse,
    CoachPaint,
    coachProportions,
    coachSeat,
    measureCoachFootprint,
    type CoachLook,
} from "../kits/diorama-village";
import { requireRiderlessSheet, type CoachHorseWay } from "./horseSheets";
import {
    FarmMap,
    FarmMapTrait,
    isRoadOpen,
    readRoadInward,
    requireRoad,
    type Road,
} from "./maps";
import { roadRadius } from "./Road";
import { CharacterLightContext } from "../views/characterLight";

//  Stardew Valley's bus driver Pam waits at the bus stop and Animal
//  Crossing's Kapp'n at his seaplane: a ride at the way out says the road
//  leads somewhere. Ours is a coach that waits beside the road, its driver
//  asleep until a player walks up. Nothing is pressed: the player walks on
//  and the road's trigger takes them, as every road does.

/** How awake the driver is. */
export enum DriverMood {
    Asleep = "asleep",
    /** The jolt: up off the seat, the hat in the air, and down again. */
    Waking = "waking",
    Awake = "awake",
}

/** The driver's mood and the game seconds it began at, or, awake, the
 *  last seconds a player stood near. */
export interface DriverState {
    mood: DriverMood;
    sinceSeconds: number;
}

/** What the driver sees at a frame: the player's distance from the
 *  road's end or the bench, the nearer, whether the road stands open, and
 *  the game's seconds. */
export interface DriverSight {
    distance: number;
    isRoadOpen: boolean;
    seconds: number;
}

//  A rider at the horse's 7 m/s reaches the road's trigger a second after
//  the driver wakes, so the hat lands and the horse's toss peaks before
//  the map changes.
/** When the driver wakes and nods off. */
export const driverTiming = {
    /** The distance from the road's end or the bench a player wakes the
     *  driver at. */
    wakeDistance: roadRadius + 7,
    /** The distance within which a player keeps him awake. */
    stayAwakeDistance: roadRadius + 10,
    /** Seconds the jolt plays before he settles awake: the horse's toss
     *  whole, the longer of the two. */
    joltSeconds: 1.6,
    /** Seconds after the player leaves before he nods off. */
    dozeSeconds: 6,
};

/** The driver as a map's scene mounts: awake for a player who arrived by
 *  his road, so nobody is startled at every arrival, and asleep
 *  otherwise. */
export const startDriver = ({
    isArrivedByRoad,
    seconds,
}: {
    isArrivedByRoad: boolean;
    seconds: number;
}): DriverState => ({
    mood: isArrivedByRoad ? DriverMood.Awake : DriverMood.Asleep,
    sinceSeconds: seconds,
});

/** The driver after a frame that sees `sight`: asleep he wakes for a
 *  player near an open road, the jolt ends awake, and awake he nods off a
 *  while after the player leaves. */
export function stepDriver(
    state: DriverState,
    { distance, isRoadOpen, seconds }: DriverSight,
): DriverState {
    const { wakeDistance, stayAwakeDistance, joltSeconds, dozeSeconds } =
        driverTiming;
    if (state.mood === DriverMood.Asleep)
        return isRoadOpen && distance <= wakeDistance
            ? { mood: DriverMood.Waking, sinceSeconds: seconds }
            : state;
    if (state.mood === DriverMood.Waking)
        return seconds - state.sinceSeconds >= joltSeconds
            ? { mood: DriverMood.Awake, sinceSeconds: seconds }
            : state;
    if (distance <= stayAwakeDistance)
        return { mood: DriverMood.Awake, sinceSeconds: seconds };
    return seconds - state.sinceSeconds >= dozeSeconds
        ? { mood: DriverMood.Asleep, sinceSeconds: seconds }
        : state;
}

/** How a coach stands to the camera. */
export enum CoachStance {
    /** Side on, its horse to the west and its door to the camera, as the
     *  picked concept stands it. */
    SideOn = "side-on",
    /** Nose down, its horse facing the camera and its door to the east,
     *  which the camera sees on a coach west of the player. */
    NoseDownDoorEast = "nose-down-door-east",
    /** Nose down with its door to the west, the east one mirrored, for a
     *  coach east of the player. */
    NoseDownDoorWest = "nose-down-door-west",
}

//  ponytail: the kit's coach stands side on only, so the game turns its
//  model, its collider and its crew's places here. A stance option on
//  the kit's Coach, buildCoach and measureCoachFootprint would carry the
//  turn for every game.
/** Where a point of the side-on coach stands, x and z about its origin,
 *  once it stands as `stance`. */
function turnGround(stance: CoachStance, [x, z]: readonly [number, number]) {
    if (stance === CoachStance.NoseDownDoorEast) return [z, -x] as const;
    if (stance === CoachStance.NoseDownDoorWest) return [-z, -x] as const;
    return [x, z] as const;
}

/** `point` of the side-on coach, once it stands as `stance`. */
function turnPoint(
    stance: CoachStance,
    [x, y, z]: Readonly<Position>,
): Position {
    const [turnedX, turnedZ] = turnGround(stance, [x, z]);
    return [turnedX, y, turnedZ];
}

/** The quarter turn and the mirror that stand the side-on model as each
 *  stance: three.js scales before it turns, so the mirror's z is the
 *  model's own, its door's side. */
export const coachStanceTurns: Record<
    CoachStance,
    { rotation: [number, number, number]; scale: [number, number, number] }
> = {
    [CoachStance.SideOn]: { rotation: [0, 0, 0], scale: [1, 1, 1] },
    [CoachStance.NoseDownDoorEast]: {
        rotation: [0, Math.PI / 2, 0],
        scale: [1, 1, 1],
    },
    [CoachStance.NoseDownDoorWest]: {
        rotation: [0, Math.PI / 2, 0],
        scale: [1, 1, -1],
    },
};

//  The grass parted under the rig to short grass, as the concept stands
//  it, so its wheels and the horse's hooves show.
const coachFootprint = measureCoachFootprint();

/** Where a coach waits on its road: `along` metres in from the road's
 *  end toward its arrival, `across` metres to the right of that way in,
 *  how it stands and its paint. */
interface CoachPlace {
    from: FarmMap;
    to: FarmMap;
    along: number;
    across: number;
    stance: CoachStance;
    look: CoachLook;
}

//  The farm's road south, the glade's road north and the harbour's road
//  west stand the rig side on, each with about 6 m of open ground beside
//  its path's end. The village's and the mine's roads south run between
//  pines or a cliff and the river, with 2 m beside the path for the rig
//  nose down, its door to the path. Each coach stands beside its road's
//  arch but the harbour's, which stands in place of one. A new road's
//  coach takes a line here. The farm's waits past its south fence and the
//  glade's past the north edge of its walked ground, east of the road
//  with the horse's nose at it, each on ground no player walks, as
//  scenery.
const coachPlaces: readonly CoachPlace[] = [
    {
        from: FarmMap.Glade,
        to: FarmMap.Farm,
        along: -2.6,
        across: -6.6,
        stance: CoachStance.SideOn,
        look: { paint: CoachPaint.Red },
    },
    {
        from: FarmMap.Farm,
        to: FarmMap.Village,
        along: -2.4,
        across: 6.0,
        stance: CoachStance.SideOn,
        look: { paint: CoachPaint.Red },
    },
    {
        from: FarmMap.Harbour,
        to: FarmMap.Village,
        along: 9.0,
        across: -6.0,
        stance: CoachStance.SideOn,
        look: { paint: CoachPaint.Red },
    },
    {
        from: FarmMap.Village,
        to: FarmMap.Harbour,
        along: 5.4,
        across: -3.2,
        stance: CoachStance.NoseDownDoorEast,
        look: { paint: CoachPaint.Red },
    },
    {
        from: FarmMap.Mine,
        to: FarmMap.Harbour,
        along: 3.2,
        across: 3.2,
        stance: CoachStance.NoseDownDoorWest,
        look: { paint: CoachPaint.Red },
    },
];

/** The ground a coach covers, x and z: its middle and its full size. */
export interface CoachFootprint {
    center: readonly [number, number];
    size: readonly [number, number];
}

/** A coach on a map: the road it waits at, where it stands, how and its
 *  look, and the ground it covers on the map. */
export interface PlacedCoach extends Pick<
    CoachPlace,
    "to" | "stance" | "look"
> {
    road: Road;
    position: Position;
    footprint: CoachFootprint;
}

/** Where `place`'s coach stands, on the ground of its road's end. */
function placeCoach({
    from,
    to,
    along,
    across,
    stance,
    look,
}: CoachPlace): PlacedCoach {
    const road = requireRoad(from, to);
    const [x, y, z] = road.position;
    const [inX, inZ] = readRoadInward(road);
    const position: Position = [
        x + inX * along - inZ * across,
        y,
        z + inZ * along + inX * across,
    ];
    const [centerX, centerZ] = turnGround(stance, coachFootprint.center);
    const [sizeX, sizeZ] =
        stance === CoachStance.SideOn
            ? coachFootprint.size
            : ([coachFootprint.size[1], coachFootprint.size[0]] as const);
    const footprint = {
        center: [position[0] + centerX, position[2] + centerZ] as const,
        size: [sizeX, sizeZ] as const,
    };
    return { to, road, position, stance, look, footprint };
}

/** The coaches on `map`. */
export const listCoaches = (map: FarmMap): PlacedCoach[] =>
    coachPlaces.filter(({ from }) => from === map).map(placeCoach);

/** A point on the ground, x and z. */
interface GroundPoint {
    x: number;
    z: number;
}

/** The distance from `at` to `coach`'s road's end or its bench, the
 *  nearer, so a player who walks up to the bench wakes him too. */
export function measureWakeDistance(
    coach: PlacedCoach,
    at: GroundPoint,
): number {
    const [roadX, , roadZ] = coach.road.position;
    const [seatX, , seatZ] = turnPoint(coach.stance, coachSeat);
    const benchX = coach.position[0] + seatX;
    const benchZ = coach.position[2] + seatZ;
    return Math.min(
        Math.hypot(at.x - roadX, at.z - roadZ),
        Math.hypot(at.x - benchX, at.z - benchZ),
    );
}

/** How far a character's capsule reaches from its middle, with a little
 *  room. */
export const characterReach = defaultCharacterCapsule.radius + 0.1;

/** Whether no character at `positions` reaches into the ground `coach`
 *  would stand on. */
export function isCoachGroundClear(
    { footprint: { center, size } }: PlacedCoach,
    positions: Iterable<GroundPoint>,
): boolean {
    const [x, z] = center;
    const halfX = size[0] / 2 + characterReach;
    const halfZ = size[1] / 2 + characterReach;
    for (const at of positions)
        if (Math.abs(at.x - x) < halfX && Math.abs(at.z - z) < halfZ)
            return false;
    return true;
}

/** The driver's texels a metre, the townsman's he was drawn from. */
const driverPixelsPerMetre = 58;

/** The driver's clips, each the sheet's own tag: the sleep's slow
 *  breath, the jolt, played once, and the awake idle with the reins. */
type DriverClip = "sleep-left" | "jolt-left" | "awake-left";

const driverSheet = defineSpriteSheet<DriverClip>({
    image: characterCoachDriver,
    data: driverData,
    pixelsPerMetre: driverPixelsPerMetre,
    clips: {
        "sleep-left": {},
        "jolt-left": { loop: ClipLoopMode.Once },
        "awake-left": {},
    },
});

/** The clip each mood plays. */
const driverClips: Record<DriverMood, DriverClip> = {
    [DriverMood.Asleep]: "sleep-left",
    [DriverMood.Waking]: "jolt-left",
    [DriverMood.Awake]: "awake-left",
};

/** Metres the driver's frame stands left of the seat's middle and below
 *  the seat, so he sits on it with his boots on the footboard. */
const sittingOffset = { x: -0.48, y: -0.42 };
const driverOffsets: Record<DriverMood, typeof sittingOffset> = {
    //  Leaned back, his head rests where a sitter's back does, so the row
    //  stands forward along the bench to keep his face out of the wall.
    [DriverMood.Asleep]: { x: -0.9, y: -0.42 },
    [DriverMood.Waking]: sittingOffset,
    [DriverMood.Awake]: sittingOffset,
};

//  ponytail: the driver's rows face left only, so on a coach nose down he
//  sits turned on the bench toward its door, the side the camera sees,
//  and mirrored when that is east. His rows drawn facing down would sit
//  him facing the camera beside the horse.
/** Which way the horse faces on each stance, and whether the driver's
 *  left-facing rows are mirrored to face east. */
const stanceCrews: Record<
    CoachStance,
    { horseWay: CoachHorseWay; isDriverMirrored: boolean }
> = {
    [CoachStance.SideOn]: { horseWay: "left", isDriverMirrored: false },
    [CoachStance.NoseDownDoorEast]: {
        horseWay: "down",
        isDriverMirrored: true,
    },
    [CoachStance.NoseDownDoorWest]: {
        horseWay: "down",
        isDriverMirrored: false,
    },
};

/** What `CoachCrew` takes. */
interface CoachCrewProps {
    coach: PlacedCoach;
}

/** The horse between the shafts and the driver on the bench, who wakes
 *  as the player nears the road. */
function CoachCrew({ coach }: CoachCrewProps) {
    const world = useWorld();
    const character = useCharacter();
    const { from, to } = coach.road;
    const isOpen = useWorldRead((read) => isRoadOpen(read, from, to));
    const stateRef = useRef<DriverState | null>(null);
    const [mood, setMood] = useState<DriverMood>(() => {
        const at = world.get(FarmMapTrait);
        const state = startDriver({
            isArrivedByRoad: at?.map === from && at.from === to,
            seconds: readGameSeconds(world),
        });
        stateRef.current = state;
        return state.mood;
    });
    useFrame(() => {
        const at = character?.get(TransformTrait)?.position;
        const last = stateRef.current;
        if (!at || !last) return;
        const next = stepDriver(last, {
            distance: measureWakeDistance(coach, at),
            isRoadOpen: isOpen,
            seconds: readGameSeconds(world),
        });
        stateRef.current = next;
        if (next.mood !== last.mood) setMood(next.mood);
    });
    const [seatX, seatY, seatZ] = turnPoint(coach.stance, coachSeat);
    const { horseWay, isDriverMirrored } = stanceCrews[coach.stance];
    //  The driver's frame offsets and his nose lie across the screen, so
    //  a mirrored driver takes them to the other side.
    const side = isDriverMirrored ? -1 : 1;
    return (
        <>
            <group position={turnPoint(coach.stance, coachHorse)}>
                <Sprite
                    sheet={requireRiderlessSheet()}
                    clip={
                        mood === DriverMood.Waking
                            ? (`toss-${horseWay}` as const)
                            : (`idle-${horseWay}` as const)
                    }
                    upright
                    lean={0}
                    lit={use(CharacterLightContext)}
                    castShadow={SpriteShadowCasting.Proxy}
                />
            </group>
            <group
                position={[
                    seatX + side * driverOffsets[mood].x,
                    seatY + driverOffsets[mood].y,
                    seatZ,
                ]}
            >
                <Sprite
                    sheet={driverSheet}
                    clip={driverClips[mood]}
                    flipX={isDriverMirrored}
                    upright
                    lean={0}
                    lit={use(CharacterLightContext)}
                    castShadow={SpriteShadowCasting.Proxy}
                />
                {mood === DriverMood.Asleep && <SnoreBubble side={side} />}
            </group>
        </>
    );
}

//  The cartoon snore: a bubble at the sleeper's nose that swells and
//  shrinks with the sleep row's breath, and is gone at the jolt.
const snore = {
    /** Metres from the driver's frame's foot to his nose, where the
     *  bubble's right side stays as it grows out to the left. */
    nose: { x: 0.56, y: 1.2, z: 0.05 },
    radius: { least: 0.05, most: 0.17 },
    /** The sleep row's whole breath, in seconds. */
    breathSeconds: 2.6,
};

/** What `SnoreBubble` takes. */
interface SnoreBubbleProps {
    /** 1 for a driver facing left, -1 for one mirrored to face right. */
    side: number;
}

/** The snore bubble, swelling with each breath out, out before the
 *  driver's face. */
function SnoreBubble({ side }: SnoreBubbleProps) {
    const world = useWorld();
    const bubbleRef = useRef<Mesh>(null);
    useFrame(() => {
        const bubble = bubbleRef.current;
        if (!bubble) return;
        const phase = (readGameSeconds(world) / snore.breathSeconds) % 1;
        const swell = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
        const radius =
            snore.radius.least +
            (snore.radius.most - snore.radius.least) * swell;
        bubble.scale.setScalar(radius);
        bubble.position.set(
            side * (snore.nose.x - radius),
            snore.nose.y,
            snore.nose.z,
        );
    });
    return (
        <mesh ref={bubbleRef}>
            <sphereGeometry args={[1, 12, 8]} />
            <meshBasicMaterial color="#e4f4ff" transparent opacity={0.7} />
        </mesh>
    );
}

export interface SleepingCoachesProps {
    map: FarmMap;
}

/** The coaches waiting at `map`'s roads, each with its horse and its
 *  sleeping driver. */
export function SleepingCoaches({ map }: SleepingCoachesProps) {
    const coaches = useMemo(() => listCoaches(map), [map]);
    return coaches.map((coach) => <ParkedCoach key={coach.to} coach={coach} />);
}

interface ParkedCoachProps {
    coach: PlacedCoach;
}

/** The coach's collider over the ground `coach` covers, so nobody walks
 *  through the horse, about the coach's place. */
export function buildCoachCollider({
    position,
    footprint: { center, size },
}: PlacedCoach): ColliderOptions[] {
    const height = coachProportions.wallTop + coachProportions.roof.rise;
    return [
        {
            shape: box({ size: [size[0], height, size[1]] }),
            offset: [
                center[0] - position[0],
                height / 2,
                center[1] - position[2],
            ],
        },
    ];
}

/** What `CoachModel` takes. */
export interface CoachModelProps {
    coach: PlacedCoach;
}

/** The kit's side-on coach, turned and mirrored as `coach`'s stance
 *  stands it, about the coach's place. */
export function CoachModel({ coach }: CoachModelProps) {
    return (
        <group {...coachStanceTurns[coach.stance]}>
            <Coach look={coach.look} />
        </group>
    );
}

/** One coach, once nobody stands on its ground, so it never closes round
 *  a character. */
function ParkedCoach({ coach }: ParkedCoachProps) {
    const canPark = useWorldRead((world) => {
        const positions: GroundPoint[] = [];
        for (const entity of world.query(CharacterTrait, TransformTrait)) {
            const at = entity.get(TransformTrait)?.position;
            if (at) positions.push(at);
        }
        return isCoachGroundClear(coach, positions);
    });
    //  Parked, it stays, whoever walks up to it.
    const [isParked, setParked] = useState(false);
    const collider = useMemo(() => buildCoachCollider(coach), [coach]);
    if (canPark && !isParked) setParked(true);
    if (!isParked) return null;
    return (
        <Fragment>
            <CoverClearing
                center={coach.footprint.center}
                size={coach.footprint.size}
                radius={0.8}
                falloff={0.6}
            />
            <Entity
                name={`coach to the ${coach.to}`}
                position={coach.position}
                collider={collider}
            >
                <Views>
                    <CoachModel coach={coach} />
                    <CoachCrew coach={coach} />
                </Views>
            </Entity>
        </Fragment>
    );
}
