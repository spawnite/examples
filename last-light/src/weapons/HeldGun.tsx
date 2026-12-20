import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Group, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import {
    useCharacter,
    readCurrentClip,
    ClipSlot,
    ShotJudgedEvent,
    useAfterPose,
    useClipClock,
    findSocket,
    HumanoidSocket,
    HeldItem,
    HoldPlacement,
    useClipMark,
    useEvent,
    useLookDaylight,
    useParticles,
    useWorld,
    findAcoustics,
    type EntityViewProps,
    type Entity,
    readDrawnAim,
    findHeldItemSway,
    isRaised,
    readInput,
    type HandGrip,
    type ParticleHandle,
} from "@spawnite/engine";
import {
    closeFingers,
    readHandFingers,
    type HandFingers,
} from "../woodsman/grip";
import {
    aimReleaseSeconds,
    GunFamily,
    keyByWeapon,
    readFamily,
    weaponData,
    WeaponId,
    isGunId,
    isBoltCycled,
} from "./arms";
import { isSprinting } from "@spawnite/engine/sprinting";
import {
    easeLowReady,
    easeShoulder,
    isGunRaised,
    isGunShouldered,
    easeActionShare,
    readEngineHoldShare,
    placeGun,
    readHoldFrame,
    readDrawTravelShare,
    poseArms,
    readArmsRig,
    easeLeftEntry,
    easeLeftReturn,
    isLeftArmPosedByGun,
    isShotInReloadPlay,
    latchShotClose,
    poseLeftArm,
    readLeftGrip,
    readLeftReach,
    type ArmsRig,
    type BodyAxes,
    type GunPose,
    type HoldFrame,
    type LeftReach,
} from "./gunActions";
import {
    readActionBoltTravel,
    readBoltTurn,
    readCarriedRounds,
    readClipSeat,
    keepReloadRounds,
    bolt,
    caseEjectSeconds,
    placeOnBreak,
    readBreakShare,
    readLeftRounds,
    readPlayStartSeconds,
    readPlaySpeed,
    createCasesWatch,
    beginCasesPose,
    noteCasesPose,
    settleCasesClock,
    type CasesWatch,
    createLoadWatch,
    watchLoadClose,
    type LoadWatch,
    type ReloadRounds,
} from "./gunParts";
import { type GunMotion } from "./gunKeys";
import {
    GunAction,
    gunClip,
    gunClips,
    loadedMark,
    readCyclePlay,
} from "./gunClips";
import { readGunSockets, readGunSway } from "./keeperHolds";
import { GunPoseTrait } from "./gunPoses";
import { useGunPage } from "./gunStore";
import { arms } from "./arms.plugin";
import { useSocket } from "../woodsman/useSocket";
import { useShownWeapon } from "./shownWeapon";
import {
    keepBarrel,
    keepBarrelWay,
    markGunShot,
    placeBarrel,
    readGunShot,
    readHands,
    readPageSeconds,
} from "./pageGuns";
import type { GunParts } from "./heldParts";
import { HeldGunModel } from "./HeldGunModel";
import { useGunFinish } from "./gunFinish";
import { readHammerCock } from "./hammer";
import { revolverModel, rifleModel } from "./gunModels";
import { showCarriedRounds } from "./HeldRifle";
import {
    createReloadListen,
    hearHeldReload,
    hearReloadMark,
    playHeardCycle,
    playHeardMechanism,
    playHeardShot,
    type ReloadListen,
} from "./sounds";
import {
    puffGunSmoke,
    readSmokeTakenAtMount,
    smokeRideSeconds,
} from "./gunSmoke";
import spentCase from "../particles/spent-case.json";

//  The weapon in a keeper's hands, each drawn from its own file: the
//  revolver's and the rifle's models. It stands where its hold in
//  `gunHolds.json` puts it, drawn from
//  its holster and put back there, lowered to its low ready while not
//  raised, kicked by each shot, laid over by a reload the room plays and
//  the rifle's rechamber, swayed by breathing and a slow drift, and both
//  hands reach for it over the clips (`gunActions.ts`, the engine's held
//  sway at each gun's sizes in `keeperHolds.ts`);
//  the barrel points where the player's camera aims, and flat ahead for
//  another player. The revolver's
//  top-break opens through its reload, the rifle's bolt runs back and home
//  after each shot. The engine flashes the muzzle each shot, from the
//  gun's registration in `arms.plugin.ts`, and the library's smoke
//  follows the flash (`gunSmoke.ts`).

/** Seconds after a shot the low ready still counts it as just fired:
 *  about the flash's 60 ms. */
const flashSeconds = 0.06;

/** Where each weapon's shot leaves, in its axes with the grip at the
 *  origin, as each weapon's own file says. */
const muzzleAt = keyByWeapon<readonly [number, number, number]>({
    [GunFamily.Revolver]: revolverModel.muzzle,
    [GunFamily.Rifle]: rifleModel.muzzle,
});

//  Written in place each frame.
/** The ear that hears another player's shot, written in place for each. */
const heardBy = new Vector3();
const scratch = {
    root: new Quaternion(),
    flat: new Vector3(),
    aim: new Vector3(),
    world: new Matrix4(),
    onGun: new Vector3(),
    unturn: new Quaternion(),
    inverse: new Matrix4(),
    scale: new Vector3(1, 1, 1),
    unframe: new Quaternion(),
    from: { position: new Vector3(), quaternion: new Quaternion() },
    rightFrom: new Vector3(),
};
const up = new Vector3(0, 1, 0);
const enginePlace = new Vector3();
const engineTurn = new Quaternion();
const engineScale = new Vector3();

