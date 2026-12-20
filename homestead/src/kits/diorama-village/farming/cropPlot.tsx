import { useFrame } from "@react-three/fiber";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { leafRustle, treePlant } from "@spawnite/assets/sounds";
import {
    createSeededRandom,
    readTrait,
    TransformTrait,
    useEntity,
    useParticles,
    usePixelTexture,
    useWorld,
    type Entity,
    type LeafCard,
    type PixelTexture,
} from "@spawnite/engine";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    Color,
    DoubleSide,
    Matrix4,
    Quaternion,
    Vector3,
    type Camera,
    type Group,
    type InstancedMesh,
    type Vector3Tuple,
} from "three";
import { KitMesh, KitStillContext } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import {
    BedBorder,
    BedCards,
    bedProportions,
    GardenCrop,
    measureGardenBed,
    shapeGardenBed,
} from "../objects/beds";
import {
    carrotFronds,
    cornStubble,
    pulledRow,
    ripeCarrot,
    ripeCorn,
    ripeWheat,
    seedMound,
    wheatStubble,
    youngCorn,
    youngWheat,
} from "../painters/crops";
import { signBoard, trimWood } from "../painters/furniture";
import { fallowSoil, sprout, tilledSoil } from "../painters/nature";
import { FieldAct, measureFieldAct } from "../characters";
import type { GroundPoint } from "../scenery/outerGround";
import { useOneShots } from "../oneShots";
import {
    readCharacterPlaces,
    readFootsteps,
    startStride,
    takeStride,
    type Stride,
    type StrideFrom,
} from "../strides";

/** Where a crop plot stands in its cycle, from wild ground to a ripe
 *  crop. */
export enum CropStage {
    /** Not the farm's yet: no bed, until it opens. */
    Wild = "wild",
    /** Opened but untilled: the bed gone over to grass, which a tilling
     *  turns. */
    Fallow = "fallow",
    Tilled = "tilled",
    Seeded = "seeded",
    Sprouts = "sprouts",
    Growing = "growing",
    Ripe = "ripe",
    /** Cut: the harvest's mark, such as stubble, stands until a tilling
     *  turns it under. */
    Stubble = "stubble",
}

/** How a crop comes up at its harvest, which sets the burst it throws
 *  and the mark it leaves on the plot until the next tilling. */
export enum CropHarvest {
    /** Cut with a sickle, as wheat is: chaff, and stubble a hand high. */
    Cut = "cut",
    /** Snapped from the stalk, as a cob is: the stalks stay standing. */
    Snap = "snap",
    /** Pulled with its soil, as a root is: dirt, and a bare row of holes. */
    Pull = "pull",
}
export type GrowingCropStage =
    CropStage.Seeded | CropStage.Sprouts | CropStage.Growing;

/** A stage that draws plants. */
export type PlantedCropStage = GrowingCropStage | CropStage.Ripe;

/** How a stage's plants look: the card, its size in metres as the stage
 *  begins and as it ends, and its share of the wind's sway. */
export interface CropStageLook {
    texture: PixelTexture;
    from: number;
    to: number;
    windWeight: number;
}

/** How many plants stand in each metre cell: across it, and in rows
 *  from its back to its front. */
export interface CropSpacing {
    across: number;
    rows: number;
}

/** Two rows of four plants a metre cell, in the kit's garden beds'
 *  half-metre rows: a small crop's spacing. */
const bedSpacing: CropSpacing = { across: 4, rows: 2 };

/** A crop's look as data: each stage's card and size, and how close its
 *  plants stand. Another crop is another of these; the seconds each stage
 *  lasts are the game's rules, which `CropPlot` takes beside it. */
export interface CropLook {
    looks: Record<PlantedCropStage, CropStageLook>;
    /** Whole plants across each cell and rows of them, each at least 1.
     *  @defaultValue `{ across: 4, rows: 2 }` */
    spacing?: CropSpacing;
}

/** The seconds each growing stage lasts. */
export type CropGrowSeconds = Record<GrowingCropStage, number>;

/** Every stage that draws plants, in the order a crop grows them. */
export const plantedCropStages: readonly PlantedCropStage[] = [
    CropStage.Seeded,
    CropStage.Sprouts,
    CropStage.Growing,
    CropStage.Ripe,
];

/** Wheat: a mound of seed, sprouts, green blades, then ripe gold. */
export const wheatCrop: CropLook = {
    looks: {
        [CropStage.Seeded]: {
            texture: seedMound,
            from: 0.5,
            to: 0.5,
            windWeight: 0,
        },
        [CropStage.Sprouts]: {
            texture: sprout,
            from: 0.3,
            to: 0.5,
            windWeight: 0.25,
        },
        [CropStage.Growing]: {
            texture: youngWheat,
            from: 0.5,
            to: 0.72,
            windWeight: 0.6,
        },
        [CropStage.Ripe]: {
            texture: ripeWheat,
            from: 0.8,
            to: 0.8,
            windWeight: 1,
        },
    },
};

/** Carrots: a mound of seed, sprouts, feathery fronds, then fronds over
 *  orange shoulders out of the soil. */
export const carrotCrop: CropLook = {
    looks: {
        [CropStage.Seeded]: wheatCrop.looks[CropStage.Seeded],
        [CropStage.Sprouts]: wheatCrop.looks[CropStage.Sprouts],
        [CropStage.Growing]: {
            texture: carrotFronds,
            from: 0.4,
            to: 0.55,
            windWeight: 0.4,
        },
        [CropStage.Ripe]: {
            texture: ripeCarrot,
            from: 0.62,
            to: 0.62,
            windWeight: 0.5,
        },
    },
};

