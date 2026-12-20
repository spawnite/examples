import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import wateringPour from "../assets/watering-can.mp3?url";
import { useEffect, useRef, useState } from "react";
import {
    CoverClearing,
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    playSound,
    preloadSound,
    RunContext,
    useBehaviour,
    useCoarsePointer,
    useEntity,
    useEvent,
    useMachineState,
    useParticles,
    useTrait,
    useWorld,
    useWorldRead,
    readSecondsSince,
    TransformTrait,
    Views,
    type Entity as EntityHandle,
    type Position,
} from "@spawnite/engine";
import type { Vector3, Vector3Tuple } from "three";
import {
    CropPlot,
    FieldAct,
    launchPickup,
    measureFieldAct,
    Sprinkler,
    usePickups,
} from "../kits/diorama-village";
import { farm } from "./farm.plugin";
import {
    PlotCropChoiceTrait,
    plotCropStages,
    PlotHarvestedEvent,
    PlotMachine,
    PlotPartTrait,
    PlotTrait,
    isFarmHeld,
    isTended,
    isThirsty,
    PlotWateredEvent,
    WateredTrait,
    wateringRules,
    type PlotState,
    plotColumns,
    plotRows,
} from "./plot";
import { CropChoice, FarmCrop, farmCrops } from "./crops";
import { readPlotCrop, readStakeCrop } from "./fieldsJob";
import { CropSign, isChoosingMap, stakeIn } from "./CropSign";
import { FarmMap, FarmMapTrait } from "./maps";
import { type FarmItem, itemNames } from "./items";
import { farmPickups } from "./Pickups";
import { PlotSprinkledEvent } from "./sprinklers";
import { isSprinkled } from "./upgrades";
import {
    farmPressPromptClass,
    farmPromptClass,
    readFarmPromptHeight,
} from "./prompt";
import { readPromptImage } from "./countLooks";

export const PlotBehaviour = defineBehaviour({
    name: "plot",
    trait: PlotTrait,
    plugin: farm().name,
    //  The room grows it, so its component takes no callback.
    runsOn: RunContext.Server,
    source: "src/farm/FarmPlot.tsx",
    description:
        "A rectangle of soil a press sows whole with the crop the presser chose, which grows to ripe and is cut into the crop's harvest.",
    ranges: {
        columns: { min: 1, max: 12, step: 1 },
        rows: { min: 1, max: 12, step: 1 },
    },
});

export const PlotPartBehaviour = defineBehaviour({
    name: "plotPart",
    trait: PlotPartTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/FarmPlot.tsx",
    description: "A press point of a plot: a press here presses the plot.",
});

/** What `FarmPlot` takes. */
export interface FarmPlotProps {
    /** The plot's name, which its entities carry. */
    name: string;
    /** The plot's centre, on the ground. */
    position: Position;
    /** Metre cells west to east, and north to south.
     *  @defaultValue `6` and `4` */
    columns?: number;
    rows?: number;
    /** Wild behind its patch's fence, until the patch opens. */
    fenced?: boolean;
    /** Fallow until its first tilling, where tilled is the default: the
     *  home plot the farming lesson digs. */
    fallow?: boolean;
}

//  The engine's Interact reaches a sphere, so a plot stands one every
//  two metres over itself: the nearest shows the prompt, within about
//  1.5 m of the plot's edge and anywhere on it.
// ponytail: a sphere a press point; an Interact over a rectangle, filed
// as an engine follow-up, lifts the grid.
const partSpacing = 2;
const partRadius = 1.5;

//  The kit's plot cuts a column of cells at once, and a card a cell put up
//  to 24 identical cards in the air together, a grid over the plot. Stardew
//  Valley's crops pop singly, so a card here carries three cells, and each
//  leaves a beat after the one before, streaming into the farmer.
/** The cells one harvest card carries, and the seconds between two. */
const harvestThrow = { cellsPerCard: 3, stepSeconds: 0.12 };

/** One cell's cut: where, and the seconds from now. */
interface HarvestCut {
    at: Vector3Tuple;
    delaySeconds: number;
}

/** A harvest card: where it pops from, when, and the cells it carries. */
export interface HarvestCard extends HarvestCut {
    amount: number;
}

/** A wave's cuts as the cards that carry them, in the order they leave:
 *  each with `cellsPerCard` cells, the last with what is left, at its
 *  last cell's cut or a step after the card before, whichever is later. */
