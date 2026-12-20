import { useFrame } from "@react-three/fiber";
import dustPuff from "@spawnite/assets/particles/dust-puff.json";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { rockCrack, stumpPop, weedPull } from "@spawnite/assets/sounds";
import {
    CoverClearing,
    createSeededRandom,
    cylinder,
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    readTrait,
    RunContext,
    shakeCamera,
    TransformTrait,
    useBehaviour,
    useEntity,
    useParticles,
    usePixelTexture,
    useTrait,
    useViewWriter,
    Views,
    type ColliderOptions,
    type LeafCard,
    type Position,
} from "@spawnite/engine";
import { behaviours } from "@spawnite/engine/behaviours";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    defineEvent,
    definePlugin,
    defineSystem,
    emitEvent,
    InteractedEvent,
    Phase,
    randomInt,
    readEvents,
    setTrait,
    ControlledTrait,
    defineTrait,
    turnTo,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity as EntityHandle,
} from "@spawnite/engine/core";
import { useMemo, useRef } from "react";
import { DoubleSide, type Group, type Vector3Tuple } from "three";
import {
    FieldAct,
    isSwinging,
    measureFieldAct,
    playAct,
    SwingAct,
    swingFrameSeconds,
} from "../characters";
import { KitMesh, KitStillContext } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { BedCards } from "../objects/beds";
import { addStone, measureRockCollider, shapeRock } from "../objects/rock";
import { useOneShots } from "../oneShots";
import { dock, stumpTop, thistle } from "../painters/crops";
import { palette } from "../palette";
import { bark } from "../painters/nature";

//  Uncleared land, as Hay Day's and Animal Crossing's is: weeds, rocks and
//  stumps a player clears one press each. Stardew Valley's weed bursts
//  into leaves, its stone cracks into chips and its stump splinters, each
//  with a thud, a small screen kick and its own sound; Hay Day pops each
//  piece off its patch with a puff. Clearing here does both, and gives
//  what the game's yields name: Stardew's stone drops one or two stones and
//  its stump wood, and its weed gives nothing.

/** What a piece of debris is. */
export enum DebrisKind {
    Weed = "weed",
    Rock = "rock",
    Stump = "stump",
}

/** A piece of debris: its kind, whether a press cleared it, and for a
 *  pulled weed whether its hole still shows, until a game fills it, such
 *  as by tilling the ground. */
export const DebrisTrait = defineTrait("debris", {
    kind: DebrisKind.Weed,
    cleared: false,
    hole: false,
});

/** A piece of debris a press cleared, who pressed it, and the item and
 *  count it gave into the presser's bag: none for a kind with no yield. */