/** The arm bones the view and the engine both pose, by side, upper arm,
 *  forearm and hand. */
const armParts = ["upper", "lower", "hand"] as const;
/** Each arm bone's turn as the engine posed it this frame, before the
 *  view's arms, which the engine's share eases them back to. */
const engineArms = {
    right: armParts.map(() => new Quaternion()),
    left: armParts.map(() => new Quaternion()),
};

/** Writes the character's drawn aim into `out`. A remote keeper uses the
 *  aim of their last drawn pose. A character with no aim uses its body's
 *  flat facing. */
export function readAimWay(out: Vector3, root: Object3D, character: Entity) {
    if (readDrawnAim(character, out)) return out;
    root.getWorldQuaternion(scratch.root);
    //  A glTF model faces +z in its own axes, the keeper's among them.
    return out.set(0, 0, 1).applyQuaternion(scratch.root).setY(0).normalize();
}

/** Seconds a change of the gun's action eases over. */
const actionFadeSeconds = 0.2;

/** The revolver's reload, whose left hand loads it. */
const revolverReload = gunClip(WeaponId.Revolver, GunAction.Reload);
/** The reload clip's length in seconds. */
const revolverReloadSeconds =
    gunClips.find(
        ({ gun, action }) =>
            gun === WeaponId.Revolver && action === GunAction.Reload,
    )?.lengthSeconds ?? 0;
/** The rifle's top-up, whose play works the bolt open wherever in the clip
 *  it starts. */
const rifleTopUp = gunClip(WeaponId.Rifle, GunAction.TopUp);
/** Metres from where the left hand reaches to its pinch, along its
 *  fingers, where the round it loads rides, and off its palm. */
const pinchAhead = 0.08;
/** The way the cases leave the open cylinder, in the gun's axes: out of
 *  the chambers' mouths, which face up and back with the break open. */
const revolverCasesWay = new Vector3(0, 0.891, 0.454);
/** How many times the case effect's start is widened, to the cylinder's
 *  chambers, about 1.3 cm round. */
const casesSpread = 13;

/** What the view keeps of one character's gun between frames: the arms
 *  it poses, its low ready, the action's ease, the motion it places the
 *  gun by, and where a shot leaves. */
interface HeldState {
    rig: ArmsRig | null;
    /** How far the gun stands at its low ready, from 0 to 1. */
    low: number;
    /** The gun the last frame placed, null before the first. */
    placedGun: WeaponId | null;
    /** Whether the last frame that placed a gun placed it for the first
     *  time, which the reload's cues read after the pose. */
    isFirstPlaced: boolean;
    /** Whether no camera drew the body on its clocks' last frame, so its
     *  gun's last place is stale: its sounds play from its hand. */
    isHidden: boolean;
    /** The gun the reload's cues last heard, which a body out of view takes
     *  up without a pose to place it. */
    heardGun: WeaponId | null;
    /** How far an action holds the gun, from the engine's hold, from 0
     *  to 1. */
    actionShare: number;
    /** The page's seconds at the last frame posed. */
    frameAt: number;
    action: string | null;
    actionAt: number;
    /** The room's play of the action under way, and the page's seconds
     *  the last action's play began: a shot after it closed that play,
     *  even once the play has ended. */
    play: number | null;
    playAt: number;
    actionSeconds: number;
    axes: BodyAxes;
    pose: GunPose;
    motion: GunMotion;
    /** How far the aim has come in, from 0 to 1, which steadies the sway. */
    aimed: number;
    /** The gun as this frame placed it before its sway, which an action's
     *  ease starts from. */
    unswayed: GunPose;
    /** The barrel's tip as the gun stands this frame, kick and sway
     *  included, where the engine's flash rides (`findBarrel`). */
    barrel: Vector3;
    /** The way the barrel points as the gun stands this frame, which the
     *  flash turns with (`findBarrelDirection`). */
    barrelWay: Vector3;
    isBarrelKept: boolean;
    /** The frame this frame placed the gun and the hand in, which the next
     *  action's ease reads them back in. */
    frame: HoldFrame;
    /** The gun as the action changed, in the frame it stood in, so the
     *  ease starts from where it stood on him as he turns and looks up or
     *  down. */
    from: GunPose;
    right: Vector3;
    /** The right hand as the action changed, in the same frame. */
    rightFrom: Vector3;
    /** How far the page opened the revolver's break ahead of the room's
     *  clip, on the player's own reload, and closes it after one. */
    openAhead: number;
    /** Whether the player's own fire closed the reload the body still
     *  draws, until the room's hold replaces it. */
    isLoadClosed: boolean;
    /** The reload play a shot closed, for the rest of it; null for none. */
    shotClosedPlay: number | null;
    loadWatch: LoadWatch;
    /** The rounds of the reload the body draws, kept with its play. */
    reloadRounds: ReloadRounds;
    /** The page's seconds of the last shot whose case the bolt threw, so
     *  each shot throws one. */
    ejectedAt: number;
    /** The page's seconds of the last shot its smoke took. */
    smokedAt: number;
    /** A revolver's smoke riding its muzzle, and the page's seconds it
     *  started, or null. */
    smokeRide: ParticleHandle | null;
    smokeRideAt: number;
    /** The left hand's fingers, which close on what it loads. */
    leftFingers: HandFingers | null;
    /** The reload's play the view times its opening from, and where in the
     *  clip that play started. */
    playStart: number;
    /** The speed the drawn reload plays its clip at. */
    playSpeed: number;
    /** When the extractor throws the revolver reload's spent cases. */
    casesWatch: CasesWatch;
    /** How many cases a pose found due, from where and which way, thrown
     *  once the frame's clip clock settles it. */
    casesPending: { count: number; at: Vector3; direction: Vector3 };
    /** Where the left hand reaches, how far off its own pose it stands, and
     *  where it last reached in his axes, from the upper chest, which it
     *  comes back to its pose from once a reload closes. */
    leftReach: LeftReach;
    leftShare: number;
    /** How far off its pose the hand still stands on its way back. */
    returnShare: number;
    leftAt: Vector3;
    leftGrip: HandGrip;
    /** How far the break stands open through the reload, from its keys. */
    breakShare: number;
    /** Another player's reload as this page last heard it. */
    reloadListen: ReloadListen;
}