export function groupHarvestCuts(cuts: readonly HarvestCut[]): HarvestCard[] {
    const { cellsPerCard, stepSeconds } = harvestThrow;
    const ordered = [...cuts].sort(
        (one, other) => one.delaySeconds - other.delaySeconds,
    );
    const cards: HarvestCard[] = [];
    let lastSeconds = -stepSeconds;
    for (let first = 0; first < ordered.length; first += cellsPerCard) {
        const carried = ordered.slice(first, first + cellsPerCard);
        lastSeconds = Math.max(
            carried[carried.length - 1].delaySeconds,
            lastSeconds + stepSeconds,
        );
        cards.push({
            at: carried[0].at,
            delaySeconds: lastSeconds,
            amount: carried.length,
        });
    }
    return cards;
}

/** Throws a wave's cuts of `item` as its cards into `into`, the page's
 *  own character where null, streaming in as the kit's pickups do. */
export function launchHarvest(
    item: FarmItem,
    cuts: readonly HarvestCut[],
    into: EntityHandle | null,
) {
    for (const { at, delaySeconds, amount } of groupHarvestCuts(cuts))
        launchPickup(farmPickups[item], {
            from: at,
            delaySeconds,
            amount,
            ...(into && { into }),
        });
}

/** Where a plot's press points stand, from its own centre, the corner by
 *  the stake left to the crop sign's press where `hasSign`. */
function placePlotParts(columns: number, rows: number, hasSign: boolean) {
    //  An odd count, so a point stands at each side's middle, where a
    //  player on the path beside the plot stops.
    const along = (cells: number) => {
        const spaced = Math.max(2, Math.ceil(cells / partSpacing) + 1);
        const count = spaced % 2 === 0 ? spaced + 1 : spaced;
        return Array.from(
            { length: count },
            (_, index) => -cells / 2 + (cells * index) / (count - 1),
        );
    };
    return along(columns).flatMap((x) =>
        along(rows)
            .filter((z) => !hasSign || x !== columns / 2 || z !== rows / 2)
            .map((z): Position => [x, 0, z]),
    );
}

/** Metres from a plot's edge to its patch's fence, over which the
 *  ground's cover thins back to full round a plot that stands open. */
export const plotFenceMargin = 0.8;

interface PlotClearingProps extends Required<
    Pick<FarmPlotProps, "columns" | "rows">
> {
    /** The plot's entity, whose state says whether it stands open. */
    plot: EntityHandle | null;
    /** The plot's centre, x and z. */
    center: readonly [x: number, z: number];
}

//  A field cleared for crops grows no grass, as Stardew Valley's tilled
//  soil grows none.
/** Parts the ground's cover over the plot once its patch opens, its whole
 *  rectangle bare and the cover thinning back out to the fence, from the
 *  plot's state the save keeps. */
function PlotClearing({ plot, center, columns, rows }: PlotClearingProps) {
    const state = useMachineState(PlotMachine, plot);
    if (!state || state === "wild") return null;
    return (
        <CoverClearing
            center={center}
            size={[columns, rows]}
            radius={plotFenceMargin}
            falloff={1}
        />
    );
}

/** A crop plot: its soil and crop, its press points, and the press at its
 *  stake that sets its crop. */
export function FarmPlot({
    name,
    position,
    columns = plotColumns,
    rows = plotRows,
    fenced = false,
    fallow = false,
}: FarmPlotProps) {
    const [x, y, z] = position;
    const [plot, setPlot] = useState<EntityHandle | null>(null);
    const world = useWorld();
    const map = useTrait(world, FarmMapTrait)?.map ?? FarmMap.Farm;
    const state = useMachineState(PlotMachine, plot);
    //  Read once for every press point, and only at a tilled plot, whose
    //  sowing prompt names it: Auto's read scans the board and the bakery.
    const sowing = useWorldRead(() =>
        plot && state === "tilled" ? readPlotCrop(world, plot) : FarmCrop.Wheat,
    );
    return (
        <>
            <Entity
                name={`plot ${name}`}
                position={position}
                traits={[PlotCropChoiceTrait({ choice: CropChoice.Auto })]}
            >
                <PlotState
                    name={name}
                    columns={columns}
                    rows={rows}
                    fenced={fenced}
                    fallow={fallow}
                    onEntity={setPlot}
                />
            </Entity>
            <PlotClearing
                plot={plot}
                center={[x, z]}
                columns={columns}
                rows={rows}
            />
            {plot && (
                <CropSign
                    plot={plot}
                    position={[
                        x + columns / 2 - stakeIn.east,
                        y,
                        z + rows / 2 - stakeIn.south,
                    ]}
                />
            )}
            <PlotSprinkler
                position={[
                    x - columns / 2 - sprinklerOut,
                    y,
                    z + rows / 2 + sprinklerOut,
                ]}
            />
            {placePlotParts(columns, rows, isChoosingMap(map)).map(
                ([partX, , partZ]) => (
                    <Entity
                        key={`${partX},${partZ}`}
                        name={`plot ${name} part`}
                        position={[x + partX, y, z + partZ]}
                    >
                        <PlotPart
                            plot={plot}
                            crop={sowing}
                            center={[x, z]}
                            columns={columns}
                            rows={rows}
                        />
                    </Entity>
                ),
            )}
        </>
    );
}

