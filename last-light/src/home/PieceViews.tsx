import { useFrame } from "@react-three/fiber";
import {
    ModelView,
    useTrait,
    useWorld,
    useWorldRead,
    type EntityViewProps,
    type ModelMaterial,
    type PointLightObject,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    readUnixSeconds,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    useEffect,
    useRef,
    useState,
    type ComponentType,
    type ReactNode,
} from "react";
import { type Group } from "three";
//  The home's models, registered with their painted materials.
import "../models";
import { PaintedFlame, torchFlame } from "../lantern/PaintedFlame";
import { DoorTrait } from "./doors";
import {
    coalBed,
    coalShape,
    deadCoal,
    kilnMouth,
    liveCoal,
    throatChar,
    throatPlane,
} from "./kilnMouth";
import { leafOpenRadians, stepLeafAngle } from "./leafSwing";
import { readKilnSecondsLeft } from "./kiln";
import { KilnTrait, RoofOwnerTrait } from "./traits";
import {
    HomePieceDraws,
    type PieceModelsProps,
    type PiecePlace,
} from "./HomePieceDraws";
import {
    doorLeafSpec,
    facedDrawCounts,
    gateLeafSpec,
    largeKilnMouths,
    largeKilnSides,
    readHomePieceDraws,
} from "./pieceDraws";
import { Facing, HomePiece } from "./pieces";
import { LampLight } from "../lantern/LampLight";
import { TableModels } from "./TableView";
import { GardenBedModels } from "./GardenBedView";

//  The home's pieces as a page draws them: painted logs and planks from
//  `models/home_kit.py`, each the size and pivot of its
//  collider. Static models come from the pure draw lists in `pieceDraws.ts`,
//  and dynamic parts (swinging leaves, flames, lights, kiln mouths) live in
//  their own live view components beside them. Each model that never moves
//  takes its piece's entity, whose fixed body stands it in the sun's cached
//  shadow, the only sun shadow a level with no live cascade, such as Low,
//  draws. A door's or a gate's leaf swings, so it says it moves and keeps
//  casting live.

/** Each facing's swatch, which the hammer's palette shows as the
 *  kit's variants: blackwood's is its sunlit face as drawn. */
export const facingColors: Readonly<Record<Facing, string>> = {
    [Facing.Wood]: "#5c4129",
    [Facing.Blackwood]: "#4c3420",
};
const flameColor = "#ffb066";
/** Metres from the post's foot to its bowl, where the flame stands. */
const torchFlameFoot = 1.72;

/** A place for each draw and facing that changes what `piece`'s models
 *  wear, or one undefined for a piece whose models read neither: the
 *  places a warm copy draws, each once. */
export function listDrawnPlaces(
    piece: HomePiece,
): readonly (PiecePlace | undefined)[] {
    const draws = (facedDrawCounts as Partial<Record<HomePiece, number>>)[
        piece
    ];
    if (!draws) return [undefined];
    return Object.values(Facing).flatMap((variant) =>
        Array.from({ length: draws }, (_, x) => ({
            variant,
            x,
            y: 0,
            z: 0,
            quarterTurns: 0,
        })),
    );
}

interface PieceDrawsMountProps extends PieceModelsProps {
    readonly piece: HomePiece;
}

/** Static draws for a piece whose draw list reads `PieceTrait`, falling back
 *  to `place` for warm copies drawn without an entity. */
function RecordPieceDraws({
    entity,
    preview,
    poseOf,
    place,
    piece,
}: PieceDrawsMountProps) {
    //  The take-down copies the draw of the piece it aims at, `poseOf`.
    const traitRecord = useTrait(entity ?? poseOf, PieceTrait);
    const record =
        traitRecord ?? (place ? { ...place, placedBy: "" } : undefined);
    return (
        <HomePieceDraws
            entity={entity}
            preview={preview}
            draws={readHomePieceDraws(piece, { record })}
        />
    );
}

