import { createPortal, useThree } from "@react-three/fiber";
import {
    Fragment,
    type ReactNode,
    Suspense,
    useCallback,
    useLayoutEffect,
    useMemo,
    useRef,
} from "react";
import { Euler, type Group, MathUtils, Quaternion, Vector3 } from "three";
import {
    characterMotion,
    ControlledTrait,
    type Entity,
    HumanoidSocket,
    ModelView,
    NearCameraFade,
    PoseState,
    PoseTrait,
    readField,
    readLocalPlayer,
    readModelBounds,
    useAfterPose,
    useTrait,
    useWorld,
    type EntityViewProps,
    type World,
} from "@spawnite/engine";
import { Material } from "../gathering/resources";
//  The pack's models, registered with their painted materials.
import "../models";
import { PackLoadTrait } from "../pvp/pack";
import { lanternHookNode, PackLantern } from "../lantern/PackLantern";
import { useOutfitLook } from "../outfits/useOutfitLook";
import { packFadeBand } from "./packFade";
import { useSocket } from "./useSocket";

/** Metres the foot of the pack's models hangs under the back's socket,
 *  which stands on the back's surface at the chest: the rucksack then
 *  rests from the belt to the shoulders' line, its load slung under it. */
const footDrop = 0.44;
/** Metres the pack sits in toward the chest from the back's socket, so
 *  its back panel rests on the coat, where the socket's surface stood it
 *  a hand off it. */
const lean = 0.04;

/** A point of the pack's models, in their own axes, in the back socket's
 *  axes at rest: the view's half turn cancels the one `ModelView` gives a
 *  model, so only the drop and the lean move it. */
export function readPackPoint(point: Vector3) {
    return new Vector3(point.x, point.y - footDrop, point.z - lean);
}

/** The lantern hook's seat in the back socket's axes at rest, where the
 *  lantern's bail hangs: over his left shoulder, behind his back and
 *  head. The rucksack's file keeps it as its `lantern-hook` node, which
 *  `models/pack_kit.py` places, and a test holds the two together. */
export const lanternHookSeat = readPackPoint(new Vector3(-0.321, 0.713, 0.17));

/** Seconds the straps' spring swings over, and its damping ratio: 4 Hz
 *  and critically damped, so the pack rides the back as one body and
 *  settles with no rebound. A 2.2 Hz, 2 cm sway read as a sloppy
 *  spring. Arc Raiders' packs ride the back with almost no swing. */
const packSwayPeriodSeconds = 0.25;
const packSwayDampingRatio = 1;
const swayFrequency = (2 * Math.PI) / packSwayPeriodSeconds;
/** The straps' stiffness, per second squared, and their damping, per
 *  second, from the period and the ratio. */
export const packSwayStiffness = swayFrequency ** 2;
const packSwayDamping = 2 * packSwayDampingRatio * swayFrequency;
/** Metres the pack may move from its place against the back, on each of
 *  the back's axes, as straps give: the drawn sway eases toward it, and
 *  the spring's own state stops at twice it. 3 mm, a give no player reads
 *  as a second motion; 2 cm lagged each step. */
export const maxPackSway = 0.003;
/** Metres the pack may press into the back, along the back's -z: the
 *  coat and the canvas give that much, and no more, before the pack would
 *  sink into him. */
const maxPackPress = 0.002;
/** Metres from the shoulders' straps to the pack's middle, the lever a
 *  sway tips it about. */
const swayLever = 0.45;
/** Metres the pack lags up a footfall for each radian its foot swings out
 *  from his back: a pack hung from the straps, with no hip belt, rides up
 *  as the body drops and kicks its foot out, about 8 degrees at 4 cm. */
const kickLever = 0.3;
/** Metres over the back's socket where the straps hold the pack's top,
 *  the point it tips about, so a swing carries its foot out and never its
 *  top into him. */
const strapHeight = 0.3;