/** Metres round the sprinkler's footing the grass is cut, so it stands
 *  on bare ground as the bed does. */
const sprinklerClearing = 0.45;

interface PlotSprinklerProps {
    /** Where the sprinkler stands, in the world. */
    position: Position;
}

/** The tinker's sprinkler at the plot's corner, on a map the player
 *  bought one for, on its own cut ground. */
function PlotSprinkler({ position }: PlotSprinklerProps) {
    const world = useWorld();
    const isShown = useWorldRead(() => {
        const map = world.get(FarmMapTrait)?.map;
        return !!map && isSprinkled(world, map);
    });
    if (!isShown) return null;
    const [x, , z] = position;
    return (
        <>
            <CoverClearing
                center={[x, z]}
                radius={sprinklerClearing}
                falloff={0.5}
            />
            <Views>
                <group position={position}>
                    <Sprinkler />
                </group>
            </Views>
        </>
    );
}

interface PlotStateProps extends Required<
    Pick<FarmPlotProps, "name" | "columns" | "rows" | "fenced" | "fallow">
> {
    /** Hands the plot's entity up, for its press points' prompts. */
    onEntity: (entity: EntityHandle) => void;
}

function PlotState({
    name,
    columns,
    rows,
    fenced,
    fallow,
    onEntity,
}: PlotStateProps) {
    const isAccepted = useBehaviour(PlotBehaviour, {
        name,
        columns,
        rows,
        state: fenced ? "wild" : fallow ? "fallow" : "tilled",
    });
    const entity = useEntity();
    useEffect(() => onEntity(entity), [entity, onEntity]);
    return isAccepted ? (
        <Views>
            <PlotView columns={columns} rows={rows} />
        </Views>
    ) : null;
}

//  A watering crosses the plot as a sweep of splashes, a column at a time,
//  as Stardew's can wets the tiles it passes, and drops arc from the
//  can's spout to the soil while the body's pour holds.
const splashColour = "#b8dcff";

/** Metres the bought sprinkler stands out from the bed's front left
 *  corner, the corner the play camera sees, off the soil and across the
 *  bed from the crop sign. */
const sprinklerOut = 0.3;
const splashColumnSeconds = 0.08;
const splashSize = 0.35;
const puffRadius = meleePuff.object.ps.shape.radius;

/** The pour's drops: how many fall, the seconds between two, and the
 *  spout's height and reach before the pourer. */
const pourDrops = {
    count: 6,
    stepSeconds: 0.08,
    spoutHeight: 0.75,
    reach: 0.55,
};

/** Seconds from the press to the can's tip. */
const pourSeconds = measureFieldAct(FieldAct.Pour).contactSeconds;

/** How loud the pour plays, and the metres within which it plays full
 *  and past which it falls silent, as the kit's one-shots do. */
const pourSound = { volume: 0.5, minDistance: 16, maxDistance: 55 };
preloadSound(wateringPour, { placed: true });

/** Splashes each column of the plot `entity` stands for as a hand
 *  waters it, after an arc of drops from the pourer's can, as the can's
 *  water is heard on the soil. */
