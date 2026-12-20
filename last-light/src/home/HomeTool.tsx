import { useFrame, useThree } from "@react-three/fiber";
import {
    CommandStatus,
    InCanvas,
    isCursorCaptured,
    readLocalCharacter,
    sendCommand,
    TransformTrait,
    useAction,
    useCharacter,
    useWorld,
} from "@spawnite/engine";
import {
    castRay,
    castRayAll,
    CommandRefusal,
    commandRefusalLines,
    findGroundHeight,
    findGroundHit,
    readLocalPlayer,
    readPlayerId,
    Refusal,
    registerClickClaim,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    building,
    buildRefusalLines,
    findPlaceRefusal,
    findRemoveRefusal,
    PieceTrait,
    type BuildRefusalResult,
} from "@spawnite/engine/building";
import { countItem } from "@spawnite/engine/inventory";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    Color,
    DoubleSide,
    MeshBasicMaterial,
    Quaternion,
    Raycaster,
    Shape,
    ShapeGeometry,
    Vector2,
    Vector3,
    type Group,
} from "three";
import { downedLine } from "../deep/downed";
import { aimPiece, isTerrainHit, pickTakeDownHit } from "./aim";
import { isTurnable, isTurnedInHand } from "./turn";
import {
    HomeRoom,
    readFullValleyLine,
    readPieceAllowance,
    readPiecesVersion,
} from "./allowance";
import type * as HammerDraw from "./HammerDraw";
import { homes } from "./home.plugin";
import {
    findAimedDoorway,
    findDoorFitRefusal,
    findDoorOutRefusal,
} from "./doorFit";
import { findHomePlaceRefusal, homePieces, readTurnMove } from "./kit";
import {
    PieceKind,
    pieceShapes,
    readGhostBox,
    readPieceCentre,
    type HomeCell,
    type PlacedPiece,
} from "./layout";
import { palette } from "./palette";
import { ghostModels, pieceModels } from "./PieceViews";
import { HomePiece, Material, readPieceFacing } from "./pieces";
import { DoorRefusalLine, doorFitsRefusal } from "./refusals";
import { readBuildLevel, readPlacedFromEntity } from "./rules";
import { countPlacement, useHammer, HammerMode } from "./toolStore";
import { isPickerOpen, useBuildWheel } from "./wheel";

//  The hammer, like Rust's: its hotbar slot's key takes it, and where the
//  player aims, the piece in hand stands as it will, its own models drawn
//  see-through in a blueprint blue where it may stand, and red and
//  hatched where it may not, with the reason in words under the
//  crosshair. A piece to take down is tinted orange over itself as it
//  stands, with an amber outline, or red where it may not come down. The
//  room refunds it and words its veto,
//  and the line before the click names no amount. A still click or the
//  Place button places it or takes the aimed piece down, by the hammer's
//  mode, and a click on another cell never waits for the room's answer
//  to the last. The preview is judged by the building kit's own pipeline
//  with the home's rules in it, as the room judges the command.

/** Metres the aim reaches from the camera. */
const aimDistance = 40;
/** How far a press may move and still read as a click, in pixels. */
const clickPixels = 6;
/** Seconds a still aim's judgement stands before the preview judges it
 *  again, for what changed round it, such as the bag or a neighbour's
 *  piece. */
const rejudgeSeconds = 0.25;
/** Metres over the ground the chevron lies, over the grass's blades. */
const chevronLift = 0.3;

/** The preview's look where the piece may stand, where it may not, and
 *  over a piece to take down: a colour, how much of it shows, its glow,
 *  so it reads at night, and whether it is hatched, so a refusal reads
 *  apart from a free spot without its colour. Rust's ghost is blue where
 *  it may stand and red where it may not (from memory). */
export const looks = {
    free: {
        color: new Color("#3f8cff"),
        rim: new Color("#3f8cff"),
        opacity: 0.42,
        glow: 0.35,
        hatch: 0,
        edge: 0.75,
    },
    refused: {
        color: new Color("#ff3a2a"),
        rim: new Color("#ff3a2a"),
        opacity: 0.45,
        glow: 0.4,
        hatch: 1,
        edge: 0.8,
    },
    /** A saturated orange under a bright amber edge, unhatched: no wood
     *  or sunlit grass reads as it, it stays clear of the refusal's red, and
     *  the hatching stays the refusal's alone, since a piece marked to
     *  come down is allowed. A
     *  flat face seen low turns its whole face to the rim, so the edge
     *  stays low here and the outline pass draws the edge. */
    removing: {
        color: new Color("#e06a1a"),
        rim: new Color("#ffd24a"),
        opacity: 0.78,
        glow: 0.2,
        hatch: 0,
        edge: 0.3,
    },
} as const;
/** The hand's quarter turns after a press of the turn key: one more while
 *  building with a piece a turn changes, else as they were. */
export function readTurnedHand(hand: {
    piece: HomePiece;
    mode: HammerMode;
    quarterTurns: number;
}) {
    return hand.mode === HammerMode.Build && isTurnedInHand(hand.piece)
        ? (hand.quarterTurns + 1) & 3
        : hand.quarterTurns;
}

/** Pieces with a front a player places facing a way, the mouth of a kiln
 *  or the lid's lock of a chest, each on the piece's +z: the preview
 *  marks it on the ground. */
export const frontedPieces: ReadonlySet<HomePiece> = new Set([
    HomePiece.Chest,
    HomePiece.CraftingTable,
    HomePiece.Kiln,
    HomePiece.LargeKiln,
]);

/** What the hammer's preview draws for each piece, by mode: the ghost in
 *  hand, where a door is its leaf alone, and the take-down's copy of the
 *  whole piece that comes out. */
export const hammerModels: Readonly<Record<HammerMode, typeof ghostModels>> = {
    [HammerMode.Build]: ghostModels,
    [HammerMode.Remove]: pieceModels,
};