/** Static draws for a piece whose draw list is constant across records. */
function ConstantPieceDraws({ entity, preview, piece }: PieceDrawsMountProps) {
    return (
        <HomePieceDraws
            entity={entity}
            preview={preview}
            draws={readHomePieceDraws(piece)}
        />
    );
}

function FloorModels(props: PieceModelsProps) {
    return <RecordPieceDraws {...props} piece={HomePiece.Floor} />;
}

function RoofModels(props: PieceModelsProps) {
    return <ConstantPieceDraws {...props} piece={HomePiece.Roof} />;
}

//  The gable roof's shape, as `build_gable_roof` in `models/home_kit.py`
//  builds it: the ridge 1.6 m over the wall tops along the block's middle
//  line, each slope falling 0.8 m a metre to eaves 0.45 m past the walls,
//  and running 0.35 m past them at each gable.
const gableRise = 1.6;
const gableEave = 0.45;
const gableEnd = 0.35;

/** A gable roof's slope: falling from its ridge toward -z and +z. */
export const gablePitch = Math.atan2(gableRise, 2);

/** The box of one of a gable roof's slopes, for its collider: its size
 *  along x, through the boards and along its fall, and its middle's
 *  height and its distance across from the ridge. */
export const gableBoard = {
    size: [
        4 + gableEnd * 2,
        0.15,
        Math.hypot(2 + gableEave, ((2 + gableEave) * gableRise) / 2),
    ] as [number, number, number],
    height: gableRise - ((2 + gableEave) / 2) * (gableRise / 2) - 0.075,
    across: (2 + gableEave) / 2,
};

/** A gable end's colliders' steps from its foot up, each half a metre
 *  tall, as wide as the triangle under the roof's boards at its middle:
 *  its length along the wall and its middle's height. */
export const gableEndSteps = [0.25, 0.75, 1.25].map((height) => ({
    length: ((gableRise - 0.04 - height) / (gableRise / 2)) * 2,
    height,
}));

function GableEndModels(props: PieceModelsProps) {
    return <ConstantPieceDraws {...props} piece={HomePiece.GableEnd} />;
}

/** A gable roof, its shakes stained the colour the game gives its home's
 *  owner: read from the piece's own `RoofOwnerTrait` kept by the room from its
 *  linked lantern's planter, falling back to `PieceTrait.placedBy` for unowned
 *  fixtures or previews. */
function GableRoofModels({ entity, preview }: PieceModelsProps) {
    const record = useTrait(entity, PieceTrait);
    const roofOwner = useTrait(entity, RoofOwnerTrait)?.owner;
    const draws = readHomePieceDraws(HomePiece.GableRoof, {
        record,
        roofOwner,
    });
    return <HomePieceDraws entity={entity} preview={preview} draws={draws} />;
}

function WallModels(props: PieceModelsProps) {
    return <RecordPieceDraws {...props} piece={HomePiece.Wall} />;
}

function LowWallModels(props: PieceModelsProps) {
    return <RecordPieceDraws {...props} piece={HomePiece.LowWall} />;
}

function DoorwayModels(props: PieceModelsProps) {
    return <RecordPieceDraws {...props} piece={HomePiece.Doorway} />;
}

function WindowModels(props: PieceModelsProps) {
    return <RecordPieceDraws {...props} piece={HomePiece.Window} />;
}

interface LeafProps {
    readonly entity: Entity | undefined;
    readonly hingeZ: number;
    readonly children: ReactNode;
}

/** A leaf's angle as it swings, one a door, shared by every draw of it:
 *  the placed leaf and the take-down's copy, so the copy stands where the
 *  leaf is, mid-swing too. `draws` counts the committed draws that hold
 *  it, and `stepper` is the one draw that steps it each frame. */
interface LeafSwing {
    angle: number;
    stepper: object | null;
    draws: number;
}