//  ponytail: the straps ride the shoulders, but the engine hangs a socket
//  from one bone, the chest, which no breath lifts. So the pack reads the
//  shoulders itself here. A socket weighted over several bones, as Unity's
//  Multi-Parent Constraint places one, would carry it; deleting
//  this lift is then the declarations below, `strapAt`, and the
//  `strapLift` ref and its lines in `Pack`.
/** Metres the upper arms' heads stand over the back's socket, their mean,
 *  at the out-breath of his standing idle with empty hands, read with
 *  `spawnite play body --bone LeftArm,RightArm --relative-to back`: where
 *  the pack hung before the lift. The breath raises them about 3 cm. */
export const strapRestHeight = 0.196;
/** Metres the straps lift the pack at most, either way, so one arm raised
 *  alone lifts it by half its rise, and nothing throws it. */
export const maxStrapLift = 0.03;

/** Metres the straps lift the pack, from the heights of the upper arms'
 *  heads over the back's socket: the mean of their rise, capped. */
export function readStrapLift(leftHeight: number, rightHeight: number) {
    const rise = (leftHeight + rightHeight) / 2 - strapRestHeight;
    return Math.min(maxStrapLift, Math.max(-maxStrapLift, rise));
}

/** Seconds the lift eases over: it keeps 83% of a breath's 3.75 s rise
 *  and a quarter of a stride's arm pump at 1.5 Hz, so the pack still rides
 *  a jog and a sprint as one body with the back, and never jumps a frame. */
const strapLiftSeconds = 0.4;

/** The lift `lift` eased toward `target` over `seconds` of frame. */
export function easeStrapLift(lift: number, target: number, seconds: number) {
    return MathUtils.damp(lift, target, 1 / strapLiftSeconds, seconds);
}

/** Metres the pack slides up his back once he is crouched, in the back
 *  socket's axes. Crouched, his trunk leans forward and the pack's foot
 *  stands far behind him, so it rides up toward his shoulders as a pack
 *  hung from them does when its wearer bends, its back panel sliding
 *  along the coat. Measured on the drawn body: 0.1 m brings the
 *  crouched rucksack from 0.53 to 0.49 m behind his axis, against 0.39
 *  standing, with the panel 7 mm deeper in the coat than standing; a move
 *  toward his axis sinks it about as far as it moves. */
export const crouchedSeat = new Vector3(0, 0.1, 0);

/** Whether `pose` is one of the crouch's poses with no gun raised, which
 *  the seat follows. A raised gun keeps the standing seat: a rifle's stock
 *  shouldered on the crouched back-right step reached 5.4 cm into the
 *  seated pack against 1.4 at the standing seat. */
export function isCrouchedPose(
    pose: { state: PoseState; isRaised: boolean } | undefined,
) {
    if (!pose || pose.isRaised) return false;
    return (
        pose.state === PoseState.CrouchIdle ||
        pose.state === PoseState.CrouchWalk
    );
}

/** The crouch's share of the seat after `seconds` more of frame, moving
 *  at the stance fade's pace toward 1 crouched and 0 standing, from where
 *  it stands, so a crouch let go mid-fade turns back without a jump. A
 *  share not yet read, NaN, is a body first drawn: it starts at its seat,
 *  as a page that meets him already crouched draws his clips. */
export function stepCrouchShare(
    share: number,
    isCrouched: boolean,
    seconds: number,
    fadeSeconds = characterMotion.stanceFadeSeconds,
) {
    if (fadeSeconds <= 0 || Number.isNaN(share)) return isCrouched ? 1 : 0;
    const step = seconds / fadeSeconds;
    return isCrouched ? Math.min(1, share + step) : Math.max(0, share - step);
}

/** The seat drawn for the crouch's `share`, eased in and out as the
 *  engine eases the stance's clips, so the pack moves with his body. */
export function readCrouchSeat(share: number, out = new Vector3()) {
    return out
        .copy(crouchedSeat)
        .multiplyScalar(MathUtils.smoothstep(share, 0, 1));
}

/** Radians the pack tips at most about the straps, eased toward and never
 *  past, about a degree, which carries its foot 1.3 cm out at most: 7
 *  degrees read as the pack swinging on its own. */
const maxTiltRadians = 0.017;

/** The pack's outer corners against his back, in the back socket's axes,
 *  metres: its width with a side's pot or tin and its top and foot, with a
 *  few centimetres spare. */