/** Where the preview's arrow lies and which way it points, for a piece
 *  whose turn shows: out of a fronted piece's front along +z, out of the
 *  side a door or a gate swings to along +x, up a ramp's slope along +z
 *  from before its foot, and out of the face a wall's flip turns out, so
 *  the turn key shows on a wall too. */
export function readArrow(
    piece: HomePiece,
    box: { size: readonly [number, number, number] },
): { x: number; z: number; turns: number } | null {
    if (frontedPieces.has(piece))
        return { x: 0, z: box.size[2] / 2 + 0.1, turns: 0 };
    if (piece === HomePiece.Door || piece === HomePiece.Gate)
        return { x: 0.7, z: 0, turns: 1 };
    if (piece === HomePiece.Ramp)
        return { x: 0, z: -box.size[2] / 2 - 0.5, turns: 0 };
    if (pieceShapes[piece].kind === PieceKind.Wall)
        return { x: 0, z: box.size[2] / 2 + 0.1, turns: 0 };
    return null;
}

/** The quarter turns that face a piece's front, its +z, from `piece`
 *  toward `viewer`, to the nearest quarter: a fronted piece starts facing
 *  the player, as Rust's and Valheim's furniture does (from memory), and
 *  the turn key turns it on from there. */
export function readTurnsToward(
    viewer: { x: number; z: number },
    piece: { x: number; z: number },
) {
    const angle = Math.atan2(viewer.x - piece.x, viewer.z - piece.z);
    return ((Math.round(angle / (Math.PI / 2)) % 4) + 4) % 4;
}

const lines: Readonly<Record<string, string>> = {
    ...commandRefusalLines,
    ...buildRefusalLines,
    "not-a-piece": "Aim at a piece of your home",
    [Refusal.Downed]: downedLine,
};

/** The line a refusal reads as: its own detail first. A full valley
 *  reads the home's words for a home of `placed`, as the room last sent
 *  its count. */
export function readLine(
    result: { refusal: string; detail?: string | null },
    placed?: number,
) {
    if (result.refusal === CommandRefusal.WorldFull && result.detail == null)
        return readFullValleyLine(placed);
    return result.detail ?? lines[result.refusal] ?? "Can't do that here";
}

/** What the line under the crosshair says, whether it refuses, and
 *  whether a click acts. It is empty where the strip at the foot already
 *  says what a click does, and where a take-down meets nothing. */
export function readPreviewLine({
    mode,
    piece,
    refusalLine,
    isPending,
    isAimed,
    isLoading,
}: {
    mode: HammerMode;
    /** The piece in hand. */
    piece: HomePiece;
    refusalLine: string | null;
    isPending: boolean;
    isAimed: boolean;
    isLoading: boolean;
}): { text: string; isRefused: boolean; canAct: boolean } {
    if (isLoading)
        return { text: "Hammer loading", isRefused: false, canAct: false };
    if (!isAimed)
        return {
            text:
                mode !== HammerMode.Build
                    ? ""
                    : piece === HomePiece.Door
                      ? DoorRefusalLine.Fits
                      : "Aim at the ground in your light",
            isRefused: false,
            canAct: false,
        };
    if (isPending) return { text: "...", isRefused: false, canAct: false };
    if (refusalLine)
        return {
            text: `${mode === HammerMode.Build ? "Can't place" : "Can't take down"}: ${refusalLine}`,
            isRefused: true,
            canAct: false,
        };
    return { text: "", isRefused: false, canAct: true };
}

/** What a frame does with the hammer's aim. */
export enum AimStep {
    /** The aim and the hand stand as the last judgement read them, and it
     *  is recent: the frame builds nothing. */
    Keep = "keep",
    /** The same aim, judged again for what changed round it, such as the
     *  bag or a neighbour's piece. */
    Judge = "judge",
    /** The aim or the hand changed: where the piece goes is read afresh. */
    Aim = "aim",
}

interface Point {
    x: number;
    y: number;
    z: number;
}

/** What the aim and the hand read on a frame. */
export interface AimInputs {
    /** What the ray met, or null. */
    hit: unknown;
    point: Point;
    normal: Point;
    piece: HomePiece;
    mode: HammerMode;
    /** The turns the piece stands at, a front's turn toward the player
     *  included. */
    quarterTurns: number;
    variant: string;
    /** The aim's ray: where it starts and its direction. */
    from: Point;
    direction: Point;
}

const isSamePoint = (a: Point, b: Point) =>
    a.x === b.x && a.y === b.y && a.z === b.z;

/** Whether a frame keeps the last judgement of the aim, judges the same
 *  aim again, or aims afresh, from the last judgement's inputs, `now`'s
 *  and the clock's `seconds`. */
export function readAimStep(
    last: AimInputs & { atSeconds: number },
    now: AimInputs,
    seconds: number,
): AimStep {
    //  A door snaps to a doorway along the ray, so the ray counts where it
    //  meets nothing.
    const isSameEmptyAim =
        now.piece !== HomePiece.Door ||
        now.mode !== HammerMode.Build ||
        (isSamePoint(last.from, now.from) &&
            isSamePoint(last.direction, now.direction));
    const isSameAim =
        last.hit === now.hit &&
        (now.hit === null
            ? isSameEmptyAim
            : isSamePoint(last.point, now.point) &&
              isSamePoint(last.normal, now.normal));
    if (
        !isSameAim ||
        last.piece !== now.piece ||
        last.mode !== now.mode ||
        last.quarterTurns !== now.quarterTurns ||
        last.variant !== now.variant
    )
        return AimStep.Aim;
    return seconds - last.atSeconds < rejudgeSeconds
        ? AimStep.Keep
        : AimStep.Judge;
}

/** What a press asks the room for: a piece, its facing, place and turn,
 *  or the piece it takes down. */
export interface PlacingRequest {
    mode: HammerMode;
    piece: HomePiece;
    variant: string;
    cell: HomeCell | null;
    quarterTurns: number;
    target: unknown;
}