function useWateringSplash(
    entity: EntityHandle,
    columns: number,
    rows: number,
) {
    const particles = useParticles();
    useEvent(
        PlotWateredEvent,
        ({ record: { by } }) => {
            const centre = entity.get(TransformTrait)?.position;
            if (!centre) return;
            const { x, y, z } = centre;
            playSound(wateringPour, {
                ...pourSound,
                position: [x, y, z],
                delaySeconds: pourSeconds,
            });
            const from = by?.get(TransformTrait)?.position;
            if (from) {
                //  The drops land on later frames, which the borrowed
                //  position does not outlive.
                const fromY = from.y;
                //  Toward the plot's nearest cell, the way the pourer faces.
                const toX = Math.min(
                    Math.max(from.x, x - columns / 2 + 0.5),
                    x + columns / 2 - 0.5,
                );
                const toZ = Math.min(
                    Math.max(from.z, z - rows / 2 + 0.5),
                    z + rows / 2 - 0.5,
                );
                const length = Math.hypot(toX - from.x, toZ - from.z) || 1;
                const spoutX =
                    from.x + ((toX - from.x) / length) * pourDrops.reach;
                const spoutZ =
                    from.z + ((toZ - from.z) / length) * pourDrops.reach;
                for (let drop = 0; drop < pourDrops.count; drop += 1) {
                    const share = drop / (pourDrops.count - 1);
                    setTimeout(
                        () =>
                            particles.spawn(meleePuff, {
                                at: {
                                    x: spoutX + (toX - spoutX) * share * 0.3,
                                    y:
                                        fromY +
                                        pourDrops.spoutHeight *
                                            (1 - share * share),
                                    z: spoutZ + (toZ - spoutZ) * share * 0.3,
                                },
                                color: splashColour,
                                count: 3,
                                scale: 0.18 / puffRadius,
                            }),
                        (pourSeconds + drop * pourDrops.stepSeconds) * 1000,
                    );
                }
            }
            splashCells({
                particles,
                centre,
                columns,
                rows,
                delaySeconds: pourSeconds,
            });
        },
        { entity },
    );
    //  A sprinkler wets the whole bed at once, with no pourer and no pour.
    useEvent(
        PlotSprinkledEvent,
        () => {
            const centre = entity.get(TransformTrait)?.position;
            if (centre)
                splashCells({
                    particles,
                    centre,
                    columns,
                    rows,
                    delaySeconds: 0,
                });
        },
        { entity },
    );
}

/** What `splashCells` takes. */
interface SplashCellsOptions {
    particles: ReturnType<typeof useParticles>;
    centre: Readonly<Pick<Vector3, "x" | "y" | "z">>;
    columns: number;
    rows: number;
    delaySeconds: number;
}

/** Splashes each cell of a plot centred on `centre`, a column at a time
 *  from `delaySeconds` on. */
function splashCells({
    particles,
    centre,
    columns,
    rows,
    delaySeconds,
}: SplashCellsOptions) {
    const { x, y, z } = centre;
    for (let column = 0; column < columns; column += 1)
        setTimeout(
            () => {
                for (let row = 0; row < rows; row += 1)
                    particles.spawn(meleePuff, {
                        at: {
                            x: x - columns / 2 + column + 0.5,
                            y: y + 0.15,
                            z: z - rows / 2 + row + 0.5,
                        },
                        color: splashColour,
                        count: 4,
                        scale: splashSize / puffRadius,
                    });
            },
            (delaySeconds + column * splashColumnSeconds) * 1000,
        );
}

/** Seconds since `entity`'s soil was last watered, read as its watering
 *  changes, or null where it never was. */
function useWateredSecondsAgo(entity: EntityHandle) {
    const atSeconds = useTrait(entity, WateredTrait)?.atSeconds;
    if (atSeconds === undefined) return null;
    return readSecondsSince(entity, WateredTrait, atSeconds);
}

/** The plot's soil and crop, as the kit's crop plot draws its state:
 *  the crop sown, or while it lies tilled the crop a press would sow,
 *  its soil dark while the stage it grows through is watered. */
