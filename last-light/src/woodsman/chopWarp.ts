import { useThree } from "@react-three/fiber";
import { useRef } from "react";
import { Quaternion, Vector3, type Object3D, type Vector3Like } from "three";
import {
    ClipSlot,
    createQuery,
    readCurrentClip,
    readEach,
    readTickRate,
    TransformTrait,
    useAfterPose,
    readTrait,
    useCharacter,
    useWorld,
    readDrawnSeconds,
    type Entity,
    type TraitRecord,
    UpperBodyClipTrait,
    OneShotClipTrait,
    type World,
} from "@spawnite/engine";
import {
    isWithinSwingReach,
    measureChopWarp,
    lastStrokeLetGoSeconds,
    readHeldWarpShare,
    readSwingTool,
    swingReachPastBark,
    toolBites,
} from "../gathering/bite";
import { StrokeTargetTrait } from "../gathering/gather";
import { chopSeconds, readStrokeOf } from "../gathering/kinds";
import {
    createChopFeet,
    easeFeetWeight,
    readFeetBeforeWarp,
    stepFeet,
    type ChopFeet,
    type StepWarp,
} from "./chopSteps";
import {
    findNodeEntity,
    GatherNodeTrait,
    readSiteHealth,
} from "../gathering/nodes";
import {
    readBarkRadius,
    readStoneSite,
    readStrikeSite,
} from "../gathering/forestSites";
import { readStrokeTool, Tool, type NodeKind } from "../gathering/resources";
import { findSite, readPageScatter } from "../gathering/scatter";
import {
    readLegsWarpShare,
    readStrokeLegs,
    type StrokeLegs,
    isCharacterStanding,
} from "./strokeLegs";
import {
    isWithinPickReach,
    readStoneContact,
    measureStrikeWarp,
} from "../gathering/stoneFace";

//  The woodsman's drawn body turned and slid toward the trunk he chops for
//  the chop's length, so the clip's blade meets its bark from wherever he
//  stands within a swing's reach, as Unreal's motion warping lands a melee
//  strike; and toward the stone he strikes for the pick's stroke, so its
//  point meets the stone's face alike, bent forward a little onto a stone
//  lower than the point. Only the drawn body moves: his character, the
//  camera and what the room decides stay where they are. Every page reads
//  the node from his stroke's target, which his own page predicts on the
//  press and the room writes on the tick that accepts it, so the turn
//  starts from the stroke's first turning frame toward the node he aimed
//  at. A page that holds no target for the stroke takes the nearest
//  standing node in front of him within the reach. The node is
//  read by its site, so a tree whose node the room spawns for the stroke
//  stands where its site does from the first frame. He keeps the node the
//  warp has turned him to until the stroke ends, so a correction never
//  slides him from one trunk to another. A trunk's bite faces the player's camera on his own
//  page, under the crosshair he aimed with, so his own body does not hide
//  it, and faces him on every other page. A stone's contact faces his feet
//  on every page, as the room's reach reads it (`readStoneContact`), so the
//  room, the pose and the chips take one contact. The stroke's play on his
//  upper body names the node and times the warp, and the share his legs
//  hold of it scales it, so a stroke over his gait turns and slides
//  nothing under his walking feet.

/** Radians either side of his facing a trunk another page turns him to
 *  stands within. */
const frontRadians = Math.PI / 3;

const nodes = createQuery(GatherNodeTrait, TransformTrait);

/** A model root's place and turn in its parent. */
interface RootPlace {
    position: Vector3;
    quaternion: Quaternion;
}

/** What times a play: the game seconds it stands on, where in its clip it starts
 *  and how fast it runs, as its record holds them. */
type PlayTiming = Pick<
    TraitRecord<typeof UpperBodyClipTrait>,
    "atSeconds" | "start" | "speed"
>;

/** A stroke's target as its record named it. */
interface StrokeTarget {
    siteId: string;
    swingStartAtSeconds: number;
    pressId: number;
}