function createHeldState(smokedAt: number): HeldState {
    return {
        rig: null,
        low: 1,
        placedGun: null,
        isFirstPlaced: true,
        isHidden: false,
        heardGun: null,
        actionShare: 0,
        frameAt: -Infinity,
        action: null,
        actionAt: -Infinity,
        play: null,
        playAt: -Infinity,
        actionSeconds: 0,
        axes: {
            chest: new Vector3(),
            right: new Vector3(),
            up: new Vector3(0, 1, 0),
            ahead: new Vector3(),
        },
        pose: { position: new Vector3(), quaternion: new Quaternion() },
        motion: {
            action: null,
            seconds: 0,
            draw: 1,
            lowReady: 1,
            shoulder: 0,
            sinceShotSeconds: Infinity,
        },
        aimed: 0,
        unswayed: { position: new Vector3(), quaternion: new Quaternion() },
        barrel: new Vector3(),
        barrelWay: new Vector3(0, 0, -1),
        isBarrelKept: false,
        frame: { origin: new Vector3(), turn: new Quaternion() },
        from: { position: new Vector3(), quaternion: new Quaternion() },
        right: new Vector3(),
        rightFrom: new Vector3(),
        openAhead: 0,
        isLoadClosed: false,
        shotClosedPlay: null,
        loadWatch: createLoadWatch(),
        reloadRounds: new Map(),
        ejectedAt: -Infinity,
        smokedAt,
        smokeRide: null,
        smokeRideAt: 0,
        leftFingers: null,
        playStart: 0,
        playSpeed: 1,
        casesWatch: createCasesWatch(),
        casesPending: { count: 0, at: new Vector3(), direction: new Vector3() },
        leftReach: {
            point: new Vector3(),
            fingers: new Vector3(),
            palm: new Vector3(),
            pole: new Vector3(),
        },
        leftShare: 0,
        returnShare: 0,
        leftAt: new Vector3(),
        leftGrip: { thumb: 0, index: 0, middle: 0, ring: 0, little: 0 },
        breakShare: 0,
        reloadListen: createReloadListen(),
    };
}

/** The action `entity`'s gun shows now, and the seconds into it: a reload
 *  the body draws on its upper slot, at the body's own seconds into the
 *  clip, else the rifle's rechamber from its last shot, else none. */
/** Where another player's gun sounds from: where this frame placed it, or
 *  on a body no camera draws, whose bones hold their last pose while its
 *  root walks on, its right hand's socket, which the body carries. */
function readHeardPlace(entity: Entity, held: HeldState) {
    if (!held.isHidden) return held.pose.position;
    const hand = findSocket(entity, HumanoidSocket.RightHand);
    return hand ? hand.getWorldPosition(heardPlace) : held.pose.position;
}

const heardPlace = new Vector3();

function readAction(
    entity: Entity,
    gun: WeaponId,
    now: number,
): Pick<GunMotion, "action" | "seconds"> & {
    play: number | null;
    weight: number;
} {
    const current = readCurrentClip(entity, { slot: ClipSlot.UpperBody });
    if (
        current &&
        (current.clip === gunClip(gun, GunAction.Reload) ||
            current.clip === gunClip(gun, GunAction.TopUp))
    )
        return {
            action: current.clip,
            seconds: current.timeSeconds,
            play: current.play,
            weight: current.weight,
        };
    const shot = readGunShot(entity);
    const since = shot && shot.gun === gun ? now - shot.at : Infinity;
    const cycle = readCyclePlay(gun);
    if (cycle && since < weaponData[gun].cycleSeconds)
        return {
            action: cycle.clip,
            seconds: since * cycle.speed,
            play: null,
            weight: 1,
        };
    return { action: null, seconds: 0, play: null, weight: 1 };
}

/** Reaches the left hand of `held`'s body for the revolver's reload over
 *  the pose the body gave it this frame, and closes its fingers. It eases
 *  off that pose over 0.2 s from the play's first drawn frame, however far
 *  in the play stands, and back to it over 0.2 s from where it stood once
 *  the reload closes, however it closes, a shot's hand-over to the engine's
 *  arms included: `isClosed` reaches nothing new, so the hand only comes
 *  back. */