/** What a press asks, as one key: the piece it takes down, or the piece,
 *  facing, place and turn it places. Two presses with one key ask the
 *  same, so the room's answer to one stands for the other. */
export function readIntentKey(request: PlacingRequest): unknown {
    if (request.mode === HammerMode.Remove) return request.target;
    if (!request.cell) return null;
    const [x, y, z] = request.cell;
    return `place:${request.piece}:${request.variant}:${request.quarterTurns}:${x},${y},${z}`;
}

/** When the turn R offers was last read: for which piece, at which
 *  second. */
export interface TurnRead {
    target: unknown;
    atSeconds: number;
}

/** Whether the turn `read` found still stands `now`: the same piece,
 *  within a judgement's cadence of its own read. The read solves the
 *  home's support, so it runs at most once a cadence while the aim stays
 *  on one piece, whatever moves or changes round it; a press and the
 *  room's answer to a turn read it afresh. */
export function isTurnReadFresh(
    read: TurnRead,
    now: { target: unknown; seconds: number },
) {
    return (
        read.target === now.target &&
        now.seconds - read.atSeconds < rejudgeSeconds
    );
}

/** The intent of a press of R in take-down on `target`, one key a piece,
 *  apart from its take-down's, which keys by the piece itself: a refused
 *  turn never bars taking the piece down. */
export function readTurnIntentKey(target: Entity): string {
    return `turn:${target}`;
}

/** What a press waits on: the cell it places in, or the piece it takes
 *  down. A press on another cell goes at once, and one on a cell whose
 *  answer has not come is held. Null for a press that sends nothing. */
export function readPendingKey(request: PlacingRequest): unknown {
    if (request.mode === HammerMode.Remove) return request.target;
    return request.cell
        ? `place:${request.cell[0]},${request.cell[1]},${request.cell[2]}`
        : null;
}

/** The room's refusal of a press: its line, the second it came, and how
 *  long it stands. */
export interface RoomRefusal {
    line: string;
    atSeconds: number;
    seconds: number;
}

/** Seconds a refusal of the command itself stands, such as "Too fast":
 *  a retry soon after may pass. */
const commandRefusalSeconds = 1;

/** Seconds a refusal of the piece stands with the room's state unchanged:
 *  long enough that a second click on a barred spot asks nothing, short
 *  enough that a cause the stamp cannot see, such as the night's lock,
 *  is asked again. */
export const roomRefusalSeconds = 4;

/** How long the room's refusal for `reason` stands. */
export function readRefusalSeconds(reason: string) {
    return Object.hasOwn(commandRefusalLines, reason)
        ? commandRefusalSeconds
        : roomRefusalSeconds;
}

/** The most refusals kept, one per intent, the oldest dropped first. */
const keptRefusals = 16;

/** The room's refusals, each by the intent it answered, and the room's
 *  state as last observed: its `stamp`, and a `generation` that counts
 *  each change of it, so a state that changes and changes back is still a
 *  new generation. */
export interface RoomRefusals {
    stamp: number;
    generation: number;
    entries: Map<unknown, RoomRefusal>;
}

/** Observes the room's state, `stamp`: a change starts a new generation
 *  and drops every refusal. Answers whether it changed. */
export function observeRoom(refusals: RoomRefusals, stamp: number) {
    if (refusals.stamp === stamp) return false;
    refusals.stamp = stamp;
    refusals.generation++;
    refusals.entries.clear();
    return true;
}

/** Keeps the room's answer to the press of intent `key`, sent in
 *  generation `sentGeneration`: its refusal, or none where it was taken.
 *  Observe the room first. An answer to a generation that has passed is
 *  kept for nothing, since the change may have lifted it. */
export function keepRoomAnswer(
    refusals: RoomRefusals,
    key: unknown,
    sentGeneration: number,
    refusal: RoomRefusal | null,
) {
    refusals.entries.delete(key);
    if (!refusal || sentGeneration !== refusals.generation) return;
    refusals.entries.set(key, refusal);
    if (refusals.entries.size > keptRefusals)
        refusals.entries.delete(refusals.entries.keys().next().value);
}

/** The line of the room's refusal that still stands for `aimed`, within
 *  its time at `seconds`. Observe the room first. */
export function readStandingRefusal(
    refusals: RoomRefusals,
    aimed: PlacingRequest,
    seconds: number,
): string | null {
    return readStandingRefusalOf(refusals, readIntentKey(aimed), seconds);
}

/** The line of the room's refusal that still stands for the intent
 *  `key`, within its time at `seconds`. Observe the room first. */
export function readStandingRefusalOf(
    refusals: RoomRefusals,
    key: unknown,
    seconds: number,
): string | null {
    const refusal = key === null ? undefined : refusals.entries.get(key);
    if (!refusal) return null;
    if (seconds - refusal.atSeconds >= refusal.seconds) {
        refusals.entries.delete(key);
        return null;
    }
    return refusal.line;
}

/** `stamp` folded with the place `at`, to the millimetre, so a step of
 *  any length changes it. */
export function foldPlace(stamp: number, at: Point) {
    for (const metres of [at.x, at.y, at.z])
        stamp = foldStamp(stamp, Math.round(metres * 1000));
    return stamp;
}

/** `stamp` folded with `value`: one number that changes when any value
 *  folded into it does. */
export function foldStamp(stamp: number, value: number) {
    return Math.imul(stamp ^ value, 16777619) >>> 0;
}

/** A press of play's left button, and how many times a picker had
 *  opened when it went down. */
export interface PlayPress {
    x: number;
    y: number;
    button: number;
    opens: number;
}

/** Whether a release ends a still click of play's own: its press went
 *  down with no picker open since, no picker is open now, and the pointer
 *  stayed within `clickPixels`. A press taken before the wheel opened and
 *  let go after it shut acts on nothing. */