//  The diorama camera looks down 32 degrees, so a height shows at about
//  0.85 of its size on screen and a crop's top stands over its own
//  cards: corn at 1.25 m beside wheat's 0.8 read as one more short crop.
//  At 1.85 m, over two of wheat's heights, it stands as Hay Day's and
//  Stardew Valley's corn does, a head over the farmer. Two plants a
//  square metre, one a card, as Hay Day's few fat plants a field stand:
//  at the beds' eight a metre its stalks read as a bed of reeds.
/** Corn: a mound of seed, sprouts, knee-high plants, then tall plants
 *  with broad leaves, a yellow cob and a tassel, the tallest crop on a
 *  plot. */
export const cornCrop: CropLook = {
    looks: {
        [CropStage.Seeded]: wheatCrop.looks[CropStage.Seeded],
        [CropStage.Sprouts]: wheatCrop.looks[CropStage.Sprouts],
        [CropStage.Growing]: {
            texture: youngCorn,
            from: 0.6,
            to: 1.3,
            windWeight: 0.5,
        },
        [CropStage.Ripe]: {
            texture: ripeCorn,
            from: 1.85,
            to: 1.85,
            windWeight: 0.6,
        },
    },
    spacing: { across: 2, rows: 1 },
};

/** Whether `stage` grows on its own, with no press. */
export function isGrowingCropStage(
    stage: CropStage,
): stage is GrowingCropStage {
    return (
        stage === CropStage.Seeded ||
        stage === CropStage.Sprouts ||
        stage === CropStage.Growing
    );
}

/** The mark each harvest leaves on its cells until the next tilling. */
const stubbleLooks: Record<CropHarvest, CropStageLook> = {
    [CropHarvest.Cut]: {
        texture: wheatStubble,
        from: 0.4,
        to: 0.4,
        windWeight: 0.1,
    },
    [CropHarvest.Snap]: {
        texture: cornStubble,
        from: 1.6,
        to: 1.6,
        windWeight: 0.3,
    },
    [CropHarvest.Pull]: {
        texture: pulledRow,
        from: 0.5,
        to: 0.5,
        windWeight: 0,
    },
};

//  Stardew Valley draws a crop's stages as frames that snap; here each
//  cell switches on a beat of its own with a little pop, and grows a
//  texel at a time between, so the plot ripples from one stage to the
//  next.

/** The beats of the plot's moments, in seconds. */
const plotBeats = {
    /** The tilling's sweep across the columns, behind the hoe's stroke. */
    tillColumnSeconds: 0.16,
    /** The sowing's sweep over every cell, row by row. */
    sowSeconds: 1.6,
    /** A seed's fall onto its cell. */
    fallSeconds: 0.18,
    fallHeight: 0.7,
    /** The spread of the cells' switches into a new stage. */
    staggerSeconds: 0.9,
    /** The cut's wave across the columns. */
    cutColumnSeconds: 0.13,
    /** A cut plant's drop to its stubble. */
    cutSeconds: 0.12,
};

interface Plant {
    cell: number;
    column: number;
    row: number;
    x: number;
    z: number;
    /** A share its size varies by, 0.85 to 1.15. */
    scale: number;
}

/** Every plant of a plot `columns` by `rows` cells, about its centre,
 *  `spacing` apart. */
function layPlants(
    columns: number,
    rows: number,
    { across, rows: lines }: CropSpacing,
): Plant[] {
    //  A type holds no whole count, and a fraction or an endless count
    //  would lay plants over the cell's edge or without end.
    for (const [name, count] of [
        ["across", across],
        ["rows", lines],
    ] as const)
        if (!Number.isSafeInteger(count) || count < 1)
            throw new Error(
                `CropPlot: a crop's spacing.${name} is ${count}; give a whole number of plants, 1 or more.`,
            );
    const random = createSeededRandom(columns * 31 + rows);
    const plants: Plant[] = [];
    for (let row = 0; row < rows; row += 1)
        for (let column = 0; column < columns; column += 1)
            for (let line = 0; line < lines; line += 1)
                for (let index = 0; index < across; index += 1)
                    plants.push({
                        cell: row * columns + column,
                        column,
                        row,
                        x:
                            -columns / 2 +
                            column +
                            (index + 0.5) / across +
                            (random() - 0.5) * 0.08,
                        z:
                            -rows / 2 +
                            row +
                            (line + 0.5) / lines +
                            (random() - 0.5) * 0.06,
                        scale: 0.85 + random() * 0.3,
                    });
    return plants;
}

/** A switch's pop: under size, a bounce over it, then settled. */
function readPop(ageSeconds: number) {
    if (ageSeconds < 0.12) return 0.7 + 2.5 * ageSeconds;
    if (ageSeconds < 0.28)
        return 1 + 0.12 * Math.sin(((ageSeconds - 0.12) / 0.16) * Math.PI);
    return 1;
}

/** When cell `cell` is sown, from the sowing's start: row by row from
 *  the front, each row from its east end, the path's side. */
function readSowSeconds(cell: number, columns: number, rows: number) {
    const row = Math.floor(cell / columns);
    const column = cell % columns;
    const order = (rows - 1 - row) * columns + (columns - 1 - column);
    return (order * plotBeats.sowSeconds) / (columns * rows);
}

