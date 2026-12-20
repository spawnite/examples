import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
    Color,
    type Group,
    type InstancedMesh,
    Matrix4,
    type Mesh,
    type MeshBasicMaterial,
    PlaneGeometry,
    Vector3,
} from "three";
import {
    Entity,
    OneShotClipTrait,
    PointLight,
    type PointLightObject,
    readDrawnSeconds,
    readLocalCharacter,
    readTrait,
    TransformTrait,
    useSpriteTexture,
    useWorld,
    type World,
} from "@spawnite/engine";
import {
    ClipLoopMode,
    defineSpriteSheet,
    Sprite,
    SpriteBlendMode,
    SpritePivot,
} from "@spawnite/engine/2d";
import staffEffectsData from "../effects/staff-effects.json";
import orbGroundRunesData from "../effects/orb-ground-runes.json";
import {
    ChainAct,
    ChainBoltTrait,
    chainBoltTuning,
    type ChainBoltState,
} from "../chainBolt";
import { comboColors } from "../combo";
import {
    CastName,
    findCast,
    staffCasts,
    staffDefaults,
    readCastClip,
    readCastWay,
    readStaffHead,
    StaffTrait,
    staffTuning,
    type StaffCast,
    type StaffClip,
    type StaffState,
} from "../staff";
import { isWeaponHeld, WeaponName } from "../weapons";
import { defineFlipbooks, flipbookLayer } from "./Flipbooks";
import { isReduced } from "./Rootcleaver";

//  The staff's drawn effects, from art/staff-effects.px.js, at the
//  adventurer's 58 pixels a metre. Hades' and Children of Morta's casts,
//  and Dead Cells' and Eastward's hits, are drawn frame by frame rather
//  than sprayed, so each reads as one shape at a glance (from memory).

const once = { loop: ClipLoopMode.Once };
const base = import.meta.env.BASE_URL;

/** The staff's flipbooks: the gem's gather and charge, the fire bolt's
 *  ball, the orb in flight, and each shot's hit. */
export const staffEffectsSheet = defineSpriteSheet({
    image: `${base}effects/staff-effects.png`,
    data: staffEffectsData,
    pixelsPerMetre: 58,
    clips: {
        "fire-gather": once,
        "fire-release": once,
        fireball: {},
        "fire-impact": once,
        "bolt-impact": once,
        "great-bolt-impact": once,
        "orb-impact": once,
        "arcane-gather": once,
        "arcane-charge": once,
        "arcane-charged": {},
        "arcane-ready": once,
        "orb-flight": {},
        "charged-orb-flight": {},
        "blink-vanish": once,
        "blink-arrive": once,
        "chain-burst": once,
        "rune-streak": once,
        "rune-flare": once,
    },
});

/** Each one-shot of the staff, played at a point. */
export const staffFlipbooks = defineFlipbooks(staffEffectsSheet);

const stripAlong = new Vector3();
const stripFacing = new Vector3();
const stripUp = new Vector3();
const stripMiddle = new Vector3();
const stripScale = new Vector3();

//  ponytail: a camera-facing strip laid by hand, for the chain bolt's arcs
//  and the blink's trail. The engine piece is a sprite stretched between
//  two points that plays a sheet's clip along its length, as Unity's
//  LineRenderer and Godot's Line2D with a textured, animated material do.
/** Lays `mesh`, a plane 1 by 1 in its x and y with its own matrix, as a
 *  strip `thickness` metres across from `from` to `to`, turned about its
 *  length to face `eye`, as a drawn bolt or trail is laid between two
 *  points. */