export function isPlayClick(
    press: PlayPress | null,
    release: { x: number; y: number },
    picker: { isOpen: boolean; opens: number },
) {
    return (
        press !== null &&
        !picker.isOpen &&
        press.opens === picker.opens &&
        Math.hypot(release.x - press.x, release.y - press.y) <= clickPixels
    );
}

/** The hammer's ray in take-down: the piece it meets first, or one just
 *  under the terrain it met first, which a floor set a level down lies
 *  under. */
function castTakeDownRay(world: World) {
    const hits = castRayAll(world, rayOptions);
    const first = hits[0];
    if (!first || isPieceHit(first)) return first ?? null;
    const index = pickTakeDownHit(
        hits,
        {
            isPiece: isPieceHit,
            readPoint: readHitPoint,
            readDistance: readHitDistance,
            readEntity: readHitEntity,
            readGround: (x, z) => findGroundHeight(world, { x, z }),
        },
        readTerrainMeet(world),
    );
    return hits[index] ?? first;
}

/** Where the hammer's ray meets the terrain alone, undefined where it
 *  meets none within reach: a rock or a prop the ray meets is no terrain. */
function readTerrainMeet(world: World) {
    return findGroundHit(world, raycaster.ray, { maxDistance: aimDistance });
}

function readHitDistance(hit: { distance: number }) {
    return hit.distance;
}

function readHitEntity(hit: { entity: Entity }) {
    return hit.entity;
}

function isPieceHit(hit: { entity: Entity }) {
    return hit.entity.has(PieceTrait);
}

function readHitPoint(hit: { point: { x: number; y: number; z: number } }) {
    return hit.point;
}

const raycaster = new Raycaster();
const ndc = new Vector2();
const from = new Vector3();
const direction = new Vector3();
const up = new Vector3(0, 1, 0);
const turn = new Quaternion();
/** The ray's options, kept, so a frame builds none. */
const rayOptions: {
    from: Vector3;
    direction: Vector3;
    maxDistance: number;
    ignore: Entity[];
} = { from, direction, maxDistance: aimDistance, ignore: [] };
/** This frame's aim and hand, written in place. */
const now: AimInputs & { point: Vector3; normal: Vector3 } = {
    hit: null,
    point: new Vector3(),
    normal: new Vector3(),
    piece: palette[0],
    mode: HammerMode.Build,
    quarterTurns: 0,
    variant: "",
    from,
    direction,
};
type PlaceRequest = Parameters<typeof findPlaceRefusal>[1];
/** The request the preview judges, written in place, so a judgement
 *  builds none of its own. */
let judgedRequest: PlaceRequest | null = null;
const notAPiece = { refusal: "not-a-piece" } as const;
/** What the last judgement met while nothing was aimed, so the next frame
 *  aims afresh whatever its ray meets. */
const unaimed = Symbol("unaimed");

/** What the aim reads: where the piece goes, or what it takes down, and
 *  why not where it may not. */
interface Aimed extends PlacingRequest {
    target: Entity | null;
    /** Whether the aimed target is a placed piece. */
    isPiece: boolean;
    isShown: boolean;
    refused: BuildRefusalResult | { refusal: string; detail?: string } | null;
}

/** The chevron on the ground before a fronted piece, pointing out of its
 *  front along +z. */
function makeChevron() {
    const shape = new Shape();
    shape.moveTo(-0.45, 0);
    shape.lineTo(0, 0.4);
    shape.lineTo(0.45, 0);
    shape.lineTo(0.45, -0.18);
    shape.lineTo(0, 0.22);
    shape.lineTo(-0.45, -0.18);
    shape.closePath();
    const geometry = new ShapeGeometry(shape);
    //  Laid flat, its point toward +z.
    geometry.rotateX(Math.PI / 2);
    return geometry;
}

/** The cap's answers in a fixed order, for the stamp. */
const homeRooms = Object.values(HomeRoom);

/** The room's state a refusal answered, folded into one number: the
 *  pieces, the home's count and the cap's answer as the room sent them,
 *  the bag's materials, the group's level, and where the player's
 *  character stands, to the millimetre, for the reach. A refusal stands
 *  until any of them changes. */
function readRoomStamp(world: World) {
    const player = readLocalPlayer(world);
    const character = readLocalCharacter(world);
    let stamp = foldStamp(2166136261, readPiecesVersion(world));
    const allowance = readPieceAllowance(world);
    if (allowance) {
        stamp = foldStamp(stamp, allowance.placed);
        stamp = foldStamp(stamp, homeRooms.indexOf(allowance.room));
    }
    const at = character?.get(TransformTrait)?.position;
    if (at) stamp = foldPlace(stamp, at);
    if (player)
        stamp = foldStamp(stamp, readBuildLevel(world, readPlayerId(player)));
    if (character)
        for (const material of Object.values(Material))
            stamp = foldStamp(stamp, countItem(character, material));
    return stamp;
}

