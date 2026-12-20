import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    Color,
    DataTexture,
    LinearFilter,
    NearestFilter,
    Object3D,
    type Group,
    type InstancedMesh,
    type Mesh,
    type MeshBasicMaterial,
    type Points,
    type PointsMaterial,
    type Sprite,
} from "three";
import {
    bowDraw,
    bruteRumble,
    bruteSlam,
    heavySmash,
    rockCrack,
    tailOpen1,
} from "@spawnite/assets/sounds";
import impactSparks from "@spawnite/assets/particles/impact-sparks.json";
import {
    cameraShakeSettings,
    CoverClearing,
    isMotionReduced,
    playSound,
    PointLight,
    readLocalCharacter,
    readTrait,
    shakeCamera,
    useParticles,
    useSettings,
    useViewWriter,
    useWorld,
    type PointLightObject,
} from "@spawnite/engine";
import effectWoodChips from "../particles/wood-chips.json";
import { particles } from "../kits/diorama-village";
import { cleaveEffects, cleaveFeel, effectSettings, hitFeel } from "../hitFeel";
import { CleaveAct, CleaveTrait } from "../rootcleaver";
import { swordTuning } from "../swordplay";
import { SurfaceMaterial } from "../worldDamage";
import { findGroundMaterial } from "./groundMaterial";

//  Rootcleaver staged as the game's trailer beat, within the research's
//  comfort limits: one local flash, the brightest in the game, at the
//  blade and never the whole screen, a ring out along the ground, a hot
//  head racing down the lane, slabs of the ground's own stuff heaving
//  behind it, a slight dim, and a kick under the hit feel's cap. Reduce
//  effects, or the engine's Reduced motion, takes the dim, the kick, the
//  travelling light and the sparks, and tones the flash down.

//  ponytail: a one-loop copy, since the engine's spawn keeps a looping
//  effect streaming. A spawn that plays one loop itself lifts it.
const cleaveEmbers = structuredClone(particles.embers);
cleaveEmbers.object.ps.looping = false;
cleaveEmbers.object.ps.prewarm = false;

/** Every effect Rootcleaver plays that the kit's own list lacks, which the
 *  scene's `Particles` must hold. */
export const rootcleaverEffects: readonly object[] = [cleaveEmbers];

/** A soft white disc, bright in the middle, clear at the edge: the glow's
 *  and the dim's picture. */
function drawSoftDisc(size: number) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1)
        for (let x = 0; x < size; x += 1) {
            const dx = (x + 0.5) / size - 0.5;
            const dy = (y + 0.5) / size - 0.5;
            const fall = Math.max(0, 1 - Math.hypot(dx, dy) * 2);
            const at = (y * size + x) * 4;
            //  In every channel: a map reads alpha, an alphaMap green.
            data.fill(Math.round(255 * fall * fall), at, at + 4);
        }
    const texture = new DataTexture(data, size, size);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

const softDisc = drawSoftDisc(32);

/** A white band, bright along its middle and clear at both long edges:
 *  the crack's glow on the ground. */
function drawSoftBand(size: number) {
    const data = new Uint8Array(size * 4);
    for (let y = 0; y < size; y += 1) {
        const fall = Math.max(0, 1 - Math.abs((y + 0.5) / size - 0.5) * 2);
        data.fill(Math.round(255 * fall * fall), y * 4, y * 4 + 4);
    }
    const texture = new DataTexture(data, 1, size);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

const softBand = drawSoftBand(32);

/** A crisp ring two texels wide, as the pixel ground draws its edges:
 *  the strike's ring running out along the ground. */
function drawPixelRing(size: number) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1)
        for (let x = 0; x < size; x += 1) {
            const away = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
            const isRing = Math.abs(away - (size / 2 - 2)) < 1;
            data.fill(
                isRing ? 255 : 0,
                (y * size + x) * 4,
                (y * size + x + 1) * 4,
            );
        }
    const texture = new DataTexture(data, size, size);
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
}