export function layFacingStrip(
    mesh: Mesh,
    { from, to, thickness, eye }: StripOptions,
) {
    stripAlong.subVectors(to, from);
    const length = stripAlong.length();
    stripAlong.divideScalar(length || 1);
    stripFacing.subVectors(eye, from);
    stripFacing
        .addScaledVector(stripAlong, -stripFacing.dot(stripAlong))
        .normalize();
    stripUp.crossVectors(stripFacing, stripAlong);
    mesh.matrix
        .makeBasis(stripAlong, stripUp, stripFacing)
        .scale(stripScale.set(length, thickness, 1))
        .setPosition(stripMiddle.addVectors(from, to).multiplyScalar(0.5));
    mesh.matrixWorldNeedsUpdate = true;
}

/** Where a strip runs and how wide, for `layFacingStrip`. */
export interface StripOptions {
    from: Vector3;
    to: Vector3;
    thickness: number;
    eye: Vector3;
}

/** The opacity Reduce effects leaves the staff's drawn effects. */
export const reducedOpacity = 0.5;

/** The opacity the staff's drawn effects play at now. */
export const readEffectOpacity = () => (isReduced() ? reducedOpacity : 1);

/** The gem's effect that follows the staff's head. */
export enum GemClip {
    FireGather = "fire-gather",
    ArcaneGather = "arcane-gather",
    ArcaneCharge = "arcane-charge",
    ArcaneCharged = "arcane-charged",
}

/** Where the middle of the gem's gather and charge is drawn, on the
 *  staff's gem, which the staff's view writes each frame. */
export const gemEffectAt = new Vector3();

/** The staff's gem itself, which the staff's view writes each frame the
 *  staff is held. */
export const gemAt = new Vector3();

/** Writes into `out` where the staff's gem stands while `character`
 *  holds it with its body drawn facing (`aimX`, `aimZ`), in the bolt
 *  row's pose `boltSeconds` into `clip` where given, and returns `out`,
 *  or undefined for a body with no place. */
export function readStaffGem(
    character: Entity,
    aimX: number,
    aimZ: number,
    out: Vector3,
    boltSeconds?: number,
    clip?: StaffClip,
) {
    const position = character.get(TransformTrait)?.position;
    if (!position) return undefined;
    readStaffHead(aimX, aimZ, gemHead, boltSeconds, clip);
    return out.set(position.x + gemHead.x, position.y + gemHead.y, position.z);
}
const gemHead = { x: 0, y: 0 };

/** Writes into `out` the staff's gem as `character` holds it through
 *  `staff`: on its cast row's frame the way the row is drawn, which is
 *  where the cast's build-up gathers and, on the release frame, where its
 *  shot leaves; on the held gem between casts. Returns `out`, or
 *  undefined for a body with no place. */
export function readGatherPoint(
    world: World,
    character: Entity,
    staff: GemCast,
    out: Vector3,
) {
    const cast = staffCasts[staff.cast - 1];
    if (cast) {
        rowAim.x = staff.rowAimX;
        rowAim.z = staff.rowAimZ;
    }
    readCastWay(character, castWay, cast ? rowAim : undefined);
    const play = readTrait(character, OneShotClipTrait);
    //  The row's seconds as the body's sprite reads them, at the moment
    //  it is drawn, so the gem keeps to the frame it shows.
    const boltSeconds =
        cast?.clip && play?.name === readCastClip(cast.clip, rowAim)
            ? play.start +
              (readDrawnSeconds(world, character) - play.atSeconds) * play.speed
            : undefined;
    return readStaffGem(
        character,
        castWay.x,
        castWay.z,
        out,
        boltSeconds,
        cast?.clip,
    );
}
const rowAim = { x: 0, z: -1 };
const castWay = { x: 0, z: -1 };

/** Writes `gemAt` and `gemEffectAt` for `character`'s staff from the
 *  world as it stands: each view that draws at them calls it first, so
 *  none reads a frame old whatever order the views run in. Returns the
 *  gem cast it read, or undefined where it has none. */