/** When column `column` is cut, or tilled, from the moment's start: a
 *  wave from the east end, the path's side. */
function readWaveSeconds(column: number, columns: number, beat: number) {
    return (columns - 1 - column) * beat;
}

/** What the view knows of the plot's moment: the stage, the seconds on
 *  its own clock that stage began, when it was last cut, what and how,
 *  and when it was last tilled. */
interface PlotMoment {
    stage: CropStage;
    stageSeconds: number;
    harvestSeconds: number | null;
    cutCrop: CropLook | null;
    cutHarvest: CropHarvest | null;
    tillSeconds: number | null;
}

interface PlantLook {
    look: CropStageLook;
    size: number;
    lift: number;
}

/** What a plot's crop is laid out by: the crop and its seconds, its
 *  cells, each cell's beat into a new stage, and its soil's height. */
interface CropLayout {
    crop: CropLook;
    growSeconds: CropGrowSeconds;
    columns: number;
    rows: number;
    offsets: readonly number[];
    soil: number;
}

/** How `plant` looks at `seconds`, or null where it shows nothing. */
function readPlantLook(
    plant: Plant,
    moment: PlotMoment,
    seconds: number,
    { crop, growSeconds, columns, rows, offsets }: CropLayout,
): PlantLook | null {
    const { stage, stageSeconds, harvestSeconds, cutCrop, cutHarvest } = moment;
    const age = seconds - stageSeconds;
    if (stage === CropStage.Wild || stage === CropStage.Fallow) return null;
    const stubble = cutHarvest && stubbleLooks[cutHarvest];
    if (stage === CropStage.Stubble) {
        const cut =
            harvestSeconds === null
                ? plotBeats.cutSeconds
                : seconds -
                  harvestSeconds -
                  readWaveSeconds(
                      plant.column,
                      columns,
                      plotBeats.cutColumnSeconds,
                  );
        if (cut >= plotBeats.cutSeconds || !cutCrop)
            return stubble && { look: stubble, size: stubble.to, lift: 0 };
        const share = cut > 0 ? 1 - cut / plotBeats.cutSeconds : 1;
        const look = cutCrop.looks[CropStage.Ripe];
        return {
            look,
            size: Math.max(look.to * share, stubble?.to ?? 0),
            lift: 0,
        };
    }
    if (stage === CropStage.Tilled) {
        //  Stubble stands until the hoe's sweep reaches its column.
        if (moment.tillSeconds === null || !stubble) return null;
        const tilled =
            seconds -
            moment.tillSeconds -
            readWaveSeconds(plant.column, columns, plotBeats.tillColumnSeconds);
        return tilled < 0 ? { look: stubble, size: stubble.to, lift: 0 } : null;
    }
    if (stage === CropStage.Seeded) {
        const fall =
            age -
            readSowSeconds(plant.cell, columns, rows) +
            plotBeats.fallSeconds;
        if (fall < 0) return null;
        const share = Math.min(fall / plotBeats.fallSeconds, 1);
        const look = crop.looks[stage];
        return {
            look,
            size: look.from,
            lift: plotBeats.fallHeight * (1 - share * share),
        };
    }
    const sinceSwitch = age - (offsets[plant.cell] ?? 0);
    //  Until its switch, a cell shows the stage before.
    const shown =
        sinceSwitch < 0
            ? plantedCropStages[plantedCropStages.indexOf(stage) - 1]
            : stage;
    if (!shown) return null;
    const look = crop.looks[shown];
    if (shown !== stage) return { look, size: look.to, lift: 0 };
    const stageLength = isGrowingCropStage(stage) ? growSeconds[stage] : 1;
    const growth = Math.min(Math.max(age / stageLength, 0), 1);
    return {
        look,
        size:
            (look.from + (look.to - look.from) * growth) * readPop(sinceSwitch),
        lift: 0,
    };
}

/** A texel at the kit's 16 a metre, so a plant grows a texel at a time. */
const texel = 1 / 16;

//  Stardew Valley's crops stand still as the farmer walks through them;
//  Zelda's grass parts round a body, as the engine's grass does for a
//  trampling character. A crop card here leans
//  away from a character within 0.9 m, all the way within 0.25, and
//  springs back with one overshoot once the body passes.
/** The lean's reach, its most radians at a wind weight of 1, and its
 *  spring: stiffness, damping, and the radian step the cards rebuild at. */
export const cropLean = {
    fullRadius: 0.25,
    reachRadius: 0.9,
    mostRadians: 0.34,
    stiffness: 70,
    damping: 6.5,
    stepRadians: 0.03,
};

/** What `measureCropLean` takes: the plant, the characters near it, and
 *  the screen's across, a unit way on the ground. */
export interface CropLeanOptions {
    plant: GroundPoint;
    characters: readonly GroundPoint[];
    across: GroundPoint;
}

/** The share of its most lean a plant takes from the characters near it,
 *  from -1 to 1 along the screen's across: away from the nearest body,
 *  the most within `fullRadius`, none past `reachRadius`. A body straight
 *  before or behind it bends it along the view, which a card cannot draw,
 *  so the lean is the push's share across. */
