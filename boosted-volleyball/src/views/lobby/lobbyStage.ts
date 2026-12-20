import {
    findViewTargetEntity,
    readDrawnPose,
    type DrawnPose,
    type World,
} from "@spawnite/engine";
import { createQuery, readEach, type Entity } from "@spawnite/engine/core";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { CarTrait } from "../../car/car";
import type { LobbyShot } from "../camera/lobbyShot";

//  The home's stage on the beach, west of the court by the water: the room
//  parks the party's cars on the court as it always has, and each page
//  draws every car at a slot on the stage instead, through one transform
//  from its court spot. The plates, the Invite marker and the camera stand
//  at the same slots, so nothing the room keeps or sends changes. A
//  showroom shot, as Rocket League's and Fortnite's lobbies draw the
//  party apart from the match's ground.

/** A place on the stage: metres on the beach, and the degrees about +y
 *  the car's nose turns from -z. */
export interface StageSlot {
    x: number;
    z: number;
    yawDegrees: number;
}

/** Height of the plank faces above the beach. */
export const deckHeight = 0.024;
export const localDeck = { width: 0.72, length: 0.9 };

/** The local car keeps the lower right at every party size. */
const ownSlot: StageSlot = { x: -48.4, z: -44.6, yawDegrees: 39.2 };

// Stagger the cars in depth so the last friend shows above the hood
// of the nearest car, between the two front windshields.
const slots: readonly StageSlot[] = [
    ownSlot,
    { x: -45.39, z: -46.07, yawDegrees: 96 },
    { x: -43.76, z: -41.56, yawDegrees: 64 },
    { x: -41.22, z: -45.34, yawDegrees: 89 },
];

// Above 2:1 bring the friend on the right closer while keeping the
// sand projection at the same eye.
const wideSlots: readonly StageSlot[] = [
    ownSlot,
    slots[1],
    { x: -44.46, z: -41.74, yawDegrees: 64 },
    slots[3],
];

/** A friend fills the next spot without moving anyone already parked.
 *  Keep the slices so the stage and its shadows can reuse them each frame. */
function createLineups(row: readonly StageSlot[]) {
    return row.map((_, last) => row.slice(0, last + 1));
}

/** The four stitched edges that enter the sand between the party and the boards. */
export const flagPoles = [
    { x: -41.11, z: -42.96 },
    { x: -40.94, z: -42.54 },
    { x: -41.22, z: -42.29 },
    { x: -41.02, z: -41.85 },
];

/** The camera stands low on the wet sand and looks inland past the
 *  lifeguard tower to the lit court. All four spots are on level sand. */
export const homeStage = {
    /** The camera's degrees across the centered 16:9 area. */
    fieldOfView: 56,
    eye: new Vector3(-51.65, 0.515, -45.4),
    target: new Vector3(-22.32, 0.28, -44.55),
    /** Each lobby size's slots, from one player to four, in the order
     *  the room parks the cars. */
    lineups: createLineups(slots),
    wideLineups: createLineups(wideSlots),
} as const;

/** Back up and tilt to frame the local car beside the Practice cards. */
export const practiceStep = new Vector3(-2.87, -0.095, -1.18);

/** Only the Practice shot moves west of Home while the beach shows.
 * Ignore the millimeters the eye drifts along x at either end. */
export function readDeckPresence(eyeX: number) {
    const travel = (eyeX - homeStage.eye.x) / practiceStep.x;
    return MathUtils.clamp((0.99 - travel) / 0.98, 0, 1);
}

/** Lower each tire from the boards to the packed sand as the deck fades. */
export function readParkingHeight(eyeX: number) {
    return MathUtils.lerp(0.008, deckHeight, readDeckPresence(eyeX));
}

/** Follow part of the sideways move so the rear car stays in the gap. */
export function readPracticeOffset(slot: StageSlot, eyeX: number) {
    return slot === slots[1] ? -0.64 * (1 - readDeckPresence(eyeX)) : 0;
}

/** Where a parked car stands on the court. */
export interface CourtSpot {
    x: number;
    z: number;
    yaw: number;
}

/** What the lobby camera hands the stage: whether a world's lobby shows
 *  the home, read from that world on each frame. The lobby's own code
 *  reaches the car's view only through this, since the car's module is
 *  among the lobby's imports. */
export const stageFrame: {
    isShownIn: ((world: World) => boolean) | null;
} = { isShownIn: null };

/** The cars' query, made at the first read: the car's module imports this
 *  one through the car's view, so its trait is not yet made when this
 *  module first runs. */
const queryCars = () => createQuery(CarTrait);
let cars: ReturnType<typeof queryCars> | null = null;
const pose: DrawnPose = { position: new Vector3(), rotation: new Quaternion() };
interface ParkedCar {
    entity: Entity;
    spot: CourtSpot;
    slot: number;
}