export function placeGemPoints(world: World, character: Entity) {
    const own = readTrait(character, StaffTrait);
    const at = character.get(TransformTrait)?.position;
    if (!own || !at) return undefined;
    const staff = readGemCast(own, readTrait(character, ChainBoltTrait));
    if (!readGatherPoint(world, character, staff, gemAt)) return undefined;
    gemOffset.x = gemAt.x - at.x;
    gemOffset.y = gemAt.y - at.y;
    readGemEffectHead(gemOffset, effectOffset, readGemClip(staff));
    gemEffectAt.set(at.x + effectOffset.x, at.y + effectOffset.y, at.z);
    return staff;
}
const gemOffset = { x: 0, y: 0 };
const effectOffset = { x: 0, y: 0 };

/** The fire's gather, drawn on the gem at this share of its size, with
 *  the gem at pixel `gem` of its frame: a flame the gem's size that rises
 *  off the staff. */
export const fireGather = { scale: 0.6, gem: { x: 20, y: 44 } };

/** Whether a gem at `gem` off the feet sits left of the head, where the
 *  fire's frame is mirrored so its flames lean away from the head. */
export const readGemFlip = (gem: { x: number }) => gem.x < adventurerHead.x;

/** The adventurer's head off the feet, in metres: its middle and its
 *  reach, which the gem's effects keep clear of. */
export const adventurerHead = { x: 0, y: 1.42, radius: 0.25 };

//  The light gathers on the gem, where the shot leaves. Beside the face
//  it draws smaller and grows away from the head, out and up where the
//  gem stands above its middle, so it never reads as burning hair.
/** The gem's arcane gather and charge: drawn at `scale` of their size on
 *  the gem, or, where that would cross the head, at a radius of up to
 *  twice the gap to the head, at least `faceRadius` metres, its middle
 *  half that radius from the gem, away from the head's. */
export const gemEffect = { scale: 0.7, faceRadius: 0.08 };

/** The radius in metres of `clip`'s frame at its whole size. */
const readFrameRadius = (clip: GemClip) =>
    staffEffectsData.frames[`${clip}_0`].frame.w /
    2 /
    staffEffectsSheet.pixelsPerMetre;

/** The arcane light's radius in metres for a gem at `gem` off the feet. */
function readArcaneRadius(gem: { x: number; y: number }, clip: GemClip) {
    const whole = readFrameRadius(clip) * gemEffect.scale;
    const gap =
        Math.hypot(gem.x - adventurerHead.x, gem.y - adventurerHead.y) -
        adventurerHead.radius;
    return Math.min(whole, Math.max(gemEffect.faceRadius, 2 * gap));
}

/** The share of its size `clip` is drawn at for a gem at `gem` off the
 *  feet. */
export function readGemEffectScale(
    gem: { x: number; y: number },
    clip: GemClip,
) {
    if (clip === GemClip.FireGather) return fireGather.scale;
    return readArcaneRadius(gem, clip) / readFrameRadius(clip);
}

/** Where the middle of `clip` sits off the feet for a gem at `gem`, into
 *  `out`: the fire's gather with its gem pixel on the gem, the arcane light
 *  on the gem, or beside the face grown out and up from it. */
export function readGemEffectHead(
    gem: { x: number; y: number },
    out: { x: number; y: number },
    clip: GemClip = GemClip.ArcaneGather,
) {
    if (clip === GemClip.FireGather) {
        const { frame } = staffEffectsData.frames["fire-gather_0"];
        const metres = fireGather.scale / staffEffectsSheet.pixelsPerMetre;
        const across = (fireGather.gem.x + 0.5 - frame.w / 2) * metres;
        out.x = gem.x - (readGemFlip(gem) ? -across : across);
        out.y = gem.y + (fireGather.gem.y + 0.5 - frame.h / 2) * metres;
        return out;
    }
    const radius = readArcaneRadius(gem, clip);
    const away = Math.hypot(gem.x - adventurerHead.x, gem.y - adventurerHead.y);
    const shift =
        radius > away - adventurerHead.radius && away > 0
            ? radius / 2 / away
            : 0;
    out.x = gem.x + (gem.x - adventurerHead.x) * shift;
    out.y = gem.y + (gem.y - adventurerHead.y) * shift;
    return out;
}