export function measureCropLean({
    plant,
    characters,
    across,
}: CropLeanOptions) {
    let lean = 0;
    for (const character of characters) {
        const dx = plant.x - character.x;
        const dz = plant.z - character.z;
        const distance = Math.hypot(dx, dz);
        if (distance >= cropLean.reachRadius) continue;
        const press =
            distance <= cropLean.fullRadius
                ? 1
                : 1 -
                  (distance - cropLean.fullRadius) /
                      (cropLean.reachRadius - cropLean.fullRadius);
        //  A body on the plant itself pushes it to the side it stands off.
        const share =
            distance > 1e-4 ? (dx * across.x + dz * across.z) / distance : 0;
        const push = press * share;
        if (Math.abs(push) > Math.abs(lean)) lean = push;
    }
    return lean;
}

/** Each plant's lean in radians and how fast it moves, which the spring
 *  steps. */
/** Each plant's spring: its lean in radians and how fast it turns. */
export interface PlantLeans {
    radians: Float32Array;
    speeds: Float32Array;
}

//  A spring stepped a sixtieth at a time keeps its path at any frame rate; a
//  tab that comes back steps a quarter second at most, so it settles
//  rather than throws the plants.
const leanStep = { mostSeconds: 1 / 60, mostFrameSeconds: 0.25 };

/** Steps each plant's spring toward its lean from `characters`, over the
 *  whole of a frame's `deltaSeconds` at any frame rate. */
export function stepLeans(
    leans: PlantLeans,
    plants: readonly GroundPoint[],
    { characters, across }: Omit<CropLeanOptions, "plant">,
    deltaSeconds: number,
) {
    const frameSeconds = Math.min(deltaSeconds, leanStep.mostFrameSeconds);
    const steps = Math.ceil(frameSeconds / leanStep.mostSeconds);
    if (steps === 0) return;
    const seconds = frameSeconds / steps;
    plants.forEach((plant, index) => {
        let radians = leans.radians[index] ?? 0;
        let speed = leans.speeds[index] ?? 0;
        const target =
            characters.length > 0
                ? measureCropLean({ plant, characters, across }) *
                  cropLean.mostRadians
                : 0;
        if (
            target === 0 &&
            Math.abs(radians) < 1e-3 &&
            Math.abs(speed) < 1e-2
        ) {
            leans.radians[index] = 0;
            leans.speeds[index] = 0;
            return;
        }
        for (let step = 0; step < steps; step += 1) {
            const pull =
                -cropLean.stiffness * (radians - target) -
                cropLean.damping * speed;
            speed += pull * seconds;
            radians += speed * seconds;
        }
        leans.speeds[index] = speed;
        leans.radians[index] = radians;
    });
}

/** What `shapeCrop` bends the cards by: each plant's lean in radians
 *  before its stage's wind weight, and the screen's across on the ground. */
interface CropBend {
    leans: Float32Array;
    across: GroundPoint;
}

/** The plants' cards by stage, and the key that changes when one does. */
function shapeCrop(
    plants: readonly Plant[],
    moment: PlotMoment,
    seconds: number,
    layout: CropLayout,
    bend: CropBend,
) {
    const cards = new Map<CropStageLook, LeafCard[]>();
    let key = "";
    plants.forEach((plant, index) => {
        const look = readPlantLook(plant, moment, seconds, layout);
        if (!look) {
            key += "-";
            return;
        }
        const size =
            Math.max(1, Math.round((look.size * plant.scale) / texel)) * texel;
        const lift = Math.round(look.lift / texel) * texel;
        //  A seed's mound holds still; a stalk leans by its share of the
        //  wind, so a tall crop bends the most.
        const lean =
            Math.round(
                ((bend.leans[index] ?? 0) * look.look.windWeight) /
                    cropLean.stepRadians,
            ) * cropLean.stepRadians;
        key += `${look.look.texture.name}${size}:${lift}:${lean},`;
        //  A card's roll turns it about its middle, a positive roll tipping
        //  its top toward -across, so a lean toward +across rolls by -lean.
        //  Its middle moves so its root, the bottom edge's middle, stays
        //  on the soil.
        const aside = 0.5 * size * Math.sin(lean);
        const drop = 0.5 * size * (1 - Math.cos(lean));
        const position: Vector3Tuple = [
            plant.x + bend.across.x * aside,
            layout.soil + lift + size * 0.45 - drop,
            plant.z + bend.across.z * aside,
        ];
        const stageCards = cards.get(look.look) ?? [];
        stageCards.push({
            position,
            crownCenter: position,
            size,
            windWeight: look.look.windWeight,
            rooted: true,
            ...(lean !== 0 && { rollRadians: -lean }),
        });
        cards.set(look.look, stageCards);
    });
    return { cards, key, plants };
}

//  Stardew Valley's watered tile is its dry tile darker and a little
//  cooler; the soil's texture multiplied by this reads the same.
const wateredTint = "#8f8278";

/** The soil a tilling throws up, the dark seed a sowing scatters, and
 *  the chaff a cut throws. */
const soilColour = "#8a5a32";
const seedColour = "#2e1f17";
const chaffColour = "#e8c060";
const puffRadius = meleePuff.object.ps.shape.radius;

/** A moment the view plays once its seconds come. */
interface Due {
    seconds: number;
    run: () => void;
}

/** The bed's parts and its soil's height. */
function shapeBed(columns: number, rows: number) {
    const options = {
        fields: { border: BedBorder.Stone, crop: GardenCrop.Wheat },
        seed: 7,
        placement: { size: [columns, rows] as const },
        readGroundHeight: () => 0,
    };
    return {
        parts: shapeGardenBed(options),
        soil: measureGardenBed(options).soil,
    };
}

/** Metres in from the bed's edge the fallow ground stops, inside the
 *  border's stones. */