const found: ParkedCar[] = [];
const nose = new Vector3();
const matrices = new Map<Entity, Matrix4>();
let firstFriend: Matrix4 | null = null;
let rear: Matrix4 | null = null;
let homeZ = 0;
const spare: Matrix4[] = [];
let readFrame = -1;
let readAspect = 0;
let readWorld: World | null = null;
let isShown = false;
let partyCount = 0;
const toOrigin = new Matrix4();
const turn = new Matrix4();
const toSlot = new Matrix4();

/** The transform that takes a court spot to a slot. */
export function placeOnSlot(spot: CourtSpot, slot: StageSlot, out: Matrix4) {
    toOrigin.makeTranslation(-spot.x, 0, -spot.z);
    turn.makeRotationY(MathUtils.degToRad(slot.yawDegrees) - spot.yaw);
    toSlot.makeTranslation(slot.x, 0, slot.z);
    return out.multiplyMatrices(toSlot, turn).multiply(toOrigin);
}

/** The court spot a car is drawn on. A room can hold a car off the spot it
 *  parks it at, and the stage must still stand it in its slot, where the
 *  menu, the name tag and Invite expect it. */
function readDrawnSpot({ position, rotation }: DrawnPose): CourtSpot {
    nose.set(0, 0, -1).applyQuaternion(rotation);
    return {
        x: position.x,
        z: position.z,
        yaw: Math.atan2(-nose.x, -nose.z),
    };
}

/** A car's pose. */
export interface StagePose {
    centre: Vector3;
    rotation: Quaternion;
}

const toCourt = new Matrix4();
const toCourtTurn = new Quaternion();

/** Writes into `out` where a pose `matrix` draws on the stage stands on the
 *  court. A read of the court, such as a wheel's trace, takes this pose:
 *  at the slot it would meet no court, and the wheels would hang at their
 *  stops, under the sand. */
export function readCourtPose(
    matrix: Matrix4,
    drawn: Readonly<StagePose>,
    out: StagePose,
): StagePose {
    toCourt.copy(matrix).invert();
    out.centre.copy(drawn.centre).applyMatrix4(toCourt);
    toCourtTurn.setFromRotationMatrix(toCourt);
    out.rotation.copy(toCourtTurn).multiply(drawn.rotation);
    return out;
}

/** The slots a lobby of `size` stands on, the own car's first, on a
 *  canvas `aspect` times as wide as it is high. */
export function readLineup(size: number, aspect: number): readonly StageSlot[] {
    const lineups = aspect > 2 ? homeStage.wideLineups : homeStage.lineups;
    return lineups[Math.min(Math.max(size, 1), lineups.length) - 1] ?? [];
}

/** The room parks cars along z in join order. Reserve the nearest deck
 *  for this page even while its car loads. */
function readParkingOrder(world: World) {
    const own = findViewTargetEntity(world);
    found.length = 0;
    cars ??= queryCars();
    readEach(world, cars, (_, entity) => {
        if (readDrawnPose(world, entity, pose))
            found.push({ entity, spot: readDrawnSpot(pose), slot: 0 });
    });
    found.sort((a, b) => a.spot.z - b.spot.z);
    let next = 1;
    for (const car of found) {
        if (car.entity !== own) car.slot = next++;
    }
    return found;
}

/** The rear tag needs its alignment as soon as it mounts, before the
 *  first frame places its anchor. */
export function findRearCar(world: World) {
    const parked = readParkingOrder(world);
    return parked.length < slots.length
        ? undefined
        : parked.find((car) => car.slot === 3)?.entity;
}

/** Builds each car's transform once a frame. */
function refresh(world: World, frame: number, aspect: number) {
    if (frame === readFrame && world === readWorld && aspect === readAspect)
        return;
    readAspect = aspect;
    readFrame = frame;
    readWorld = world;
    for (const matrix of matrices.values()) spare.push(matrix);
    matrices.clear();
    firstFriend = null;
    rear = null;
    partyCount = 0;
    isShown = stageFrame.isShownIn?.(world) ?? false;
    if (!isShown) return;
    const parked = readParkingOrder(world);
    partyCount = parked.length;
    const lineup = readLineup(partyCount, aspect);
    for (const { entity, spot, slot: index } of parked) {
        const slot = lineup[index];
        if (!slot) continue;
        const matrix = spare.pop() ?? new Matrix4();
        matrices.set(entity, placeOnSlot(spot, slot, matrix));
        if (slot === slots[3]) rear = matrix;
        if (slot === slots[1]) {
            firstFriend = matrix;
            homeZ = matrix.elements[14];
        }
    }
}