/** One body's chop as its page draws it. */
interface ChopState {
    /** The play drawn, `readCurrentClip`'s number; -1 for none. */
    play: number;
    /** The site of the node the drawn stroke bites, a trunk or a stone;
     *  null for none. */
    site: string | null;
    /** Whether the warp has turned him at all through this play. */
    hasTurned: boolean;
    /** The game seconds the swing that found `trunk` started at. */
    swingAtSeconds: number;
    /** The number of the press whose target the drawn swing took; null
     *  where it took none. */
    pressId: number | null;
    /** The root's own place and turn, which the warp lays its own over. */
    base: RootPlace | null;
    /** What the warp last wrote, so a place the engine wrote since is
     *  taken as the new base. */
    written: RootPlace;
    /** Where a stone's stroke bites, in the world, read once a play at its
     *  face along the bearing toward his feet; null for a trunk, or where
     *  none was read. */
    contact: Vector3 | null;
    /** Where his feet stood as `contact` was read; null where none was. */
    contactFeet: Vector3 | null;
    /** His legs' hold of the stroke as the last frame drew it. */
    legs: StrokeLegs | null;
    /** The warp's share the last frame drew, before his legs' weight. */
    share: number;
    /** The share the swing before this play held as it ended. */
    carried: number;
    /** The site that swing bit: a swing on it takes `carried` on. */
    carriedSite: string | null;
    /** His feet as the warp steps them. */
    feet: ChopFeet;
    /** The weight his feet stand where the steps put them by, the last
     *  frame; null where the warp let go. */
    feetWeight: number | null;
    /** The game seconds the body was drawn at that frame. */
    feetAtSeconds: number;
}

//  Scratch, written in place each frame.
const local = new Vector3();
const seen = new Vector3();
const slide = new Vector3();
const turn = new Quaternion();
const lean = new Quaternion();
const up = new Vector3(0, 1, 0);
const right = new Vector3(1, 0, 0);
const feet = new Vector3();
const stance = new Vector3();
const rootBefore = new Vector3();
const stepWarp: StepWarp = { turnRadians: 0, slide: new Vector3() };

/** Turns and slides `entity`'s drawn body toward the trunk his chop bites,
 *  over the chop's length. Call it from a view of his body. */