const fallowInset = 0.12;

/** Metres the fallow ground's top stands over the bed's soil. */
const fallowTop = 0.012;

/** Metres a crop plot's fallow ground stands over its foot on flat
 *  ground, where a thing lying on the plot rests. */
export const cropPlotGroundHeight =
    bedProportions.border[BedBorder.Stone] + fallowTop;

/** Fallow ground over the bed's `untilled` west columns, just over its
 *  soil, which the hoe's sweep turns column by column from the east. */
function shapeFallow(
    columns: number,
    rows: number,
    soil: number,
    untilled: number,
) {
    const builder = createMeshBuilder();
    if (untilled <= 0) return [];
    const west = -columns / 2 + fallowInset;
    const east = Math.min(-columns / 2 + untilled, columns / 2 - fallowInset);
    builder.addBox(
        fallowSoil,
        [west, soil - 0.03, -rows / 2 + fallowInset],
        [east, soil + fallowTop, rows / 2 - fallowInset],
    );
    return builder.build();
}

//  A seed packet staked at a garden row's end names the row, as the
//  marker does: a stake and its board, the crop's card on the board's
//  face. Hay Day floats a crop's picture over a field instead, which at
//  the farm's closer camera read as a giant inventory icon in the field,
//  a coarser texel than the drawn farmer's beside it. On the board, a
//  32-texel card of 0.56 m draws at about the cast's texel scale.
/** A plot's marker: a stake with a board, about 1.3 m high, and the
 *  card's metres across, on the board's face. */
const markerShape = { stake: 0.7, board: [0.8, 0.64], card: 0.56 } as const;

const markerCardAt: Vector3Tuple = [
    0,
    markerShape.stake - 0.06 + markerShape.board[1] / 2,
    0.08,
];

function shapeMarker() {
    const { stake, board } = markerShape;
    const [width, height] = board;
    const builder = createMeshBuilder();
    builder.addBox(trimWood, [-0.035, -0.1, -0.035], [0.035, stake, 0.035]);
    builder.addBox(
        signBoard,
        [-width / 2, stake - 0.06, 0.035],
        [width / 2, stake - 0.06 + height, 0.075],
    );
    return builder.build();
}

interface CropMarkerProps {
    /** The card on its board. */
    texture: PixelTexture;
    /** Its foot, in the plot's metres. */
    position: Vector3Tuple;
}

/** A stake on a plot's soil at its east front corner, the path's side,
 *  its board showing its crop's card, which pops as the card changes, so the choice
 *  before a sowing shows on the plot as Stardew Valley's held seed and
 *  Hay Day's drag do. */
function CropMarker({ texture, position }: CropMarkerProps) {
    const parts = useMemo(() => shapeMarker(), []);
    const groupRef = useRef<Group>(null);
    const ageRef = useRef(1);
    const [shownTexture, setShownTexture] = useState(texture);
    if (shownTexture !== texture) {
        setShownTexture(texture);
        ageRef.current = 0;
    }
    const { map } = usePixelTexture(texture);
    useFrame((_, deltaSeconds) => {
        ageRef.current += deltaSeconds;
        groupRef.current?.scale.setScalar(readPop(ageRef.current));
    });
    return (
        <group position={position}>
            <group ref={groupRef}>
                {parts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
                <mesh position={markerCardAt} scale={markerShape.card}>
                    <planeGeometry />
                    <meshLambertMaterial
                        map={map}
                        alphaTest={0.5}
                        side={DoubleSide}
                        emissive="#ffe7a0"
                        emissiveIntensity={0.35}
                        emissiveMap={map}
                    />
                </mesh>
            </group>
        </group>
    );
}

//  Soft soil holds a walker's prints, so a plot's soil keeps each
//  stride's print, dark and shallow, until the hoe's sweep turns its
//  column under.
/** The most prints a plot keeps, the oldest going first, and a print's
 *  size and darkness on the soil. */
const footprints = {
    most: 24,
    width: 0.15,
    length: 0.24,
    colour: "#1c0f07",
    opacity: 0.9,
};

/** A print on a plot's soil, in the plot's metres from its middle. */
type PlotPrint = Pick<Stride, "x" | "z" | "yawRadians">;

/** No prints, one list a plot opens and goes fallow with, so a plot
 *  with none commits none. */
const noPrints: readonly PlotPrint[] = [];

/** Whether a character stands on the plot's soil at (x, z), in the
 *  plot's metres from its middle: inside its border's stones. */
const isOnSoil = (x: number, z: number, columns: number, rows: number) =>
    Math.abs(x) < columns / 2 - fallowInset &&
    Math.abs(z) < rows / 2 - fallowInset;

//  Written in place as the prints are laid.
const printTurn = new Quaternion();
const printPlace = new Vector3();
//  The unit circle squashed to a print, its length along the walk.
const printScale = new Vector3(footprints.width, footprints.length, 1);
const printMatrix = new Matrix4();
const flat = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    -Math.PI / 2,
);
const upAxis = new Vector3(0, 1, 0);
const screenAcross = new Vector3();

interface FootprintsProps {
    prints: readonly PlotPrint[];
    /** The soil's height in the plot. */
    soil: number;
}