/** The cast the gem draws: which, its clock, its aim, and its wind-up on
 *  that clock, which its gather ends on. */
export type GemCast = Pick<
    StaffState,
    | "cast"
    | "seconds"
    | "isReleased"
    | "isCharging"
    | "isOrbReady"
    | "heldSeconds"
    | "rowAimX"
    | "rowAimZ"
> &
    Pick<StaffCast, "windupSeconds">;

const orbNumber =
    staffCasts.findIndex((cast) => cast.name === CastName.Orb) + 1;
const chainGather: GemCast = { ...staffDefaults, windupSeconds: 0 };
const ownCast: GemCast = { ...staffDefaults, windupSeconds: 0 };

/** The cast the gem draws for a character: the staff's own, or through
 *  the chain bolt's gather the orb's cast, which gathers motes from the
 *  air at the gem, run on the gather's clock so it ends on the strike. */
export function readGemCast(
    staff: StaffState,
    bolt:
        | Pick<ChainBoltState, "act" | "seconds" | "rowAimX" | "rowAimZ">
        | undefined,
): GemCast {
    if (bolt?.act !== ChainAct.Gather) {
        Object.assign(ownCast, staff);
        ownCast.windupSeconds = staffCasts[staff.cast - 1]?.windupSeconds ?? 0;
        return ownCast;
    }
    const orb = findCast(CastName.Orb);
    const share = bolt.seconds / chainBoltTuning.gatherSeconds;
    return Object.assign(chainGather, {
        cast: orbNumber,
        seconds: share * orb.windupSeconds,
        rowAimX: bolt.rowAimX,
        rowAimZ: bolt.rowAimZ,
        windupSeconds: chainBoltTuning.gatherSeconds * staffTuning.tempo,
    });
}

/** The gem's effect for `staff`, none between casts: the fire gathering
 *  through the fire bolt's wind-up, arcane light through a bolt's or the
 *  orb's, the orb's charge from its first held frame, and its loop once
 *  ready until the charged orb leaves. */
export function readGemClip(
    staff: Pick<
        StaffState,
        "cast" | "isReleased" | "isCharging" | "isOrbReady"
    >,
) {
    const cast = staffCasts[staff.cast - 1];
    if (cast && staff.isReleased) return undefined;
    if (cast?.name === CastName.FireBolt) return GemClip.FireGather;
    if (cast?.name === CastName.ChargedOrb) return GemClip.ArcaneCharged;
    if (cast) return GemClip.ArcaneGather;
    if (staff.isOrbReady) return GemClip.ArcaneCharged;
    if (staff.isCharging) return GemClip.ArcaneCharge;
    return undefined;
}

/** The pace `clip` plays at, so a gather ends on `cast`'s release and
 *  the charge on the orb's ready. */
export function readGemSpeed(
    clip: GemClip,
    cast: Pick<StaffCast, "windupSeconds"> = findCast(CastName.FireBolt),
) {
    const length = staffEffectsSheet.clips[clip].lengthSeconds;
    if (clip === GemClip.FireGather || clip === GemClip.ArcaneGather)
        return (length * staffTuning.tempo) / cast.windupSeconds;
    if (clip === GemClip.ArcaneCharge)
        return length / staffTuning.chargeSeconds;
    return 1;
}

//  Hades II's and Risk of Rain 2's charged casts draw light in from
//  around the caster before they leave (from memory); here drawn motes
//  stream in from the air to the orb's ball.
/** The motes the orb's charge draws in: each starts `near` to `far`
 *  metres out, a share `aboveShare` of them from above, and spirals
 *  `swirlRadians` in to the ball over one life, `rate` lives a second
 *  from the charge's start to its ready. One more starts each `stagger`
 *  of a life, so more fly as the charge fills, until `cap`. */