const strikeRing = drawPixelRing(48);

/** Points along the crack. */
const crackPoints = 40;

/** The crack's glowing core, along local +x from 0 to the longest lane,
 *  jagged across it, widest behind its tip. Its colours are its brightness,
 *  for additive blending. */
function drawCrack() {
    const positions = new Float32Array(crackPoints * 6);
    const colors = new Float32Array(crackPoints * 6);
    const indices: number[] = [];
    let across = 0;
    //  A fixed jag, the same each cleave: the marks' cards draw the
    //  split's own jag beneath it.
    for (let point = 0; point < crackPoints; point += 1) {
        const x = (point / (crackPoints - 1)) * cleaveFeel.laneLength;
        across = Math.max(
            -0.09,
            Math.min(0.09, across + Math.sin(point * 12.9898) * 0.06),
        );
        const half = 0.12 + 0.07 * Math.abs(Math.sin(point * 4.1));
        positions.set([x, 0, across - half, x, 0, across + half], point * 6);
        colors.fill(1, point * 6, point * 6 + 6);
        if (point > 0) {
            const at = point * 2;
            indices.push(at - 2, at - 1, at, at - 1, at + 1, at);
        }
    }
    return new BufferGeometry()
        .setAttribute("position", new BufferAttribute(positions, 3))
        .setAttribute("color", new BufferAttribute(colors, 3))
        .setIndex(indices);
}

const crackGeometry = drawCrack();
const crackColors = crackGeometry.getAttribute("color") as BufferAttribute;
/** The crack's white-gold, its hottest, its ember and its cold colour. */
const white = new Color("#fff2c4");
const hot = new Color("#ffc15a");
const ember = new Color("#ff5a1a");
const cold = new Color("#000000");
const glowColor = new Color("#ffc46b");
const heat = new Color();

/** The crack's colour, as brightness for additive blending, `ageSeconds`
 *  after the front passed it: white-gold at the head, ember behind it,
 *  dark once cooled; black before the front reaches it. */
export function measureCrackHeat(ageSeconds: number, color: Color) {
    const { hotSeconds, emberSeconds, coolSeconds, crackGlow } = cleaveFeel;
    if (ageSeconds < 0) return color.copy(cold);
    if (ageSeconds < hotSeconds)
        return color
            .copy(white)
            .lerp(hot, ageSeconds / hotSeconds)
            .multiplyScalar(crackGlow * 1.4);
    if (ageSeconds < emberSeconds)
        return color
            .copy(hot)
            .lerp(
                ember,
                (ageSeconds - hotSeconds) / (emberSeconds - hotSeconds),
            )
            .multiplyScalar(
                crackGlow *
                    (1.4 -
                        0.6 *
                            ((ageSeconds - hotSeconds) /
                                (emberSeconds - hotSeconds))),
            );
    const cool = Math.min(
        1,
        (ageSeconds - emberSeconds) / (coolSeconds - emberSeconds),
    );
    return color
        .copy(ember)
        .lerp(cold, cool)
        .multiplyScalar(crackGlow * 0.8 * (1 - cool));
}

/** Slabs heaved up along the fissure: each a distance down the lane, a
 *  side of it, a turn, a size, and the seconds it rises behind the front,
 *  those farther off the line later. */
const slabs = Array.from({ length: 14 }, (_, index) => {
    const away = 0.3 + ((index * 0.618) % 1) * 0.25;
    return {
        distance: (index + 0.5) * (cleaveFeel.laneLength / 14),
        side: index % 2 === 0 ? away : -away,
        turn: (index * 2.39996) % Math.PI,
        size: 0.65 + ((index * 0.381) % 1) * 0.55,
        lagShare: (away - 0.3) / 0.25,
    };
});

/** A slab's box, its top one colour and its sides another, as vertex
 *  colours a Lambert material lights. */