function Ghost({ draw }: { draw: typeof HammerDraw }) {
    const world = useWorld();
    const character = useCharacter();
    const camera = useThree((state) => state.camera);
    const canvas = useThree((state) => state.gl.domElement);
    const clock = useThree((state) => state.clock);
    const ghostRef = useRef<Group>(null);
    const pointer = useRef({ x: 0, y: 0, isSet: false });
    const aimed = useRef<Aimed>({
        mode: HammerMode.Build,
        piece: palette[0],
        variant: "",
        cell: null,
        quarterTurns: 0,
        target: null,
        isPiece: false,
        isShown: false,
        refused: null,
    });
    const judged = useRef<
        AimInputs & {
            point: Vector3;
            normal: Vector3;
            from: Vector3;
            direction: Vector3;
            atSeconds: number;
        }
    >({
        hit: null,
        point: new Vector3(),
        normal: new Vector3(),
        piece: palette[0],
        mode: HammerMode.Build,
        quarterTurns: 0,
        variant: "",
        from: new Vector3(),
        direction: new Vector3(),
        atSeconds: -Infinity,
    });
    const roomRefusals = useRef<RoomRefusals>({
        stamp: 0,
        generation: 0,
        entries: new Map(),
    });
    /** The presses whose answer has not come, by what each waits on. */
    const pending = useRef(new Set<unknown>());
    const mode = useHammer((state) => state.mode);
    const piece = useHammer((state) => state.piece);
    //  The piece the take-down aims at, drawn tinted over it as it stands.
    const [aimedPiece, setAimedPiece] = useState<{
        kind: HomePiece;
        entity: Entity;
    } | null>(null);
    const box = useMemo(() => readGhostBox(piece), [piece]);
    const isBuilding = mode === HammerMode.Build;
    const shownKind = isBuilding ? piece : (aimedPiece?.kind ?? null);
    //  A door's leaf or a wall's draw as the aimed piece shows it.
    const poseOf = isBuilding ? undefined : aimedPiece?.entity;
    const Models = shownKind ? hammerModels[mode][shownKind] : null;
    const arrow = isBuilding ? readArrow(piece, box) : null;
    //  The preview's material, the take-down's, and the arrow's.
    const [{ preview, through, removing, outline, flat, chevron }] = useState(
        () => ({
            preview: draw.makePreviewMaterial(),
            //  The same preview drawn faintly through whatever stands in
            //  front of it, so a piece sunk in a rise or in grass still
            //  shows, and a floor under the ground's skin marked to come
            //  down.
            through: draw.makePreviewMaterial({ isThrough: true }),
            removing: draw.makePreviewMaterial(),
            outline: draw.makeOutlineMaterial(looks.removing.rim),
            //  Both sides, so the chevron laid flat shows from above.
            flat: new MeshBasicMaterial({
                transparent: true,
                depthWrite: false,
                side: DoubleSide,
            }),
            chevron: makeChevron(),
        }),
    );
    const dress = useMemo(() => {
        const worn = isBuilding ? preview.material : removing.material;
        return () => worn;
    }, [isBuilding, preview, removing]);
    const dressOutline = useMemo(() => () => outline, [outline]);
    const dressThrough = useMemo(() => () => through.material, [through]);
    useEffect(() => {
        removing.wear(looks.removing);
        return () => {
            preview.material.dispose();
            through.material.dispose();
            removing.material.dispose();
            outline.dispose();
            flat.dispose();
            chevron.dispose();
        };
    }, [preview, through, removing, outline, flat, chevron]);

    /** The turn R sends for the aimed piece, as last read, and when. */
    const turnRead = useRef<
        TurnRead & { move: ReturnType<typeof readTurnMove> }
    >({ target: null, atSeconds: -Infinity, move: null });

    /** The kind of `entity`, a placed piece, where `player` may turn it
     *  where it stands, as R in take-down does and as the room judges it;
     *  null while a turn of it waits on the room, or the room has just
     *  refused one. Read on every frame, the room's judge on the turn
     *  read's own cadence (`isTurnReadFresh`), or at `force`.
     *  ponytail: the pending turn lives with this hammer, so stowing it
     *  mid-answer offers R again, and a second press is refused as no
     *  turn; keeping presses for the world's lifetime would lift it. */
    const readTurnable = (
        player: PlayerEntity,
        entity: Entity,
        force: boolean,
    ) => {
        const kind = readPlacedFromEntity(entity)?.piece ?? null;
        if (kind === null || !isTurnable(kind)) return null;
        const key = readTurnIntentKey(entity);
        if (
            pending.current.has(key) ||
            readStandingRefusalOf(roomRefusals.current, key, clock.elapsedTime)
        )
            return null;
        const read = turnRead.current;
        const now = { target: entity, seconds: clock.elapsedTime };
        if (force || !isTurnReadFresh(read, now)) {
            read.target = entity;
            read.atSeconds = now.seconds;
            read.move = readTurnMove(world, player, entity);
        }
        return read.move ? kind : null;
    };

    /** Shows R's turn on the strip for the aim as it stands. */
    const showTurnable = (player: PlayerEntity, force: boolean) => {
        const next = aimed.current;
        const turnable =
            next.mode === HammerMode.Remove && next.target && next.isPiece
                ? readTurnable(player, next.target, force)
                : null;
        if (useHammer.getState().turnable !== turnable)
            useHammer.setState({ turnable });
    };

    /** Whether the aimed request waits on the room's answer. */
    const readIsPending = (request: PlacingRequest) => {
        if (pending.current.size === 0) return false;
        const key = readPendingKey(request);
        return key !== null && pending.current.has(key);
    };

    /** What settles the answer to a press waiting on `key`: the room's
     *  refusal kept on `intent` for a few seconds, and the press freed. */
    const answerFor = (key: unknown, intent: unknown) => {
        observeRoom(roomRefusals.current, readRoomStamp(world));
        const sentGeneration = roomRefusals.current.generation;
        return (result: {
            status: CommandStatus;
            reason?: unknown;
            detail?: string;
        }) => {
            pending.current.delete(key);
            observeRoom(roomRefusals.current, readRoomStamp(world));
            keepRoomAnswer(
                roomRefusals.current,
                intent,
                sentGeneration,
                result.status === CommandStatus.Refused
                    ? {
                          atSeconds: clock.elapsedTime,
                          seconds: readRefusalSeconds(String(result.reason)),
                          line: readLine(
                              {
                                  refusal: String(result.reason),
                                  ...(result.detail !== undefined && {
                                      detail: result.detail,
                                  }),
                              },
                              readPieceAllowance(world)?.placed,
                          ),
                      }
                    : null,
            );
            //  Judged again at once, so the room's answer shows on the
            //  next frame.
            judged.current.atSeconds = -Infinity;
            turnRead.current.atSeconds = -Infinity;
        };
    };

    const act = () => {
        //  The press reads and judges the aim it sends afresh: the
        //  preview's judgement may be a moment old, and a tap moves the aim
        //  before any frame draws it.
        //  The wheel and the sheet hold the input while open.
        if (isPickerOpen(useBuildWheel.getState())) return;
        update.current(true);
        const current = aimed.current;
        if (current.refused || useHammer.getState().refusalLine !== null)
            return;
        const key = readPendingKey(current);
        if (key === null || pending.current.has(key)) return;
        const sent: PlacingRequest = {
            mode: current.mode,
            piece: current.piece,
            variant: current.variant,
            cell: current.cell,
            quarterTurns: current.quarterTurns,
            target: current.target,
        };
        const settle = answerFor(key, readIntentKey(sent));
        const targetKind = current.target
            ? readPlacedFromEntity(current.target)?.piece
            : undefined;
        if (
            current.mode === HammerMode.Build &&
            current.piece === HomePiece.Door
        ) {
            if (!current.target) return;
            pending.current.add(key);
            void sendCommand(world, homes.commands.fitDoor, {
                doorway: current.target,
            }).then(settle);
        } else if (current.mode === HammerMode.Build && current.cell) {
            pending.current.add(key);
            void sendCommand(world, building.commands.place, {
                piece: homePieces[current.piece].name,
                x: current.cell[0],
                y: current.cell[1],
                z: current.cell[2],
                quarterTurns: current.quarterTurns,
                variant: current.variant,
            }).then((result) => {
                if (result.status !== CommandStatus.Refused) countPlacement();
                settle(result);
            });
        } else if (
            current.mode === HammerMode.Remove &&
            current.target &&
            targetKind === HomePiece.Door
        ) {
            //  A door comes out and leaves its doorway standing.
            pending.current.add(key);
            void sendCommand(world, homes.commands.takeDoorOut, {
                door: current.target,
            }).then(settle);
        } else if (current.mode === HammerMode.Remove && current.target) {
            pending.current.add(key);
            void sendCommand(world, building.commands.remove, {
                piece: current.target,
                store: false,
            }).then(settle);
        }
        judged.current.atSeconds = -Infinity;
    };
    const latest = useRef(act);
    latest.current = act;
    useAction(homes.actions.place, { onPress: () => latest.current() });

    //  R in take-down turns the aimed piece where it stands, through the
    //  building kit's move, which the room judges as a turn (`kit.ts`).
    const turnAimed = () => {
        if (isPickerOpen(useBuildWheel.getState())) return;
        update.current(true);
        const current = aimed.current;
        const player = readLocalPlayer(world);
        const target =
            current.mode === HammerMode.Remove ? current.target : null;
        if (!target || !player || !useHammer.getState().turnable) return;
        const key = readTurnIntentKey(target);
        if (pending.current.has(key)) return;
        //  The forced judgement above read the turn afresh.
        const move =
            turnRead.current.target === target ? turnRead.current.move : null;
        if (!move) return;
        pending.current.add(key);
        useHammer.setState({ turnable: null });
        const [x, y, z] = move.cell;
        void sendCommand(world, building.commands.move, {
            piece: target,
            x,
            y,
            z,
            quarterTurns: move.quarterTurns,
            variant: move.variant,
        }).then(answerFor(key, key));
    };
    const latestTurn = useRef(turnAimed);
    latestTurn.current = turnAimed;
    useEffect(
        () =>
            useHammer.subscribe((state, before) => {
                if (state.turnPresses !== before.turnPresses)
                    latestTurn.current();
            }),
        [],
    );

    //  The aim: the pointer's place, or the screen's middle while the
    //  camera holds the cursor; a still left click acts. The right button
    //  is the wheel's (`WheelPresses.tsx`).
    useEffect(() => {
        let down: PlayPress | null = null;
        const toLocal = (event: PointerEvent) => {
            const rect = canvas.getBoundingClientRect();
            pointer.current = {
                x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
                y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
                isSet: true,
            };
        };
        const move = (event: PointerEvent) => {
            if (event.pointerType !== "touch") toLocal(event);
        };
        const press = (event: PointerEvent) => {
            const picker = useBuildWheel.getState();
            down = isPickerOpen(picker)
                ? null
                : {
                      x: event.clientX,
                      y: event.clientY,
                      button: event.button,
                      opens: picker.opens,
                  };
        };
        const release = (event: PointerEvent) => {
            const start = down;
            down = null;
            const picker = useBuildWheel.getState();
            if (
                !isPlayClick(
                    start,
                    { x: event.clientX, y: event.clientY },
                    { isOpen: isPickerOpen(picker), opens: picker.opens },
                )
            )
                return;
            toLocal(event);
            if (event.pointerType === "touch") return;
            if (start?.button === 0) latest.current();
        };
        canvas.addEventListener("pointermove", move);
        canvas.addEventListener("pointerdown", press);
        canvas.addEventListener("pointerup", release);
        return () => {
            canvas.removeEventListener("pointermove", move);
            canvas.removeEventListener("pointerdown", press);
            canvas.removeEventListener("pointerup", release);
        };
    }, [canvas, world]);

    //  Where the piece goes, or what the hammer takes down: read afresh
    //  when the aim or the hand changed, judged again on a cadence while
    //  they stand still, and kept between, so a still frame builds nothing.
    //  `force` reads and judges at once, for a press.
    const update = useRef<(force: boolean) => void>(() => undefined);
    update.current = (force: boolean) => {
        const ghost = ghostRef.current;
        if (!ghost) return;
        const state = useHammer.getState();
        const next = aimed.current;
        const player = readLocalPlayer(world);
        if (!player) {
            ghost.visible = false;
            next.cell = null;
            next.target = null;
            next.refused = null;
            next.isShown = false;
            judged.current.hit = unaimed;
            if (state.isAimed || state.turnable)
                useHammer.setState({ isAimed: false, turnable: null });
            return;
        }
        if (isCursorCaptured(canvas)) ndc.set(0, 0);
        else if (pointer.current.isSet)
            ndc.set(pointer.current.x, pointer.current.y);
        else ndc.set(0, 0);
        raycaster.setFromCamera(ndc, camera);
        from.copy(raycaster.ray.origin);
        direction.copy(raycaster.ray.direction);
        rayOptions.ignore.length = 0;
        if (character) rayOptions.ignore.push(character);
        const hit =
            state.mode === HammerMode.Remove
                ? castTakeDownRay(world)
                : castRay(world, rayOptions);
        now.hit = hit?.entity ?? null;
        if (hit) {
            now.point.copy(hit.point);
            now.normal.copy(hit.normal);
        }
        //  The hand as the store holds it now, which a press may meet
        //  before the view draws it.
        const inHand = state.piece;
        now.piece = inHand;
        now.mode = state.mode;
        now.variant = readVariant(inHand, state.facing);
        //  A fronted piece faces the player before the player's turns.
        now.quarterTurns =
            hit && state.mode === HammerMode.Build && frontedPieces.has(inHand)
                ? (readTurnsToward(camera.position, hit.point) +
                      state.quarterTurns) &
                  3
                : state.quarterTurns;
        const last = judged.current;
        const step = force
            ? AimStep.Aim
            : readAimStep(last, now, clock.elapsedTime);
        //  The room's state is watched every frame while an answer is on
        //  its way or a refusal is kept, so a change between two
        //  judgements still counts, and lifts the refusal at once.
        const isRoomChanged =
            (pending.current.size > 0 ||
                roomRefusals.current.entries.size > 0) &&
            observeRoom(roomRefusals.current, readRoomStamp(world));
        if (step === AimStep.Keep && !isRoomChanged) {
            showTurnable(player, false);
            return;
        }
        last.atSeconds = clock.elapsedTime;
        //  A door's doorway can stand up, or take its door, under an aim
        //  that has not moved, so its judgement aims again.
        const isDoorAim =
            now.piece === HomePiece.Door && now.mode === HammerMode.Build;
        if (step === AimStep.Judge && isDoorAim) aimAt(hit);
        if (step === AimStep.Aim) {
            last.hit = now.hit;
            last.point.copy(now.point);
            last.normal.copy(now.normal);
            last.from.copy(from);
            last.direction.copy(direction);
            last.piece = now.piece;
            last.mode = now.mode;
            last.quarterTurns = now.quarterTurns;
            last.variant = now.variant;
            aimAt(hit);
        }
        //  The judgement, of the aim as last read. A door goes only into
        //  the doorway the aim found (`aimAt`).
        if (next.cell && next.piece === HomePiece.Door) {
            next.refused = next.target
                ? findDoorFitRefusal(world, player, next.target)
                : doorFitsRefusal;
        } else if (next.cell) {
            judgedRequest ??= {
                player,
                piece: homePieces[next.piece],
                cell: next.cell,
                quarterTurns: next.quarterTurns,
                variant: next.variant,
            };
            judgedRequest.player = player;
            judgedRequest.piece = homePieces[next.piece];
            judgedRequest.cell = next.cell;
            judgedRequest.quarterTurns = next.quarterTurns;
            judgedRequest.variant = next.variant;
            next.refused = findHomePlaceRefusal(world, judgedRequest);
        } else if (next.target) {
            //  The piece as it stands now: a turn moves it under an aim
            //  that has not moved.
            const placed = next.isPiece
                ? readPlacedFromEntity(next.target)
                : null;
            if (placed) standOver(ghost, placed);
            next.refused = !next.isPiece
                ? notAPiece
                : next.mode !== HammerMode.Remove
                  ? null
                  : placed?.piece === HomePiece.Door
                    ? findDoorOutRefusal(world, player, next.target)
                    : findRemoveRefusal(world, player, next.target, false);
        } else next.refused = null;
        ghost.visible = next.isShown;
        //  The room's refusal stays on the intent it answered, while the
        //  room's state stands as it was, for a few seconds.
        const standing =
            roomRefusals.current.entries.size > 0
                ? readStandingRefusal(
                      roomRefusals.current,
                      next,
                      clock.elapsedTime,
                  )
                : null;
        const refusalLine = next.refused
            ? readLine(next.refused, readPieceAllowance(world)?.placed)
            : standing;
        //  A piece that may not come down wears the refusal's red, as a
        //  spot a piece may not stand does.
        const isBuild = next.mode === HammerMode.Build;
        const look = refusalLine
            ? looks.refused
            : isBuild
              ? looks.free
              : looks.removing;
        (isBuild ? preview : removing).wear(look);
        through.wear(look);
        outline.color.copy(look.rim);
        flat.color.copy(refusalLine ? looks.refused.color : looks.free.color);
        flat.opacity = 0.8;
        const isAimed = next.cell !== null || next.target !== null;
        const isPending = readIsPending(next);
        if (
            state.refusalLine !== refusalLine ||
            state.isAimed !== isAimed ||
            state.isPending !== isPending
        )
            useHammer.setState({ refusalLine, isAimed, isPending });
        showTurnable(player, force);
    };

    /** Reads where the piece goes for `hit`, or what it takes down, and
     *  stands the preview there. */
    const aimAt = (hit: ReturnType<typeof castRay>) => {
        const ghost = ghostRef.current;
        if (!ghost) return;
        const next = aimed.current;
        next.mode = now.mode;
        next.piece = now.piece;
        next.variant = now.variant;
        next.cell = null;
        next.quarterTurns = now.quarterTurns;
        next.target = null;
        next.isPiece = false;
        next.isShown = false;
        let shown: { kind: HomePiece; entity: Entity } | null = null;
        const feet = character?.get(TransformTrait)?.position;
        const doorway =
            now.mode === HammerMode.Build &&
            now.piece === HomePiece.Door &&
            feet
                ? findAimedDoorway(world, {
                      line: { from, direction, maxDistance: aimDistance },
                      feet,
                      hit: hit && {
                          distance: hit.distance,
                          entity: hit.entity,
                          isTerrain:
                              !hit.entity.has(PieceTrait) &&
                              isTerrainHit(
                                  hit.distance,
                                  hit.entity,
                                  readTerrainMeet(world),
                              ),
                      },
                  })
                : null;
        const standing = doorway ? readPlacedFromEntity(doorway) : null;
        if (doorway && standing) {
            //  The door stands as it would in the doorway the aim found,
            //  with the doorway's face and turn.
            next.cell = standing.cell;
            next.quarterTurns = standing.quarterTurns;
            next.variant = readPieceFacing(
                doorway.get(PieceTrait)?.variant ?? "",
            );
            next.target = doorway;
            next.isPiece = true;
            standOver(ghost, { ...standing, piece: HomePiece.Door });
            next.isShown = true;
        } else if (hit) {
            const metPiece = hit.entity.has(PieceTrait) ? hit.entity : null;
            if (now.mode === HammerMode.Build) {
                const placed = metPiece ? readPlacedFromEntity(metPiece) : null;
                const aim = aimPiece(
                    now.piece,
                    {
                        point: hit.point,
                        normal: hit.normal,
                        deck:
                            placed &&
                            pieceShapes[placed.piece].kind === PieceKind.Deck
                                ? placed
                                : null,
                        wall:
                            placed && pieceShapes[placed.piece].isLoadBearing
                                ? placed
                                : null,
                        isGround:
                            metPiece === null &&
                            isTerrainHit(
                                hit.distance,
                                hit.entity,
                                readTerrainMeet(world),
                            ),
                    },
                    now.quarterTurns,
                    (x, z) => findGroundHeight(world, { x, z }),
                );
                next.cell = aim.cell;
                next.quarterTurns = aim.quarterTurns;
                const [x, y, z] = readPieceCentre({
                    piece: now.piece,
                    cell: aim.cell,
                    quarterTurns: aim.quarterTurns,
                });
                ghost.position.set(x, y, z);
                ghost.quaternion.copy(
                    turn.setFromAxisAngle(
                        up,
                        (aim.quarterTurns & 3) * (Math.PI / 2),
                    ),
                );
                next.isShown = true;
            } else if (metPiece) {
                next.target = metPiece;
                const placed = readPlacedFromEntity(metPiece);
                next.isPiece = placed !== null;
                if (placed) {
                    standOver(ghost, placed);
                    shown = { kind: placed.piece, entity: metPiece };
                }
                next.isShown = placed !== null;
            }
        }
        if (now.mode === HammerMode.Remove)
            setAimedPiece((was) =>
                was?.entity === shown?.entity ? was : shown,
            );
    };

    useFrame(() => update.current(false));

    return (
        <group ref={ghostRef} visible={false}>
            {Models && <Models preview={dress} poseOf={poseOf} />}
            {Models && <Models preview={dressThrough} poseOf={poseOf} />}
            {Models && !isBuilding && (
                <Models preview={dressOutline} poseOf={poseOf} />
            )}
            {arrow && (
                <mesh
                    geometry={chevron}
                    material={flat}
                    position={[arrow.x, chevronLift, arrow.z]}
                    rotation-y={(arrow.turns * Math.PI) / 2}
                />
            )}
        </group>
    );
}