function PlotView({ columns, rows }: Pick<PlotStateProps, "columns" | "rows">) {
    const entity = useEntity();
    const plot = useTrait(entity, PlotTrait);
    const wateredSecondsAgo = useWateredSecondsAgo(entity);
    useWateringSplash(entity, columns, rows);
    const world = useWorld();
    const marked = useWorldRead(() => readStakeCrop(world, entity));
    //  Who cut it, whose character its harvest flies into: in a room,
    //  another player's.
    const cutByRef = useRef<EntityHandle | null>(null);
    //  A wave's cuts, gathered as the kit calls them in one pass, then
    //  thrown together in their order.
    const cutsRef = useRef<HarvestCut[]>([]);
    useEvent(
        PlotHarvestedEvent,
        ({ record: { by } }) => {
            cutByRef.current = by;
        },
        { entity },
    );
    //  Mounted with the state it opens at, so wild ground draws no bed.
    if (!plot) return null;
    //  Stubble keeps the look of the last cut; the stake names what comes
    //  next.
    const shown = farmCrops[plot.state === "tilled" ? marked : plot.crop];
    //  The plot keeps the crop it cut until its next sowing.
    const { item } = farmCrops[plot.crop];
    const throwCuts = () => {
        launchHarvest(item, cutsRef.current, cutByRef.current);
        cutsRef.current = [];
    };
    const throwHarvest = (at: Vector3Tuple, delaySeconds: number) => {
        if (cutsRef.current.length === 0) queueMicrotask(throwCuts);
        cutsRef.current.push({ at, delaySeconds });
    };
    return (
        <CropPlot
            crop={shown.look}
            growSeconds={shown.growSeconds}
            harvest={shown.harvest}
            stage={plotCropStages[plot.state]}
            columns={columns}
            rows={rows}
            onCut={throwHarvest}
            marker={farmPickups[farmCrops[marked].item].texture}
            wateredSecondsAgo={wateredSecondsAgo}
            drySeconds={wateringRules.drySeconds}
        />
    );
}

interface PlotPartProps extends Omit<PlotClearingProps, "plot"> {
    /** The plot's entity, which the press goes to and whose stage picks
     *  the prompt. */
    plot: EntityHandle | null;
    /** The crop a sowing here plants, which the sowing prompt names. */
    crop: FarmCrop;
}

/** The prompt a plot shows in `state`, or none while a watered stage
 *  grows: fallow ground and stubble till, a tilled plot names the crop a
 *  press sows, which its sign sets, and a dry stage waters. */
function readPrompt(
    state: PlotState | undefined,
    crop: FarmCrop,
    isDry: boolean,
) {
    if (state === "ripe") return "Harvest";
    if (state === "fallow" || state === "stubble") return "Dig";
    if (state === "tilled")
        return `Plant ${itemNames[farmCrops[crop].item].many.toLowerCase()}`;
    return isDry ? "Water" : null;
}

const harvestItems = new Set<string>(
    Object.values(farmCrops).map(({ item }) => item),
);

function PlotPart({ plot, crop, center, columns, rows }: PlotPartProps) {
    useBehaviour(PlotPartBehaviour, { plot });
    const state = useMachineState(PlotMachine, plot);
    const world = useWorld();
    //  Quiet while its own harvest flies, so the reward has the screen and
    //  the next plot still takes its press.
    const isLanding = usePickups((state) =>
        state.flights.some(
            ({ look, from: [fromX, , fromZ] }) =>
                harvestItems.has(look.name) &&
                Math.abs(fromX - center[0]) <= columns / 2 &&
                Math.abs(fromZ - center[1]) <= rows / 2,
        ),
    );
    //  Quiet while the hired hand tends it, whose harvest it is.
    const isHandsWork = useWorldRead(() => !!plot && isTended(world, plot));
    const isHeld = useWorldRead(() => isFarmHeld(world));
    const isDry = useWorldRead(() => !!plot && isThirsty(plot));
    //  The crop a harvest cuts is the one sown, which the sign may since
    //  have moved off.
    //  Read off the trait, which a remount after an edit takes away
    //  before the view goes.
    const sown = useWorldRead(() => plot?.get(PlotTrait)?.crop ?? crop);
    const prompt =
        !isLanding && !isHandsWork && !isHeld && readPrompt(state, crop, isDry);
    //  What the press gives, beside its word: the sown crop's harvest, or
    //  the chosen crop's for a sowing.
    const gives =
        state === "ripe" ? sown : state === "tilled" ? crop : undefined;
    //  On a phone the goal plate fills the band over the farmer's head, so
    //  the prompt stands centred on the soil, its button and face together.
    const isTouch = useCoarsePointer();
    return prompt ? (
        <>
            <Interact prompt={prompt} radius={partRadius} />
            <InteractPrompt
                className={isTouch ? farmPromptClass : farmPressPromptClass}
                image={gives && readPromptImage(farmCrops[gives].item)}
                promptHeight={isTouch ? 0 : readFarmPromptHeight(partRadius)}
            />
        </>
    ) : null;
}