const packCorners = [-0.3, 0.3].flatMap((x) =>
    [0.32, -0.45].map((y) => new Vector3(x, y, 0)),
);

const strapPoint = new Vector3();
const cornerMoved = new Vector3();
const tilt = new Euler();

/** The pack's place and turn in the back socket's axes for its drawn sway
 *  `offset`: it rides the offset and tips about the straps, out from his
 *  back as it swings back and as it lags up a footfall, and never in, so
 *  only the offset's own centimetre presses it into him. */
export function readPackPose(offset: Vector3) {
    const pitch =
        Math.min(0, -offset.z / swayLever) - Math.max(0, offset.y) / kickLever;
    const roll = offset.x / swayLever;
    //  The whole tip eased toward its most, so a swing both ways at once
    //  tips no further than one way alone.
    const tip = Math.sqrt(pitch * pitch + roll * roll);
    const share =
        tip > 0 ? (maxTiltRadians * Math.tanh(tip / maxTiltRadians)) / tip : 1;
    const rotation = new Quaternion().setFromEuler(
        tilt.set(pitch * share, 0, roll * share),
    );
    //  About the straps: the offset, plus where the turn leaves the straps.
    strapPoint.set(0, strapHeight, 0);
    const position = offset
        .clone()
        .add(strapPoint)
        .sub(strapPoint.applyQuaternion(rotation));
    //  A tip both ways at once carries a corner of the pack a little in,
    //  so the pack stands out by as much as its corners pass the press.
    let deepest = 0;
    for (const corner of packCorners) {
        const moved = cornerMoved
            .copy(corner)
            .applyQuaternion(rotation)
            .add(position);
        deepest = Math.min(deepest, moved.z - corner.z);
    }
    position.z += Math.max(0, -maxPackPress - deepest);
    return { position, rotation };
}
/** Seconds the back's measured speed eases over, and the hardest push
 *  the straps take, metres a second squared: a run's step pushes about 9
 *  and a start about 25, cut to 15 so a start swings the pack out within
 *  its cap rather than to it; a body the room corrects moves faster than
 *  either for a frame. */
const speedEaseSeconds = 0.04;
const maxPush = 15;
/** A frame this many times the page's usual frame, such as a hitch, or
 *  a correction's snap inside one, pushes the pack nothing: a page that
 *  draws slowly all the time still sways at its own pace. */
const hitchShare = 3;
/** Seconds the usual frame's measure eases over. */
const frameEaseSeconds = 0.5;
/** The spring's longest step, seconds: a slow page's frame is cut into
 *  steps no longer, so the spring settles alike at any frame rate. */
const swayStepSeconds = 1 / 120;

/** The pack's place against the back and how fast it moves, metres and
 *  metres a second, in the back socket's axes. */
export interface PackSway {
    offset: Vector3;
    rate: Vector3;
}

/** Steps the pack's `sway` over `seconds` under `acceleration`, the body's
 *  own in the back socket's axes, metres a second squared: a damped spring
 *  the body's acceleration drives, as the lantern's swing on its hook is, so the
 *  pack lags each rise and fall of the stride and swings on at a stop. */
export function stepPackSway(
    sway: PackSway,
    acceleration: Vector3,
    seconds: number,
) {
    const steps = Math.max(1, Math.ceil(seconds / swayStepSeconds));
    const step = seconds / steps;
    const { offset, rate } = sway;
    for (let index = 0; index < steps; index++)
        for (const axis of ["x", "y", "z"] as const) {
            rate[axis] +=
                (-packSwayStiffness * offset[axis] -
                    packSwayDamping * rate[axis] -
                    acceleration[axis]) *
                step;
            offset[axis] += rate[axis] * step;
            if (Math.abs(offset[axis]) > 2 * maxPackSway) {
                offset[axis] = Math.sign(offset[axis]) * 2 * maxPackSway;
                rate[axis] = 0;
            }
        }
    return sway;
}