function poseLoadingHand(
    held: HeldState,
    rig: ArmsRig,
    axes: BodyAxes,
    deltaSeconds: number,
    isClosed: boolean,
) {
    const s = scratch;
    const reach = held.leftReach;
    const keyed =
        held.motion.action === revolverReload && !held.isLoadClosed && !isClosed
            ? readLeftReach(reach, held.pose, axes, held.motion) *
              easeLeftEntry(held.frameAt - held.playAt)
            : 0;
    if (keyed > 0) readLeftGrip(held.leftGrip, held.motion);
    //  A reload that closes leaves the hand where it last reached, which
    //  it comes back to its pose from.
    if (keyed < held.leftShare && held.returnShare === 0)
        held.returnShare = held.leftShare;
    held.returnShare = easeLeftReturn(held.returnShare, deltaSeconds);
    let share = keyed;
    if (held.returnShare > keyed) {
        placeAtChest(s.onGun, axes, held.leftAt);
        reach.point.lerpVectors(s.onGun, reach.point, keyed / held.returnShare);
        share = held.returnShare;
    } else held.returnShare = 0;
    held.leftShare = share;
    if (share <= 0) return;
    s.flat.subVectors(reach.point, axes.chest);
    held.leftAt.set(
        s.flat.dot(axes.right),
        s.flat.dot(axes.up),
        s.flat.dot(axes.ahead),
    );
    poseLeftArm(rig, reach, share);
    if (held.leftFingers) {
        const grip = held.leftGrip;
        closeFingers(held.leftFingers, {
            thumb: grip.thumb * share,
            index: grip.index * share,
            middle: grip.middle * share,
            ring: grip.ring * share,
            little: grip.little * share,
        });
    }
}

/** A point `at` in his axes, from the upper chest, into `out`. */
function placeAtChest(out: Vector3, axes: BodyAxes, at: Vector3) {
    return out
        .copy(axes.chest)
        .addScaledVector(axes.right, at.x)
        .addScaledVector(axes.up, at.y)
        .addScaledVector(axes.ahead, at.z);
}

/** Writes into `out` where `place` stands in `frame`. */
function readInFrame(out: Vector3, frame: HoldFrame, place: Vector3) {
    return out
        .subVectors(place, frame.origin)
        .applyQuaternion(scratch.unframe.copy(frame.turn).invert());
}

/** Writes into `out` the place `at` names in `frame`. */
function placeInFrame(out: Vector3, frame: HoldFrame, at: Vector3) {
    return out.copy(at).applyQuaternion(frame.turn).add(frame.origin);
}

/** The name of the group the gun stands in, placed whole, its roll
 *  included, which a test finds it by. */
export const heldGunName = "held-gun";