/** A plot's prints, one draw for all: dark ovals pressed into its soil. */
function Footprints({ prints, soil }: FootprintsProps) {
    const meshRef = useRef<InstancedMesh>(null);
    useLayoutEffect(() => {
        const mesh = meshRef.current;
        if (!mesh) return;
        prints.forEach(({ x, z, yawRadians }, index) => {
            printTurn.setFromAxisAngle(upAxis, yawRadians).multiply(flat);
            printPlace.set(x, soil + 0.004, z);
            mesh.setMatrixAt(
                index,
                printMatrix.compose(printPlace, printTurn, printScale),
            );
        });
        mesh.count = prints.length;
        mesh.instanceMatrix.needsUpdate = true;
    }, [prints, soil]);
    return (
        <instancedMesh
            ref={meshRef}
            args={[undefined, undefined, footprints.most]}
            frustumCulled={false}
            receiveShadow
        >
            <circleGeometry args={[0.5, 8]} />
            <meshLambertMaterial
                color={footprints.colour}
                transparent
                opacity={footprints.opacity}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
            />
        </instancedMesh>
    );
}

/** What `CropPlot` takes. */
export interface CropPlotProps {
    /** The crop it grows, or while tilled the crop a sowing would plant,
     *  which its marker shows. */
    crop: CropLook;
    /** The seconds each growing stage of the crop lasts, by the game's
     *  rules, over which a stage's plants grow from its `from` size to
     *  its `to`. */
    growSeconds: CropGrowSeconds;
    /** How the crop comes up at its harvest: the burst a cut throws and
     *  the mark it leaves until the next tilling. */
    harvest: CropHarvest;
    stage: CropStage;
    /** Metre cells west to east, and north to south. */
    columns: number;
    rows: number;
    /** Each cell's cut, at the cell's middle in the world, `delaySeconds`
     *  from now: where a game throws what the harvest gives. */
    onCut?: (at: Vector3Tuple, delaySeconds: number) => void;
    /** The card on the plot's marker, such as the item the harvest gives,
     *  which a seed packet shows. @defaultValue the crop's ripe card */
    marker?: PixelTexture;
    /** Seconds since its soil was last watered, or null where it never
     *  was: the soil darkens, as Stardew Valley's watered soil does, and
     *  dries back over `drySeconds`. @defaultValue `null` */
    wateredSecondsAgo?: number | null;
    /** Seconds watered soil takes to dry. @defaultValue `60` */
    drySeconds?: number;
}

//  A wet patch dries in steps of a tenth, so its tint changes a few times
//  a minute rather than every frame.
const drySteps = 10;

/** The soil's tint at `wetness`, 1 just watered and 0 dry. */
function readSoilTint(wetness: number) {
    const dry = new Color("#ffffff");
    return `#${dry.lerp(new Color(wateredTint), wetness).getHexString()}`;
}

/** Seconds from a press to the body's contact: the hand at the soil for
 *  a sowing and a cut, the hoe in the ground for a tilling, which each
 *  moment of the plot waits for. */
const contactSeconds = {
    stoop: measureFieldAct(FieldAct.Stoop).contactSeconds,
    till: measureFieldAct(FieldAct.Till).contactSeconds,
};

/** The harvest's burst by how the crop comes up: its colour, puffs and
 *  metres across a column. */
const harvestBursts: Record<CropHarvest, { colour: string; count: number }> = {
    [CropHarvest.Cut]: { colour: chaffColour, count: 12 },
    [CropHarvest.Snap]: { colour: "#9ab54a", count: 8 },
    [CropHarvest.Pull]: { colour: soilColour, count: 14 },
};

/** A crop plot as it stands, mounted in its plot's entity: a raised bed in
 *  a ring of stones, fallow until a hoe's stroke turns it in a sweep, its
 *  crop sown in a sweep as the hand reaches the soil, rippling through its
 *  stages and cut in a wave that leaves its stubble, its soil dark where
 *  it was watered and drying, with a marker at the east front corner
 *  naming the crop. */