/** The sway drawn for the spring's `metres` on `axis`: nearly itself
 *  while small, easing toward `maxPackSway` and never past it, so a hard
 *  push swings the pack out and back rather than stopping it at a limit;
 *  into the back, along -z, toward `maxPackPress`. */
export function easePackSway(metres: number, axis: "x" | "y" | "z" = "x") {
    const cap = axis === "z" && metres < 0 ? maxPackPress : maxPackSway;
    return cap * Math.tanh(metres / cap);
}

/** The pack's spring and what it reads of the body: the root's last place
 *  in the world, the hips' last place in the root's axes, the body's
 *  speed in the world, and the page's usual frame, in seconds. */
export interface PackFollow extends PackSway {
    last: Vector3;
    lastLocal: Vector3;
    speed: Vector3;
    frameSeconds: number;
    isStarted: boolean;
}

/** A pack at rest against a back it has not yet read. */
export function createPackSway(): PackFollow {
    return {
        offset: new Vector3(),
        rate: new Vector3(),
        last: new Vector3(),
        lastLocal: new Vector3(),
        speed: new Vector3(),
        frameSeconds: 0,
        isStarted: false,
    };
}

const backSpeed = new Vector3();
const backTurn = new Quaternion();
const push = new Vector3();
const rootUnturn = new Quaternion();
const local = new Vector3();
const localMove = new Vector3();

/** The body as one frame draws it, which `followBack` reads. */
export interface FollowBackOptions {
    /** The hips' place in the world this frame, whose travel pushes the
     *  pack: the stride's rise and fall, a start, a stop and a jump. */
    at: Vector3;
    /** The model root's place in the world this frame. */
    root: Vector3;
    /** The model root's turn in the world this frame: the body's turn
     *  about it pushes nothing, so a look turn in place leaves the pack
     *  at rest, as a strapped pack turns with the torso as one body. */
    rootTurn: Quaternion;
    /** The back's turn in the world this frame, the axes the pack sways
     *  in. */
    turn: Quaternion;
    /** The frame's length. */
    seconds: number;
}

/** Steps the pack's `sway` over one frame of the body's travel. */
export function followBack(
    sway: PackFollow,
    { at, root, rootTurn, turn, seconds }: FollowBackOptions,
) {
    if (seconds <= 0) return sway;
    //  The hips in the root's axes, so the root's turn drops out of their
    //  move: the root's travel, plus their own move turned to the world.
    rootUnturn.copy(rootTurn).invert();
    local.subVectors(at, root).applyQuaternion(rootUnturn);
    if (!sway.isStarted) sway.frameSeconds = seconds;
    //  A first frame, or one far longer than the page's usual, says nothing
    //  of how the body moved within it: the pack swings on with no push
    //  rather than pop.
    const isHitch = !sway.isStarted || seconds > hitchShare * sway.frameSeconds;
    sway.isStarted = true;
    if (isHitch) push.set(0, 0, 0);
    else {
        //  The body's speed, eased over a few hundredths of a second, so a
        //  correction's snap of the body reads as no push.
        localMove.subVectors(local, sway.lastLocal).applyQuaternion(rootTurn);
        backSpeed
            .subVectors(root, sway.last)
            .add(localMove)
            .divideScalar(seconds);
        backSpeed.lerpVectors(
            sway.speed,
            backSpeed,
            1 - Math.exp(-seconds / speedEaseSeconds),
        );
        //  The change of speed, in the back's own axes.
        push.subVectors(backSpeed, sway.speed).divideScalar(seconds);
        push.applyQuaternion(backTurn.copy(turn).invert());
        push.clampLength(0, maxPush);
        sway.speed.copy(backSpeed);
    }
    //  Every frame moves the usual one, a long one too, so a page whose
    //  frames slow and stay slow is read at its new pace within a few.
    sway.frameSeconds +=
        (seconds - sway.frameSeconds) *
        (1 - Math.exp(-seconds / frameEaseSeconds));
    sway.last.copy(root);
    sway.lastLocal.copy(local);
    return stepPackSway(sway, push, Math.min(seconds, 0.1));
}