function drawSlab(top: string, sides: string) {
    const geometry = new BoxGeometry(0.42, 0.34, 0.36);
    const topColor = new Color(top);
    const sideColor = new Color(sides);
    const colors = new Float32Array(
        geometry.getAttribute("position").count * 3,
    );
    //  A box's faces run +x, -x, +y, -y, +z, -z, four corners each.
    for (let corner = 0; corner < colors.length / 3; corner += 1)
        (Math.floor(corner / 4) === 2 ? topColor : sideColor).toArray(
            colors,
            corner * 3,
        );
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    return geometry;
}

/** Turf over dark earth, for grass and dirt, and paving, for stone. */
const turfSlab = drawSlab("#3f6e2d", "#5a4535");
const pavingSlab = drawSlab("#8d95a3", "#4b5163");

/** Motes the gather draws in. */
const moteCount = 16;
const motePositions = new Float32Array(moteCount * 3);
const moteStarts = Array.from({ length: moteCount }, (_, index) => {
    const angle = index * 2.39996;
    const radius = 1.2 + (index % 4) * 0.2;
    return {
        x: Math.cos(angle) * radius,
        y: 0.2 + ((index * 0.37) % 1.4),
        z: Math.sin(angle) * radius,
    };
});

/** Metres between the debris bursts the front throws. */
const debrisSpacing = 0.6;
/** The embers effect's sphere across, which its scale stretches along
 *  the split. */
const emberSphere = 0.5;

const dummy = new Object3D();
const at = { x: 0, y: 0, z: 0 };
const along = { x: 0, y: 0.5, z: 0 };
const stoneColor = "#b9bec4";
const earthColor = "#5d4b3e";
const up = { x: 0, y: 1, z: 0.15 };

/** Whether the ground at (x, z) is paving, so what the fissure throws up
 *  there is stone, not turf and earth. */
const isPaving = (world: ReturnType<typeof useWorld>, x: number, z: number) => {
    const material = findGroundMaterial(world, { x, z });
    return (
        material === SurfaceMaterial.Stone || material === SurfaceMaterial.Wall
    );
};

/** Whether the player asked for fewer effects, by Reduce effects or the
 *  engine's Reduced motion. */
export const isReduced = () =>
    effectSettings.isReduced || isMotionReduced(useSettings.getState());

/** What the view keeps between frames: the beats it has started, the
 *  clock seconds each began at, and which slabs heave from paving. */
interface Seen {
    character: ReturnType<typeof readLocalCharacter>;
    count: number;
    strikes: number;
    pressAt: number;
    strikeAt: number;
    frontEndAt: number;
    debrisAt: number;
    isCooling: boolean;
    isRumbling: boolean;
    slabPaving: boolean[];
}

/** A staging that has seen no beat yet. */
const unseen = (): Omit<Seen, "character"> => ({
    count: -1,
    strikes: -1,
    pressAt: -99,
    strikeAt: -99,
    frontEndAt: -99,
    debrisAt: 0,
    isCooling: false,
    isRumbling: false,
    slabPaving: slabs.map(() => false),
});

/** The lane the gather parts the grass along, while it runs. */
interface Parting {
    fromX: number;
    fromZ: number;
    aimX: number;
    aimZ: number;
    length: number;
}

/** Metres between the circles that part the grass along the seam. */
const partingSpacing = 0.5;

/** The share of the way out an ease-out has run at `share` of its time. */
const easeOut = (share: number) => 1 - (1 - share) * (1 - share);

/** Rootcleaver's gather, strike, fissure and aftermath, drawn from the local
 *  character's `CleaveTrait`. */