export const DebrisClearedEvent = defineEvent(
    "debrisCleared",
    () => ({
        kind: DebrisKind.Weed,
        by: null as EntityHandle | null,
        item: "",
        count: 0,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** What clearing a kind gives the presser: an item, and a count drawn
 *  from `min` to `max`, both included. */
export interface DebrisYield {
    item: string;
    min: number;
    max: number;
}

/** What `debris` takes. */
export interface DebrisOptions {
    /** What each kind gives as it clears, into the presser's bag. A kind
     *  left out gives nothing.
     *  @defaultValue `{}` */
    yields?: Partial<Record<DebrisKind, DebrisYield>>;
}

//  Stardew Valley's farmer and Harvest Moon's crouch to pull a weed by
//  hand, and break a stone with the pickaxe's swing and a stump with the
//  axe's: each piece gives as the hand or the blade reaches it.
/** The act a presser's body plays to clear each kind. */
const clearActs: Record<DebrisKind, FieldAct | SwingAct> = {
    [DebrisKind.Weed]: FieldAct.Stoop,
    [DebrisKind.Rock]: SwingAct.Mine,
    [DebrisKind.Stump]: SwingAct.Chop,
};

/** Clears each pressed piece of debris that still stands, and gives the
 *  presser its kind's yield. A press while the presser's swing plays is
 *  dropped, as a gatherable's is. */
function clearDebris(
    step: AuthoritativeStep,
    yields: NonNullable<DebrisOptions["yields"]>,
) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const piece = entity?.get(DebrisTrait);
        if (!entity || !piece || piece.cleared) continue;
        if (record.by && isSwinging(step.world, record.by)) continue;
        setTrait(step, entity, DebrisTrait, {
            ...piece,
            cleared: true,
            hole: piece.kind === DebrisKind.Weed,
        });
        //  The presser turns to the piece and plays its kind's act.
        const at = entity.get(TransformTrait)?.position;
        if (record.by && at) {
            if (record.by.has(ControlledTrait))
                turnTo(step, record.by, at, { seconds: 0 });
            playAct(step, record.by, clearActs[piece.kind]);
        }
        const given = yields[piece.kind];
        const count =
            given && record.by
                ? addItem(step, record.by, {
                      item: given.item,
                      count: randomInt(step, given.min, given.max),
                  })
                : 0;
        emitEvent(
            step,
            DebrisClearedEvent,
            {
                kind: piece.kind,
                by: record.by,
                item: count > 0 && given ? given.item : "",
                count,
            },
            { entity },
        );
    }
}

/** The debris: a press on a weed, a rock or a stump clears it, and gives
 *  what `yields` names for its kind. A game with yields lists
 *  `inventory()` too, whose bag takes them. */
export const debris = definePlugin(({ yields = {} }: DebrisOptions = {}) => ({
    name: "debris",
    description:
        "Weeds, rocks and stumps a player clears with one press each, each giving the presser what the game's yields name for its kind.",
    //  As the dump and the inspector show them, one row a kind.
    options: Object.entries(yields).map(([kind, { item, min, max }]) => ({
        kind,
        item,
        min,
        max,
    })),
    requires:
        Object.keys(yields).length > 0 ? [behaviours, inventory] : [behaviours],
    systems: [
        defineSystem({
            name: "clearDebris",
            phase: Phase.Rules,
            description:
                "Clears each pressed piece of debris, gives its yield, and emits DebrisClearedEvent.",
            run: (step) => clearDebris(step, yields),
        }),
    ],
}));

export const DebrisBehaviour = defineBehaviour({
    name: "debris",
    trait: DebrisTrait,
    plugin: debris().name,
    runsOn: RunContext.Server,
    description:
        "A weed, a rock or a stump that one press clears, with a moment of its own.",
});

/** The beat each kind holds from the press before it gives: a weed's
 *  tug until the stoop's hand reaches it, and a rock's and a stump's
 *  stillness until the swing's strike. What it yields flies from it
 *  after this, as its bits do. */
export const debrisHoldSeconds: Record<DebrisKind, number> = {
    [DebrisKind.Weed]: measureFieldAct(FieldAct.Stoop).contactSeconds,
    [DebrisKind.Rock]: swingFrameSeconds.raise,
    [DebrisKind.Stump]: swingFrameSeconds.raise,
};

/** How each kind is pressed, sounds and kicks the screen as it clears. */
const kinds: Record<
    DebrisKind,
    { prompt: string; sound: string; shake: number }
> = {
    [DebrisKind.Weed]: {
        prompt: "Pull",
        sound: weedPull,
        shake: 0.3,
    },
    [DebrisKind.Rock]: {
        prompt: "Break",
        sound: rockCrack,
        shake: 0.45,
    },
    [DebrisKind.Stump]: {
        prompt: "Dig up",
        sound: stumpPop,
        shake: 0.5,
    },
};

/** The bits each piece throws as it gives: tufts, chips or splinters,
 *  the seconds one flies before it shrinks away, the seconds it takes,
 *  and its reach out a second. */
const bitCount = 7;
const bitFlight = { shrinkFromSeconds: 0.45, shrinkSeconds: 0.3, reach: 1.4 };

/** One cloud of a piece's burst: its effect, tint, puffs and the radius
 *  in metres they start within. */
interface PuffOptions {
    effect: typeof meleePuff | typeof dustPuff;
    colour: string;
    count: number;
    radius: number;
}

const colours = {
    grass: "#5cbf5a",
    soil: "#8a5a32",
    stone: "#8e97a3",
    wood: "#b5875a",
    //  Grey beside the soil: a dust cloud in its full brown read as a flame.
    dust: "#7a6a58",
};

//  Knee-high, about half a metre: a weed a metre tall hid the farmer
//  standing among them to the hat, where Stardew Valley's weeds stand
//  below its farmer's waist.
/** A weed's two or three cards about its root. */
function layWeed(seed: number): LeafCard[] {
    const random = createSeededRandom(seed);
    const count = 2 + Math.floor(random() * 2);
    return Array.from({ length: count }, (_, index) => {
        const angle = (index / count) * Math.PI * 2 + random();
        const size = 0.5 + random() * 0.25;
        const position: Vector3Tuple = [
            Math.cos(angle) * 0.18,
            size * 0.45,
            Math.sin(angle) * 0.18,
        ];
        return {
            position,
            crownCenter: position,
            size,
            windWeight: 0.5,
            rooted: true,
        };
    });
}

/** A pulled weed, or a tuft it throws, as one card turned to the camera:
 *  a leaf card's lighting holds it to the ground it grew on, and these
 *  fly. */
function WeedSprite({ size }: { size: number }) {
    const { map } = usePixelTexture(thistle);
    return (
        <mesh scale={size}>
            <planeGeometry />
            {/*  Writes no depth, as a pickup's card: the look shows a
                 character pale through what hides it. */}
            <meshLambertMaterial
                map={map}
                alphaTest={0.5}
                transparent
                depthWrite={false}
                side={DoubleSide}
            />
        </mesh>
    );
}

/** A stump's trunk radius and height, and the turn of its roots. */
export function measureStump(seed: number) {
    const random = createSeededRandom(seed);
    return {
        radius: 0.27 + random() * 0.07,
        height: 0.38 + random() * 0.16,
        turn: random() * Math.PI * 2,
    };
}

/** A stump: a short trunk flared at its foot, its sawn top, and three
 *  roots into the ground. */
export function shapeStump(seed: number) {
    const { radius, height, turn } = measureStump(seed);
    const builder = createMeshBuilder();
    builder.addRings(bark, {
        rings: [
            { center: [0, -0.05, 0], radius: radius * 1.45, shade: 0.7 },
            { center: [0, 0.07, 0], radius: radius * 1.12 },
            { center: [0, height, 0], radius },
        ],
        sides: 7,
    });
    builder.addDisc(stumpTop, {
        center: [0, height, 0],
        normal: [0, 1, 0],
        radius,
        sides: 7,
    });
    for (let root = 0; root < 3; root += 1) {
        const angle = turn + (root / 3) * Math.PI * 2;
        const [x, z] = [Math.cos(angle), Math.sin(angle)];
        builder.addRings(bark, {
            rings: [
                { center: [x * radius, 0.1, z * radius], radius: 0.07 },
                {
                    center: [x * (radius + 0.3), -0.03, z * (radius + 0.3)],
                    radius: 0.025,
                    shade: 0.8,
                },
            ],
            sides: 5,
        });
    }
    return builder.build();
}

/** The bit a rock or a stump throws, shared by every one it throws: a
 *  small faceted stone, or a splinter of pale wood with its bark on. */
export function shapeBit(kind: DebrisKind, seed: number) {
    const builder = createMeshBuilder();
    if (kind === DebrisKind.Rock)
        addStone(builder, {
            center: [0, 0, 0],
            halfExtents: [0.17, 0.14, 0.15],
            yawRadians: 0,
            seed,
        });
    else if (kind === DebrisKind.Stump) {
        builder.addBox(stumpTop, [-0.05, -0.17, -0.035], [0.05, 0.17, 0.035]);
        builder.addBox(bark, [-0.055, -0.17, 0.035], [0.055, 0.17, 0.055]);
    }
    return builder.build();
}

//  Stardew Valley leaves no mark where a weed was; the farm keeps one, a
//  dark hole of turned soil the size of the root ball, so the patch says
//  which weeds are pulled until the ground is tilled.
/** The hole a pulled weed's root leaves: its pit, the bare soil the pull
 *  turned up round it, and the clods it threw, in metres. */
const weedHole = {
    pitRadius: 0.13,
    soilRadius: 0.4,
    clodCount: 5,
    clodRadius: [0.06, 0.1],
    clodReach: [0.17, 0.32],
    /** Metres round the hole the ground's cover parts, so its soil
     *  shows through the grass. */
    clearingRadius: 0.9,
};

interface WeedHoleProps {
    /** Varies its clods. */
    seed: number;
    /** Metres over the piece's foot it lies. */
    lift: number;
}

/** A pulled weed's hole: a dark pit in a patch of turned soil, with low
 *  clods of earth thrown round it, flat to the ground so it reads as dug
 *  earth from above rather than a raised ring. */
function WeedHole({ seed, lift }: WeedHoleProps) {
    const { soil } = palette.ramps;
    const clods = useMemo(() => {
        const random = createSeededRandom(seed + 2);
        const [minRadius, maxRadius] = weedHole.clodRadius;
        const [minReach, maxReach] = weedHole.clodReach;
        return Array.from({ length: weedHole.clodCount }, (_, index) => {
            const angle =
                ((index + random() * 0.6) / weedHole.clodCount) * Math.PI * 2;
            const reach = minReach + random() * (maxReach - minReach);
            return {
                position: [
                    Math.cos(angle) * reach,
                    0.01,
                    Math.sin(angle) * reach,
                ] as Vector3Tuple,
                radius: minRadius + random() * (maxRadius - minRadius),
                turn: random() * Math.PI,
                tone: random() < 0.5 ? 4 : 5,
            };
        });
    }, [seed]);
    return (
        <group position-y={lift}>
            <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
                <circleGeometry args={[weedHole.soilRadius, 9]} />
                <meshLambertMaterial color={soil[3]} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
                <circleGeometry args={[weedHole.pitRadius, 7]} />
                <meshLambertMaterial color={soil[0]} />
            </mesh>
            {clods.map(({ position, radius, turn, tone }) => (
                <mesh
                    //  Each clod stands in its own sector of the ring, so
                    //  its place names it.
                    key={position.join()}
                    position={position}
                    rotation-y={turn}
                    scale={[radius, radius * 0.55, radius]}
                >
                    <dodecahedronGeometry />
                    <meshLambertMaterial color={soil[tone]} flatShading />
                </mesh>
            ))}
        </group>
    );
}

/** A piece's look, mounted in its entity, and its moment as it clears. */
function DebrisView({
    kind,
    seed,
    holeLift,
}: Required<Pick<DebrisProps, "kind" | "seed" | "holeLift">>) {
    const entity = useEntity();
    const record = useTrait(entity, DebrisTrait);
    const cleared = record?.cleared ?? false;
    const hole = record?.hole ?? false;
    const particles = useParticles();
    const writer = useViewWriter();
    const holeRef = useRef<Group>(null);
    const [play, sounds] = useOneShots();
    const pieceRef = useRef<Group>(null);
    const bitsRef = useRef<Group>(null);
    const pulledRef = useRef<Group>(null);
    //  A piece that stood cleared as it mounted shows nothing: the value
    //  at mount, which no render changes.
    const wasClearedRef = useRef(cleared);
    const wasCleared = wasClearedRef.current;
    const clockRef = useRef<number | null>(null);
    const firedRef = useRef(0);
    const parts = useMemo(
        () =>
            kind === DebrisKind.Rock
                ? shapeRock({ fields: { size: 1, flat: false }, seed })
                : kind === DebrisKind.Stump
                  ? shapeStump(seed)
                  : [],
        [kind, seed],
    );
    const weed = useMemo(
        () => (kind === DebrisKind.Weed ? layWeed(seed) : []),
        [kind, seed],
    );
    const bitParts = useMemo(() => shapeBit(kind, seed), [kind, seed]);
    const directions = useMemo(() => {
        const random = createSeededRandom(seed + 1);
        return Array.from({ length: bitCount }, (_, index) => {
            const angle = (index / bitCount) * Math.PI * 2 + random() * 0.6;
            return [Math.cos(angle), 2.4 + random() * 1.6, Math.sin(angle)];
        });
    }, [seed]);

    useFrame(({ camera }, deltaSeconds) => {
        const piece = pieceRef.current;
        const bits = bitsRef.current;
        const pulled = pulledRef.current;
        if (!piece || !bits || !pulled || !cleared || wasCleared) return;
        const seconds = (clockRef.current ?? -deltaSeconds) + deltaSeconds;
        clockRef.current = seconds;
        const at = readTrait(entity, TransformTrait)?.position;
        if (!at) return;
        const spawnPuff = ({ effect, colour, count, radius }: PuffOptions) =>
            particles.spawn(effect, {
                at: { x: at.x, y: at.y + 0.15, z: at.z },
                color: colour,
                count,
                scale: radius / effect.object.ps.shape.radius,
            });
        //  Each beat fires once: 1 the weed's sound as the press lands, 2
        //  the kick, the burst and the bits as the piece gives, with a
        //  rock's or a stump's sound on the swing's strike.
        const fire = (beat: number, run: () => void) => {
            if (firedRef.current >= beat) return;
            firedRef.current = beat;
            run();
        };
        const { shake, sound } = kinds[kind];
        const hold = debrisHoldSeconds[kind];
        //  From the piece's own foot: the sound mounts in its entity.
        const playSound = () => play(sound, [0, 0.15, 0]);
        if (kind === DebrisKind.Weed) fire(1, playSound);
        if (seconds < hold) {
            //  The weed stretches under the tug; a rock or a stump stands
            //  still under the raised tool.
            const share = seconds / hold;
            if (kind === DebrisKind.Weed)
                piece.scale.set(
                    1 - 0.12 * share,
                    1 + 0.35 * share,
                    1 - 0.12 * share,
                );
            return;
        }
        fire(2, () => {
            if (kind !== DebrisKind.Weed) playSound();
            if (holeRef.current) holeRef.current.visible = true;
            shakeCamera(writer, { strength: shake, at });
            if (kind === DebrisKind.Weed) {
                spawnPuff({
                    effect: meleePuff,
                    colour: colours.grass,
                    count: 22,
                    radius: 0.8,
                });
                spawnPuff({
                    effect: meleePuff,
                    colour: colours.soil,
                    count: 10,
                    radius: 0.45,
                });
            } else if (kind === DebrisKind.Rock) {
                //  Dust covers what lies behind it, as Stardew Valley's
                //  does; the melee puff adds light, which reads as sparks.
                spawnPuff({
                    effect: dustPuff,
                    colour: colours.stone,
                    count: 10,
                    radius: 0.4,
                });
            } else {
                spawnPuff({
                    effect: dustPuff,
                    colour: colours.dust,
                    count: 10,
                    radius: 0.4,
                });
            }
        });
        const given = seconds - hold;
        if (kind === DebrisKind.Weed) {
            //  Out and up with its root, turning, then gone.
            piece.visible = false;
            const rise = Math.min(given / 0.25, 1);
            const shrink = Math.min(Math.max(given - 0.2, 0) / 0.25, 1);
            pulled.visible = shrink < 1;
            pulled.position.y = 0.45 + 0.9 * (1 - (1 - rise) ** 2);
            pulled.quaternion.copy(camera.quaternion);
            pulled.rotateZ(0.8 * rise);
            pulled.scale.set(1 - shrink, 1.2 * (1 - shrink), 1);
        } else if (kind === DebrisKind.Rock) {
            piece.visible = false;
        } else {
            //  Popped out of the ground, tumbling over as it falls away.
            const share = Math.min(given / 0.55, 1);
            piece.position.set(
                0.7 * share,
                2.6 * share - 2.4 * share * share,
                0,
            );
            piece.rotation.set(3.5 * share, 0, -1.2 * share);
            piece.scale.setScalar(1 - share * share);
            piece.visible = share < 1;
        }
        const { shrinkFromSeconds, shrinkSeconds, reach } = bitFlight;
        bits.visible = given < shrinkFromSeconds + shrinkSeconds;
        bits.children.forEach((bit, index) => {
            const [x, up, z] = directions[index];
            const height = Math.max(0, up * given - 4.9 * given * given);
            bit.position.set(
                x * reach * given,
                0.25 + height,
                z * reach * given,
            );
            if (kind === DebrisKind.Weed) {
                bit.quaternion.copy(camera.quaternion);
                bit.rotateZ(given * 6 * x);
            } else bit.rotation.set(given * 9, given * 6 * x, given * 4);
            bit.scale.setScalar(
                Math.max(
                    0,
                    1 - Math.max(0, given - shrinkFromSeconds) / shrinkSeconds,
                ),
            );
        });
    });

    if (wasCleared)
        return hole ? <WeedHole seed={seed} lift={holeLift} /> : null;
    return (
        <group>
            {hole && (
                <group ref={holeRef} visible={false}>
                    <WeedHole seed={seed} lift={holeLift} />
                </group>
            )}
            <group ref={pieceRef}>
                {parts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
                {kind === DebrisKind.Weed && (
                    <>
                        <BedCards
                            texture={thistle}
                            cards={weed.filter((_, index) => index % 2 === 0)}
                        />
                        <BedCards
                            texture={dock}
                            cards={weed.filter((_, index) => index % 2 === 1)}
                        />
                    </>
                )}
            </group>
            <group ref={pulledRef} visible={false}>
                {kind === DebrisKind.Weed && <WeedSprite size={0.7} />}
            </group>
            <group ref={bitsRef} visible={false}>
                {directions.map((direction) => (
                    <group key={direction.join()}>
                        {kind === DebrisKind.Weed ? (
                            <WeedSprite size={0.4} />
                        ) : (
                            bitParts.map(({ texture, geometry }) => (
                                <KitMesh
                                    key={texture.name}
                                    texture={texture}
                                    geometry={geometry}
                                />
                            ))
                        )}
                    </group>
                ))}
            </group>
            {sounds}
        </group>
    );
}

/** What a piece stands in the character's way with until it clears: a
 *  rock's stones, a stump's flared foot, and nothing for a weed, which a
 *  character walks through as Stardew Valley's farmer does. */
function measureDebrisCollider(
    kind: DebrisKind,
    seed: number,
): ColliderOptions[] {
    if (kind === DebrisKind.Rock)
        return measureRockCollider({ fields: { size: 1, flat: false }, seed });
    if (kind === DebrisKind.Weed) return [];
    const { radius, height } = measureStump(seed);
    return [
        {
            shape: cylinder({ radius: radius * 1.12, height }),
            offset: [0, height / 2, 0],
        },
    ];
}

/** What `Debris` takes. */
export interface DebrisProps {
    kind: DebrisKind;
    /** Its foot, on the ground. */
    position: Position;
    /** Varies its shape, its turn and its moment.
     *  @defaultValue `1` */
    seed?: number;
    /** Metres over its foot its hole lies once pulled, such as a crop
     *  plot's ground raised over the spot.
     *  @defaultValue `0` */
    holeLift?: number;
    /** Classes on its prompt, as `InteractPrompt` merges them. */
    promptClassName?: string;
    /** Metres over its press point its prompt stands, as `InteractPrompt`'s
     *  `promptHeight` places it.
     *  @defaultValue `1.5` */
    promptHeight?: number;
    /** The picture beside its prompt's word, the item clearing gives, as
     *  `InteractPrompt`'s `image` draws it. */
    promptImage?: string;
}

function DebrisPiece({
    kind,
    seed,
    position,
    holeLift,
    promptClassName,
    promptImage,
    promptHeight,
}: Required<Pick<DebrisProps, "kind" | "seed" | "position" | "holeLift">> &
    Pick<DebrisProps, "promptClassName" | "promptImage" | "promptHeight">) {
    const isAccepted = useBehaviour(DebrisBehaviour, { kind });
    const record = useTrait(useEntity(), DebrisTrait);
    const cleared = record?.cleared ?? false;
    const collider = useMemo(
        () => measureDebrisCollider(kind, seed),
        [kind, seed],
    );
    if (!isAccepted) return null;
    return (
        <>
            {!cleared && (
                <>
                    <Interact prompt={kinds[kind].prompt} />
                    <InteractPrompt
                        className={promptClassName}
                        image={promptImage}
                        promptHeight={promptHeight}
                    />
                </>
            )}
            {/*  An Entity's collider is set as it spawns, so the body is an
                 entity of its own that the clear unmounts.
                 ponytail: an Entity a trait switches off folds it in. */}
            {!cleared && collider.length > 0 && (
                <Entity
                    name={`${kind} body`}
                    position={[0, 0, 0]}
                    collider={collider}
                />
            )}
            {/*  The pulled weed's hole parts the grass while it shows,
                 from the record the farm's save keeps. */}
            {record?.hole && (
                <CoverClearing
                    center={[position[0], position[2]]}
                    radius={weedHole.clearingRadius}
                />
            )}
            <Views>
                <DebrisView kind={kind} seed={seed} holeLift={holeLift} />
            </Views>
        </>
    );
}

/** A weed, a rock or a stump a press clears, with a moment that pulls it
 *  out, breaks it into chips or pops it from the ground. A scene that
 *  places one lists `debris()` among its plugins and mounts
 *  `<Particles effects={particleEffects} />`. */
export function Debris({
    kind,
    position,
    seed = 1,
    holeLift = 0,
    promptClassName,
    promptImage,
    promptHeight,
}: DebrisProps) {
    //  A piece hides, tumbles and throws its bits as it clears.
    return (
        <KitStillContext value={false}>
            <Entity name={kind} position={position}>
                <DebrisPiece
                    kind={kind}
                    seed={seed}
                    position={position}
                    holeLift={holeLift}
                    promptClassName={promptClassName}
                    promptImage={promptImage}
                    promptHeight={promptHeight}
                />
            </Entity>
        </KitStillContext>
    );
}