const hipsAt = new Vector3();
const rootAt = new Vector3();
const rootWorldTurn = new Quaternion();
const drawnSway = new Vector3();
const strapAt = new Vector3();
const backWorldTurn = new Quaternion();
const seatAt = new Vector3();

/** A model the pack draws, each built on the rucksack's origin by its own
 *  script under `models/`. */
export enum PackModel {
    /** The rucksack, its pouch, its bedroll and the lantern's hook: the
     *  pack, empty. */
    Rucksack = "pack-rucksack",
    Timber = "pack-timber",
    Ember = "pack-ember",
}

/** The models a pack draws with `kinds` of cargo aboard: the rucksack,
 *  then the wood's load slung under it, and the ember's tin on its
 *  side, so the pack shows what is carried and never
 *  how much. */
export function readPackModels(kinds: readonly Material[]): PackModel[] {
    const models = [PackModel.Rucksack];
    if (kinds.includes(Material.Wood)) models.push(PackModel.Timber);
    if (kinds.includes(Material.Ember)) models.push(PackModel.Ember);
    return models;
}

/** The rucksack's far level: its outline on a keeper's back in 648 of
 *  its 10,152 triangles, its vents whole, in its one slot. */
export const packFarModel = "pack-rucksack-far";

/** Metres from the camera, under the engine camera's default 50 degree
 *  lens, past which another keeper's rucksack draws its far level: where
 *  matched frames show its outline as the near level's. Under
 *  the game's own 59 degree lens that is about 25 m. */
export const packFarMetres = 30;
/** Metres either side of it that a pack keeps the level it has, so one
 *  at the edge does not flick as its keeper or the camera bobs. */
export const packFarBand = 0.5;
/** Seconds between a pack's reads of its level. Each pack's first read
 *  falls at its own share of it, so a room's packs spread their reads. */
const packLevelSeconds = 0.25;
/** The half tangent of the lens the far distance is set under. */
const referenceHalfTangent = Math.tan(MathUtils.degToRad(50) / 2);

/** `metres` from the camera as the distance a pack would stand at to draw
 *  as large under the reference lens: farther under a wider lens, nearer
 *  under an aim's narrower one or a zoom, as three's `LOD` divides by the
 *  zoom. */
export const readPackLensMetres = (
    metres: number,
    fovDegrees: number,
    zoom: number,
) =>
    (metres * Math.tan(MathUtils.degToRad(fovDegrees) / 2)) /
    referenceHalfTangent /
    zoom;

/** Whether a pack wants its far level at `lensMetres`, from whether it
 *  wanted it before: past the band's far edge, or still past its near
 *  edge. */
export const isFarPackLevel = (wasFar: boolean, lensMetres: number) =>
    lensMetres > packFarMetres + (wasFar ? -packFarBand : packFarBand);

/** Whether a pack shows its far level, from the level it shows, the one
 *  it wants and which have loaded: the wanted one once its model has
 *  loaded, else the shown one while it can draw, else whichever can, so a
 *  pack never shows an empty level while the other could draw. Only a pack
 *  known to be another keeper's, `mayBeFar`, ever shows the far level: the
 *  local keeper's own, or one whose owner is not read yet, shows near even
 *  while only the far model has loaded. */
export function isShownPackFar(
    isFar: boolean,
    wantsFar: boolean,
    isNearLoaded: boolean,
    isFarLoaded: boolean,
    mayBeFar: boolean,
) {
    if (!mayBeFar) return false;
    const isLoaded = (far: boolean) => (far ? isFarLoaded : isNearLoaded);
    if (isLoaded(wantsFar)) return wantsFar;
    if (isLoaded(isFar)) return isFar;
    return isLoaded(!isFar) ? !isFar : isFar;
}

/** Whether `entity` is the local player's own character, which never
 *  draws its far level, or undefined before the page knows its player. */
const isOwnPack = (world: World, entity: Entity) => {
    const player = readLocalPlayer(world);
    return player === undefined
        ? undefined
        : readField(entity, ControlledTrait, "controller") === player;
};

const cameraAt = new Vector3();

interface PackPieceProps {
    name: string;
    /** What mounts once the model has loaded, in its boundary. */
    children?: ReactNode;
}