export function RootcleaverEffects() {
    const world = useWorld();
    const effects = useParticles();
    const writer = useViewWriter();
    const [parting, setParting] = useState<Parting | null>(null);
    const laneRef = useRef<Group>(null);
    const crackRef = useRef<Mesh>(null);
    const bandRef = useRef<Mesh>(null);
    const seamRef = useRef<Mesh>(null);
    const dimRef = useRef<Mesh>(null);
    const ringRef = useRef<Mesh>(null);
    const glowRef = useRef<Sprite>(null);
    const headRef = useRef<Sprite>(null);
    const motesRef = useRef<Points>(null);
    const turfRef = useRef<InstancedMesh>(null);
    const pavingRef = useRef<InstancedMesh>(null);
    const flashRef = useRef<PointLightObject>(null);
    const frontLightRef = useRef<PointLightObject>(null);
    const seenRef = useRef<Seen>({ ...unseen(), character: undefined });
    useFrame(({ clock }) => {
        const character = readLocalCharacter(world);
        const cleave = character && readTrait(character, CleaveTrait);
        const lane = laneRef.current;
        if (!lane) return;
        const seen = seenRef.current;
        //  A character that respawns, or one stood elsewhere, is a new
        //  entity: its staging starts clean, so no beat freezes on screen
        //  and no old count reads as a press.
        if (character !== seen.character) {
            Object.assign(seen, unseen(), { character });
            lane.visible = false;
            setParting(null);
            for (const light of [flashRef.current, frontLightRef.current])
                if (light) light.intensity = 0;
        }
        if (!cleave) return;
        lane.visible = true;
        const now = clock.elapsedTime;
        const reduced = isReduced();
        const isFirst = seen.count < 0;
        //  The press: the gather starts.
        if (cleave.count !== seen.count) {
            seen.count = cleave.count;
            if (!isFirst) {
                seen.pressAt = now;
                seen.frontEndAt = -99;
                if (cleaveEffects.sound)
                    playSound(bowDraw, { pitch: [0.42, 0.46], volume: 0.9 });
            }
        }
        //  The seam's grass parts through the gather and the run, then the
        //  marks' own clearings keep the lane open.
        const isParted =
            cleaveEffects.seamClearing &&
            !isFirst &&
            (cleave.act === CleaveAct.Windup || cleave.act === CleaveAct.Front);
        if (isParted !== (parting !== null))
            setParting(
                isParted
                    ? {
                          fromX: cleave.fromX,
                          fromZ: cleave.fromZ,
                          aimX: cleave.aimX,
                          aimZ: cleave.aimZ,
                          length: cleave.laneLength,
                      }
                    : null,
            );
        lane.position.set(cleave.fromX, cleave.fromY + 0.05, cleave.fromZ);
        lane.rotation.set(0, Math.atan2(-cleave.aimZ, cleave.aimX), 0);
        //  The strike: flash, ring, sparks and clods, kick and the heaviest
        //  contact.
        if (cleave.strikes !== seen.strikes) {
            const isNew = seen.strikes >= 0;
            seen.strikes = cleave.strikes;
            if (isNew) {
                seen.strikeAt = now;
                seen.debrisAt = 0;
                seen.isCooling = false;
                seen.isRumbling = false;
                slabs.forEach((slab, index) => {
                    seen.slabPaving[index] = isPaving(
                        world,
                        cleave.fromX +
                            cleave.aimX * slab.distance +
                            cleave.aimZ * slab.side,
                        cleave.fromZ +
                            cleave.aimZ * slab.distance -
                            cleave.aimX * slab.side,
                    );
                });
                at.x = cleave.fromX + cleave.aimX * 0.45;
                at.y = cleave.fromY + 0.1;
                at.z = cleave.fromZ + cleave.aimZ * 0.45;
                if (cleaveEffects.sound) {
                    playSound(heavySmash, { pitch: [0.8, 0.86], volume: 0.9 });
                    playSound(rockCrack, { pitch: [0.68, 0.74], volume: 0.8 });
                    playSound(bruteSlam, { pitch: [0.85, 0.9], volume: 0.6 });
                    playSound(tailOpen1, { pitch: [0.5, 0.55], volume: 0.5 });
                }
                if (cleaveEffects.debris) {
                    for (let index = 0; index < 8; index += 1) {
                        const angle = (index / 8) * Math.PI * 2;
                        effects.spawn(particles.dustPuff, {
                            at: {
                                x: at.x + Math.cos(angle) * 0.5,
                                y: at.y,
                                z: at.z + Math.sin(angle) * 0.5,
                            },
                        });
                    }
                }
                //  Sparks and clods thrown above head height.
                if (cleaveEffects.sparks && !reduced) {
                    const isStone = isPaving(world, at.x, at.z);
                    effects.spawn(effectWoodChips, {
                        at,
                        direction: up,
                        color: isStone ? stoneColor : earthColor,
                        count: 18,
                        scale: 1.2,
                    });
                    effects.spawn(impactSparks, {
                        at,
                        direction: up,
                        color: "#ffd27a",
                        count: 24,
                    });
                }
                if (cleaveEffects.kick && !reduced) {
                    cameraShakeSettings.recovery = hitFeel.shakeRecovery;
                    shakeCamera(writer, { strength: cleaveFeel.shake, at });
                }
            }
        }
        const sincePress = now - seen.pressAt;
        const sinceStrike = now - seen.strikeAt;
        const isGathering = cleave.act === CleaveAct.Windup;
        const gather = isGathering
            ? Math.min(
                  1,
                  (sincePress * swordTuning.tempo) / cleaveFeel.windupSeconds,
              )
            : 0;
        //  The dim and the seam: up through the gather, gone soon after.
        const fade = isGathering ? gather : Math.max(0, 1 - sinceStrike / 0.2);
        const dim = dimRef.current;
        if (dim) {
            dim.visible = cleaveEffects.dim && !reduced && fade > 0;
            dim.scale.setScalar(cleaveFeel.dimRadius * 2);
            (dim.material as MeshBasicMaterial).opacity = cleaveFeel.dim * fade;
        }
        const seam = seamRef.current;
        if (seam) {
            seam.visible = cleaveEffects.seam && fade > 0;
            seam.scale.set(cleave.laneLength, 1, 1);
            seam.position.x = cleave.laneLength / 2;
            (seam.material as MeshBasicMaterial).opacity = 0.6 * fade;
        }
        //  The blade's glow: rising with the sword, then flaring hard at
        //  the ground and gone.
        const glow = glowRef.current;
        if (glow) {
            const flare = Math.max(0, 1 - sinceStrike / 0.18);
            const isShown =
                cleaveEffects.glow && (isGathering || (flare > 0 && !isFirst));
            glow.visible = isShown;
            if (isShown) {
                const height = isGathering ? 0.8 + gather * 1.1 : 0.2;
                const ahead = isGathering ? 0.15 : 0.45;
                const core = reduced ? 0.5 : 1;
                glow.position.set(ahead, height, 0);
                glow.scale.setScalar(
                    isGathering
                        ? 0.35 + gather * 0.6
                        : cleaveFeel.coreSize * core * flare + 0.2,
                );
                glow.material.color
                    .copy(glowColor)
                    .multiplyScalar(
                        isGathering
                            ? 1.2 + gather * 2
                            : cleaveFeel.coreGlow * core * flare,
                    );
            }
        }
        const motes = motesRef.current;
        if (motes) {
            motes.visible = cleaveEffects.motes && isGathering;
            if (motes.visible) {
                const pull = gather * gather;
                const height = 0.8 + gather * 1.1;
                moteStarts.forEach((start, index) => {
                    motePositions[index * 3] =
                        start.x * (1 - pull) + 0.15 * pull;
                    motePositions[index * 3 + 1] =
                        start.y * (1 - pull) + height * pull;
                    motePositions[index * 3 + 2] = start.z * (1 - pull);
                });
                motes.geometry.attributes.position.needsUpdate = true;
                (motes.material as PointsMaterial).opacity = 0.4 + gather * 0.6;
            }
        }
        //  The flash: full for a moment, then gone fast.
        const flash = flashRef.current;
        if (flash) {
            const left =
                sinceStrike < cleaveFeel.flashHoldSeconds
                    ? 1
                    : Math.max(
                          0,
                          1 -
                              (sinceStrike - cleaveFeel.flashHoldSeconds) /
                                  cleaveFeel.flashSeconds,
                      );
            flash.position.set(0.45, 0.6, 0);
            flash.intensity =
                cleaveEffects.flash && !isFirst
                    ? cleaveFeel.flashIntensity * left * (reduced ? 0.3 : 1)
                    : 0;
            flash.distance = cleaveFeel.flashDistance;
        }
        //  The ring running out from the blade along the ground.
        const ring = ringRef.current;
        if (ring) {
            const age = sinceStrike / cleaveFeel.ringSeconds;
            ring.visible = cleaveEffects.ring && !isFirst && age < 1;
            if (ring.visible) {
                const radius =
                    0.3 + (cleaveFeel.ringRadius - 0.3) * easeOut(age);
                ring.scale.set(radius * 2, radius * 2, 1);
                (ring.material as MeshBasicMaterial).color
                    .copy(hot)
                    .multiplyScalar(2 * (1 - age));
            }
        }
        //  The fissure: the crack hot behind the front and cooling down
        //  its length, each point by the seconds since the front passed it.
        const speed =
            (cleaveFeel.laneLength * swordTuning.tempo) /
            cleaveFeel.frontSeconds;
        const isRunning = cleave.act === CleaveAct.Front;
        if (!isRunning && cleave.front > 0 && seen.frontEndAt < seen.strikeAt)
            seen.frontEndAt = now;
        const sinceEnd =
            seen.frontEndAt > seen.strikeAt ? now - seen.frontEndAt : 0;
        const ageAt = (distance: number) =>
            (cleave.front - distance) / speed + sinceEnd;
        const cool = Math.min(1, sinceEnd / cleaveFeel.coolSeconds);
        const crack = crackRef.current;
        if (crack) {
            crack.visible =
                cleaveEffects.crack &&
                cleave.front > 0 &&
                ageAt(0) < cleaveFeel.coolSeconds &&
                !isFirst;
            if (crack.visible) {
                const shown = Math.floor(
                    (cleave.front / cleaveFeel.laneLength) * (crackPoints - 1),
                );
                crack.geometry.setDrawRange(0, shown * 6);
                for (let point = 0; point <= shown; point += 1) {
                    measureCrackHeat(
                        ageAt(
                            (point / (crackPoints - 1)) * cleaveFeel.laneLength,
                        ),
                        heat,
                    );
                    heat.toArray(crackColors.array, point * 6);
                    heat.toArray(crackColors.array, point * 6 + 3);
                }
                crackColors.needsUpdate = true;
            }
        }
        //  The glow the crack throws on the ground round it, gone early in
        //  the cooling.
        const band = bandRef.current;
        if (band) {
            const left = Math.max(0, 1 - cool / 0.4);
            band.visible =
                cleaveEffects.crack && cleave.front > 0 && left > 0 && !isFirst;
            band.scale.set(cleave.front, cleaveFeel.bandWidth, 1);
            band.position.x = cleave.front / 2;
            (band.material as MeshBasicMaterial).opacity =
                cleaveFeel.bandGlow * left;
        }
        //  The front's bright head, racing down the lane.
        const head = headRef.current;
        if (head) {
            head.visible = cleaveEffects.head && isRunning && !isFirst;
            if (head.visible) {
                head.position.set(cleave.front, 0.25, 0);
                head.scale.setScalar(
                    cleaveFeel.headSize * (0.9 + 0.15 * Math.sin(now * 70)),
                );
                head.material.color
                    .copy(white)
                    .multiplyScalar(cleaveFeel.headGlow);
            }
        }
        const frontLight = frontLightRef.current;
        if (frontLight) {
            frontLight.position.set(cleave.front, 0.5, 0);
            frontLight.intensity =
                cleaveEffects.frontLight && !reduced && isRunning
                    ? cleaveFeel.frontLightIntensity
                    : 0;
            frontLight.distance = cleaveFeel.frontLightDistance;
        }
        if (isRunning && !seen.isRumbling) {
            seen.isRumbling = true;
            if (cleaveEffects.sound)
                playSound(bruteRumble, { pitch: [1.15, 1.25], volume: 0.6 });
        }
        //  Chips, clods and dust thrown out as the front passes, of the
        //  ground it passes.
        if (cleaveEffects.debris && !isFirst)
            while (seen.debrisAt <= cleave.front && cleave.front > 0) {
                at.x = cleave.fromX + cleave.aimX * seen.debrisAt;
                at.y = cleave.fromY + 0.1;
                at.z = cleave.fromZ + cleave.aimZ * seen.debrisAt;
                const side =
                    Math.round(seen.debrisAt / debrisSpacing) % 2 === 0
                        ? 1
                        : -1;
                along.x = cleave.aimZ * side + cleave.aimX * 0.4;
                along.z = -cleave.aimX * side + cleave.aimZ * 0.4;
                effects.spawn(effectWoodChips, {
                    at,
                    direction: along,
                    color: isPaving(world, at.x, at.z)
                        ? stoneColor
                        : earthColor,
                    count: 12,
                });
                effects.spawn(particles.meleePuff, { at, count: 3 });
                effects.spawn(particles.dustPuff, { at });
                seen.debrisAt += debrisSpacing;
            }
        //  The aftermath: embers rising along the whole cooling split for
        //  the embers' one loop, and a few wisps of dust.
        if (cleaveEffects.embers && sinceEnd > 0 && !seen.isCooling) {
            seen.isCooling = true;
            const yaw = Math.atan2(-cleave.aimZ, cleave.aimX);
            const half = cleave.front / 2;
            at.x = cleave.fromX + cleave.aimX * half;
            at.y = cleave.fromY + 0.05;
            at.z = cleave.fromZ + cleave.aimZ * half;
            effects.spawn(cleaveEmbers, {
                at,
                yaw,
                scale: [cleave.front / emberSphere, 0.4, 0.5],
            });
            for (const share of [0.25, 0.6, 0.9]) {
                at.x = cleave.fromX + cleave.aimX * cleave.front * share;
                at.z = cleave.fromZ + cleave.aimZ * cleave.front * share;
                effects.spawn(particles.dustPuff, { at, count: 2 });
            }
        }
        //  Slabs of the ground's own stuff heave up behind the front, tilt
        //  away from the line and fall back into it; the lips' rubble marks
        //  stay where they sank.
        const turf = turfRef.current;
        const paving = pavingRef.current;
        if (turf && paving) {
            let turfCount = 0;
            let pavingCount = 0;
            slabs.forEach((slab, index) => {
                if (!cleaveEffects.slabs || isFirst) return;
                if (slab.distance > cleave.front) return;
                const share =
                    (ageAt(slab.distance) -
                        cleaveFeel.slabLag * slab.lagShare) /
                    cleaveFeel.slabSeconds;
                if (share < 0 || share > 1) return;
                const rise =
                    share < 0.3
                        ? easeOut(share / 0.3)
                        : 1 - ((share - 0.3) / 0.7) ** 2;
                const sink = share > 0.8 ? ((share - 0.8) / 0.2) * 0.25 : 0;
                const away = Math.sign(slab.side);
                dummy.position.set(
                    slab.distance,
                    rise * cleaveFeel.slabHeave - 0.08 - sink,
                    slab.side + away * 0.12 * rise,
                );
                dummy.rotation.set(
                    away * (0.2 + 0.55 * Math.min(1, share / 0.4)),
                    slab.turn,
                    rise * 0.25,
                );
                dummy.scale.set(slab.size * 1.1, slab.size, slab.size * 0.9);
                dummy.updateMatrix();
                if (seen.slabPaving[index]) {
                    paving.setMatrixAt(pavingCount, dummy.matrix);
                    pavingCount += 1;
                } else {
                    turf.setMatrixAt(turfCount, dummy.matrix);
                    turfCount += 1;
                }
            });
            for (const [mesh, count] of [
                [turf, turfCount],
                [paving, pavingCount],
            ] as const) {
                mesh.count = count;
                mesh.visible = count > 0;
                mesh.instanceMatrix.needsUpdate = true;
            }
        }
    });
    return (
        <>
            {parting &&
                Array.from(
                    {
                        length: Math.max(
                            1,
                            Math.ceil(parting.length / partingSpacing),
                        ),
                    },
                    (_, index) => {
                        const distance = Math.min(
                            parting.length,
                            (index + 0.5) * partingSpacing,
                        );
                        return (
                            <CoverClearing
                                key={index}
                                center={[
                                    parting.fromX + parting.aimX * distance,
                                    parting.fromZ + parting.aimZ * distance,
                                ]}
                                radius={cleaveFeel.seamClearRadius}
                                falloff={0.6}
                            />
                        );
                    },
                )}
            <group ref={laneRef}>
                <mesh
                    ref={dimRef}
                    rotation={[-Math.PI / 2, 0, 0]}
                    visible={false}
                    renderOrder={2}
                >
                    <planeGeometry args={[1, 1]} />
                    <meshBasicMaterial
                        color="#000000"
                        alphaMap={softDisc}
                        transparent
                        depthWrite={false}
                    />
                </mesh>
                <mesh
                    ref={seamRef}
                    rotation={[-Math.PI / 2, 0, 0]}
                    visible={false}
                    renderOrder={3}
                >
                    <planeGeometry args={[1, 0.08]} />
                    <meshBasicMaterial
                        color="#ffb060"
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </mesh>
                <mesh
                    ref={ringRef}
                    position={[0.45, 0.04, 0]}
                    rotation={[-Math.PI / 2, 0, 0]}
                    visible={false}
                    renderOrder={3}
                >
                    <planeGeometry args={[1, 1]} />
                    <meshBasicMaterial
                        alphaMap={strikeRing}
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </mesh>
                <mesh
                    ref={bandRef}
                    rotation={[-Math.PI / 2, 0, 0]}
                    visible={false}
                    renderOrder={3}
                >
                    <planeGeometry args={[1, 1]} />
                    <meshBasicMaterial
                        color="#ff9a40"
                        alphaMap={softBand}
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </mesh>
                <mesh
                    ref={crackRef}
                    geometry={crackGeometry}
                    visible={false}
                    renderOrder={4}
                >
                    <meshBasicMaterial
                        vertexColors
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </mesh>
                <sprite ref={glowRef} visible={false} renderOrder={11}>
                    <spriteMaterial
                        map={softDisc}
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </sprite>
                <sprite ref={headRef} visible={false} renderOrder={11}>
                    <spriteMaterial
                        map={softDisc}
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </sprite>
                <points ref={motesRef} visible={false} renderOrder={11}>
                    <bufferGeometry>
                        <bufferAttribute
                            attach="attributes-position"
                            args={[motePositions, 3]}
                        />
                    </bufferGeometry>
                    <pointsMaterial
                        color="#ffd890"
                        size={0.07}
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </points>
                <instancedMesh
                    ref={turfRef}
                    args={[turfSlab, undefined, slabs.length]}
                    frustumCulled={false}
                    visible={false}
                    castShadow
                >
                    <meshLambertMaterial vertexColors />
                </instancedMesh>
                <instancedMesh
                    ref={pavingRef}
                    args={[pavingSlab, undefined, slabs.length]}
                    frustumCulled={false}
                    visible={false}
                    castShadow
                >
                    <meshLambertMaterial vertexColors />
                </instancedMesh>
                <PointLight
                    ref={flashRef}
                    color="#ffd08a"
                    intensity={0}
                    distance={cleaveFeel.flashDistance}
                    priority={3}
                />
                <PointLight
                    ref={frontLightRef}
                    color="#ff9a48"
                    intensity={0}
                    distance={cleaveFeel.frontLightDistance}
                    priority={3}
                />
            </group>
        </>
    );
}