/** Stands the take-down's copy of a piece over `placed` as it stands. */
function standOver(ghost: Group, placed: PlacedPiece) {
    const [x, y, z] = readPieceCentre(placed);
    ghost.position.set(x, y, z);
    ghost.quaternion.setFromAxisAngle(
        up,
        (placed.quarterTurns & 3) * (Math.PI / 2),
    );
}

/** The variant a placement names: the facing for a faced piece, none
 *  for the rest. */
export function readVariant(
    piece: (typeof palette)[number],
    facing: ReturnType<typeof useHammer.getState>["facing"],
): string {
    return homePieces[piece].piece.variants[facing] !== undefined ? facing : "";
}

/** The preview's materials once they have landed. */
let landed: typeof HammerDraw | undefined;
let loading: Promise<typeof HammerDraw> | undefined;

/** Fetches the preview's materials, once a page. */
export function loadHammerDraw() {
    loading ??= import("./HammerDraw").then((draw) => (landed = draw));
    return loading;
}

/** The preview's materials did not load, so the hammer can neither show
 *  nor place a piece, and the page stops on the game's failure screen,
 *  whose button reloads it: a browser keeps a failed import's answer for
 *  the page's life, so only a reload tries it again. */
export class HammerDrawLoadError extends Error {
    constructor(cause: unknown) {
        super(
            "The hammer could not load its code. Reload the page to try again.",
            { cause },
        );
        this.name = "HammerDrawLoadError";
    }
}