export const chargeMotes = {
    cap: 18,
    near: 1,
    far: 1.5,
    rate: { from: 2.5, to: 4.5 },
    stagger: 0.09,
    swirlRadians: 1.4,
    aboveShare: 0.3,
    metres: 0.07,
};

/** A tapped orb's motes, a few from nearer over its short wind-up, each
 *  flying once. */
export const gatherMotes = {
    cap: 6,
    near: 0.5,
    far: 0.7,
    stagger: 0.08,
    lives: 1.4,
};

/** Where the motes stand in their flight: `phase` lives since the first
 *  left, and the rest as `chargeMotes`. */
export interface MoteFlow {
    phase: number;
    cap: number;
    near: number;
    far: number;
    stagger: number;
    isOnce: boolean;
}

/** The motes `staff` draws in now into `out`, read off the cast's own
 *  clock: the orb's charge until it is ready, a tapped orb's wind-up,
 *  none otherwise; the fire gathers its own embers. */
export function readMoteFlow(
    staff: Pick<
        StaffState,
        | "cast"
        | "seconds"
        | "isReleased"
        | "isCharging"
        | "isOrbReady"
        | "heldSeconds"
    >,
    out: MoteFlow = { ...gatherMotes, phase: 0, isOnce: true },
): MoteFlow | undefined {
    const cast = staffCasts[staff.cast - 1];
    if (cast) {
        if (cast.name !== CastName.Orb || staff.isReleased) return undefined;
        const share = Math.min(1, staff.seconds / cast.windupSeconds);
        return Object.assign(out, gatherMotes, {
            phase: share * gatherMotes.lives,
            isOnce: true,
        });
    }
    if (!staff.isCharging || staff.isOrbReady) return undefined;
    const held = staff.heldSeconds;
    const { from, to } = chargeMotes.rate;
    return Object.assign(out, chargeMotes, {
        //  Its pace rises evenly from `from` to `to`, so the lives flown
        //  are that pace's sum.
        phase:
            from * held +
            ((to - from) * held * held) / (2 * staffTuning.chargeSeconds),
        isOnce: false,
    });
}

/** A number from 0 to 1 that stands for (`a`, `b`), the same each time. */
const hash = (a: number, b: number) => {
    const value = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return value - Math.floor(value);
};

/** Where mote `index` of `flow` stands off the ball, `behind` lives
 *  back along its path, into `out`, and how bright it shows: 0 for none. */
export function readMote(
    flow: MoteFlow,
    index: number,
    behind: number,
    out: Vector3,
) {
    const lives = flow.phase - index * flow.stagger - behind;
    if (index >= flow.cap || lives < 0 || (flow.isOnce && lives >= 1)) return 0;
    const round = Math.floor(lives);
    const life = lives - round;
    const seed = hash(index, round);
    const reach = flow.near + (flow.far - flow.near) * seed;
    const rise =
        hash(index + 0.5, round) < chargeMotes.aboveShare
            ? 0.9 + 0.4 * seed
            : 0.1 + 0.4 * seed;
    const turn =
        index * 2.39996 + round * 1.3 + chargeMotes.swirlRadians * life;
    //  Slow far out, fast as it falls in.
    const distance = reach * (1 - life) ** 1.5;
    const flat = Math.cos(rise) * distance;
    out.set(
        Math.cos(turn) * flat,
        Math.sin(rise) * distance,
        Math.sin(turn) * flat,
    );
    return Math.min(1, life * 5);
}

/** A mote's head and the copies behind it, in lives back, sizes and
 *  colours from the bolt's violet: opaque, so they read as drawn pixels
 *  on the tan ground as on the grass, where added light washes out. */
