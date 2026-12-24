import {
    Fragment,
    type RefObject,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { type Group } from "three";
import {
    Anchor,
    defineSoundConcurrency,
    foliage,
    InstancedModel,
    type InstancePlacement,
    ModelView,
    Music,
    Panel,
    playSound,
    preloadSound,
    Sound,
    Text,
    WelcomesTrait,
    useEntity,
    useEvent,
    useParticles,
    useQuery,
    useTrait,
    useWorld,
    type Entity,
    type Tick,
} from "@spawnite/engine";
import { CargoMovedEvent, CargoStoreTrait } from "@spawnite/engine/carrying";
import {
    bottleClink,
    fruitPlop,
    holdfastCoin as saleSound,
    leafRustle,
    pickup,
    steam,
    treePlant as planting,
} from "@spawnite/assets/sounds";
import {
    TreasuryReceiptEvent,
    EastHopperTrait,
    IslandCrateTrait,
    OpeningStep,
    OpeningStepPaidEvent,
    PressTrait,
    SocketTrait,
    SpoutTrait,
    PressStartedEvent,
    TreePlantedEvent,
    TreeShakenEvent,
} from "../juice/stations";
import { fallSeconds, fruits } from "../juice/recipes";
import { JuiceryTrait } from "../juice/upgrades";
import { readNextHarvestSeconds } from "../juice/harvest";
import { isGoldenAt } from "../juice/golden";
import { HelperTrait } from "../workers/helpers";
import { placeGoldenFruit } from "./goldenFruit";
import { type Fruit, plateau, presses, sockets } from "../land/layout";
import { bareSwayingTree, cropTrees, layOrchardTree } from "./orchardTrees";
import { GlintPoints } from "./glints";
import { useIslandSeconds } from "./islandSeconds";
import { islandTrack } from "./islandTrack";
import { useIsPastOpening } from "./opening";
import { PurchaseSounds } from "./PurchaseSounds";
import { TapSounds } from "./TapSounds";
import { hashPoint } from "./scatter";
import fruitStarts from "../fruitStarts.json";
import { TapKind } from "../controls/tap";
import { useHud, useIsBubbleOpen } from "../hud/hudStore";
import { formatClock } from "../hud/BoatOrderCard";
import { calculateGrowthSeconds } from "../weather/weather";
import {
    isGrowRingShown,
    readGrowShare,
    readSaplingScale,
    readSecondsLeft,
    readTreeScale,
} from "./treeGrowth";
import {
    readTreePopScale,
    TreeMoment,
    TreeStage,
    useTreeMoment,
} from "./treeMoments";

//  What the chain shows on a page: the trees in their sockets, bearing or
//  bare, the goods in the press's two hoppers and spout crate, a sound on
//  each step, and the treasury.

/** A tree as its batch draws it: its fruit, its stage, and where it
 *  stands. */
interface TreeDraw {
    fruit: Fruit;
    stage: TreeStage;
    placement: InstancePlacement;
    /** The crown spots its golden fruit hang on. */
    golden: readonly number[];
}

type SetTree = (socket: Entity, draw: TreeDraw | null) => void;

/** Each fruit's tree at each stage: one batch each. */
const treeBatches = [...new Set(sockets.map(({ fruit }) => fruit))].flatMap(
    (fruit) => Object.values(TreeStage).map((stage) => ({ fruit, stage })),
);

/** Where each socket's tree stands, turned and sized by its spot. */
const treePlacements = sockets.map(({ spot: [x, z] }) => layOrchardTree(x, z));

/** Socket `index`'s tree at `share` of its grown size: a sapling grows
 *  through its timer to the bearing tree's size. */
function scalePlacement(index: number, share: number): InstancePlacement {
    const placement = treePlacements[index];
    const { scale = 1 } = placement;
    return {
        ...placement,
        scale:
            typeof scale === "number"
                ? scale * share
                : [scale[0] * share, scale[1] * share, scale[2] * share],
    };
}

interface SocketTreeProps {
    entity: Entity;
    setTree: SetTree;
    /** Whether the page's opening second is over, which every socket's
     *  tree reads. */
    isPastOpening: RefObject<boolean>;
}

/** A pick a page draws: how many fruit fall, how many the tree keeps,
 *  and a key for each pick. */
interface Shake {
    count: number;
    /** How many of the falling fruit are golden, the oldest first. */
    golden: number;
    /** The crown spots of the golden fruit the tree keeps. */
    keptGolden: number[];
    kept: number;
    key: number;
}

/** A socket number no socket holds, for a socket entity whose record has
 *  not reached the page. */
const noSocket = -1;

/** A socket's tree, in the young batch until its first harvest grows, the
 *  bearing one while it holds fruit and the bare one after a pick; an
 *  empty socket stands in none. A young tree grows through its timer to
 *  the bearing tree's size. While a pick's fruit falls, or a planting or
 *  the first fruit plays, the tree leaves its batch and moves on its own. */
function SocketTree({ entity, setTree, isPastOpening }: SocketTreeProps) {
    const socket = useTrait(entity, SocketTrait);
    const items = useTrait(entity, CargoStoreTrait)?.items;
    const held = items?.length ?? 0;
    const seconds = useIslandSeconds();
    const stage =
        held > 0
            ? TreeStage.Bearing
            : socket?.grown === 0
              ? TreeStage.Young
              : TreeStage.Bare;
    const index = socket?.planted ? socket.socket : undefined;
    const world = useWorld();
    const saplingScale = socket
        ? readTreeScale(world, socket, {
              heldFruit: held,
              unixSeconds: seconds,
          })
        : 1;
    const { moment, endMoment } = useTreeMoment(
        socket?.socket ?? noSocket,
        index === undefined ? null : stage,
        isPastOpening,
    );
    const [shake, setShake] = useState<Shake | null>(null);
    useEvent(TreeShakenEvent, ({ record }) => {
        if (record.socket !== index || !socket) return;
        //  A hire leaves the gold, so only a player's shake drops it.
        const isHire = !!record.picker?.has(HelperTrait);
        const held = items ?? [];
        const falling = held.slice(0, record.count);
        setShake({
            count: record.count,
            golden: isHire
                ? 0
                : falling.filter((item) => isGoldenAt(item, seconds)).length,
            //  A hire's shake keeps every golden fruit where it hung.
            keptGolden: placeGoldenFruit(
                isHire ? held : held.slice(record.count),
                seconds,
                fruitStarts[cropTrees[socket.fruit]].length,
            ),
            kept: record.kept,
            key: performance.now(),
        });
    });
    const isAlone = shake !== null || moment !== null;
    const fruit = socket?.fruit;
    const golden =
        fruit === undefined
            ? ""
            : placeGoldenFruit(
                  items ?? [],
                  seconds,
                  fruitStarts[cropTrees[fruit]].length,
              ).join(",");
    useEffect(() => {
        if (index === undefined || fruit === undefined || isAlone) return;
        setTree(entity, {
            fruit,
            stage,
            placement: scalePlacement(index, saplingScale),
            golden: golden === "" ? [] : golden.split(",").map(Number),
        });
        return () => setTree(entity, null);
    }, [setTree, entity, index, fruit, stage, isAlone, golden, saplingScale]);
    if (index === undefined || fruit === undefined) return null;
    if (!shake)
        return (
            moment && (
                <PoppingTree
                    key={moment.key}
                    index={index}
                    fruit={fruit}
                    stage={stage}
                    moment={moment.kind}
                    //  A planting rises to the sapling's size, which the
                    //  page's clock may have grown a little already.
                    scale={
                        moment.kind === TreeMoment.FirstFruit ? 1 : saplingScale
                    }
                    onEnd={endMoment}
                />
            )
        );
    return (
        <ShakingTree
            key={shake.key}
            index={index}
            fruit={fruit}
            count={shake.count}
            golden={shake.golden}
            keptGolden={shake.keptGolden}
            //  The fruit that stays on the tree shows through the shake.
            isBearing={shake.kept > 0}
            onEnd={() => setShake(null)}
        />
    );
}

/** Seconds the shake lasts past the fall, so the tree rejoins its batch
 *  after the room's emptied store has reached the page. */
const shakeSlackSeconds = 0.25;
/** Radians the crown sways at the shake's start, and sways a second. */
const shakeRadians = 0.14;
const shakeSways = 4;
/** The share of a fruit's distance out from the trunk it lands at. */
const landingReach = 0.3;
/** The share of the fall over which the fruit leave the crown one by one,
 *  so the last still falls a while before it lands. */
const staggerShare = 0.4;

/** Metres round the leaf burst's own shape, which a shake grows to the
 *  crown's. */
const leafBurstRadius = leafBurst.object.ps.shape.radius;
/** Leaves each of the burst's two throws sheds off a crown. */
const leafCount = 32;
/** How far past the farthest fruit spot the burst's shape reaches, as a
 *  share of it: the shape fills its volume, and leaves that start inside
 *  the opaque crown show only once they fly clear of it. */
const crownReach = 1.3;

/** A fruit's spot on its tree's model, turned and sized as the tree. */
function turnSpot(
    [spotX, spotY, spotZ]: readonly number[],
    turn: number,
    width: number,
    height: number,
) {
    return [
        (spotX * Math.cos(turn) + spotZ * Math.sin(turn)) * width,
        spotY * height,
        (spotZ * Math.cos(turn) - spotX * Math.sin(turn)) * width,
    ] as const;
}

interface ShakingTreeProps {
    index: number;
    fruit: Fruit;
    count: number;
    /** How many of the falling fruit fall golden, the first ones. */
    golden: number;
    /** The crown spots of the golden fruit it keeps, which sway with it. */
    keptGolden: readonly number[];
    isBearing: boolean;
    onEnd: () => void;
}

/** A picked tree swaying about its foot, its fruit dropping off the crown
 *  to the trunk's foot over the fall, where the carry's flight takes each
 *  into the basket. */
function ShakingTree({
    index,
    fruit,
    count,
    golden,
    keptGolden,
    isBearing,
    onEnd,
}: ShakingTreeProps) {
    const tree = useRef<Group>(null);
    const drops = useRef<(Group | null)[]>([]);
    const clock = useRef(0);
    const { position, yawRadians: turn = 0, scale = 1 } = treePlacements[index];
    const [x, y, z] = position;
    const [width, height] = typeof scale === "number" ? [scale, scale] : scale;
    const { model } = fruits[fruit].fruit.settings;
    //  Each fruit leaves the crown from a spot the model hangs one on,
    //  the first seeded by the tree's spot, turned and sized as the tree.
    const starts = useMemo(() => {
        const spots = fruitStarts[cropTrees[fruit]];
        const first = Math.floor(hashPoint(x, z, 20) * spots.length);
        return Array.from({ length: count }, (_, fruitIndex) => {
            return turnSpot(
                spots[(first + fruitIndex) % spots.length],
                turn,
                width,
                height,
            );
        });
    }, [count, fruit, x, z, turn, width, height]);
    const particles = useParticles();
    //  Leaves fly off the whole crown at the shake: one burst at its
    //  centre, its shape grown to the farthest fruit spot round the trunk.
    const crown = useMemo(() => {
        const spots = fruitStarts[cropTrees[fruit]].map((spot) =>
            turnSpot(spot, turn, width, height),
        );
        const centreY =
            spots.reduce((sum, [, spotY]) => sum + spotY, 0) / spots.length;
        const radius = Math.max(
            ...spots.map(([spotX, , spotZ]) => Math.hypot(spotX, spotZ)),
        );
        return { centreY, radius };
    }, [fruit, turn, width, height]);
    useEffect(() => {
        particles.spawn(leafBurst, {
            at: { x, y: y + crown.centreY, z },
            count: leafCount,
            scale: (crown.radius * crownReach) / leafBurstRadius,
        });
    }, [particles, crown, x, y, z]);
    useFrame((_state, deltaSeconds) => {
        clock.current += deltaSeconds;
        const seconds = clock.current;
        if (seconds >= fallSeconds + shakeSlackSeconds) {
            onEnd();
            return;
        }
        const fade = Math.max(0, 1 - seconds / fallSeconds);
        const sway =
            Math.sin(seconds * shakeSways * Math.PI * 2) * shakeRadians * fade;
        tree.current?.rotation.set(sway, turn, sway * 0.6);
        starts.forEach(([startX, startY, startZ], fruitIndex) => {
            const drop = drops.current[fruitIndex];
            if (!drop) return;
            const leaves = (fruitIndex / count) * staggerShare * fallSeconds;
            const share = Math.min(
                1,
                Math.max(0, (seconds - leaves) / (fallSeconds - leaves)),
            );
            //  At the foot the room's move begins the carry's flight.
            drop.visible = seconds < fallSeconds;
            const rest = 1 - share;
            const out = landingReach + (1 - landingReach) * rest;
            drop.position.set(
                startX * out,
                startY * (1 - share * share),
                startZ * out,
            );
            //  A crown's fruit is drawn at the tree's scale, and a falling
            //  one shrinks to the basket's.
            drop.scale.setScalar(1 + (width - 1) * rest);
        });
    });
    return (
        <group name="shaking-tree" position={[x, y, z]}>
            <group ref={tree} rotation={[0, turn, 0]}>
                {/* ModelView turns a model half a turn to face +z, which the
                    orchard batch does not: turned back, the crown and its
                    fruit starts match the batch. */}
                <group scale={scale} rotation-y={Math.PI}>
                    <ModelView
                        name={cropTrees[fruit]}
                        material={isBearing ? foliage : bareSwayingTree}
                    />
                </group>
                {keptGolden.map((spot) => (
                    <group
                        key={spot}
                        position={turnSpot(
                            fruitStarts[cropTrees[fruit]][spot],
                            0,
                            width,
                            height,
                        )}
                        rotation-y={spot}
                        scale={width * goldenCover[fruit]}
                    >
                        <ModelView name={`${model}-golden-heaped`} />
                    </group>
                ))}
            </group>
            {starts.map((_, fruitIndex) => (
                <group
                    key={fruitIndex}
                    ref={(drop) => {
                        drops.current[fruitIndex] = drop;
                    }}
                    visible={false}
                >
                    <ModelView
                        name={fruitIndex < golden ? `${model}-golden` : model}
                    />
                </group>
            ))}
        </group>
    );
}

/** The soil a planting throws up at the sapling's foot. */
const soilColour = "#8a5a32";
/** Metres round the puff's own shape, which a planting grows to the
 *  sapling's foot. */
const puffRadius = meleePuff.object.ps.shape.radius;
/** Metres round a sapling's foot the soil flies from. */
const soilReach = 0.6;
/** Clods of soil a planting throws. */
const soilCount = 14;
/** Leaves the first fruit shakes off the crown: fewer than a pick's. */
const firstFruitLeaves = 16;

interface PoppingTreeProps {
    index: number;
    fruit: Fruit;
    /** The stage whose batch it left, which sets its leaves. */
    stage: TreeStage;
    moment: TreeMoment;
    /** The share of its grown size the tree settles at. */
    scale: number;
    onEnd: () => void;
}

/** A tree's moment on its own: the sapling rising from a puff of soil
 *  with a squash and a stretch, the crown's bounce, a few leaves and a
 *  plop as the young tree first bears, so the player looks back at it,
 *  or a tap's squash. */
function PoppingTree({
    index,
    fruit,
    stage,
    moment,
    scale,
    onEnd,
}: PoppingTreeProps) {
    const tree = useRef<Group>(null);
    const clock = useRef(0);
    //  The size it settles at as it mounts: the sapling's growth each
    //  second would otherwise throw its soil again.
    const [settled] = useState(scale);
    const placement = scalePlacement(index, settled);
    const { position, yawRadians: turn = 0 } = placement;
    const [x, y, z] = position;
    const [width, height] =
        typeof placement.scale === "number"
            ? [placement.scale, placement.scale]
            : (placement.scale ?? [1, 1]);
    const isPlanting = moment === TreeMoment.Planted;
    const isFirstFruit = moment === TreeMoment.FirstFruit;
    const particles = useParticles();
    useEffect(() => {
        if (moment === TreeMoment.Tapped) return;
        if (isPlanting) {
            particles.spawn(meleePuff, {
                at: { x, y: y + 0.1, z },
                color: soilColour,
                count: soilCount,
                scale: soilReach / puffRadius,
            });
            return;
        }
        //  From the crown's middle, where its fruit hang.
        const spots = fruitStarts[cropTrees[fruit]];
        const crownY =
            (spots.reduce((sum, [, spotY]) => sum + spotY, 0) / spots.length) *
            height;
        particles.spawn(leafBurst, {
            at: { x, y: y + crownY, z },
            count: firstFruitLeaves,
        });
    }, [particles, moment, isPlanting, fruit, x, y, z, height]);
    useFrame((_state, deltaSeconds) => {
        clock.current += deltaSeconds;
        const pop = readTreePopScale(moment, clock.current);
        if (!pop) {
            onEnd();
            return;
        }
        tree.current?.scale.set(
            width * pop.width,
            height * pop.height,
            width * pop.width,
        );
    });
    return (
        <group name="popping-tree" position={[x, y, z]} rotation-y={turn}>
            {/* Turned back half a turn, as the shake's model is. */}
            <group ref={tree} scale={0}>
                <group rotation-y={Math.PI}>
                    <ModelView
                        name={cropTrees[fruit]}
                        material={
                            isFirstFruit || stage === TreeStage.Bearing
                                ? foliage
                                : bareSwayingTree
                        }
                    />
                </group>
            </group>
            {isFirstFruit && (
                <Sound
                    url={fruitPlop}
                    volume={0.32}
                    position={[0, 0, 0]}
                    {...stationRange}
                />
            )}
        </group>
    );
}

/** Metres over its foot a grown orchard tree's crown tops out, measured
 *  from the work camera against a mark at a known height. */
const grownCrownTop = 2.6;
/** Metres the grow ring stands clear over the sapling's crown. */
const ringClearance = 0.9;

/** The ring's radius and stroke in its own 40 by 40 box. */
const ringRadius = 16;
const ringStroke = 5;
const ringLength = 2 * Math.PI * ringRadius;

/** The ring's size with the camera's distance, as drei's Html scales it,
 *  as the tasting stand's marks do: about the HUD's own size close in, and
 *  small enough from the opening camera that a full orchard's rings do not
 *  cover one another. */
const ringScale = 40;

/** The stacking range of a growing tree's countdown, which takes pointer
 *  events like the island's other passive marks. */
export const growRingLayers: [number, number] = [10, 0];

/** Over an empty tree, a ring that fills through its next harvest's timer
 *  with the seconds left inside, after Township's crop ring and Hay Day's
 *  clock bubble. It reads from the harvest's stamp, so a page that comes
 *  mid-growth shows the right fill, and goes once the tree bears. */
export function GrowRing() {
    const world = useWorld();
    const entity = useEntity();
    const socket = useTrait(entity, SocketTrait);
    const held = useTrait(entity, CargoStoreTrait)?.items.length ?? 0;
    const seconds = useIslandSeconds();
    if (!socket || !isGrowRingShown(socket, held)) return null;
    const growth = {
        growStartedAtSeconds: socket.growStartedAtSeconds,
        growSeconds: readNextHarvestSeconds(world, socket),
        growthNowSeconds: calculateGrowthSeconds(world, seconds),
    };
    const left = readSecondsLeft({
        ...growth,
        pace:
            calculateGrowthSeconds(world, seconds + 1) -
            growth.growthNowSeconds,
    });
    if (left === 0) return null;
    const share = readGrowShare(growth);
    //  Just over the crown, rising with a sapling as it grows.
    const scale = socket.grown === 0 ? readSaplingScale(share) : 1;
    const height = grownCrownTop * scale + ringClearance;
    return (
        <GrowCountdown
            index={socket.socket}
            height={height}
            left={left}
            share={share}
        />
    );
}

interface GrowCountdownProps {
    index: number;
    height: number;
    left: number;
    share: number;
}

/** Only a running countdown watches the selection. The selected tree's
 *  bubble already tells the player when it will bear fruit. */
function GrowCountdown({ index, height, left, share }: GrowCountdownProps) {
    const isOpen = useIsBubbleOpen({ kind: TapKind.Socket, index });
    if (isOpen) return null;
    return (
        <Html
            style={{ pointerEvents: "none" }}
            position={[0, height, 0]}
            center
            distanceFactor={ringScale}
            zIndexRange={growRingLayers}
        >
            <Text as="div" className="island-grow island-pop">
                <svg viewBox="0 0 40 40" aria-hidden>
                    <circle
                        className="island-grow-track"
                        cx="20"
                        cy="20"
                        r={ringRadius}
                        strokeWidth={ringStroke}
                    />
                    <circle
                        className="island-grow-fill"
                        cx="20"
                        cy="20"
                        r={ringRadius}
                        strokeWidth={ringStroke}
                        strokeDasharray={ringLength}
                        strokeDashoffset={ringLength * (1 - share)}
                    />
                </svg>
                <Text
                    as="span"
                    className="island-outlined"
                    aria-label={`Bears in ${left} seconds`}
                >
                    {formatSecondsLeft(left)}
                </Text>
            </Text>
        </Html>
    );
}

/** Seconds left as the ring reads them: "45" under a minute, "1:30"
 *  past one. */
function formatSecondsLeft(left: number) {
    return left < 60 ? String(left) : formatClock(left);
}

/** Each fruit's model and its golden one, which a pick drops off the
 *  crown. */
const fruitModels = Object.values(fruits).flatMap(({ fruit }) => [
    fruit.settings.model,
    `${fruit.settings.model}-golden`,
]);

/** A golden fruit on a crown against the crown's own fruit, so it covers
 *  it: the heaped models stand a little smaller than the crown's. */
const goldenCover: Record<Fruit, number> = {
    lime: 1.4,
    orange: 1.35,
    mango: 1.4,
};

/** Where each golden fruit of `trees` hangs, one batch per fruit. */
function placeGoldenCrowns(trees: Iterable<TreeDraw>, fruit: Fruit) {
    const placements: InstancePlacement[] = [];
    for (const tree of trees) {
        if (tree.fruit !== fruit || tree.stage !== TreeStage.Bearing) continue;
        const { position, yawRadians: turn = 0, scale = 1 } = tree.placement;
        const [width, height] =
            typeof scale === "number" ? [scale, scale] : scale;
        const spots = fruitStarts[cropTrees[fruit]];
        for (const spot of tree.golden) {
            const [x, y, z] = turnSpot(spots[spot], turn, width, height);
            placements.push({
                position: [position[0] + x, position[1] + y, position[2] + z],
                yawRadians: spot,
                scale: width * goldenCover[fruit],
            });
        }
    }
    return placements;
}

/** Every socket's tree, one batch per fruit per stage. Each batch
 *  mounts empty too, and each fruit's model loads hidden, so they compile
 *  under the loading screen, not at the first pick. */
export function SocketTrees() {
    const isPastOpening = useIsPastOpening();
    const [trees, setTrees] = useState<ReadonlyMap<Entity, TreeDraw>>(
        () => new Map(),
    );
    const setTree = useCallback<SetTree>((socket, draw) => {
        setTrees((before) => {
            const after = new Map(before);
            if (draw) after.set(socket, draw);
            else after.delete(socket);
            return after;
        });
    }, []);
    const goldenPlacements = useMemo(
        () =>
            goldenBatches.map((fruit) =>
                placeGoldenCrowns(trees.values(), fruit),
            ),
        [trees],
    );
    const placements = useMemo(
        () =>
            treeBatches.map(({ fruit, stage }) =>
                [...trees.values()]
                    .filter(
                        (tree) => tree.fruit === fruit && tree.stage === stage,
                    )
                    .map(({ placement }) => placement),
            ),
        [trees],
    );
    return (
        <>
            {useQuery(SocketTrait).map((entity) => (
                <SocketTree
                    key={entity}
                    entity={entity}
                    setTree={setTree}
                    isPastOpening={isPastOpening}
                />
            ))}
            {treeBatches.map(({ fruit, stage }, batch) => {
                const material =
                    stage === TreeStage.Bearing ? foliage : bareSwayingTree;
                return (
                    <InstancedModel
                        key={batch}
                        model={cropTrees[fruit]}
                        instances={placements[batch]}
                        material={material}
                    />
                );
            })}
            <group name="golden-fruit">
                {goldenBatches.map((fruit, batch) => (
                    <InstancedModel
                        key={fruit}
                        model={`${fruits[fruit].fruit.settings.model}-golden-heaped`}
                        instances={goldenPlacements[batch]}
                    />
                ))}
                <GoldenGlints trees={trees} />
            </group>
            {fruitModels.map((model) => (
                <group key={model} visible={false}>
                    <ModelView name={model} />
                </group>
            ))}
        </>
    );
}

/** Each fruit an orchard bears, one golden batch each. */
const goldenBatches = [...new Set(sockets.map(({ fruit }) => fruit))];

interface GoldenGlintsProps {
    trees: ReadonlyMap<Entity, TreeDraw>;
}

/** The glints' gold at their brightest. */
const goldTint = [1, 0.8, 0.35] as const;

/** A glint from one golden fruit of each tree that holds gold, every
 *  glint's period, each tree at its own moment: one draw for them all. */
function GoldenGlints({ trees }: GoldenGlintsProps) {
    const glints = useMemo(() => {
        const at: number[] = [];
        for (const tree of trees.values()) {
            if (tree.stage !== TreeStage.Bearing || tree.golden.length === 0)
                continue;
            const [placement] = placeGoldenCrowns([tree], tree.fruit);
            const [x, y, z] = placement.position;
            at.push(x, y + 0.15, z);
        }
        return at;
    }, [trees]);
    return <GlintPoints at={glints} tint={goldTint} />;
}

/** The island's press upgrades, as the room streams them. */
export function useJuicery() {
    const [juicery] = useQuery(JuiceryTrait);
    return useTrait(juicery, JuiceryTrait);
}

// The island starts Effects at 50 and Music at 60. Leave room for
// the shortest clinks and the attacks of the cash register.
const islandMusic = {
    island: {
        url: islandTrack,
        volume: 0.52,
        loop: true,
        fadeInSeconds: 1.4,
        fadeOutSeconds: 0.6,
    },
};

// The camera starts at 46 m, opens the dock at 62 m and can pull back
// to 86 m. Keep the first stations clear and fade the far shore.
const stationRange = { minDistance: 62, maxDistance: 110 };

preloadSound([planting, saleSound]);
preloadSound([leafRustle, pickup, fruitPlop, steam, bottleClink], {
    placed: true,
});

// Workers can unload a crate one bottle at a time. Keep the attack of
// the first coin clear when several payments arrive in the same frame.
const coins = defineSoundConcurrency({
    name: "treasury",
    maxCount: 2,
    cooldownSeconds: 0.16,
});

function ringCoins(delaySeconds = 0) {
    playSound(saleSound, {
        volume: 2.65,
        pitch: [0.97, 1.09],
        delaySeconds,
        concurrency: coins,
    });
}

interface BottleSoundsProps {
    spout: Entity;
    isPastOpening: RefObject<boolean>;
}

/** Pouring adds cargo directly. A flight from the spout is a later pickup. */
function BottleSounds({ spout, isPastOpening }: BottleSoundsProps) {
    const count = useTrait(spout, CargoStoreTrait)?.items.length;
    const seen = useRef(count);
    useEffect(() => {
        const previous = seen.current;
        seen.current = count;
        if (
            !isPastOpening.current ||
            previous === undefined ||
            count === undefined ||
            count <= previous
        )
            return;
        playSound(bottleClink, {
            entity: spout,
            ...stationRange,
            volume: 0.72,
            pitch: [0.93, 1.04],
        });
    }, [spout, count, isPastOpening]);
    return null;
}

export function ChainSounds() {
    const isPastOpening = useIsPastOpening();
    const welcome = useTrait(useWorld(), WelcomesTrait)?.count ?? 0;
    // Each fruit flies separately, even when a whole basket moves at once.
    const lastMove = useRef(new Map<Entity, Tick>());
    useEvent(CargoMovedEvent, ({ record: { from, to }, tick }) => {
        if (!isPastOpening.current) return;
        const tree = from?.has(SocketTrait) ? from : null;
        const station =
            tree ??
            (to?.has(PressTrait) || to?.has(EastHopperTrait) ? to : null);
        if (!station || lastMove.current.get(station) === tick) return;
        lastMove.current.set(station, tick);
        playSound(tree ? pickup : fruitPlop, {
            entity: station,
            ...stationRange,
            volume: tree ? 1.1 : 0.48,
            pitch: [0.94, 1.08],
        });
    });
    useEvent(TreasuryReceiptEvent, () => {
        if (isPastOpening.current) ringCoins();
    });
    useEvent(OpeningStepPaidEvent, ({ record }) => {
        // The first bottle sale already rings for its receipt.
        if (isPastOpening.current && record.opening !== OpeningStep.BottleSold)
            ringCoins(0.22);
    });
    useEvent(TreePlantedEvent, () => {
        if (isPastOpening.current)
            playSound(planting, { volume: 0.78, pitch: [0.97, 1.03] });
    });
    useEvent(TreeShakenEvent, ({ record: { socket } }) => {
        if (isPastOpening.current)
            playSound(leafRustle, {
                position: treePlacements[socket].position,
                ...stationRange,
                volume: 0.5,
                pitch: [0.95, 1.05],
            });
    });
    useEvent(PressStartedEvent, ({ record: { press } }) => {
        if (!isPastOpening.current) return;
        const [x, z] = presses[press].centre;
        playSound(steam, {
            position: [x, plateau + 1, z],
            ...stationRange,
            volume: 0.36,
            pitch: 1.25,
        });
    });
    return (
        <>
            <Music states={islandMusic} state="island" />
            <Fragment key={welcome}>
                <TapSounds />
                <PurchaseSounds isPastOpening={isPastOpening} />
                {useQuery(SpoutTrait).map((spout) => (
                    <BottleSounds
                        key={spout}
                        spout={spout}
                        isPastOpening={isPastOpening}
                    />
                ))}
            </Fragment>
        </>
    );
}

/** The count of lost goods the island crate holds, over the crate while it
 *  holds any. */
export function CrateCount() {
    const count = useTrait(useEntity(), IslandCrateTrait)?.count ?? 0;
    useEffect(() => {
        if (count === 0) useHud.getState().clearTarget(TapKind.Crate);
    }, [count]);
    if (count === 0) return null;
    return (
        <Panel anchor={Anchor.Above}>
            <Text>{String(count)}</Text>
        </Panel>
    );
}