/** One of the pack's models at the rucksack's origin. `ModelView` stands
 *  a model on its lowest point, and each model's lowest point is above the
 *  origin, so it is lifted back by as much. Instanced: every
 *  character's pack piece of one model draws in one draw. */
function PackPiece({ name, children }: PackPieceProps) {
    return (
        <group position-y={readModelBounds(name)?.min[1] ?? 0}>
            <ModelView name={name} instanced>
                {children}
            </ModelView>
        </group>
    );
}

/** Calls `onLoaded` with true while it stays mounted and false as it
 *  goes: a `ModelView`'s children mount once its model has loaded. */
function ModelLoaded({ onLoaded }: { onLoaded: (isLoaded: boolean) => void }) {
    useLayoutEffect(() => {
        onLoaded(true);
        return () => onLoaded(false);
    }, [onLoaded]);
    return null;
}

/** The rucksack's models, which fade on the player's own page as the
 *  aim's camera comes in over his shoulder, where they would fill the
 *  frame's lower left. The lantern on its hook is outside
 *  it, so the player's light stays whole and lit. */
function PackFadeGroup({ children }: { children: ReactNode }) {
    return (
        <group name="pack-models">
            <NearCameraFade {...packFadeBand}>{children}</NearCameraFade>
        </group>
    );
}

/** No cargo: the pack of a character that never carried any. */
const noCargo: readonly Material[] = [];

/** The lantern-keeper's rucksack on his back, a prop on the engine's
 *  back socket, so it rides the chest as he walks, runs and turns, and
 *  his lantern on its hook (`lantern/PackLantern.tsx`). Empty, or laden by the kinds of
 *  cargo he carries, as every page reads them from his `PackLoadTrait`. */