const moteCopies = [
    { behind: 0.15, size: 0.55, color: "#4b2a8a" },
    { behind: 0.1, size: 0.7, color: "#7446c9" },
    { behind: 0.05, size: 0.85, color: "#a77bff" },
    { behind: 0, size: 1, color: "#f4ecff" },
];
const moteCapacity = chargeMotes.cap * moteCopies.length;
const moteFlow: MoteFlow = { ...chargeMotes, phase: 0, isOnce: false };
const motePlace = new Vector3();
const moteScale = new Vector3();
const moteMatrix = new Matrix4();
const moteTint = new Color();
const moteCard = new PlaneGeometry(1, 1);

let gemSerial = 0;

/** The gem's light in candela, which spills onto the staff and the
 *  adventurer: it grows with a gather or the charge, breathes once the orb
 *  is ready, and flares on the fire's release and the orb's ready. */
export const gemLight = {
    intensity: 3,
    flash: 8,
    flashSeconds: 0.15,
    distance: 3.5,
    fire: "#ffb04a",
    arcane: "#a98aff",
    /** The fire's share of the light: on the gem it stands beside the
     *  face, which a full light washes pale. */
    fireShare: 0.5,
    /** Metres the light stands behind the body's sprite, away from the
     *  camera, and over the feet, under the gem. A lit sprite takes light
     *  from above whichever side the light stands, so at the gem's height
     *  any brightness washed the face white. From the ground it pools
     *  round the caster's feet instead. */
    behind: 0.4,
    lift: 0.2,
};

/** The gem's drawn gather and charge, and the flash of each's end: the
 *  fire's release, and the orb's ready, as Hades' and Hyper Light
 *  Drifter's charged shots flash once full (from memory). */