/** The preview's materials, fetched once a page when the hammer first
 *  comes out, or undefined while they are on their way. Never at the
 *  page's start: a fetch there doubled a staged play session's lead over
 *  its room, to 2 s, past which the room refused every hotbar select. */
function useHammerDraw() {
    const [draw, setDraw] = useState(landed);
    const [failure, setFailure] = useState<unknown>();
    useEffect(() => {
        let isMounted = true;
        loadHammerDraw().then(
            (loaded) => isMounted && setDraw(loaded),
            (error: unknown) => isMounted && setFailure(error),
        );
        return () => {
            isMounted = false;
        };
    }, []);
    if (failure !== undefined) throw new HammerDrawLoadError(failure);
    return draw;
}

/** The hammer's preview, mounted while it is out. It holds the click from
 *  the moment it comes out, so a click while its materials are still on
 *  their way is no world action, and says so in its line. */
export function HomeTool() {
    const world = useWorld();
    const draw = useHammerDraw();
    useEffect(() => registerClickClaim(world, () => true), [world]);
    useEffect(() => {
        useHammer.setState({ isLoading: !draw });
        return () => useHammer.setState({ isLoading: false });
    }, [draw]);
    return <InCanvas>{draw && <Ghost draw={draw} />}</InCanvas>;
}
