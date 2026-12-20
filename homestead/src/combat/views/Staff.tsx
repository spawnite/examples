import { useEffect, useRef, useState, use } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    type Mesh,
    type MeshBasicMaterial,
    Color,
    Group,
    InstancedMesh,
    Matrix4,
    PlaneGeometry,
    SRGBColorSpace,
    Vector3,
    type Quaternion,
} from "three";
import {
    Entity,
    readLocalCharacter,
    readTrait,
    setInput,
    TransformTrait,
    useEvent,
    useParticles,
    useSpriteTexture,
    useWorld,
    PointLight,
    type ParticleHandle,
    type PointLightObject,
} from "@spawnite/engine";

import {
    CharacterSprite,
    defineSpriteSheet,
    Sprite,
    SpriteBlendMode,
    SpritePivot,
    SpriteShadowCasting,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import { characterAdventurerStaff } from "@spawnite/assets/sprites";
import staffLayerData from "@spawnite/assets/sprites/characters/character-adventurer-staff.json";
import boltBurst from "@spawnite/assets/particles/bolt-burst.json";
import boltRunes from "@spawnite/assets/particles/bolt-runes.json";
import boltTrail from "@spawnite/assets/particles/bolt-trail.json";
import { particles } from "../kits/diorama-village";
import type { RowWay } from "../kits/diorama-village/characters";
import { BurnsTrait, burnPoolSize } from "../skillHits";
import { comboColors } from "../combo";
import {
    ProjectileEnd,
    ProjectileEndedEvent,
    ProjectileName,
    projectileKinds,
    ProjectilesTrait,
    projectilePoolSize,
    type Shot,
} from "../projectiles";
import {
    CastName,
    readCastGemHeight,
    staffCasts,
    staffSwitches,
    staffTuning,
} from "../staff";
import { SkillName } from "../skillHits";
import { swordplay } from "../swordplay";
import { isWeaponHeld, WeaponName } from "../weapons";
import { pointerGround } from "./Swordplay";
import { flipbookLayer } from "./Flipbooks";
import { findGroundY } from "../worldDamage";
import {
    gemAt,
    gemEffectAt,
    GemEffects,
    type GemCast,
    markOrbGround,
    OrbGrounds,
    readEffectOpacity,
    readGemClip,
    placeGemPoints,
    staffEffectsSheet,
    staffFlipbooks,
} from "./StaffEffects";
import { CharacterLightContext } from "../../views/characterLight";

//  Hades' and Children of Morta's bolts are a bright core with a short
//  streak behind it, read at a glance against the ground. Here each shot
//  is the core and a few fading copies behind it on one instanced card
//  each, added over the frame: no render pass, no target, nothing made a
//  frame.

/** One kind's look: its card's metres across, its colour, and the
 *  metres between the copies of its trail. A fire's trail runs to
 *  `tail`, its cards flicker by `flicker`'s share, and its light is
 *  `light`; left out, one colour, steady, and the staff's light. */
export interface ShotLook {
    size: number;
    color: string;
    spacing: number;
    tail?: string;
    flicker?: number;
    light?: string;
}

/** Each kind's look. */
export const shotLooks: Readonly<Record<ProjectileName, ShotLook>> = {
    [ProjectileName.Bolt]: { size: 0.5, color: "#b58cff", spacing: 0.16 },
    [ProjectileName.GreatBolt]: { size: 0.72, color: "#d9b8ff", spacing: 0.2 },
    [ProjectileName.Orb]: { size: 0.9, color: "#a37bff", spacing: 0.12 },
    [ProjectileName.ChargedOrb]: {
        size: 1.25,
        color: "#c7a6ff",
        spacing: 0.14,
    },
    //  Diablo IV's and Hades' fire bolts are a yellow-white core in an
    //  orange flame with a red, ember-strewn tail (from memory).
    [ProjectileName.FireBolt]: {
        size: 0.69,
        //  Dim, as the drawn ball over it is the core: the cards are its
        //  glow and its tail.
        color: "#b8741c",
        tail: "#ff3d0a",
        spacing: 0.13,
        flicker: 0.18,
        light: "#ff8a3c",
    },
    //  Skyfall flies the same pool and draws in its own view, in this
    //  colour.
    [ProjectileName.Skyfall]: { size: 1.3, color: "#fff6e0", spacing: 0 },
};

/** The particles the staff plays, which the scene's Particles holds. */
export const staffEffects: readonly object[] = [
    boltTrail,
    boltBurst,
    boltRunes,
];

/** Whether `name` is a staff's shot, which this view draws. */
const isStaffShot = (name: ProjectileName) =>
    projectileKinds[name].skill === SkillName.StaffBolt ||
    projectileKinds[name].skill === SkillName.StaffOrb ||
    projectileKinds[name].skill === SkillName.FireBolt;

/** Copies a shot draws: its core and the trail behind it. */
const copies = 4;
const capacity = projectilePoolSize * copies;
const isOrb = (name: ProjectileName) =>
    name === ProjectileName.Orb || name === ProjectileName.ChargedOrb;

/** The body's rows drawn holding the staff, played in place of its bare
 *  idle and run while the staff is held, so the hand closes round it. */
export const staffCarryClips = {
    idle: "staff-idle",
    walk: "staff-run",
    run: "staff-run",
} as const;

/** The body's staff rows, each way. */
export type StaffCarryClip =
    `${(typeof staffCarryClips)[keyof typeof staffCarryClips]}-${RowWay}`;

//  Terraria and Stardew Valley draw the weapon as its own layer over the
//  body, as the sword's is: the staff's sheet holds a frame for each of
//  the body's, the staff placed in its fist, an empty one where it is not
//  drawn.
/** The adventurer's staff, drawn over its body. */
export const staffLayer = defineSpriteSheet({
    image: characterAdventurerStaff,
    data: staffLayerData,
    pixelsPerMetre: 58,
});

/** The character's staff over `sheet`, its body's sheet drawn with the
 *  staff's picture, the way it faces, so the staff stays in the fist. */
export function StaffLayer({
    entity,
    sheet,
    directions,
}: {
    entity: Entity;
    sheet: SpriteSheet;
    directions: 4 | 8;
}) {
    return (
        <CharacterSprite
            entity={entity}
            sheet={sheet}
            directions={directions}
            upright
            lean={0}
            lit={use(CharacterLightContext)}
            castShadow={SpriteShadowCasting.Layer}
            sortingOrder={1}
            clips={staffCarryClips}
        />
    );
}

/** Metres a shot travels from the staff's gem down to its own path. */
const leaveMetres = 3;
const launchWay = { x: 0, z: -1 };

/** What the view reads of a shot. */
type ShotView = Pick<
    Shot,
    | "kind"
    | "serial"
    | "x"
    | "y"
    | "z"
    | "aimX"
    | "aimZ"
    | "launchAimX"
    | "launchAimZ"
    | "travelled"
    | "level"
>;

const card = new PlaneGeometry(1, 1);

//  Children of Morta's Lucy: a small flash at the staff's end for 2 to 3
//  frames, in the bolt's colour. The gem is about 0.09 m across.
/** The staff's head glow: the release's flash and the orb's charge, in
 *  metres across and seconds. */
export const headGlow = {
    flashMetres: 0.22,
    flashSeconds: 0.05,
    /** A cast's gather through its wind-up, from this up to the flash;
     *  an orb's from its charge's size, with no drop. */
    gatherFromMetres: 0.06,
    /** Every cast but the bolt's gather and flash over the bolt's. */
    greatScale: 1.6,
    chargeMetres: { from: 0.12, to: 0.28 },
    readyPulseMetres: 0.03,
};

/** The head glow's metres across for `staff` at `now` seconds, 0 for
 *  none, read off the cast's own clock so a stepped world shows it the
 *  same: a cast's energy gathering through its wind-up, the flash just
 *  after a release, or the orb's swelling charge. */
export function readHeadGlow(
    staff: Omit<GemCast, "windupSeconds">,
    now: number,
) {
    const cast = staffCasts[staff.cast - 1];
    const scale = cast?.name === CastName.Bolt ? 1 : headGlow.greatScale;
    if (cast && !staff.isReleased) {
        const share = Math.min(1, staff.seconds / cast.windupSeconds);
        const from =
            cast.name === CastName.ChargedOrb
                ? headGlow.chargeMetres.to
                : cast.name === CastName.Orb
                  ? headGlow.chargeMetres.from
                  : headGlow.gatherFromMetres;
        return from + (headGlow.flashMetres * scale - from) * share;
    }
    if (
        cast &&
        staff.isReleased &&
        staff.seconds - cast.windupSeconds < headGlow.flashSeconds
    )
        return headGlow.flashMetres * scale;
    if (!staff.isCharging) return 0;
    const { from, to } = headGlow.chargeMetres;
    const charge = Math.min(1, staff.heldSeconds / staffTuning.chargeSeconds);
    //  A ready orb pulses, as Risk of Rain 2's charged nano-bomb does.
    const pulse = staff.isOrbReady
        ? headGlow.readyPulseMetres * Math.sin(now * 18)
        : 0;
    return from + (to - from) * charge + pulse;
}

const matrix = new Matrix4();
const place = new Vector3();
const scale = new Vector3();
const tint = new Color();
const tailTint = new Color();

/** The metres `shot` is drawn over its path as it leaves: the height of
 *  the gem it left, on the release frame of the row its body was drawn
 *  in, over its kind's. Its path starts under the gem, so only the height
 *  differs, down to nothing `leaveMetres` out. */
function readLift(shot: ShotView) {
    launchWay.x = shot.launchAimX;
    launchWay.z = shot.launchAimZ;
    return readCastGemHeight(launchWay) - shot.kind.height;
}

/** Writes `shot`'s core and trail into `mesh` from slot `count`,
 *  turned to face the camera, and answers the next free slot. */
export function placeShot(
    mesh: InstancedMesh,
    count: number,
    shot: ShotView,
    facing: Quaternion,
    now = 0,
) {
    const look = shotLooks[shot.kind.name];
    const lift = readLift(shot);
    for (let copy = 0; copy < copies; copy += 1) {
        const back = copy * look.spacing;
        //  A copy shows once the shot has left it behind, so none stack
        //  on the staff's head.
        if (copy > 0 && back > shot.travelled) break;
        const share = 1 - copy / copies;
        //  It leaves from the staff's gem and drops to its path, growing
        //  from the gem's flash to its own size.
        const rest = Math.max(0, 1 - (shot.travelled - back) / leaveMetres);
        place.set(
            shot.x - shot.aimX * back,
            shot.y + lift * rest,
            shot.z - shot.aimZ * back,
        );
        const grown = look.size + (headGlow.flashMetres - look.size) * rest;
        const flicker = look.flicker
            ? 1 + look.flicker * Math.sin(now * 31 + copy * 1.9 + shot.serial)
            : 1;
        const size = grown * (0.55 + 0.45 * share) * flicker;
        scale.set(size, size, size);
        matrix.compose(place, facing, scale);
        mesh.setMatrixAt(count, matrix);
        //  A combo level colours an orb as it colours the blade.
        tint.set(shot.level > 0 ? comboColors[shot.level] : look.color);
        if (look.tail) tint.lerp(tailTint.set(look.tail), copy / (copies - 1));
        //  The core at its own colour: brighter, a channel clips and the
        //  card reads as a flat white disc near the camera.
        tint.multiplyScalar(share * (copy === 0 ? 1 : 0.7));
        mesh.setColorAt(count, tint);
        count += 1;
    }
    return count;
}

/** The fire bolt's ember trail: its colour and its rate over the
 *  trail's own. */
export const fireTrail = { color: "#ff7a2a", rate: 4 };

/** Puts `object` where `shot`'s core is drawn: on its path once it has
 *  left the staff's gem, dropping to it from the gem before. */
export function placeOnPath(shot: ShotView, object: { position: Vector3 }) {
    const rest = Math.max(0, 1 - shot.travelled / leaveMetres);
    object.position.set(shot.x, shot.y + readLift(shot) * rest, shot.z);
}

/** The light the newest shot carries, which lights the ground and the
 *  props it passes at night: its candela, its reach, its colour, and the
 *  metres the shot flies before it burns whole. */
export const shotLight = {
    intensity: 2.5,
    distance: 4,
    color: "#a98aff",
    rampMetres: 1.5,
};

/** The shot's light in candela `travelled` metres from the staff: dark
 *  on the release, which would tint the caster, and whole a stride out. */
export const readShotLight = (travelled: number) =>
    shotLight.intensity * Math.min(1, travelled / shotLight.rampMetres);

//  Declared as sheets so they load with the page and its loading screen
//  waits for them: a texture first asked for by a view suspends the scene
//  after the world boots and brings the loading screen back.
const boltGlow = defineSpriteSheet({
    image: `${import.meta.env.BASE_URL}effects/bolt.png`,
    frameSize: [9, 9],
    columns: 1,
    frameCount: 1,
    durationSeconds: 1,
});

/** Each orb's drawn flight, the charged one the heavier. */
const orbClips = {
    [ProjectileName.Orb]: "orb-flight",
    [ProjectileName.ChargedOrb]: "charged-orb-flight",
} as const;
type OrbName = keyof typeof orbClips;
const orbNames = Object.keys(orbClips) as OrbName[];

/** The orb's violet, which a combo level turns to the level's colour as
 *  it turns the blade's. */
const orbHueRange = [0.65, 0.8] as const;
const hsl = { h: 0, s: 0, l: 0 };
const readOrbRecolor = (level: number) =>
    level > 0
        ? {
              hueRange: orbHueRange,
              hue: tint.set(comboColors[level]).getHSL(hsl, SRGBColorSpace).h,
          }
        : undefined;

/** Every shot of the local character's staff, its trail, the light it
 *  carries, and the pointer's aim where the devtools turn it on. */
export function StaffShots() {
    const world = useWorld();
    const boltTexture = useSpriteTexture(boltGlow.image);
    const boltsRef = useRef<InstancedMesh>(null);
    //  ponytail: only the newest orb of each kind is drawn; one sprite a
    //  live orb if a cast ever throws several at once.
    const orbRefs = useRef<Partial<Record<OrbName, Group | null>>>({});
    const [orbLevels, setOrbLevels] = useState({
        [ProjectileName.Orb]: 0,
        [ProjectileName.ChargedOrb]: 0,
    });
    const fireballRef = useRef<Group>(null);
    const lightRef = useRef<PointLightObject>(null);
    const aimRef = useRef(false);
    const effects = useParticles();
    const trailRef = useRef<Group>(null);
    const embersRef = useRef<ParticleHandle>(undefined);
    const gatherRef = useRef<Group>(null);
    const runesRef = useRef<ParticleHandle[]>([]);
    //  The gather's runes, an effect a colour, arcane and fire: they orbit
    //  the gem while a cast gathers or the orb charges.
    useEffect(() => {
        const group = gatherRef.current;
        if (!group) return;
        const handles = [
            shotLooks[ProjectileName.Bolt].color,
            fireTrail.color,
        ].map((color) =>
            effects.follow(boltRunes, group, { color, rateMultiplier: 0 }),
        );
        runesRef.current = handles;
        return () => handles.forEach((handle) => handle.stop());
    }, [effects]);
    //  The fire bolt's embers: one trail that rides the newest fire bolt
    //  and lays nothing while none flies.
    useEffect(() => {
        const group = trailRef.current;
        if (!group) return;
        const handle = effects.follow(boltTrail, group, {
            color: fireTrail.color,
            rateMultiplier: 0,
        });
        embersRef.current = handle;
        return () => handle.stop();
    }, [effects]);
    useFrame(({ camera }) => {
        const character = readLocalCharacter(world);
        const bolts = boltsRef.current;
        const light = lightRef.current;
        if (!character || !bolts || !light) return;
        aimAtPointer(character);
        const pool = readTrait(character, ProjectilesTrait)?.pool;
        const now = performance.now() / 1000;
        let boltCount = 0;
        const orbs: Partial<Record<OrbName, ShotView>> = {};
        let newest: ShotView | undefined;
        let fire: ShotView | undefined;
        for (const shot of pool?.shots ?? []) {
            if (!shot.isLive || !isStaffShot(shot.kind.name)) continue;
            if (isOrb(shot.kind.name)) {
                const name = shot.kind.name;
                const shown = orbs[name];
                if (!shown || shot.serial > shown.serial) orbs[name] = shot;
            } else
                boltCount = placeShot(
                    bolts,
                    boltCount,
                    shot,
                    camera.quaternion,
                    now,
                );
            if (!newest || shot.serial > newest.serial) newest = shot;
            if (
                shot.kind.name === ProjectileName.FireBolt &&
                (!fire || shot.serial > fire.serial)
            )
                fire = shot;
        }
        if (fire && trailRef.current) placeOnPath(fire, trailRef.current);
        const fireball = fireballRef.current;
        if (fireball) {
            fireball.visible = fire !== undefined;
            if (fire) placeOnPath(fire, fireball);
        }
        for (const name of orbNames) {
            const group = orbRefs.current[name];
            const orb = orbs[name];
            if (!group) continue;
            group.visible = orb !== undefined;
            if (!orb) continue;
            placeOnPath(orb, group);
            if (orb.level !== orbLevels[name])
                setOrbLevels((levels) => ({ ...levels, [name]: orb.level }));
        }
        embersRef.current?.setRateMultiplier(fire ? fireTrail.rate : 0);
        bolts.count = boltCount;
        bolts.instanceMatrix.needsUpdate = true;
        if (bolts.instanceColor) bolts.instanceColor.needsUpdate = true;
        light.intensity = newest ? readShotLight(newest.travelled) : 0;
        if (newest) {
            placeOnPath(newest, light);
            light.position.y += 0.3;
            light.color.set(
                shotLooks[newest.kind.name].light ?? shotLight.color,
            );
        }
        placeHeadGlow(character, camera.quaternion);
    });
    const glowRef = useRef<Mesh<PlaneGeometry, MeshBasicMaterial>>(null);
    /** The staff's head: a glow that swells as the orb charges, and a
     *  flash as each cast leaves. */
    const placeHeadGlow = (
        character: Parameters<typeof isWeaponHeld>[0],
        facing: Quaternion,
    ) => {
        const mesh = glowRef.current;
        const staff = placeGemPoints(world, character);
        const at = character.get(TransformTrait)?.position;
        const [arcane, fire] = runesRef.current;
        arcane?.setRateMultiplier(0);
        fire?.setRateMultiplier(0);
        if (!mesh) return;
        const isHeld =
            !!staff && !!at && isWeaponHeld(character, WeaponName.Staff);
        const metres = isHeld
            ? readHeadGlow(staff, performance.now() / 1000)
            : 0;
        mesh.visible = metres > 0;
        if (!staff || !at || !isHeld) return;
        const cast = staffCasts[staff.cast - 1];
        const clip = readGemClip(staff);
        if (!mesh.visible) return;
        mesh.material.color.set(
            shotLooks[cast?.projectile ?? ProjectileName.ChargedOrb].color,
        );
        mesh.position.copy(gemAt);
        mesh.quaternion.copy(facing);
        mesh.scale.setScalar(metres);
        //  The drawn gather and charge stand in for the glow.
        if (clip) mesh.visible = false;
        const gather = gatherRef.current;
        if (!gather || !(staff.isCharging || (cast && !staff.isReleased)))
            return;
        gather.position.copy(gemEffectAt);
        gather.scale.setScalar(metres / headGlow.flashMetres);
        (cast?.name === CastName.FireBolt ? fire : arcane)?.setRateMultiplier(
            1,
        );
    };
    /** Fills the sword's aim input from the mouse while the staff is
     *  held and the devtools' switch is on, and lets it go otherwise. */
    const aimAtPointer = (character: Parameters<typeof isWeaponHeld>[0]) => {
        const isOn =
            staffSwitches.aimAtPointer &&
            pointerGround.isSet &&
            isWeaponHeld(character, WeaponName.Staff);
        if (!isOn) {
            if (aimRef.current) setInput(swordplay.inputs.aim, { x: 0, y: 0 });
            aimRef.current = false;
            return;
        }
        const at = character.get(TransformTrait)?.position;
        if (!at) return;
        aimRef.current = true;
        setInput(swordplay.inputs.aim, {
            x: pointerGround.x - at.x,
            y: -(pointerGround.z - at.z),
        });
    };
    return (
        <>
            <instancedMesh
                ref={boltsRef}
                args={[card, undefined, capacity]}
                frustumCulled={false}
                renderOrder={11}
            >
                <instancedBufferAttribute
                    attach="instanceColor"
                    args={[new Float32Array(capacity * 3), 3]}
                />
                <meshBasicMaterial
                    map={boltTexture}
                    toneMapped={false}
                    transparent
                    depthWrite={false}
                    blending={AdditiveBlending}
                />
            </instancedMesh>
            <mesh
                ref={glowRef}
                geometry={card}
                visible={false}
                frustumCulled={false}
                renderOrder={11}
            >
                <meshBasicMaterial
                    map={boltTexture}
                    toneMapped={false}
                    transparent
                    depthWrite={false}
                    blending={AdditiveBlending}
                />
            </mesh>
            <group ref={trailRef} />
            <group ref={gatherRef} />
            <Entity cosmetic>
                <group ref={fireballRef} visible={false} scale={fireDrawnScale}>
                    <Sprite
                        sheet={staffEffectsSheet}
                        clip="fireball"
                        pivot={SpritePivot.Center}
                        upright
                        blend={SpriteBlendMode.Alpha}
                        sortingLayer={flipbookLayer}
                    />
                </group>
            </Entity>
            {orbNames.map((name) => (
                <Entity cosmetic key={name}>
                    <group
                        ref={(group) => {
                            orbRefs.current[name] = group;
                        }}
                        visible={false}
                    >
                        <Sprite
                            sheet={staffEffectsSheet}
                            clip={orbClips[name]}
                            pivot={SpritePivot.Center}
                            upright
                            blend={SpriteBlendMode.Alpha}
                            sortingLayer={flipbookLayer}
                            recolor={readOrbRecolor(orbLevels[name])}
                        />
                    </group>
                </Entity>
            ))}
            <GemEffects />
            <PointLight
                ref={lightRef}
                intensity={0}
                distance={shotLight.distance}
                color={shotLight.color}
                priority={0}
            />
        </>
    );
}

const burstAt = new Vector3();

/** The fire bolt's burst where it lands: its colour, its particles and
 *  their spread, garnish under the drawn burst. */
export const fireBurst = { color: "#ff8a3c", count: 16, scale: 0.675 };

/** The drawn fireball and its hit, over their drawn size. */
export const fireDrawnScale = 1.5;

/** Each kind's drawn hit. */
const impactClips = {
    [ProjectileName.Bolt]: "bolt-impact",
    [ProjectileName.GreatBolt]: "great-bolt-impact",
    [ProjectileName.Orb]: "orb-impact",
    [ProjectileName.ChargedOrb]: "orb-impact",
    [ProjectileName.FireBolt]: "fire-impact",
    [ProjectileName.Skyfall]: "bolt-impact",
} as const;

/** Each shot's end: its drawn hit, sparks or flame over it, and an orb's
 *  mark on the ground. Reduce effects tones the drawing down and leaves
 *  the sparks out. */
export function StaffImpacts() {
    const effects = useParticles();
    const world = useWorld();
    useEvent(ProjectileEndedEvent, ({ record }) => {
        if (!isStaffShot(record.kind)) return;
        if (record.end === ProjectileEnd.Range && !isOrb(record.kind)) return;
        burstAt.set(record.x, record.y, record.z);
        const opacity = readEffectOpacity();
        staffFlipbooks.play(impactClips[record.kind], {
            at: burstAt,
            opacity,
            scale: record.kind === ProjectileName.FireBolt ? fireDrawnScale : 1,
        });
        const isBurst = isOrb(record.kind);
        if (isBurst) {
            //  On the ground under the burst, not at the launch's feet: a
            //  shot keeps its launch height, a jump's or a step's.
            burstAt.y =
                findGroundY(world, record.x, record.z) ??
                burstAt.y - projectileKinds[record.kind].height;
            markOrbGround(burstAt, {
                radius: record.burstRadius,
                level: record.level,
            });
        }
        if (opacity < 1) return;
        if (record.kind === ProjectileName.FireBolt) {
            effects.spawn(boltBurst, { at: burstAt, ...fireBurst });
            return;
        }
        //  A bolt's hit is its drawn flipbook alone: soft puffs over it
        //  read as dust and hide its shape.
        if (!isBurst) return;
        effects.spawn(particles.meleePuff, { at: burstAt, count: 18 });
        effects.spawn(particles.dustPuff, { at: burstAt });
    });
    return (
        <>
            <staffFlipbooks.View />
            <OrbGrounds />
        </>
    );
}

/** A burning body's flames: the embers rising off it, and their rate
 *  over the embers' own. */
export const burnFlames = { color: "#ff9a3c", rate: 1.6, height: 0.7 };

/** One burn's flames: embers that rise off the body while it burns. */
function BurnFlame({ index }: { index: number }) {
    const world = useWorld();
    const effects = useParticles();
    const groupRef = useRef<Group>(null);
    const handleRef = useRef<ParticleHandle>(undefined);
    useEffect(() => {
        const group = groupRef.current;
        if (!group) return;
        const handle = effects.follow(particles.embers, group, {
            color: burnFlames.color,
            rateMultiplier: 0,
            scale: 0.8,
        });
        handleRef.current = handle;
        return () => handle.stop();
    }, [effects]);
    useFrame(() => {
        const character = readLocalCharacter(world);
        const burn =
            character && readTrait(character, BurnsTrait)?.pool.burns[index];
        const at =
            burn && burn.entity !== 0
                ? burn.entity.get(TransformTrait)?.position
                : undefined;
        if (at)
            groupRef.current?.position.set(
                at.x,
                at.y + burnFlames.height,
                at.z,
            );
        handleRef.current?.setRateMultiplier(at ? burnFlames.rate : 0);
    });
    return <group ref={groupRef} />;
}

/** The flames on every body the local character's blows set burning. */
export function BurnFlames() {
    return (
        <>
            {Array.from({ length: burnPoolSize }, (_, index) => (
                <BurnFlame key={index} index={index} />
            ))}
        </>
    );
}