export function useChopWarp(entity: Entity) {
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const isOwnRef = useRef(false);
    isOwnRef.current = useCharacter() === entity;
    //  The last strokes' targets and each play's timing as their records
    //  named them, read each frame as the pose is: another page draws a
    //  stroke behind the room, and the records move on to his next swing
    //  before the drawn one ends.
    const targetsRef = useRef<StrokeTarget[]>([]);
    //  Each slot's plays by their numbers, which each slot counts on its
    //  own, so the legs' next play never stands for the drawn swing's.
    const timingsRef = useRef({
        upper: new Map<number, PlayTiming>(),
        legs: new Map<number, PlayTiming>(),
    });
    const stateRef = useRef<ChopState>({
        play: -1,
        site: null,
        hasTurned: false,
        contact: null,
        contactFeet: null,
        legs: null,
        swingAtSeconds: Number.NaN,
        pressId: null,
        base: null,
        written: { position: new Vector3(), quaternion: new Quaternion() },
        share: 0,
        carried: 0,
        carriedSite: null,
        feet: createChopFeet(),
        feetWeight: null,
        feetAtSeconds: 0,
    });
    useAfterPose(entity, (posed) => {
        const root = posed.rawRoot;
        const state = stateRef.current;
        const isOwnPage = isOwnRef.current;
        keepTarget(targetsRef.current, readTrait(entity, StrokeTargetTrait));
        keepTiming(
            timingsRef.current.upper,
            readTrait(entity, UpperBodyClipTrait),
        );
        keepTiming(
            timingsRef.current.legs,
            readTrait(entity, OneShotClipTrait),
        );
        //  The play this frame's pose draws, which a press's first frame
        //  draws before any view renders it.
        const current = readCurrentClip(entity, { slot: ClipSlot.UpperBody });
        const tool = readStrokeTool(current?.clip);
        if (!current || tool === null) {
            state.play = -1;
            state.legs = null;
            return letGo(root, state);
        }
        const drawnSeconds = readDrawnSeconds(world, entity);
        const timing =
            timingsRef.current.upper.get(current.play) ??
            readDrawnTiming(current, drawnSeconds);
        const tickRate = readTickRate(world);
        const target = findAimedTarget(targetsRef.current, timing, tickRate);
        const aimed = target?.siteId;
        const isRetimed =
            current.play === state.play &&
            !isSameSwingStart(timing, state.swingAtSeconds, tickRate);
        if (current.play !== state.play) {
            state.play = current.play;
            //  A play that picks the same swing's stroke up where it stood,
            //  such as the last stroke swapped in at the strike that fells,
            //  bites the node the stroke did, which is spent by then.
            const isContinued =
                state.site !== null &&
                isSameSwing(timing, state.swingAtSeconds, tickRate);
            //  A swing on the node the last one bit keeps his stand-off.
            const lastSite = state.site;
            if (!isContinued) {
                state.site = readBittenSite(null, aimed, () =>
                    findNearestSite(world, root, tool),
                );
                state.pressId = target?.pressId ?? null;
                state.hasTurned = false;
                state.contact = null;
                //  His legs hold the next swing on the same node as they
                //  held the last, so the stand-off does not dip.
                if (state.site !== lastSite) state.legs = null;
            }
            state.carried = state.share;
            state.carriedSite = lastSite;
        } else if (isOtherPress({ drawn: state, target, isRetimed })) {
            //  The same play's number for another press's swing, such as a
            //  rollback's next press taking the number back, read as its
            //  target arrives: a new swing. The room's late acceptance of
            //  the same press keeps what the swing has, as any correction
            //  does.
            state.site = readBittenSite(null, aimed, () =>
                findNearestSite(world, root, tool),
            );
            state.pressId = target?.pressId ?? null;
            state.hasTurned = false;
            state.contact = null;
            state.legs = null;
        } else {
            if (state.pressId === null && target)
                state.pressId = target.pressId;
            //  The room's late acceptance reads a stone's reach from his
            //  feet on its tick: a retime that moved them reads the
            //  contact again, and one of the timing alone keeps it.
            if (isRetimed && state.contact && root.parent) {
                root.parent.getWorldPosition(stance);
                if (isStanceMoved(state.contactFeet, stance))
                    state.contact = null;
            }
            const corrected = readBittenSite(state, aimed, () => state.site);
            if (corrected !== state.site) {
                state.site = corrected;
                state.contact = null;
            }
        }
        state.swingAtSeconds = readSwingStartAtSeconds(timing);
        const site = state.site;
        const node = site === null ? undefined : readStrokeNode(world, site);
        //  A stone's contact, read once a node along the bearing toward his
        //  feet as the stroke starts, kept through his own movement.
        if (
            site &&
            node &&
            !state.contact &&
            tool === Tool.Pick &&
            root.parent
        ) {
            state.contact = readStruckContact(world, site, root.parent);
            state.contactFeet = root.parent.getWorldPosition(
                state.contactFeet ?? new Vector3(),
            );
        }
        //  Only legs of the drawn swing scale it: a stroke's legs fading
        //  out under the next swing's upper body, pressed on the move, are
        //  another swing's.
        const legs = readCurrentClip(entity);
        const isSwingsLegs =
            legs !== undefined &&
            isSameSwingStart(
                timingsRef.current.legs.get(legs.play) ??
                    readDrawnTiming(legs, drawnSeconds),
                state.swingAtSeconds,
                tickRate,
            );
        state.legs = readStrokeLegs(
            state.legs,
            isSwingsLegs ? legs : undefined,
        );
        //  At the seconds into the clip the body drew. A stroke another swing
        //  may follow holds the stand-off to the next press, and a last
        //  stroke lets it go as it lowers the tool.
        const letGoSeconds =
            readStrokeOf(current.clip) === current.clip
                ? chopSeconds
                : lastStrokeLetGoSeconds;
        //  The stand-off carries on only onto the node the last swing bit,
        //  whichever press, number or correction names the drawn one's.
        state.share = readHeldWarpShare(
            current.timeSeconds,
            state.site !== null && state.site === state.carriedSite
                ? state.carried
                : 0,
            letGoSeconds,
        );
        //  The stand-off follows his legs' hold of the stroke, which fades
        //  out at its end or as it is stopped or taken back.
        const weight = state.legs?.weight ?? 0;
        const share = state.legs
            ? readLegsWarpShare(state.share, {
                  clip: state.legs.stroke,
                  weight,
              })
            : 0;
        if (
            !node ||
            readSwingTool(node.kind) !== tool ||
            share <= 0 ||
            !root.parent
        )
            return letGo(root, state);
        //  The node in his own axes, -z ahead and +x to his right, as the
        //  group his character's place moves holds them.
        root.parent.worldToLocal(local.copy(node.position));
        const away = Math.hypot(local.x, local.z);
        const bark = readBarkRadius(node);
        if (away <= bark && !state.contact) return letGo(root, state);
        //  The bark's face toward him, or toward the player's camera.
        if (isOwnPage) {
            root.parent.worldToLocal(seen.copy(camera.position));
            seen.sub(local);
        } else seen.copy(local).negate();
        seen.y = 0;
        if (seen.lengthSq() < 1e-8) return letGo(root, state);
        seen.normalize();
        let bite = {
            right: local.x + seen.x * bark,
            ahead: -(local.z + seen.z * bark),
        };
        //  A stone's contact: he bends forward about his feet onto one
        //  lower than the point, then turns and slides (`measureStrikeWarp`).
        if (state.contact) {
            root.parent.worldToLocal(seen.copy(state.contact));
            bite = { right: seen.x, ahead: -seen.z };
        }
        const warp = state.contact
            ? measureStrikeWarp({ ...bite, up: seen.y })
            : { ...measureChopWarp(bite, toolBites[tool]), bendRadians: 0 };
        const bend = warp.bendRadians;
        if (
            !state.base ||
            !root.position.equals(state.written.position) ||
            !root.quaternion.equals(state.written.quaternion)
        )
            state.base = {
                position: root.position.clone(),
                quaternion: root.quaternion.clone(),
            };
        const hasFeet = readFeetBeforeWarp(posed, state.feet, state.base);
        root.parent.localToWorld(rootBefore.copy(state.base.position));
        //  A turn to his right is a turn about -y, and a bend forward, toward
        //  -z, a turn about -x, made before the turn.
        turn.setFromAxisAngle(up, -warp.turnRadians * share);
        lean.setFromAxisAngle(right, -bend * share);
        turn.multiply(lean);
        slide
            .set(bite.right, 0, -bite.ahead)
            .normalize()
            .multiplyScalar(warp.slide * share);
        root.quaternion.copy(turn).multiply(state.base.quaternion);
        root.position
            .copy(state.base.position)
            .applyQuaternion(turn)
            .add(slide);
        //  Standing, his feet stand where the steps put them whatever his
        //  legs hold, so as the stand-off fades out with them his feet step
        //  back rather than slide. Walking, they follow his legs. Between
        //  the two they ease as his legs do.
        const feetWeight = easeFeetWeight({
            from: state.feetWeight,
            to: isCharacterStanding(entity, true) ? 1 : weight,
            seconds: drawnSeconds - state.feetAtSeconds,
        });
        state.feetWeight = feetWeight;
        state.feetAtSeconds = drawnSeconds;
        if (hasFeet) {
            stepWarp.turnRadians = warp.turnRadians;
            stepWarp.slide
                .set(bite.right, 0, -bite.ahead)
                .normalize()
                .multiplyScalar(warp.slide);
            stepFeet({
                world,
                posed,
                feet: state.feet,
                warp: stepWarp,
                share,
                weight: feetWeight,
                rootBefore,
                //  ponytail: a pick's bend lays its point on the stone for
                //  the root's own height, so a pick's strike keeps it, and
                //  a foot stepping down a slope reaches for the ground. A
                //  bend solved with the ground's rise under the slide
                //  would let him follow the slope.
                isRootOnGround: !state.contact,
            });
        }
        state.written.position.copy(root.position);
        state.written.quaternion.copy(root.quaternion);
        state.hasTurned = true;
    });
}