export function GemEffects() {
    const world = useWorld();
    const groupRef = useRef<Group>(null);
    const lightRef = useRef<PointLightObject>(null);
    const lastRef = useRef<GemClip | undefined>(undefined);
    const motesRef = useRef<InstancedMesh>(null);
    const [isFlipped, setIsFlipped] = useState(false);
    const timesRef = useRef({ started: 0, flashed: -1, ends: 1 });
    const [shown, setShown] = useState<{
        clip: GemClip;
        serial: number;
        opacity: number;
        speed: number;
    }>();
    useFrame(({ clock, camera }) => {
        const character = readLocalCharacter(world);
        if (character) placeGemPoints(world, character);
        const own = character && readTrait(character, StaffTrait);
        const staff =
            own && readGemCast(own, readTrait(character, ChainBoltTrait));
        const clip =
            staff && isWeaponHeld(character, WeaponName.Staff)
                ? readGemClip(staff)
                : undefined;
        const group = groupRef.current;
        const isFire = clip === GemClip.FireGather;
        const body = character?.get(TransformTrait)?.position;
        if (group) {
            group.position.copy(gemEffectAt);
            group.scale.setScalar(
                clip && body
                    ? readGemEffectScale(
                          { x: gemAt.x - body.x, y: gemAt.y - body.y },
                          clip,
                      )
                    : gemEffect.scale,
            );
        }
        const isFlippedNow =
            isFire && !!body && readGemFlip({ x: gemAt.x - body.x });
        if (isFlippedNow !== isFlipped) setIsFlipped(isFlippedNow);
        const now = clock.elapsedTime;
        const times = timesRef.current;
        const last = lastRef.current;
        const light = lightRef.current;
        if (light) {
            const since = now - times.started;
            const grown =
                clip === GemClip.ArcaneCharged
                    ? 1.2 + 0.25 * Math.sin(since * 12)
                    : clip
                      ? Math.min(1, since / times.ends) ** 1.5
                      : 0;
            const flash = Math.max(
                0,
                1 - (now - times.flashed) / gemLight.flashSeconds,
            );
            light.intensity =
                (grown * gemLight.intensity + flash * gemLight.flash) *
                readEffectOpacity() *
                (isFire || (!clip && last === GemClip.FireGather)
                    ? gemLight.fireShare
                    : 1);
            light.position.copy(gemEffectAt);
            light.position.z -= gemLight.behind;
            if (body) light.position.y = body.y + gemLight.lift;
            if (clip)
                light.color.set(
                    clip === GemClip.FireGather
                        ? gemLight.fire
                        : gemLight.arcane,
                );
        }
        const motes = motesRef.current;
        if (motes) {
            const flow =
                staff && clip ? readMoteFlow(staff, moteFlow) : undefined;
            const opacity = readEffectOpacity();
            let count = 0;
            for (let index = 0; flow && index < flow.cap; index += 1)
                for (const copy of moteCopies) {
                    const shade = readMote(flow, index, copy.behind, motePlace);
                    if (shade <= 0) continue;
                    motePlace.add(gemEffectAt);
                    //  It grows in rather than fading, as it is opaque.
                    moteScale.setScalar(
                        chargeMotes.metres * copy.size * shade * opacity,
                    );
                    moteMatrix.compose(motePlace, camera.quaternion, moteScale);
                    motes.setMatrixAt(count, moteMatrix);
                    motes.setColorAt(count, moteTint.set(copy.color));
                    count += 1;
                }
            motes.count = count;
            motes.instanceMatrix.needsUpdate = true;
            if (motes.instanceColor) motes.instanceColor.needsUpdate = true;
        }
        if (clip === last) return;
        lastRef.current = clip;
        const opacity = readEffectOpacity();
        if (last === GemClip.FireGather && staff?.isReleased) {
            staffFlipbooks.play("fire-release", { at: gemAt, opacity });
            times.flashed = now;
        }
        if (clip === GemClip.ArcaneCharged) {
            staffFlipbooks.play("arcane-ready", { at: gemEffectAt, opacity });
            times.flashed = now;
        }
        const speed = clip ? readGemSpeed(clip, staff) : 1;
        times.started = now;
        times.ends = clip
            ? staffEffectsSheet.clips[clip].lengthSeconds / speed
            : 1;
        gemSerial += 1;
        setShown(
            clip ? { clip, serial: gemSerial, opacity, speed } : undefined,
        );
    });
    return (
        <>
            <Entity cosmetic>
                <group ref={groupRef}>
                    {shown && (
                        <Sprite
                            key={shown.serial}
                            sheet={staffEffectsSheet}
                            clip={shown.clip}
                            speed={shown.speed}
                            pivot={SpritePivot.Center}
                            flipX={isFlipped}
                            upright
                            blend={SpriteBlendMode.Alpha}
                            opacity={shown.opacity}
                            sortingLayer={flipbookLayer}
                        />
                    )}
                </group>
            </Entity>
            <instancedMesh
                ref={motesRef}
                args={[moteCard, undefined, moteCapacity]}
                count={0}
                frustumCulled={false}
                renderOrder={11}
            >
                <instancedBufferAttribute
                    attach="instanceColor"
                    args={[new Float32Array(moteCapacity * 3), 3]}
                />
                <meshBasicMaterial toneMapped={false} depthWrite={false} />
            </instancedMesh>
            <PointLight
                ref={lightRef}
                intensity={0}
                distance={gemLight.distance}
                color={gemLight.arcane}
                priority={0}
            />
        </>
    );
}

/** The orb's mark on the ground, a shockwave and a sigil of runes that
 *  burns out, as Hades' and Diablo IV's arcane blasts mark the ground
 *  (from memory): its strip of frames. */
export const orbGroundSheet = defineSpriteSheet({
    image: `${base}effects/orb-ground-runes.png`,
    data: orbGroundRunesData,
    clips: {
        mark: {
            frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
            loop: ClipLoopMode.Once,
        },
    },
});

/** Pixels from a mark's middle to its drawn shockwave's edge. */
export const orbGroundRingPixels = 78;

/** Seconds an orb's mark holds its last frame, then fades over, as the
 *  scorch it replaces stayed a while. */