/** Each world's leaf swings by door, so a world built after another
 *  that reuses its entity handles starts none mid-swing. */
const leafSwings = new WeakMap<World, Map<Entity, LeafSwing>>();

/** `entity`'s committed leaf swing on `world`, or none. */
function findLeafSwing(world: World, entity: Entity | undefined) {
    return entity === undefined
        ? undefined
        : leafSwings.get(world)?.get(entity);
}

/** A leaf that swings a quarter about its hinge at `hingeZ` when open,
 *  on a damped hinge (`leafSwing.ts`). A door first drawn stands at rest,
 *  so one seen open for the first time does not swing, and every draw of
 *  one door stands at one angle (`LeafSwing`). */
function Leaf({ entity, hingeZ, children }: LeafProps) {
    const world = useWorld();
    const isOpen = useTrait(entity, DoorTrait)?.isOpen ?? false;
    const target = isOpen ? leafOpenRadians : 0;
    const hinge = useRef<Group>(null);
    const [self] = useState(() => ({}));
    //  Read, never written, in a render, which React may drop.
    const angle = findLeafSwing(world, entity)?.angle ?? target;
    useEffect(() => {
        if (entity === undefined) return;
        let swings = leafSwings.get(world);
        if (!swings) {
            swings = new Map();
            leafSwings.set(world, swings);
        }
        let swing = swings.get(entity);
        if (!swing) {
            //  Begun where this draw stands: at rest when first drawn.
            swing = {
                angle: hinge.current?.rotation.y ?? 0,
                stepper: null,
                draws: 0,
            };
            swings.set(entity, swing);
        }
        const held = swing;
        held.draws++;
        return () => {
            held.draws--;
            if (held.stepper === self) held.stepper = null;
            if (held.draws === 0) swings.delete(entity);
        };
    }, [world, entity, self]);
    //  Stepped before any draw reads it in the frame: a negative priority
    //  runs first and leaves the render to the canvas.
    useFrame((_, delta) => {
        const swing = findLeafSwing(world, entity);
        if (!swing) return;
        swing.stepper ??= self;
        if (swing.stepper === self && swing.angle !== target)
            swing.angle = stepLeafAngle(swing.angle, isOpen, delta);
    }, -1);
    useFrame(() => {
        const group = hinge.current;
        const next = findLeafSwing(world, entity)?.angle ?? target;
        if (group && group.rotation.y !== next) group.rotation.y = next;
    });
    return (
        <group ref={hinge} position={[0, 0, hingeZ]} rotation={[0, angle, 0]}>
            <group position={[0, 0, -hingeZ]}>{children}</group>
        </group>
    );
}

/** Dynamic part of a door: its swinging leaf. */
export function DoorLiveView({ entity, preview, poseOf }: PieceModelsProps) {
    return (
        <Leaf entity={entity ?? poseOf} hingeZ={doorLeafSpec.hingeZ}>
            <ModelView
                name={doorLeafSpec.model}
                static={false}
                {...(preview !== undefined && { material: preview })}
            />
        </Leaf>
    );
}

function DoorModels(props: PieceModelsProps) {
    return (
        <>
            <RecordPieceDraws {...props} piece={HomePiece.Door} />
            {/*  The leaf wears no face, so a warm copy draws it once, with
                 the first face's frame. */}
            {(props.place === undefined ||
                props.place.variant === Facing.Wood) && (
                <DoorLiveView {...props} />
            )}
        </>
    );
}

function FenceModels(props: PieceModelsProps) {
    return <ConstantPieceDraws {...props} piece={HomePiece.Fence} />;
}

/** Dynamic part of a gate: its swinging leaf. */
export function GateLiveView({ entity, preview, poseOf }: PieceModelsProps) {
    return (
        <Leaf entity={entity ?? poseOf} hingeZ={gateLeafSpec.hingeZ}>
            <group position-y={gateLeafSpec.y}>
                <ModelView
                    name={gateLeafSpec.model}
                    static={false}
                    {...(preview !== undefined && { material: preview })}
                />
            </group>
        </Leaf>
    );
}