/** Keeps `target`, the newest stroke target's record, at the end of
 *  `targets`, the last `keptTargets` of them. */
function keepTarget(targets: StrokeTarget[], target: StrokeTarget | undefined) {
    if (!target || target.swingStartAtSeconds < 0) return;
    const last = targets.at(-1);
    if (
        last?.swingStartAtSeconds === target.swingStartAtSeconds &&
        last.siteId === target.siteId &&
        last.pressId === target.pressId
    )
        return;
    if (last?.swingStartAtSeconds === target.swingStartAtSeconds) targets.pop();
    targets.push({
        siteId: target.siteId,
        swingStartAtSeconds: target.swingStartAtSeconds,
        pressId: target.pressId,
    });
    if (targets.length > keptTargets) targets.shift();
}

/** Plays' timings a page keeps: the drawn and the newest of each slot. */
const keptTimings = 4;

/** Keeps the timing of `asked`, a slot's newest play's record, in
 *  `timings` by its play's number, with the last `keptTimings` plays of
 *  either slot. The slots share one play counter, so a number says
 *  nothing of how many plays came after it, and the oldest goes first. */
export function keepTiming(
    timings: Map<number, PlayTiming>,
    asked: (PlayTiming & { plays: number }) | undefined,
) {
    if (!asked) return;
    const kept = timings.get(asked.plays);
    if (
        kept?.atSeconds === asked.atSeconds &&
        kept.start === asked.start &&
        kept.speed === asked.speed
    )
        return;
    timings.delete(asked.plays);
    timings.set(asked.plays, {
        atSeconds: asked.atSeconds,
        start: asked.start,
        speed: asked.speed,
    });
    for (const plays of timings.keys()) {
        if (timings.size <= keptTimings) break;
        timings.delete(plays);
    }
}