export const orbGroundLinger = { holdSeconds: 3, fadeSeconds: 1 };

/** An orb's mark of `radius` metres at combo `level`, `seconds` after it
 *  burst: its frame in the clip, -1 once gone, its square's metres across,
 *  so the drawn shockwave meets the burst's edge, its tint and its
 *  opacity. */
export function readOrbGround(radius: number, level: number, seconds: number) {
    const sheet = orbGroundSheet;
    const frames = sheet.clips.mark.frames;
    const after = seconds - sheet.clips.mark.lengthSeconds;
    const { holdSeconds, fadeSeconds } = orbGroundLinger;
    let frame = -1;
    if (seconds >= 0 && after <= holdSeconds + fadeSeconds)
        frames.forEach((shown, index) => {
            if (shown.startSeconds <= seconds) frame = index;
        });
    return {
        frame,
        opacity: Math.min(
            1,
            Math.max(0, 1 - (after - holdSeconds) / fadeSeconds),
        ),
        metres: (radius * sheet.frames[0].width) / orbGroundRingPixels,
        color: level > 0 ? comboColors[level] : "#ffffff",
    };
}

const flat = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const marks = Array.from({ length: 4 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    radius: 0,
    level: 0,
    opacity: 1,
    start: -99,
}));
let nextMark = 0;

/** Leaves an orb's mark on the ground at `at`, its floor. */
export function markOrbGround(
    at: { x: number; y: number; z: number },
    { radius, level }: { radius: number; level: number },
) {
    const mark = marks[nextMark % marks.length];
    nextMark += 1;
    mark.x = at.x;
    mark.y = at.y;
    mark.z = at.z;
    mark.radius = radius;
    mark.level = level;
    mark.opacity = readEffectOpacity();
    mark.start = performance.now() / 1000;
}

//  ponytail: a flat flipbook stepped by hand. The engine's Sprite draws
//  only toward the camera; the engine piece is a ground decal that plays a
//  sheet's clip, as Unity's URP decal projector with a flipbook and
//  Godot's Decal over an animated texture do.
/** The orb's marks on the ground. */
export function OrbGrounds() {
    const runes = useSpriteTexture(orbGroundSheet.image);
    //  A copy of the image each mark, so each steps its own frame.
    const textures = useMemo(() => marks.map(() => runes.clone()), [runes]);
    const meshesRef = useRef<(Mesh | null)[]>([]);
    useFrame(() => {
        const now = performance.now() / 1000;
        marks.forEach((mark, index) => {
            const mesh = meshesRef.current[index];
            if (!mesh) return;
            const look = readOrbGround(
                mark.radius,
                mark.level,
                now - mark.start,
            );
            mesh.visible = look.frame >= 0;
            if (!mesh.visible) return;
            const sheet = orbGroundSheet;
            const rect =
                sheet.frames[sheet.clips.mark.frames[look.frame].frame];
            const texture = textures[index];
            texture.repeat.set(rect.width / sheet.imageWidth, 1);
            texture.offset.set(rect.x / sheet.imageWidth, 0);
            const material = mesh.material as MeshBasicMaterial;
            if (material.map !== texture) {
                material.map = texture;
                material.needsUpdate = true;
            }
            material.color.set(look.color);
            material.opacity = mark.opacity * look.opacity;
            mesh.position.set(mark.x, mark.y + 0.04, mark.z);
            mesh.scale.setScalar(look.metres);
        });
    });
    return (
        <>
            {marks.map((_, index) => (
                <mesh
                    key={index}
                    ref={(mesh) => {
                        meshesRef.current[index] = mesh;
                    }}
                    geometry={flat}
                    visible={false}
                    frustumCulled={false}
                    renderOrder={9}
                >
                    <meshBasicMaterial
                        toneMapped={false}
                        transparent
                        depthWrite={false}
                    />
                </mesh>
            ))}
        </>
    );
}