function GateModels(props: PieceModelsProps) {
    return (
        <>
            <ConstantPieceDraws {...props} piece={HomePiece.Gate} />
            <GateLiveView {...props} />
        </>
    );
}

function RampModels(props: PieceModelsProps) {
    return <ConstantPieceDraws {...props} piece={HomePiece.Ramp} />;
}

/** Dynamic part of a torch: its painted flame and warm cue light. */
export function TorchLiveView() {
    const lightRef = useRef<PointLightObject>(null);
    return (
        <>
            <PaintedFlame
                position={[0, torchFlameFoot, 0]}
                {...torchFlame}
                light={lightRef}
            />
            <LampLight
                ref={lightRef}
                position={[0, 2, 0]}
                color={flameColor}
                intensity={8}
                distance={6}
                decay={1}
                priority={1}
                cue
            />
        </>
    );
}

function TorchModels(props: PieceModelsProps) {
    return <ConstantPieceDraws {...props} piece={HomePiece.Torch} />;
}

function ChestModels(props: PieceModelsProps) {
    return <ConstantPieceDraws {...props} piece={HomePiece.Chest} />;
}

export function ChestView({ entity }: EntityViewProps) {
    return <ChestModels entity={entity} />;
}

// The kiln's clay core reaches 0.55 m at the sill, beyond the black
// throat. Keep the fire on the exposed stone in front of the core.
const kilnFlameAt: [number, number, number] = [0, 0.265, 0.565];
const kilnFlame = {
    hearth: true,
    height: 0.375,
    width: 0.31,
    intensity: 2.4,
    flicker: 0.1,
    framesPerSecond: 8,
} as const;

interface KilnMouthProps {
    readonly isBurning: boolean;
    readonly preview?: ModelMaterial | undefined;
}

/** What fills a kiln's mouth: its black throat, and a bed of coals on
 *  its sill, dead while it stands idle and glowing while it burns, as
 *  Valheim's kiln and Rust's furnace show their fire. The throat stays
 *  black in the preview too, so a see-through kiln shows which way its
 *  mouth faces. */
function KilnMouth({ isBurning, preview }: KilnMouthProps) {
    const coal = preview ? preview(deadCoal) : isBurning ? liveCoal : deadCoal;
    return (
        <>
            <mesh
                geometry={throatPlane}
                material={throatChar}
                position={[
                    0,
                    (kilnMouth.low + kilnMouth.high) / 2,
                    kilnMouth.throat,
                ]}
            />
            {coalBed.map(([x, y, z, size], index) => (
                <mesh
                    key={index}
                    geometry={coalShape}
                    material={coal}
                    position={[x, kilnMouth.low + y, z]}
                    rotation={[index, index * 2, 0]}
                    scale={[size, size * 0.7, size]}
                />
            ))}
        </>
    );
}

function KilnModels({ entity, preview }: PieceModelsProps) {
    return (
        <>
            <ConstantPieceDraws
                entity={entity}
                preview={preview}
                piece={HomePiece.Kiln}
            />
            <KilnMouth isBurning={false} preview={preview} />
        </>
    );
}

/** Dynamic part of a small kiln: its mouth, coals, flame and firelight. */
export function KilnLiveView({ entity }: EntityViewProps) {
    const lightRef = useRef<PointLightObject>(null);
    const record = useTrait(entity, KilnTrait);
    const isBurning = useWorldRead((read) =>
        record ? readKilnSecondsLeft(record, readUnixSeconds(read)) > 0 : false,
    );
    return (
        <>
            <KilnMouth isBurning={isBurning} />
            {isBurning && (
                <>
                    <PaintedFlame
                        position={kilnFlameAt}
                        {...kilnFlame}
                        light={lightRef}
                    />
                    <LampLight
                        ref={lightRef}
                        position={[0, 0.45, 0.75]}
                        color={flameColor}
                        intensity={4}
                        distance={4}
                        decay={1}
                        priority={0}
                    />
                </>
            )}
        </>
    );
}