export function CropPlot({
    crop,
    growSeconds,
    harvest,
    stage,
    columns,
    rows,
    onCut,
    marker = crop.looks[CropStage.Ripe].texture,
    wateredSecondsAgo = null,
    drySeconds = 60,
}: CropPlotProps) {
    const entity = useEntity();
    const particles = useParticles();
    const [play, sounds] = useOneShots();
    //  The west columns still fallow: ground the plot opened on stands as
    //  it is, with no sweep played.
    const [untilled, setUntilled] = useState(
        stage === CropStage.Fallow ? columns : 0,
    );
    //  Gone fallow again, the whole bed stands untilled. Adjusted while
    //  rendering, as React's docs do for state that follows a prop.
    const [untilledStage, setUntilledStage] = useState(stage);
    if (untilledStage !== stage) {
        setUntilledStage(stage);
        if (stage === CropStage.Fallow) setUntilled(columns);
    }
    const bed = useMemo(() => shapeBed(columns, rows), [columns, rows]);
    const fallow = useMemo(
        () => shapeFallow(columns, rows, bed.soil, untilled),
        [columns, rows, bed.soil, untilled],
    );
    const offsets = useMemo(() => {
        const random = createSeededRandom(97);
        return Array.from(
            { length: columns * rows },
            () => random() * plotBeats.staggerSeconds,
        );
    }, [columns, rows]);
    const clockRef = useRef(0);
    //  The stage the plot opened at stands settled, with no moment played.
    const momentRef = useRef<PlotMoment>({
        stage,
        stageSeconds: -60,
        harvestSeconds: null,
        cutCrop: null,
        cutHarvest: stage === CropStage.Stubble ? harvest : null,
        tillSeconds: null,
    });
    const dueRef = useRef<Due[]>([]);
    const onCutRef = useRef(onCut);
    onCutRef.current = onCut;
    //  The crop it last grew and how it comes up, which a cut wave and its
    //  stubble draw after the plot's crop turns to the next sowing's.
    //  Kept from the planted stages alone, so stubble that outlives a turn
    //  of the stake to another crop keeps the cut crop's.
    const grownRef = useRef({ crop, harvest });
    if (isGrowingCropStage(stage) || stage === CropStage.Ripe)
        grownRef.current = { crop, harvest };
    //  Laid by the crop it last grew, so a cut crop's stubble stands where
    //  its plants stood after the sign turns the plot to another crop.
    //  Keyed by its counts, so a crop rebuilt each render keeps its
    //  plants and their springs.
    const { across, rows: lines } = grownRef.current.crop.spacing ?? bedSpacing;
    const plants = useMemo(
        () => layPlants(columns, rows, { across, rows: lines }),
        [columns, rows, across, lines],
    );
    const [shown, setShown] = useState<ReturnType<typeof shapeCrop>>({
        cards: new Map(),
        key: "",
        plants: [],
    });
    const world = useWorld();
    //  Each plant's spring, the characters near the plot this frame in
    //  its metres, and the screen's across on the ground.
    const leans = useMemo(
        () => ({
            radians: new Float32Array(plants.length),
            speeds: new Float32Array(plants.length),
        }),
        [plants],
    );
    const nearRef = useRef<GroundPoint[]>([]);
    const acrossRef = useRef({ x: 1, z: 0 });
    //  Where each character on the soil last stepped, and the prints,
    //  laid in the frame and drawn once their list changes.
    const stridesRef = useRef(new Map<Entity, StrideFrom>());
    const printsRef = useRef(noPrints);
    const [prints, setPrints] = useState(noPrints);
    //  The wet patch's age on this page's clock, from the seconds the
    //  plot names as it changes.
    const wateredRef = useRef<number | null>(null);
    useEffect(() => {
        wateredRef.current =
            wateredSecondsAgo === null
                ? null
                : clockRef.current - wateredSecondsAgo;
    }, [wateredSecondsAgo]);
    const [wetStep, setWetStep] = useState(0);

    useEffect(() => {
        const was = momentRef.current.stage;
        if (was === stage) return;
        const now = clockRef.current;
        const isHarvest = was === CropStage.Ripe && stage === CropStage.Stubble;
        const isTilling =
            stage === CropStage.Tilled &&
            (was === CropStage.Fallow || was === CropStage.Stubble);
        const isSowing = stage === CropStage.Seeded;
        const lead = isTilling
            ? contactSeconds.till
            : isHarvest || isSowing
              ? contactSeconds.stoop
              : 0;
        const previous = momentRef.current;
        momentRef.current = {
            stage,
            stageSeconds: now + (isSowing ? lead : 0),
            harvestSeconds: isHarvest ? now + lead : previous.harvestSeconds,
            cutCrop: isHarvest ? grownRef.current.crop : previous.cutCrop,
            cutHarvest: isHarvest
                ? grownRef.current.harvest
                : isTilling && was === CropStage.Fallow
                  ? null
                  : previous.cutHarvest,
            tillSeconds: isTilling ? now + lead : previous.tillSeconds,
        };
        if (stage === CropStage.Fallow) printsRef.current = noPrints;
        const centre = readTrait(entity, TransformTrait)?.position;
        if (!centre) return;
        const cellCentre = (cell: number): Vector3Tuple => [
            centre.x - columns / 2 + (cell % columns) + 0.5,
            centre.y + bed.soil,
            centre.z - rows / 2 + Math.floor(cell / columns) + 0.5,
        ];
        //  A sound mounts in the plot's entity, so it plays from there.
        const playAt = (url: string, [x, y, z]: Vector3Tuple) =>
            play(url, [x - centre.x, y - centre.y, z - centre.z]);
        const puff = (
            at: Vector3Tuple,
            colour: string,
            count: number,
            metres: number,
        ) =>
            particles.spawn(meleePuff, {
                at: { x: at[0], y: at[1] + 0.05, z: at[2] },
                color: colour,
                count,
                scale: metres / puffRadius,
            });
        if (isTilling) {
            for (let column = 0; column < columns; column += 1) {
                const at = readWaveSeconds(
                    column,
                    columns,
                    plotBeats.tillColumnSeconds,
                );
                dueRef.current.push({
                    seconds: now + lead + at,
                    run: () => {
                        setUntilled((left) => Math.min(left, column));
                        //  The hoe turns the column's prints under.
                        printsRef.current = printsRef.current.filter(
                            ({ x }) => Math.floor(x + columns / 2) !== column,
                        );
                        for (let row = 0; row < rows; row += 1)
                            puff(
                                cellCentre(row * columns + column),
                                soilColour,
                                5,
                                0.4,
                            );
                        playAt(treePlant, cellCentre(column));
                    },
                });
            }
        } else if (isSowing) {
            for (let cell = 0; cell < columns * rows; cell += 1)
                dueRef.current.push({
                    seconds: now + lead + readSowSeconds(cell, columns, rows),
                    run: () => puff(cellCentre(cell), seedColour, 4, 0.25),
                });
            //  A planting's thud as each row starts, at its east end.
            for (let row = 0; row < rows; row += 1) {
                const first = row * columns + columns - 1;
                dueRef.current.push({
                    seconds: now + lead + readSowSeconds(first, columns, rows),
                    run: () => playAt(treePlant, cellCentre(first)),
                });
            }
        } else if (isHarvest) {
            const burst = harvestBursts[grownRef.current.harvest];
            for (let column = 0; column < columns; column += 1) {
                const at = readWaveSeconds(
                    column,
                    columns,
                    plotBeats.cutColumnSeconds,
                );
                const [x, y] = cellCentre(column);
                dueRef.current.push({
                    seconds: now + lead + at,
                    run: () => {
                        puff(
                            [x, y + 0.25, centre.z],
                            burst.colour,
                            burst.count,
                            rows * 0.5,
                        );
                        playAt(leafRustle, [x, y, centre.z]);
                    },
                });
                for (let row = 0; row < rows; row += 1)
                    onCutRef.current?.(
                        cellCentre(row * columns + column),
                        lead + at + row * 0.04,
                    );
            }
        }
    }, [stage, entity, columns, rows, bed.soil, particles, play]);

    useFrame(({ camera }, deltaSeconds) => {
        clockRef.current += deltaSeconds;
        const now = clockRef.current;
        const ready = dueRef.current.filter(({ seconds }) => seconds <= now);
        if (ready.length > 0) {
            dueRef.current = dueRef.current.filter(
                ({ seconds }) => seconds > now,
            );
            for (const { run } of ready) run();
        }
        const wateredAt = wateredRef.current;
        const wetness =
            wateredAt === null
                ? 0
                : Math.max(0, 1 - (now - wateredAt) / drySeconds);
        const step = Math.ceil(wetness * drySteps);
        if (step !== wetStep) setWetStep(step);
        readNear(camera);
        if (printsRef.current !== prints) setPrints(printsRef.current);
        stepLeans(
            leans,
            plants,
            { characters: nearRef.current, across: acrossRef.current },
            deltaSeconds,
        );
        const next = shapeCrop(
            plants,
            momentRef.current,
            now,
            {
                crop,
                growSeconds,
                columns,
                rows,
                offsets,
                soil: bed.soil,
            },
            { leans: leans.radians, across: acrossRef.current },
        );
        //  A new layout of as many plants can draw the same key.
        if (next.key !== shown.key || next.plants !== shown.plants)
            setShown(next);
    });

    /** Reads the screen's across and the characters near the plot, and
     *  lays a print for each stride one takes on its soil. */
    function readNear(camera: Camera) {
        const near = nearRef.current;
        near.length = 0;
        const centre = readTrait(entity, TransformTrait)?.position;
        if (!centre) return;
        screenAcross.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0);
        if (screenAcross.lengthSq() > 1e-6) {
            screenAcross.normalize();
            acrossRef.current.x = screenAcross.x;
            acrossRef.current.z = screenAcross.z;
        }
        const hasSoil = stage !== CropStage.Wild && stage !== CropStage.Fallow;
        const strides = stridesRef.current;
        const laid: PlotPrint[] = [];
        readCharacterPlaces(world, (character, x, y, z) => {
            const localX = x - centre.x;
            const localZ = z - centre.z;
            const isNear =
                Math.abs(localX) < columns / 2 + cropLean.reachRadius &&
                Math.abs(localZ) < rows / 2 + cropLean.reachRadius &&
                Math.abs(y - centre.y) < 2;
            if (isNear) near.push({ x: localX, z: localZ });
            //  A character whose sheet marks its footsteps is followed from
            //  the plot's reach, idle and carrying included, so the step
            //  that lands it on the soil prints and one landing off it does
            //  not; one that strides by distance counts from the soil.
            const footsteps = readFootsteps(character);
            const isOnPlot = isOnSoil(localX, localZ, columns, rows);
            if (!hasSoil || !isNear || (!footsteps && !isOnPlot)) {
                strides.delete(character);
                return;
            }
            const from = strides.get(character);
            if (!from) {
                strides.set(
                    character,
                    startStride({ x: localX, z: localZ, footsteps }),
                );
                return;
            }
            const stride = takeStride({
                from,
                x: localX,
                z: localZ,
                footsteps,
            });
            if (stride && isOnSoil(stride.x, stride.z, columns, rows))
                laid.push(stride);
            if (!isOnPlot) from.walked = 0;
        });
        //  A character gone takes its stride with it.
        for (const character of strides.keys())
            if (!character.isAlive()) strides.delete(character);
        if (laid.length > 0)
            printsRef.current = [...printsRef.current, ...laid].slice(
                -footprints.most,
            );
    }

    if (stage === CropStage.Wild) return null;
    const tint = wetStep > 0 ? readSoilTint(wetStep / drySteps) : undefined;
    return (
        //  The soil darkens and dries, and the crops pop and lean.
        <KitStillContext value={false}>
            <group>
                {bed.parts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        {...(tint && texture === tilledSoil && { tint })}
                    />
                ))}
                {fallow.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                        {...(tint && { tint })}
                    />
                ))}
                {[...shown.cards].map(([look, cards]) => (
                    <BedCards
                        key={look.texture.name}
                        texture={look.texture}
                        cards={cards}
                    />
                ))}
                {prints.length > 0 && (
                    <Footprints prints={prints} soil={bed.soil} />
                )}
                <CropMarker
                    texture={marker}
                    position={[columns / 2 - 0.5, bed.soil, rows / 2 - 0.45]}
                />
                {sounds}
            </group>
        </KitStillContext>
    );
}