/** The gun in `entity`'s hand, if any, and the one it puts away. */
export function HeldGun({ entity }: EntityViewProps) {
    const world = useWorld();
    const readThree = useThree((state) => state.get);
    const isLocal = useCharacter() === entity;
    //  The player's own draw shows at once; another player's as the room
    //  streams it. The hatchet takes the hand from its draw to its stow:
    //  the weapon's pose and model stand down, and come back once it hangs
    //  at his hip. A weapon put away stays through its stow.
    const shown = useShownWeapon(entity);
    const { gun } = shown;
    const finish = useGunFinish(entity);
    //  The body's upper chest, which hangs once its model loads: the gun
    //  mounts on a drawn body.
    const body = useSocket(entity, "Spine");
    const groupRef = useRef<Group>(null);
    //  Where the engine places the gun from its held pose, which the gun
    //  hangs under.
    const anchorRef = useRef<Group>(null);
    //  The gun's muzzle, which a revolver's smoke rides.
    const muzzleRef = useRef<Group>(null);
    const particles = useParticles();
    const daylight = useLookDaylight();
    const parts = useMemo<GunParts>(
        () => ({
            hinge: null,
            hammer: null,
            bolt: null,
            clip: null,
            round: null,
        }),
        [],
    );
    const heldRef = useRef<HeldState>(
        createHeldState(readSmokeTakenAtMount(readGunShot(entity))),
    );

    //  Another player's shot, as the room judged it, flashes and cycles
    //  their gun here, and is heard by its distance from where the room
    //  says it left, whatever the gun has done since, its bolt or hammer
    //  after it as the firer hears them. The firer's own page plays its
    //  own from the trigger.
    useEvent(ShotJudgedEvent, ({ record: { shooter, weapon, origin } }) => {
        if (isLocal || !isGunId(weapon)) return;
        if (shooter !== entity) return;
        markGunShot(entity, weapon, readPageSeconds());
        playHeardShot(
            weapon,
            origin,
            readThree().camera.getWorldPosition(heardBy),
            findAcoustics(world),
        );
        playHeardCycle(weapon, origin);
    });

    //  Another player's reload that runs to its end: its last round and its
    //  close, on the clip's mark, which a cut short never reaches.
    //  The gun is the one the play was heard for, so a switch on the frame
    //  the reload ends still plays its end.
    useClipMark(entity, loadedMark, ({ clip, play }) => {
        const held = heldRef.current;
        const cues = hearReloadMark(held.reloadListen, {
            isLocal,
            shown: gun,
            clip,
            play,
            rounds: held.reloadRounds.get(play),
        });
        for (const { sound } of cues)
            playHeardMechanism(sound, readHeardPlace(entity, held));
    });

    //  Another player's reload, heard from their gun as their own trigger
    //  times it, from the play the room runs on their body, on every frame
    //  its clocks move, drawn or not, within the game's clip bound. A
    //  reload the page knows no rounds of loads a full magazine.
    useClipClock(entity, ({ isPosed, isHidden, wasResumed }) => {
        const held = heldRef.current;
        held.isHidden = isHidden;
        //  The throw the frame's ordinary pose found due, which this
        //  callback alone says came back from off the screen.
        const pending = held.casesPending;
        if (
            settleCasesClock(held.casesWatch, { isPosed, isHidden, wasResumed })
        )
            particles.spawn(spentCase, {
                at: pending.at,
                direction: pending.direction,
                count: pending.count,
                scale: casesSpread,
            });
        if (gun === null || isLocal) return;
        const { action, seconds, play, weight } = readAction(
            entity,
            gun,
            readPageSeconds(),
        );
        const rounds = keepReloadRounds(
            held.reloadRounds,
            play,
            entity.get(GunPoseTrait),
        );
        const heard = hearHeldReload(held.reloadListen, {
            isLocal,
            gun,
            clip: action,
            play,
            clipSeconds: seconds,
            rounds: rounds ?? weaponData[gun].rounds.magazine,
            weight,
            //  A gun the body took up out of view starts mid-reload.
            isFirstFrame: isPosed ? held.isFirstPlaced : held.heardGun !== gun,
        });
        held.heardGun = gun;
        for (const { sound } of heard)
            playHeardMechanism(sound, readHeardPlace(entity, held));
    });

    //  The barrel is kept from the first frame that places it, and the
    //  loading hand's reach ends with the gun.
    useEffect(
        () => () => {
            heldRef.current.isBarrelKept = false;
            heldRef.current.leftShare = 0;
            heldRef.current.returnShare = 0;
            heldRef.current.smokeRide?.stop();
            heldRef.current.smokeRide = null;
            keepBarrel(entity, null);
            keepBarrelWay(entity, null);
        },
        [entity, gun],
    );

    useAfterPose(entity, (posed) => {
        const group = groupRef.current;
        const held = heldRef.current;
        const now = readPageSeconds();
        const deltaSeconds = Math.min(0.1, Math.max(0, now - held.frameAt));
        held.frameAt = now;
        beginCasesPose(held.casesWatch);
        if (gun === null) return;
        if (held.rig?.root !== posed.rawRoot) {
            held.rig = readArmsRig(posed);
            held.leftFingers = readHandFingers(posed, "Left");
        }
        const rig = held.rig;
        if (!rig) return;
        //  A gun in one hand leaves the other free, which the view reaches
        //  onto the gun through a reload.
        const isLeftPosed = isLeftArmPosedByGun(gun);
        const anchor = anchorRef.current;
        if (!group || !anchor) return;
        //  The first frame this gun is placed, such as on a page that joins
        //  mid-raise, draws the raise where it stands, with no ease in.
        const isFirstFrame = held.placedGun !== gun;
        held.placedGun = gun;
        //  A new gun keeps nothing of the last one's loading hand, from its
        //  first frame, whenever the gun change's cleanup runs.
        if (isFirstFrame) {
            held.leftShare = 0;
            held.returnShare = 0;
        }
        held.isFirstPlaced = isFirstFrame;
        const s = scratch;
        const axes = held.axes;
        readAimWay(s.aim, posed.rawRoot, entity);
        s.flat.copy(s.aim).setY(0);
        if (s.flat.lengthSq() < 1e-6) s.flat.set(0, 0, -1);
        axes.ahead.copy(s.flat.normalize());
        axes.right.crossVectors(axes.ahead, up).normalize();
        const pitch = Math.asin(Math.min(1, Math.max(-1, s.aim.y)));
        const shot = readGunShot(entity);
        const sinceShotSeconds =
            shot && shot.gun === gun ? now - shot.at : Infinity;
        const { action, seconds, play } = readAction(entity, gun, now);
        held.actionSeconds = seconds;
        //  As many rounds as the room says the reload the body draws loads.
        const reloadRounds = keepReloadRounds(
            held.reloadRounds,
            play,
            entity.get(GunPoseTrait),
        );
        //  Where in the clip the drawn play started, which its opening is
        //  timed from.
        if (action === revolverReload) {
            held.playStart = readPlayStartSeconds(gun, reloadRounds);
            held.playSpeed = readPlaySpeed(gun, reloadRounds);
        } else if (action === rifleTopUp)
            held.playStart = readPlayStartSeconds(gun, reloadRounds, 1);
        //  The player's own reload opens the break before the room's clip
        //  arrives.
        const isPending =
            isLocal &&
            readFamily(gun) === GunFamily.Revolver &&
            readHands(world)[gun].reload !== null;
        if (action !== revolverReload) {
            //  A reload that ends closes the break from where it stood.
            if (held.action === revolverReload)
                held.openAhead = held.breakShare;
            const target = isPending ? 1 : 0;
            held.openAhead +=
                (target - held.openAhead) * Math.min(1, deltaSeconds * 21);
        }
        //  A new play, a new action's or the same clip's again, starts the
        //  span a shot closes; an action that ends keeps it, and so does
        //  the rechamber, which the shot itself starts.
        if (
            action !== null &&
            action !== readCyclePlay(gun)?.clip &&
            (action !== held.action || play !== held.play)
        )
            held.playAt = isFirstFrame ? -Infinity : now;
        held.play = play;
        if (action !== held.action) {
            held.action = action;
            //  On the gun's first placed frame, such as a page that joins
            //  mid-reload, the action stands where it is, with no ease
            //  from a place the gun never stood.
            held.actionAt = isFirstFrame ? -Infinity : now;
            //  From the gun as it last stood with no sway, which the sway
            //  then rides on once, through the ease too, kept on him in the
            //  axes it was placed in, so it turns with him through the
            //  ease.
            const frame = held.frame;
            readInFrame(held.from.position, frame, held.unswayed.position);
            held.from.quaternion
                .copy(frame.turn)
                .invert()
                .multiply(held.unswayed.quaternion);
            readInFrame(held.rightFrom, frame, held.right);
        }
        //  The player's own shot closes the reload before the room's hold
        //  replaces its clip, so the hand lets go of its round at once.
        //  Any page closes the reload play a shot it heard landed in, for
        //  the rest of that play: another player's stop of it can reach
        //  this page after the shot's hold has run out.
        //  The watch reads every frame, the hand's return after a shot
        //  included, so it holds the next reload's start.
        const isShotInPlay =
            action === revolverReload &&
            shot?.gun === gun &&
            isShotInReloadPlay({
                shotAt: shot.at,
                now,
                playDrawnAt: held.playAt,
                seconds,
                start: held.playStart,
                speed: held.playSpeed,
            });
        const isWatchedClosed =
            isLocal &&
            watchLoadClose(held.loadWatch, {
                now,
                isReloading: isPending,
                play: action === revolverReload ? play : null,
                shotAt: shot?.gun === gun ? shot.at : null,
            });
        held.shotClosedPlay = latchShotClose({
            closed: held.shotClosedPlay,
            play: action === revolverReload ? play : null,
            isShotInPlay,
        });
        held.isLoadClosed = held.shotClosedPlay !== null || isWatchedClosed;
        //  The raise is the step's, which the gun's hold takes from the
        //  page's aim and every page reads from the same record, a page
        //  that joins while the aim is held too. The sway steadies with the
        //  player's own aim at once and another player's as the room
        //  streams the held input.
        const isAimHeld = isLocal
            ? useGunPage.getState().isAiming
            : readInput(entity, arms.inputs.aiming);
        const isRaisedNow =
            !isSprinting(entity) &&
            isGunRaised({
                isAiming: isRaised(entity),
                action,
                sinceShotSeconds,
                family: readFamily(gun),
            });
        held.low = isFirstFrame
            ? isRaisedNow
                ? 0
                : 1
            : easeLowReady(held.low, {
                  //  A sprint holds the gun at low ready, a shot's raise
                  //  too.
                  isRaised: isRaisedNow,
                  isShot: sinceShotSeconds <= flashSeconds,
                  raiseSeconds: weaponData[gun].aimBlendSeconds,
                  deltaSeconds,
              });
        //  The sway steadies with the player's aim alone, not a hip shot's
        //  raise.
        held.aimed = isAimHeld
            ? Math.min(
                  1,
                  held.aimed + deltaSeconds / weaponData[gun].aimBlendSeconds,
              )
            : Math.max(0, held.aimed - deltaSeconds / aimReleaseSeconds);
        const motion = held.motion;
        motion.action = action;
        motion.seconds = seconds;
        motion.draw = readDrawTravelShare(shown.travel, now);
        motion.lowReady = held.low;
        const isShouldered = isGunShouldered(action, isRaisedNow);
        motion.shoulder = isFirstFrame
            ? Number(isShouldered)
            : easeShoulder(
                  motion.shoulder ?? 0,
                  isShouldered,
                  actionFadeSeconds,
                  deltaSeconds,
              );
        motion.sprint = isFirstFrame
            ? Number(isSprinting(entity))
            : easeShoulder(
                  motion.sprint ?? 0,
                  isSprinting(entity),
                  actionFadeSeconds,
                  deltaSeconds,
              );
        motion.sinceShotSeconds = sinceShotSeconds;
        motion.playSeconds =
            action === revolverReload || action === rifleTopUp
                ? seconds - held.playStart
                : seconds;
        motion.breakShare = held.openAhead;
        held.actionShare = easeActionShare(held.actionShare, {
            action,
            seconds,
            deltaSeconds,
            isFirstFrame,
            //  Only a shot that closed the last action's play hands the gun
            //  back, not one before a new play starts.
            sinceShotSeconds:
                shot && shot.gun === gun && shot.at >= held.playAt
                    ? sinceShotSeconds
                    : Infinity,
        });
        const engineShare = readEngineHoldShare({
            draw: motion.draw,
            actionShare: held.actionShare,
        });
        rig.chest.getWorldPosition(axes.chest);
        readHoldFrame(held.frame, axes, pitch, motion);
        //  While the engine holds the gun whole, the view places nothing and
        //  reaches no arm anew: it follows the engine's place, and only
        //  eases the loading hand back.
        const isEngineWhole = engineShare >= 1;
        if (!isEngineWhole) placeGun(held.pose, gun, axes, pitch, motion);
        if (!held.isBarrelKept) {
            keepBarrel(entity, held.barrel);
            keepBarrelWay(entity, held.barrelWay);
            held.isBarrelKept = true;
        }
        const fade = Math.min(1, (now - held.actionAt) / actionFadeSeconds);
        const isEasing = fade < 1 && motion.draw >= 1;
        if (isEasing) {
            placeInFrame(s.from.position, held.frame, held.from.position);
            s.from.quaternion
                .copy(held.frame.turn)
                .multiply(held.from.quaternion);
            placeInFrame(s.rightFrom, held.frame, held.rightFrom);
        }
        if (isEasing && !isEngineWhole) {
            held.pose.position.lerpVectors(
                s.from.position,
                held.pose.position,
                fade,
            );
            held.pose.quaternion.slerp(s.from.quaternion, 1 - fade);
        }
        held.unswayed.position.copy(held.pose.position);
        held.unswayed.quaternion.copy(held.pose.quaternion);
        //  The sway last, over the action's ease, and before the hands reach
        //  for the weapon, so they follow it. It settles as the weapon
        //  arrives at its hold: drawn whole, up from the low ready and back
        //  from an action's ease. A hit's sway would add an impulse to it.
        //  A gun sways on its `HeldItem`, read by the engine's next pose.
        const isAtHold =
            motion.draw >= 1 && held.low === 0 && action === null && fade >= 1;
        const heldSway = findHeldItemSway(entity);
        if (heldSway) {
            heldSway.aimed = held.aimed;
            heldSway.isAtHold = isAtHold;
            heldSway.sinceShotSeconds = sinceShotSeconds;
            heldSway.share = motion.draw;
        }
        const barrel = { tip: held.barrel, way: held.barrelWay };
        placeBarrel(barrel, held.pose, muzzleAt[gun]);
        //  Drawn, the engine's held pose holds the gun, lowered and raised:
        //  it places the gun on its anchor and its hands reach it, and the
        //  view's own arms take it over through an action, with no step
        //  between the two.
        if (engineShare > 0) {
            anchor.updateWorldMatrix(true, false);
            anchor.matrixWorld.decompose(enginePlace, engineTurn, engineScale);
            held.pose.position.lerp(enginePlace, engineShare);
            held.pose.quaternion.slerp(engineTurn, engineShare);
            placeBarrel(barrel, held.pose, muzzleAt[gun]);
            for (const side of ["right", "left"] as const)
                armParts.forEach((part, index) =>
                    engineArms[side][index]?.copy(
                        rig.arms[side][part].quaternion,
                    ),
                );
        }
        if (isEngineWhole) {
            //  An action eases from where the engine stood the gun and the
            //  hand.
            held.unswayed.position.copy(held.pose.position);
            held.unswayed.quaternion.copy(held.pose.quaternion);
            const main = readGunSockets(readFamily(gun)).main.position;
            if (main)
                held.right
                    .set(...main)
                    .applyQuaternion(held.pose.quaternion)
                    .add(held.pose.position);
        } else
            poseArms(rig, gun, held.pose, axes, motion, {
                right: held.right,
                rightFrom: isEasing ? s.rightFrom : null,
                fade,
            });
        if (engineShare > 0 && !isEngineWhole) {
            for (const side of ["right", "left"] as const) {
                armParts.forEach((part, index) => {
                    const turn = engineArms[side][index];
                    if (turn)
                        rig.arms[side][part].quaternion.slerp(
                            turn,
                            engineShare,
                        );
                });
                rig.arms[side].upper.updateWorldMatrix(false, true);
            }
        }
        //  Over the engine's arms, its whole hold too, so a shot that hands
        //  the gun back mid-reload eases the hand out, and the frame the
        //  engine's share leaves 1 leaves the hand where the return has it.
        if (isLeftPosed)
            poseLoadingHand(held, rig, axes, deltaSeconds, isEngineWhole);
        //  The rifle's rounds ride in the right hand, at its point on the
        //  gun, through a reload.
        if (parts.clip) {
            //  A reload the page knows no rounds of loads a full magazine.
            const loads = reloadRounds ?? weaponData[gun].rounds.magazine;
            const rounds = readCarriedRounds(action, seconds, loads);
            //  The stripper clip stays seated in its guide as the thumb
            //  strips the rounds down out of it.
            const seat = readClipSeat(action, seconds, loads);
            if (rounds > 0 || seat)
                parts.clip.position
                    .copy(held.right)
                    .sub(held.pose.position)
                    .applyQuaternion(
                        s.unturn.copy(held.pose.quaternion).invert(),
                    );
            showCarriedRounds(parts.clip, rounds, seat);
        }
        //  The weapon in the world, under the engine's anchor, where the gun
        //  stands whole while no action holds it.
        s.world.compose(held.pose.position, held.pose.quaternion, s.scale);
        anchor.updateWorldMatrix(true, false);
        s.inverse.copy(anchor.matrixWorld).invert().multiply(s.world);
        s.inverse.decompose(group.position, group.quaternion, group.scale);
        held.breakShare =
            action === revolverReload ? readBreakShare(motion) : held.openAhead;
        //  The revolver's round rides in the left hand's pinch, along the
        //  chamber it goes into.
        if (parts.round) {
            const isCarried =
                !held.isLoadClosed &&
                readLeftRounds(motion) > 0 &&
                held.leftShare >= 0.5;
            parts.round.visible = isCarried;
            if (isCarried) {
                const left = rig.arms.left.hand;
                const reach = held.leftReach;
                left.getWorldPosition(s.onGun)
                    .addScaledVector(reach.fingers, 0.075 + pinchAhead)
                    .addScaledVector(reach.palm, 0.02);
                s.unturn.copy(held.pose.quaternion).invert();
                parts.round.position
                    .copy(s.onGun)
                    .sub(held.pose.position)
                    .applyQuaternion(s.unturn);
                parts.round.rotation.set(
                    revolverModel.openRadians * held.breakShare,
                    0,
                    0,
                );
            }
        }
        //  The extractor throws the spent cases from the open cylinder's
        //  back as the break reaches open, once a play, one a round the
        //  reload loads.
        const playSeconds = motion.playSeconds ?? seconds;
        if (
            noteCasesPose(
                held.casesWatch,
                action === revolverReload ? play : null,
                playSeconds,
                held.playSpeed,
            )
        ) {
            //  ponytail: one case a round loaded, where a bag shorter than
            //  the empty chambers threw more; the room's pose would need
            //  the spent count to know.
            const cases =
                reloadRounds ??
                Math.round(
                    (revolverReloadSeconds - held.playStart) /
                        weaponData[gun].rounds.roundSeconds,
                );
            const pending = held.casesPending;
            placeOnBreak(pending.at, revolverModel.cylinderBack, 1)
                .applyQuaternion(held.pose.quaternion)
                .add(held.pose.position);
            //  Out of the chambers and away to his right and ahead, clear of
            //  his head and of the camera over his shoulder.
            pending.direction
                .copy(revolverCasesWay)
                .applyQuaternion(held.pose.quaternion)
                .multiplyScalar(0.3)
                .addScaledVector(axes.right, 1)
                .addScaledVector(axes.ahead, 0.5)
                .normalize();
            //  Thrown once the frame's clip clock says whether the body
            //  came back from off the screen, which its callback reads
            //  after this one.
            pending.count = cases;
        }
        //  The smoke after it, once a shot.
        const smoke = puffGunSmoke(particles, {
            gun,
            pose: held.pose,
            muzzle: muzzleAt[gun],
            mount: muzzleRef.current,
            shot,
            nightShare: daylight.nightShare,
            takenAt: held.smokedAt,
        });
        held.smokedAt = smoke.takenAt;
        if (smoke.ride) {
            held.smokeRide?.stop();
            held.smokeRide = smoke.ride;
            held.smokeRideAt = now;
        } else if (
            held.smokeRide &&
            now - held.smokeRideAt >= smokeRideSeconds
        ) {
            held.smokeRide.stop();
            held.smokeRide = null;
        }
        //  The bolt throws the shot's spent case clear of the action as it
        //  nears the back of its stroke, once a shot.
        if (
            shot &&
            shot.gun === gun &&
            isBoltCycled(gun) &&
            shot.at !== held.ejectedAt &&
            sinceShotSeconds * (readCyclePlay(gun)?.speed ?? 1) >=
                caseEjectSeconds &&
            sinceShotSeconds < weaponData[gun].cycleSeconds
        ) {
            held.ejectedAt = shot.at;
            particles.spawn(spentCase, {
                at: s.flat
                    .set(...rifleModel.ejection.at)
                    .applyQuaternion(held.pose.quaternion)
                    .add(held.pose.position),
                direction: s.aim
                    .set(...rifleModel.ejection.way)
                    .applyQuaternion(held.pose.quaternion),
            });
        }
    });

    useFrame(() => {
        if (gun === null) return;
        const now = readPageSeconds();
        const shot = readGunShot(entity);
        const sinceShot = shot && shot.gun === gun ? now - shot.at : Infinity;
        //  The rifle's bolt: back and home through its cycle.
        if (parts.bolt) {
            //  Run back by the rechamber, and held open through a reload: the
            //  action the hand follows too.
            const held = heldRef.current;
            const travel = readActionBoltTravel(
                held.action,
                held.actionSeconds,
                held.motion.playSeconds,
            );
            parts.bolt.position.z = bolt.at[2] + travel * bolt.travel;
            parts.bolt.rotation.z = readBoltTurn(travel);
        }
        //  The revolver's top-break, from the same share as the hand's
        //  points on it.
        if (parts.hinge)
            parts.hinge.rotation.x =
                revolverModel.openRadians * heldRef.current.breakShare;
        //  A single action's hammer: down from the shot until the thumb
        //  draws it back.
        if (parts.hammer)
            parts.hammer.rotation.x =
                revolverModel.cockRadians *
                readHammerCock(weaponData[gun], sinceShot);
    });

    if (gun === null || !body) return null;
    return (
        <HeldItem
            placement={HoldPlacement.Pose}
            handSockets={readGunSockets(readFamily(gun))}
            sway={readGunSway(readFamily(gun))}
        >
            <group ref={anchorRef}>
                <group ref={groupRef} name={heldGunName}>
                    <group ref={muzzleRef} position={[...muzzleAt[gun]]} />
                    <HeldGunModel gun={gun} parts={parts} finish={finish} />
                </group>
            </group>
        </HeldItem>
    );
}