/** The game seconds the swing a chop's play belongs to started at, from
 *  the play's record: a play that picks a stroke up where it stood reads
 *  its swing's press. */
export function readSwingStartAtSeconds(play: PlayTiming) {
    return play.atSeconds - play.start / play.speed;
}

/** Whether `play` belongs to the swing that started at `swingAtSeconds`,
 *  within a tick of `tickRate`. */
function isSameSwingStart(
    play: PlayTiming,
    swingAtSeconds: number,
    tickRate: number,
) {
    return (
        Math.abs(readSwingStartAtSeconds(play) - swingAtSeconds) <=
        1 / tickRate + 1e-9
    );
}

/** Whether `play` picks up, part way into its clip, the swing that
 *  started at `swingAtSeconds`, within a tick of `tickRate`: the one case
 *  a new play keeps
 *  the trunk the last play found. */
export function isSameSwing(
    play: PlayTiming | undefined,
    swingAtSeconds: number,
    tickRate: number,
) {
    return (
        play !== undefined &&
        play.start > 0 &&
        isSameSwingStart(play, swingAtSeconds, tickRate)
    );
}

/** Puts the root back where the warp found it. */
function letGo(root: Object3D, state: ChopState) {
    state.share = 0;
    state.feet.lead = -1;
    state.feetWeight = null;
    if (!state.base) return;
    if (
        root.position.equals(state.written.position) &&
        root.quaternion.equals(state.written.quaternion)
    ) {
        root.position.copy(state.base.position);
        root.quaternion.copy(state.base.quaternion);
    }
    state.base = null;
}

/** A drawn play's timing where this page kept no record of it, such as
 *  one the stream brought and replaced between two poses: from the
 *  seconds into its clip the body drew, `play`'s, at `drawnSeconds`, the
 *  game seconds the body is drawn at. A stroke plays at its clip's own
 *  pace. */
export function readDrawnTiming(
    play: { timeSeconds: number },
    drawnSeconds: number,
): PlayTiming {
    return { atSeconds: drawnSeconds, start: play.timeSeconds, speed: 1 };
}

/** The site of `siteId` in this page's scatter, as the room reads it;
 *  undefined where none holds it. */
function readStruckSite(world: World, siteId: string) {
    const scatter = readPageScatter(world);
    return scatter ? findSite(scatter, siteId) : undefined;
}

/** Where the pick's point meets the stone at `siteId`, in the world, for
 *  a striker whose place is `group`: its face along the bearing toward his
 *  feet, at the point's height over them, as the room's reach reads it;
 *  null where no site holds it. */
function readStruckContact(world: World, siteId: string, group: Object3D) {
    const site = readStruckSite(world, siteId);
    if (!site) return null;
    group.getWorldPosition(feet);
    const contact = readStoneContact(
        readStoneSite(site, readSiteHealth(world, siteId)),
        feet,
    );
    return contact ? new Vector3(contact.x, contact.y, contact.z) : null;
}

/** Strokes' targets a page keeps: the drawn one and the record's newest. */
const keptTargets = 2;

/** The target of the stroke whose play `timing` names, from `targets`,
 *  the last strokes' targets this page heard, within a tick of
 *  `tickRate`: the one whose swing starts nearest the play's, the newer
 *  of two as near, or undefined where none of them is its. */