export function Pack({ entity }: EntityViewProps) {
    const back = useSocket(entity, HumanoidSocket.Back);
    const kinds = useTrait(entity, PackLoadTrait)?.kinds ?? noCargo;
    //  Its keeper's outfit's rucksack, which every cargo draws on.
    const { rucksack, rucksackFar } = useOutfitLook(entity);
    const swayRef = useRef<Group>(null);
    const sway = useMemo(() => createPackSway(), []);
    const strapLift = useRef(0);
    const crouchShare = useRef(Number.NaN);
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const nearRef = useRef<Group>(null);
    const farRef = useRef<Group>(null);
    //  ponytail: the engine's held copies take no levels, so the
    //  view shows one of the rucksack's two by the camera's distance, with
    //  no cross-fade; the engine's levels lift it.
    const level = useMemo(
        () => ({
            isFar: false,
            wantsFar: false,
            isNearLoaded: false,
            isFarLoaded: false,
            isOwn: undefined as boolean | undefined,
            //  Set at the first read, at its own share of the period.
            wait: Number.NaN,
        }),
        [],
    );
    //  Each level's group shown as the pack's level stands as it mounts,
    //  the far one after a load or a remount too.
    const holdNear = useCallback(
        (group: Group | null) => {
            nearRef.current = group;
            if (group) group.visible = !level.isFar;
        },
        [level],
    );
    const holdFar = useCallback(
        (group: Group | null) => {
            farRef.current = group;
            if (group) group.visible = level.isFar;
        },
        [level],
    );
    //  Shows the level `isShownPackFar` picks.
    const showLevel = useCallback(() => {
        const isFar = isShownPackFar(
            level.isFar,
            level.wantsFar,
            level.isNearLoaded,
            level.isFarLoaded,
            level.isOwn === false,
        );
        if (isFar === level.isFar) return;
        level.isFar = isFar;
        if (nearRef.current) nearRef.current.visible = !isFar;
        if (farRef.current) farRef.current.visible = isFar;
    }, [level]);
    const markNear = useCallback(
        (isLoaded: boolean) => {
            level.isNearLoaded = isLoaded;
            showLevel();
        },
        [level, showLevel],
    );
    const markFar = useCallback(
        (isLoaded: boolean) => {
            level.isFarLoaded = isLoaded;
            showLevel();
        },
        [level, showLevel],
    );
    //  After the body is posed, so the back stands where this frame draws
    //  it; a body posed less often at a distance sways less often too.
    useAfterPose(entity, ({ rawRoot: root, rawHumanBone }, seconds) => {
        const socket = swayRef.current?.parent;
        if (!socket || !swayRef.current) return;
        root.getWorldPosition(rootAt);
        level.wait = Number.isNaN(level.wait)
            ? Math.random() * packLevelSeconds
            : level.wait - seconds;
        if (level.wait <= 0) {
            level.wait = packLevelSeconds;
            const lens = camera as { fov?: number; zoom: number };
            level.isOwn ??= isOwnPack(world, entity);
            level.wantsFar =
                level.isOwn === false &&
                isFarPackLevel(
                    level.wantsFar,
                    readPackLensMetres(
                        rootAt.distanceTo(
                            cameraAt.setFromMatrixPosition(camera.matrixWorld),
                        ),
                        lens.fov ?? 50,
                        lens.zoom,
                    ),
                );
            showLevel();
        }
        //  A body with no hips travels with its root alone.
        const hips = rawHumanBone("hips");
        followBack(sway, {
            at: hips ? hips.getWorldPosition(hipsAt) : rootAt,
            root: rootAt,
            rootTurn: root.getWorldQuaternion(rootWorldTurn),
            turn: socket.getWorldQuaternion(backWorldTurn),
            seconds,
        });
        const { offset } = sway;
        const x = easePackSway(offset.x, "x");
        const z = easePackSway(offset.z, "z");
        const drawn = drawnSway.set(x, easePackSway(offset.y, "y"), z);
        //  Hung from the straps at the shoulders, its foot swings furthest.
        const { position, rotation } = readPackPose(drawn);
        const left = rawHumanBone("leftUpperArm");
        const right = rawHumanBone("rightUpperArm");
        if (left && right)
            strapLift.current = easeStrapLift(
                strapLift.current,
                readStrapLift(
                    socket.worldToLocal(left.getWorldPosition(strapAt)).y,
                    socket.worldToLocal(right.getWorldPosition(strapAt)).y,
                ),
                seconds,
            );
        position.y += strapLift.current;
        //  The pose the body draws, so another player's page slides it as
        //  his body crouches there too.
        crouchShare.current = stepCrouchShare(
            crouchShare.current,
            isCrouchedPose(entity.get(PoseTrait)),
            seconds,
        );
        position.add(readCrouchSeat(crouchShare.current, seatAt));
        swayRef.current.position.copy(position);
        swayRef.current.quaternion.copy(rotation);
    });
    if (!back) return null;
    return createPortal(
        //  The sway's spring, about the back's socket at the straps.
        <group ref={swayRef}>
            {/* The hook's node, riding the pack's sway outside the models'
                fade, so the lantern stays whole and lit as the aim's camera
                fades the pack. The lantern hangs from it through the
                engine's attachment. */}
            <group name={lanternHookNode} position={lanternHookSeat.toArray()}>
                <PackLantern entity={entity} />
            </group>
            {/* The models' load lies along their own +z, behind the back,
                and `ModelView` turns a model half round to face the way
                the engine's models face, so a half turn here cancels it. */}
            <group position={[0, -footDrop, -lean]} rotation-y={Math.PI}>
                <PackFadeGroup>
                    {/* Its own boundary, so the body draws while the pack loads. */}
                    <Suspense fallback={null}>
                        {readPackModels(kinds).map((name) =>
                            name === PackModel.Rucksack ? (
                                <Fragment key={name}>
                                    <group ref={holdNear}>
                                        <PackPiece name={rucksack}>
                                            <ModelLoaded onLoaded={markNear} />
                                        </PackPiece>
                                    </group>
                                    <group ref={holdFar}>
                                        <PackPiece name={rucksackFar}>
                                            <ModelLoaded onLoaded={markFar} />
                                        </PackPiece>
                                    </group>
                                </Fragment>
                            ) : (
                                <PackPiece key={name} name={name} />
                            ),
                        )}
                    </Suspense>
                </PackFadeGroup>
            </group>
        </group>,
        back,
    );
}
