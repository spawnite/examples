import { useRef, useState, use } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    DoubleSide,
    Quaternion,
    RingGeometry,
    type Group,
    type Mesh,
    type MeshBasicMaterial,
} from "three";
import {
    arrowLoose3,
    cardSlide,
    impactRock1,
    impactRock2,
    impactRock3,
    rockCrack,
} from "@spawnite/assets/sounds";
import {
    monsterGateRoot,
    monsterGateRootFrostroot,
    monsterGateRootFrostrootHurt,
    monsterGateRootHurt,
    monsterGateRootMossback,
    monsterGateRootMossbackHurt,
} from "@spawnite/assets/sprites";
import gateRootData from "@spawnite/assets/sprites/characters/monster-gate-root.json";
import gateRootHurtData from "@spawnite/assets/sprites/characters/monster-gate-root-hurt.json";
import frostrootData from "@spawnite/assets/sprites/characters/monster-gate-root-frostroot.json";
import frostrootHurtData from "@spawnite/assets/sprites/characters/monster-gate-root-frostroot-hurt.json";
import mossbackData from "@spawnite/assets/sprites/characters/monster-gate-root-mossback.json";
import mossbackHurtData from "@spawnite/assets/sprites/characters/monster-gate-root-mossback-hurt.json";
import {
    Chase,
    ChaseMode,
    DownedTrait,
    Entity,
    Faction,
    Health,
    playSound,
    PoseTrait,
    readTrait,
    Respawn,
    TargetableTrait,
    TransformTrait,
    useClipMark,
    useEntity,
    useParticles,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import {
    defineSpriteSheet,
    type SpriteDataClipOptions,
    type SpriteRecolorOption,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import { particles } from "../kits/diorama-village";
import { footstepMark } from "../kits/diorama-village/strides";
import {
    GateRootAct,
    gateRootHurt,
    gateRootSweep,
    GateRootTrait,
    gateRootTuning,
    GateRootVariant,
    gateRootVariants,
    gateRootWalk,
    nearGateRootHome,
} from "../gateRoot";
import {
    dustPuffCount,
    isFlashShown,
    readFlashColor,
    readFlashSeconds,
    readStaffShare,
} from "../hitFeel";
import type { HurtStage } from "../hurtLooks";
import { HurtLook } from "../views/HurtLook";
import { CharacterLightContext } from "../../views/characterLight";

//  Texels a cycle the planted foot moves back, the same each way since the
//  rows are built from one gait. The move plays at its ground speed over
//  this, as Hades' Wretched Thug's walk keeps pace (from memory).
const walkCycleTexels = 112;
const ways = ["down", "left", "right", "up"] as const;

/** The sheet's clips at `pixelsPerMetre`: each tag as drawn, the move
 *  at its stride, and the tell opened on a step of the move, so its turn
 *  to the aim is a step. */
//  ponytail: the turn is a drawn step over the teleport's snap; a chaser
//  that turns in place with a drawn cycle, in the engine, lifts it.
function readGateRootClips(pixelsPerMetre = 58) {
    const clips: Record<string, SpriteDataClipOptions> = {};
    for (const { name } of gateRootData.meta.frameTags) clips[name] = {};
    for (const way of ways) {
        const cycleSeconds =
            gateRootData.frames[`move-${way}-0`].duration * 8e-3;
        clips[`move-${way}`] = {
            strideSpeed: walkCycleTexels / pixelsPerMetre / cycleSeconds,
        };
        clips[`tell-${way}`] = {
            frames: [`move-${way}-1`, `tell-${way}-0`, `tell-${way}-1`],
            durationSeconds: [0.1, 0.225, 0.225],
        };
    }
    return clips;
}

/** The Gate Root's sheet: idle, move, tell, attack, hurt, death and
 *  stagger, each facing down, left, right and up. */
export const gateRootSheet = defineSpriteSheet({
    image: monsterGateRoot,
    data: gateRootData,
    pixelsPerMetre: 58,
    clips: readGateRootClips(),
});

/** The Gate Root cracked, every frame of its sheet drawn wounded by
 *  packages/assets/scripts/hurt-sheet.mjs, so it plays the same clips. */
const gateRootHurtSheet = defineSpriteSheet({
    image: monsterGateRootHurt,
    data: gateRootHurtData,
    pixelsPerMetre: 58,
    clips: readGateRootClips(),
});

/** The Gate Root's one hurt look, from the devtools' share of its health
 *  down, its chips the pale stone of its plates. */
export const gateRootHurtStages: readonly HurtStage[] = [
    {
        sheet: gateRootHurtSheet,
        get below() {
            return gateRootHurt.below;
        },
        chips: "#d8d0bf",
    },
];

/** How a kind of Gate Root is drawn: its sheet, its hurt looks, the
 *  colours the engine's recolor gives its copy of a sheet, and the burst
 *  its blow leaves on the player where the blow does more than hurt. */
interface GateRootLook {
    sheet: SpriteSheet;
    hurtStages: readonly HurtStage[];
    recolor?: SpriteRecolorOption;
    strikeColour?: string;
}

/** What `defineGateRootLook` takes: a kind's sheet and hurt sheet, its
 *  chips' colour and its size against the Gate Root's. */
interface GateRootLookOptions extends Pick<
    GateRootLook,
    "recolor" | "strikeColour"
> {
    image: string;
    data: typeof gateRootData;
    hurtImage: string;
    hurtData: typeof gateRootData;
    chips: string;
    scale?: number;
}

/** A kind's look: its sheet and its one hurt stage at its size. */
function defineGateRootLook(options: GateRootLookOptions): GateRootLook {
    const pixelsPerMetre = 58 / (options.scale ?? 1);
    const sheet = defineSpriteSheet({
        image: options.image,
        data: options.data,
        pixelsPerMetre,
        clips: readGateRootClips(pixelsPerMetre),
    });
    const hurtSheet = defineSpriteSheet({
        image: options.hurtImage,
        data: options.hurtData,
        pixelsPerMetre,
        clips: readGateRootClips(pixelsPerMetre),
    });
    return {
        sheet,
        hurtStages: [
            {
                sheet: hurtSheet,
                get below() {
                    return gateRootHurt.below;
                },
                chips: options.chips,
            },
        ],
        recolor: options.recolor,
        strikeColour: options.strikeColour,
    };
}

//  The cheapest route that reads at a glance, kind by kind: the engine's
//  recolor where two hue ranges carry the look, a sheet painted by
//  packages/assets/scripts/variant-sheet.mjs where a drawn cap must too.
//  The roots and the lit core share one band of hues, so a recolor moves
//  them together.
/** Each kind's look. */
const gateRootLooks: Record<GateRootVariant, GateRootLook> = {
    [GateRootVariant.Plain]: {
        sheet: gateRootSheet,
        hurtStages: gateRootHurtStages,
    },
    [GateRootVariant.Mossback]: defineGateRootLook({
        image: monsterGateRootMossback,
        data: mossbackData,
        hurtImage: monsterGateRootMossbackHurt,
        hurtData: mossbackHurtData,
        chips: "#9aa88a",
        scale: gateRootVariants[GateRootVariant.Mossback].scale,
    }),
    //  Its stone charred near black, its roots and core a molten red
    //  orange, so the drawn cracks glow on the dark stone.
    [GateRootVariant.Emberroot]: defineGateRootLook({
        image: monsterGateRoot,
        data: gateRootData,
        hurtImage: monsterGateRootHurt,
        hurtData: gateRootHurtData,
        chips: "#4a3e38",
        strikeColour: "#ff8a2a",
        recolor: [
            { hueRange: [0.9, 0.09], hue: 0.045, minSaturation: 0.44 },
            { hueRange: [0, 0.17], hue: 0.06, brightness: 0.34 },
        ],
    }),
    [GateRootVariant.Frostroot]: defineGateRootLook({
        image: monsterGateRootFrostroot,
        data: frostrootData,
        hurtImage: monsterGateRootFrostrootHurt,
        hurtData: frostrootHurtData,
        chips: "#d8ecfa",
        strikeColour: "#cfeaff",
    }),
    //  Six tenths the size, its roots and core a violet no other kind
    //  wears.
    [GateRootVariant.Rootling]: defineGateRootLook({
        image: monsterGateRoot,
        data: gateRootData,
        hurtImage: monsterGateRootHurt,
        hurtData: gateRootHurtData,
        chips: "#d8d0bf",
        scale: gateRootVariants[GateRootVariant.Rootling].scale,
        recolor: { hueRange: [0.92, 0.09], hue: 0.8, minSaturation: 0.35 },
    }),
};

const height = 1.5;
const targets = [nearGateRootHome];
const clips = { idle: "idle", walk: "move", run: "move" } as const;

/** Where a Gate Root stands, which is its home: its leash is measured
 *  from here and a devtools reset stands it here again. */
export interface GateRootProps extends Pick<EntityProps, "position"> {
    /** Its kind, the plain Gate Root unless set. */
    variant?: GateRootVariant;
}

/** A Gate Root: a squat root creature grown round a fallen gate lintel.
 *  It walks up to the player, plants and sweeps its slab arm low, takes
 *  three sword hits, and folds into a chip pile that grows back. */
export function GateRoot({
    position = [0, 0, 0],
    variant = GateRootVariant.Plain,
}: GateRootProps) {
    const [x, , z] = position;
    const kind = gateRootVariants[variant];
    return (
        <Entity
            name="GateRoot"
            position={position}
            traits={[
                GateRootTrait({ homeX: x, homeZ: z, variant }),
                PoseTrait,
                TargetableTrait({ faction: Faction.Hostile }),
            ]}
            ai={{
                is: "a Gate Root, a monster that sweeps its slab arm low",
                actions: ["strike it", "jump its sweep"],
            }}
        >
            <Chase
                speed={gateRootWalk.speed * kind.walkShare}
                reach={gateRootTuning.reach * kind.scale}
                radius={gateRootTuning.radius * kind.scale}
                height={height * kind.scale}
                mode={ChaseMode.Route}
                approachSlots
                orientToMovement
                targets={targets}
            />
            <Health maximum={kind.health} />
            <Respawn seconds={gateRootTuning.respawnSeconds} />
            <Views>
                <GateRootBody variant={variant} />
            </Views>
        </Entity>
    );
}

//  A dry stone scrape as the slab draws back, a low whoosh as it sweeps
//  and a stone clack as it settles dead. The library holds no stone
//  scrape, so a card's slide plays two octaves down.
const scrape = { url: cardSlide, pitch: [0.3, 0.36] as [number, number] };
const clacks = [impactRock1, impactRock2, impactRock3];

const parentTurn = new Quaternion();

//  The sweep's arc on the ground, pointing along local +y, which the view
//  turns to the locked aim: a faint fan through the tell that shows how
//  far the slab reaches, and a bright crescent as it passes.
const tellGeometry = new RingGeometry(
    0.3,
    gateRootSweep.reach,
    24,
    1,
    Math.PI / 2 - gateRootSweep.arcRadians / 2,
    gateRootSweep.arcRadians,
);
const sweepGeometry = new RingGeometry(
    gateRootSweep.reach * 0.55,
    gateRootSweep.reach,
    24,
    1,
    Math.PI / 2 - gateRootSweep.arcRadians / 2,
    gateRootSweep.arcRadians,
);

/** Seconds the sweep's crescent shows. */
const crescentSeconds = 0.18;

/** The Gate Root drawn in its kind's look: its sprite, cracked from half
 *  health down and flashing white from a hit, the arc it will sweep along
 *  the ground through its tell at its size, a dust crescent as it sweeps,
 *  its kind's burst on the player its blow strikes, dust where its stagger
 *  lands, and its sounds. */
function GateRootBody({ variant }: Required<Pick<GateRootProps, "variant">>) {
    const look = gateRootLooks[variant];
    const { scale } = gateRootVariants[variant];
    const entity = useEntity();
    const effects = useParticles();
    const holderRef = useRef<Group>(null);
    const tellRef = useRef<Mesh>(null);
    const sweepRef = useRef<Mesh>(null);
    const [flash, setFlash] = useState({ hits: 0, isStaff: false });
    //  Dust where a foot plants, a step a player reads while the legs are
    //  a few pixels tall, as Hades' heavies kick up dust as they stride
    //  (from memory). The feet stand about a fifth of a metre either side.
    const stepRef = useRef(1);
    useClipMark(entity, footstepMark, () => {
        const at = entity.get(TransformTrait)?.position;
        if (!at) return;
        stepRef.current = -stepRef.current;
        effects.spawn(particles.dustPuff, {
            at: { x: at.x + stepRef.current * 0.22, y: at.y + 0.05, z: at.z },
        });
    });
    const seenRef = useRef({
        tells: 0,
        sweeps: 0,
        strikes: 0,
        deaths: 0,
        staggers: 0,
        shown: 99,
    });
    useFrame((_state, deltaSeconds) => {
        const root = readTrait(entity, GateRootTrait);
        const seen = seenRef.current;
        if (!root) return;
        //  Drawn again only as a hit lands, to start the flash.
        if (root.hits !== flash.hits)
            setFlash({ hits: root.hits, isStaff: root.isStaffFlash });
        const parent = holderRef.current?.parent;
        if (parent && holderRef.current)
            holderRef.current.quaternion
                .copy(parent.getWorldQuaternion(parentTurn))
                .invert();
        const turn = Math.atan2(-root.aimX, -root.aimZ);
        const at = entity.get(TransformTrait)?.position;
        if (root.tells !== seen.tells) {
            seen.tells = root.tells;
            playSound(scrape.url, { pitch: scrape.pitch, volume: 0.9 });
        }
        if (root.sweeps !== seen.sweeps) {
            seen.sweeps = root.sweeps;
            seen.shown = 0;
            playSound(arrowLoose3, { pitch: [0.42, 0.48], volume: 0.9 });
            if (at)
                for (const side of [-0.6, 0, 0.6])
                    effects.spawn(particles.dustPuff, {
                        at: {
                            x:
                                at.x +
                                (root.aimX * 1.1 + root.aimZ * side) * scale,
                            y: at.y + 0.05,
                            z:
                                at.z +
                                (root.aimZ * 1.1 - root.aimX * side) * scale,
                        },
                    });
        }
        if (root.strikes !== seen.strikes) {
            seen.strikes = root.strikes;
            if (at && look.strikeColour)
                effects.spawn(particles.meleePuff, {
                    at: {
                        x: at.x + root.aimX * scale,
                        y: at.y + 0.9,
                        z: at.z + root.aimZ * scale,
                    },
                    count: 18,
                    color: look.strikeColour,
                });
        }
        if (root.staggers !== seen.staggers) {
            seen.staggers = root.staggers;
            if (at)
                for (const side of [-0.35, 0.35])
                    effects.spawn(particles.dustPuff, {
                        at: { x: at.x + side, y: at.y + 0.05, z: at.z },
                        //  A staff's shot leaves its drawn impact to carry it.
                        count: readStaffShare(dustPuffCount, root.isStaffFlash),
                    });
        }
        if (root.deaths !== seen.deaths) {
            seen.deaths = root.deaths;
            playSound(clacks, { pitch: [0.7, 0.8], volume: 0.9 });
            playSound(rockCrack, { pitch: [0.9, 1.1], volume: 0.5 });
        }
        const isDown = entity.has(DownedTrait);
        const tell = tellRef.current;
        if (tell) {
            tell.visible = !isDown && root.act === GateRootAct.Tell;
            tell.rotation.set(-Math.PI / 2, 0, turn);
            (tell.material as MeshBasicMaterial).opacity =
                0.12 + 0.2 * (root.seconds / gateRootSweep.windupSeconds);
        }
        seen.shown += deltaSeconds;
        const crescent = sweepRef.current;
        if (crescent) {
            const fade = Math.max(0, 1 - seen.shown / crescentSeconds);
            crescent.visible = fade > 0;
            crescent.rotation.set(-Math.PI / 2, 0, turn);
            (crescent.material as MeshBasicMaterial).opacity = fade * 0.8;
        }
    });
    return (
        <>
            <HurtLook
                entity={entity}
                sheet={look.sheet}
                stages={look.hurtStages}
                recolor={look.recolor}
                directions={4}
                clips={clips}
                runSpeed={99}
                upright
                lean={0}
                lit={use(CharacterLightContext)}
                castShadow
                blobShadow
                flash={
                    isFlashShown(flash.isStaff)
                        ? {
                              color: readFlashColor(flash.isStaff),
                              durationSeconds: readFlashSeconds(flash.isStaff),
                              plays: flash.hits,
                          }
                        : undefined
                }
            />
            <group ref={holderRef} position={[0, 0.06, 0]} scale={scale}>
                <mesh
                    ref={tellRef}
                    geometry={tellGeometry}
                    visible={false}
                    renderOrder={9}
                >
                    <meshBasicMaterial
                        color="#ffb070"
                        transparent
                        depthWrite={false}
                        side={DoubleSide}
                    />
                </mesh>
                <mesh
                    ref={sweepRef}
                    geometry={sweepGeometry}
                    visible={false}
                    renderOrder={10}
                >
                    <meshBasicMaterial
                        color="#f3e2c4"
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        side={DoubleSide}
                    />
                </mesh>
            </group>
        </>
    );
}