function findAimedTarget(
    targets: readonly StrokeTarget[],
    timing: PlayTiming | undefined,
    tickRate: number,
) {
    if (!timing) return undefined;
    const swingAt = readSwingStartAtSeconds(timing);
    const tick = 1 / tickRate + 1e-9;
    let found: StrokeTarget | undefined;
    let foundOff = Infinity;
    //  Newest first, so the newer of two as near is kept.
    for (let index = targets.length - 1; index >= 0; index--) {
        const target = targets[index];
        if (!target) continue;
        const off = Math.abs(target.swingStartAtSeconds - swingAt);
        if (off <= tick && off < foundOff - 1e-9) {
            found = target;
            foundOff = off;
        }
    }
    return found;
}

/** The site a stroke whose play `timing` names bites, from `targets`:
 *  its target's, empty for a stroke at nothing, or undefined where none
 *  of them is its. */
export function findAimedSite(
    targets: readonly StrokeTarget[],
    timing: PlayTiming | undefined,
    tickRate: number,
) {
    return findAimedTarget(targets, timing, tickRate)?.siteId;
}

/** Whether the drawn play's `target` comes from another press than the
 *  one the drawn swing took its target from, on any frame either arrives.
 *  Where either names none, a play `isRetimed` to start elsewhere is new
 *  where the warp has not turned him yet. */
export function isOtherPress({
    drawn,
    target,
    isRetimed,
}: {
    drawn: Pick<ChopState, "pressId" | "hasTurned">;
    target: Pick<StrokeTarget, "pressId"> | undefined;
    isRetimed: boolean;
}) {
    if (target && drawn.pressId !== null)
        return target.pressId !== drawn.pressId;
    return isRetimed && !drawn.hasTurned;
}

/** Metres his feet may move before a pick's contact is read again. */
const stanceMetres = 0.01;

/** Whether `feet` stand away from `from`, where a pick's contact was
 *  read, as a correction of his place moves them. */
export function isStanceMoved(from: Vector3 | null, feet: Vector3) {
    return from === null || from.distanceTo(feet) > stanceMetres;
}

/** The site a drawn stroke bites this frame, null for none. On its play's
 *  first frame, `drawn` null, the one its target names, `aimed`, else
 *  `nearest`'s. After it, a target that changed while the warp has not
 *  turned him yet, such as one a correction named, else the site it has:
 *  he never slides from one node to another mid-stroke. */
export function readBittenSite(
    drawn: { site: string | null; hasTurned: boolean } | null,
    aimed: string | undefined,
    nearest: () => string | null,
) {
    if (drawn?.hasTurned || (drawn && aimed === undefined)) return drawn.site;
    if (aimed === undefined) return nearest();
    return aimed === "" ? null : aimed;
}

/** The node at `siteId` as this page draws it: its entity's place where
 *  one stands, else its site's place in the page's scatter, where the node
 *  the room spawns for a stroke stands; undefined where neither holds it. */
export function readStrokeNode(
    world: World,
    siteId: string,
): { position: Vector3Like; kind: NodeKind; reach: number } | undefined {
    const node = findNodeEntity(world, siteId);
    const record = node?.get(GatherNodeTrait);
    const at = node?.get(TransformTrait);
    if (record && at)
        return {
            position: at.position,
            kind: record.kind,
            reach: record.reach,
        };
    const site = readStruckSite(world, siteId);
    return site && { position: site, kind: site.kind, reach: site.reach };
}

/** The site of the nearest standing node the stroke's `tool` strikes in
 *  front of him within its reach, a trunk for the hatchet and a stone for
 *  the pick, as another page reads a stroke it holds no target for; null
 *  for none. */
function findNearestSite(world: World, root: Object3D, tool: Tool) {
    const parent = root.parent;
    if (!parent) return null;
    let best: string | null = null;
    let nearest = Infinity;
    parent.getWorldPosition(feet);
    readEach(world, nodes, ([record, transform]) => {
        if (readSwingTool(record.kind) !== tool || record.health <= 0) return;
        parent.worldToLocal(local.copy(transform.position));
        const away = Math.hypot(local.x, local.z);
        if (tool === Tool.Pick) {
            const site = readStruckSite(world, record.siteId);
            if (
                !site ||
                !isWithinPickReach(feet, readStrikeSite(site, record.health))
            )
                return;
        } else if (
            !isWithinSwingReach(
                { x: 0, z: 0 },
                local,
                readBarkRadius(record),
                swingReachPastBark,
            )
        )
            return;
        if (Math.abs(Math.atan2(local.x, -local.z)) > frontRadians) return;
        if (away < nearest) {
            nearest = away;
            best = record.siteId;
        }
    });
    return best;
}