/** The three mouths' local transforms across a large kiln's 4 m block,
 *  shared by both its placing preview and its placed live view. */
const largeKilnMouthTransforms = largeKilnSides.map((side) => ({
    side,
    position: [side * largeKilnMouths.apart, 0, 0] as const,
    scale: largeKilnMouths.scale,
}));

interface LargeKilnMouthsProps {
    readonly burning?: number;
    readonly preview?: ModelMaterial;
}

/** The large kiln's three mouths, burning where `lane < burning`, with
 *  flames only on a placed kiln and never on a preview. */
function LargeKilnMouths({ burning = 0, preview }: LargeKilnMouthsProps) {
    return largeKilnMouthTransforms.map(({ side, position, scale }, lane) => (
        <group key={side} position={[...position]} scale={scale}>
            <KilnMouth isBurning={lane < burning} preview={preview} />
            {!preview && lane < burning && (
                <PaintedFlame position={kilnFlameAt} {...kilnFlame} />
            )}
        </group>
    ));
}

function LargeKilnModels({ entity, preview }: PieceModelsProps) {
    return (
        <>
            <ConstantPieceDraws
                entity={entity}
                preview={preview}
                piece={HomePiece.LargeKiln}
            />
            <LargeKilnMouths preview={preview} />
        </>
    );
}

/** Dynamic part of a large kiln: its three mouths, coals, flames and
 *  firelight. */
export function LargeKilnLiveView({ entity }: EntityViewProps) {
    const record = useTrait(entity, KilnTrait);
    const burning = useWorldRead((read) =>
        record && readKilnSecondsLeft(record, readUnixSeconds(read)) > 0
            ? Math.min(record.lanes, record.queue.length)
            : 0,
    );
    return (
        <>
            <LargeKilnMouths burning={burning} />
            {burning > 0 && (
                <LampLight
                    position={[0, 0.45, 0.75]}
                    color={flameColor}
                    intensity={6}
                    distance={5}
                    decay={1}
                    priority={0}
                />
            )}
        </>
    );
}

/** Each piece's models alone, as its rows draw them, with no light, flame
 *  or fill. */
export const pieceModels: Readonly<
    Record<HomePiece, ComponentType<PieceModelsProps>>
> = {
    [HomePiece.Floor]: FloorModels,
    [HomePiece.Wall]: WallModels,
    [HomePiece.LowWall]: LowWallModels,
    [HomePiece.Doorway]: DoorwayModels,
    [HomePiece.Window]: WindowModels,
    [HomePiece.Door]: DoorModels,
    [HomePiece.Roof]: RoofModels,
    [HomePiece.GableRoof]: GableRoofModels,
    [HomePiece.GableEnd]: GableEndModels,
    [HomePiece.Ramp]: RampModels,
    [HomePiece.Fence]: FenceModels,
    [HomePiece.Gate]: GateModels,
    [HomePiece.Torch]: TorchModels,
    [HomePiece.Chest]: ChestModels,
    [HomePiece.Kiln]: KilnModels,
    [HomePiece.LargeKiln]: LargeKilnModels,
    [HomePiece.CraftingTable]: TableModels,
    [HomePiece.GardenBed]: GardenBedModels,
};

/** What the hammer's ghost draws for each piece in hand: a door is its
 *  leaf alone, since the press hangs it in a doorway that already stands.
 *  The take-down's copy draws `pieceModels`. */
export const ghostModels: Readonly<
    Record<HomePiece, ComponentType<PieceModelsProps>>
> = { ...pieceModels, [HomePiece.Door]: DoorLiveView };