/** The transform from `entity`'s court spot to its slot this frame, or
 *  null where the home does not show. `frame` names the frame, so the
 *  cars are read once however many views ask. */
export function readStageMatrix(
    world: World,
    entity: Entity,
    frame: number,
    aspect: number,
): Matrix4 | null {
    refresh(world, frame, aspect);
    return matrices.get(entity) ?? null;
}

/** The roster can arrive in a different order from the cars on the court. */
export function isRearPlacement(matrix: Matrix4) {
    return matrix === rear;
}

/** Update the cached placement after the camera moves and before the
 * tags read the same matrix. The translation is in world coordinates. */
export function followPracticeCamera(matrix: Matrix4, eyeX: number) {
    if (matrix === firstFriend)
        matrix.elements[14] = homeZ + readPracticeOffset(slots[1], eyeX);
}

/** Each lobby size's free slots, the slots after its cars, kept so a
 *  frame's read makes no array. */
const freeSlots = homeStage.lineups.map((_, size) => slots.slice(size + 1));
const wideFreeSlots = homeStage.wideLineups.map((_, size) =>
    wideSlots.slice(size + 1),
);

/** The free slots a lobby of `size` leaves, in the order friends fill
 *  them: none at four. */
export function readFreeSlots(
    size: number,
    aspect: number,
): readonly StageSlot[] {
    const rows = aspect > 2 ? wideFreeSlots : freeSlots;
    return rows[Math.min(Math.max(size, 1), rows.length) - 1] ?? [];
}

/** Where Invite stands: every free slot up to the party's four, empty
 *  where the home does not show or every slot is taken. */
export function readStageInvites(
    world: World,
    frame: number,
    aspect: number,
): readonly StageSlot[] {
    refresh(world, frame, aspect);
    return isShown ? readFreeSlots(partyCount, aspect) : [];
}

/** The first of `readStageInvites`, where the next friend parks, or null. */
export function readStageInvite(
    world: World,
    frame: number,
    aspect: number,
): StageSlot | null {
    return readStageInvites(world, frame, aspect)[0] ?? null;
}

/** The camera's slow drift: centimetres it sways each way, and the
 *  seconds of each sway, apart so the path never repeats soon. A held
 *  camera reads as a still; Rocket League's and Fortnite's lobby cameras
 *  breathe the same way. Estimates for the look check. */
export const stageDrift = {
    across: 0.042,
    acrossSeconds: 26,
    up: 0.011,
    upSeconds: 17,
};

const across = new Vector3();

const stageSubjects: Readonly<Vector3>[] = [];

/** The subjects the stage's shot keeps in frame, for the rig's report:
 *  its target alone, since the page draws every car on the beach round
 *  it while the cars' own poses stay on the court. The list is reused. */
export function readStageSubjects(
    target: Readonly<Vector3>,
): readonly Readonly<Vector3>[] {
    stageSubjects[0] = target;
    return stageSubjects;
}

/** Writes the stage's shot at `seconds` into `out`: the fixed shot with
 *  the eye on its drift. */
export function placeStageShot(out: LobbyShot, seconds: number) {
    const { eye, target } = homeStage;
    across.set(target.z - eye.z, 0, eye.x - target.x).normalize();
    const turn = Math.PI * 2;
    out.eye
        .copy(eye)
        .addScaledVector(
            across,
            stageDrift.across *
                Math.sin((seconds / stageDrift.acrossSeconds) * turn),
        );
    out.eye.y +=
        stageDrift.up * Math.sin((seconds / stageDrift.upSeconds) * turn);
    out.target.copy(target);
}

/** The car's idle sway on the stage, radians: a slow roll and pitch on
 *  its springs, each car on its own phase, so the party reads as parked
 *  engines running rather than a still. */
export const stageSway = { roll: 0.0035, rollSeconds: 2.6, pitch: 0.002 };

const swayTurn = new Quaternion();
const swayEuler = { x: 0, z: 0 };

/** The sway for a car of `id` at `seconds`, multiplied onto `out`. */
export function addStageSway(out: Quaternion, id: number, seconds: number) {
    const phase = (id * 2.399) % (Math.PI * 2);
    const at = (seconds / stageSway.rollSeconds) * Math.PI * 2 + phase;
    swayEuler.z = stageSway.roll * Math.sin(at);
    swayEuler.x = stageSway.pitch * Math.sin(at * 0.62 + 1.3);
    swayTurn.setFromAxisAngle(xAxis, swayEuler.x);
    out.multiply(swayTurn);
    swayTurn.setFromAxisAngle(zAxis, swayEuler.z);
    return out.multiply(swayTurn);
}

const xAxis = new Vector3(1, 0, 0);
const zAxis = new Vector3(0, 0, 1);
