import {
    findEntity,
    readField,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    CargoRefusal,
    countCargo,
    hasCargoRoom,
    type CargoFilterInput,
    type CargoTransferCheckContext,
} from "@spawnite/engine/carrying";
import { HopperSide, pickerPlots } from "../workers/helpers";
import {
    type Fruit,
    isInZone,
    mangoTerrace,
    presses,
    sockets,
} from "../land/layout";
import {
    PressTrait,
    EastHopperTrait,
    pressQuery,
    readJuicery,
    findPressPart,
} from "./stations";
import {
    Recipe,
    type Blend,
    blends,
    blendRecipes,
    isBlend,
    fruits,
    fruitFilter,
} from "./recipes";
import { type Juicery, isPressOpen } from "./upgrades";

/** The presses that stand, which are the first in `presses`, since the
 *  third needs the second. */
export function countOpenPresses(juicery: Juicery | undefined) {
    let open = 0;
    while (open < presses.length && isPressOpen(juicery, open)) open++;
    return open;
}

/** The sockets of each picker's plot, by its place in `pickerPlots`. */
export const pickerSockets = pickerPlots.map((plot) =>
    sockets.flatMap(({ spot: [x, z] }, socket) =>
        isInZone(plot, x, z) ? [socket] : [],
    ),
);

/** The fruit a good is, by its name, or undefined for a bottle. Cast,
 *  since `Object.entries` widens a record's keys to strings. */
const fruitKinds = new Map(
    Object.entries(fruits).map(([fruit, row]) => [
        row.fruit.name,
        fruit as Fruit,
    ]),
);

/** The fruit of a good named `cargo`, or undefined for any other good. */
export function readFruitKind(cargo: string) {
    return fruitKinds.get(cargo);
}

/** A hopper a picker walks to: its press and its side. */
export interface PickerHopper {
    press: number;
    side: HopperSide;
}

export interface FindPickerHopperOptions {
    /** The picker's place in `pickerPlots`. */
    plot: number;
    /** The fruit in its basket. */
    fruit: Fruit;
}

/** A hopper's entity, by its press and side, or undefined before it is
 *  mounted. */
export function findHopper(world: World, { press, side }: PickerHopper) {
    if (side === HopperSide.East)
        return findPressPart(world, { part: "eastHopper", press });
    return findEntity(
        world,
        pressQuery,
        (entity) => readField(entity, PressTrait, "press") === press,
    );
}

/** Whether a hopper of a press on `recipe` takes `fruit`: any on plain
 *  juice, and on a blend only its side's own. Answers how many more of it
 *  the press's next batch needs there, 0 on plain juice, or null where it
 *  takes none. */
export function countHopperNeed(
    hopper: Entity,
    recipe: Recipe,
    side: HopperSide,
    fruit: Fruit,
) {
    if (!isBlend(recipe)) return 0;
    const isEast = side === HopperSide.East;
    const ingredient = isEast ? blends[recipe].east : blends[recipe].west;
    if (ingredient.fruit !== fruit) return null;
    return Math.max(
        0,
        ingredient.count - countCargo(hopper, readHopperFilter(recipe, isEast)),
    );
}

export const hopperSides = [HopperSide.West, HopperSide.East];

/** The press nearest plot `plot` of those that stand, which its picker
 *  serves alone, so no picker walks past another press's vat. */
function findPickerPress(world: World, plot: number) {
    const [x, z] = pickerPlots[plot].centre;
    const open = countOpenPresses(readJuicery(world));
    let nearest = 0;
    for (let press = 1; press < open; press++) {
        const [nearestX, nearestZ] = presses[nearest].centre;
        const [pressX, pressZ] = presses[press].centre;
        if (
            Math.hypot(pressX - x, pressZ - z) <
            Math.hypot(nearestX - x, nearestZ - z)
        )
            nearest = press;
    }
    return nearest;
}

/** The plots of `pickerPlots` whose picker unloads at its press's hopper
 *  on its own side alone. A hopper's east side has stands for three, its
 *  others hold the spout's bottles, so the mango terrace's picker, its
 *  press's fourth, keeps to the west hopper, the mango's in every blend. */
export const nearHopperPlots: ReadonlySet<number> = new Set([
    pickerPlots.indexOf(mangoTerrace),
]);

/** The hopper a picker walks its basket to: the one of its nearest
 *  press's two that takes its fruit and has room, the plot's side first,
 *  or for `nearHopperPlots` that side alone; null while none does. Each
 *  side's lime and orange plots feed its own press, so a blend there gets
 *  both its fruits. */
export function findPickerHopper(
    world: World,
    { plot, fruit }: FindPickerHopperOptions,
): PickerHopper | null {
    const press = findPickerPress(world, plot);
    const recipe = readPressRecipe(world, press);
    const isPlotWest = pickerPlots[plot].centre[0] < presses[press].centre[0];
    const nearSide = isPlotWest ? HopperSide.West : HopperSide.East;
    const farSide = isPlotWest ? HopperSide.East : HopperSide.West;
    const passes = nearHopperPlots.has(plot) ? 1 : 2;
    for (let pass = 0; pass < passes; pass++) {
        const side = pass === 0 ? nearSide : farSide;
        const hopper = findHopper(world, { press, side });
        if (!hopper || !hasCargoRoom(hopper, 1)) continue;
        if (countHopperNeed(hopper, recipe, side, fruit) !== null)
            return { press, side };
    }
    return null;
}

/** Whether a picker at `at` cannot unload `fruit` there: its press's
 *  recipe takes none of it on that side, or the hopper is full while its
 *  press waits for the other fruit of a blend, which a plain press never
 *  does, since it drains what it holds. */
export function isHopperRefusing(world: World, at: PickerHopper, fruit: Fruit) {
    const hopper = findHopper(world, at);
    if (!hopper) return true;
    const recipe = readPressRecipe(world, at.press);
    if (countHopperNeed(hopper, recipe, at.side, fruit) === null) return true;
    return (
        isBlend(recipe) &&
        !hasCargoRoom(hopper, 1) &&
        !isPressRunning(world, at.press)
    );
}

/** Whether press `press` is pressing a bottle: it has fruit, and room in
 *  its spout. */
export function isPressRunning(world: World, press: number) {
    const hopper = findEntity(
        world,
        pressQuery,
        (each) => readField(each, PressTrait, "press") === press,
    );
    return (
        !!hopper &&
        (readField(hopper, PressTrait, "startedAtSeconds") ?? 0) !== 0
    );
}

/** The filters a blend's press reads, made once, so its step makes none:
 *  each side's own fruit, and every other fruit, a stray there. */
interface BlendFilters {
    west: CargoFilterInput;
    east: CargoFilterInput;
    westStray: CargoFilterInput;
    eastStray: CargoFilterInput;
}

function filterFruit(fruit: Fruit, isStray: boolean): CargoFilterInput {
    return {
        cargo: Object.entries(fruits)
            .filter(([kind]) => (kind === fruit) !== isStray)
            .map(([, row]) => row.fruit),
    };
}

export const blendFilters = new Map<Blend, BlendFilters>(
    blendRecipes.map((recipe) => {
        const { west, east } = blends[recipe];
        return [
            recipe,
            {
                west: filterFruit(west.fruit, false),
                east: filterFruit(east.fruit, false),
                westStray: filterFruit(west.fruit, true),
                eastStray: filterFruit(east.fruit, true),
            },
        ];
    }),
);

/** The fruit a hopper of a press on `recipe` takes, by the hopper's side:
 *  any on plain juice, and the blend's own fruit for that side. */
export function readHopperFilter(recipe: Recipe, isEast: boolean) {
    if (!isBlend(recipe)) return fruitFilter;
    const filters = blendFilters.get(recipe)!;
    return isEast ? filters.east : filters.west;
}

/** A press's recipe, by the press's index: plain juice for a press with
 *  none mounted. */
export function readPressRecipe(world: World, press: number) {
    const entity = findHopper(world, { press, side: HopperSide.West });
    return (entity && readField(entity, PressTrait, "recipe")) ?? Recipe.Plain;
}

/** A hopper takes only the fruit its press's recipe leaves its side, so
 *  a basket gives each hopper of a blend's press its own fruit. The
 *  stations' filters say the same for the carry guide; this holds it in
 *  the step a recipe changes. */
export function checkAtHopper({ world, to, item }: CargoTransferCheckContext) {
    const isEast = !!to?.has(EastHopperTrait);
    if (!to || (!isEast && !to.has(PressTrait))) return null;
    const press = readField(to, isEast ? EastHopperTrait : PressTrait, "press");
    if (press === undefined) return null;
    const recipe = readPressRecipe(world, press);
    if (!isBlend(recipe)) return null;
    const { fruit } = blends[recipe][isEast ? "east" : "west"];
    if (fruits[fruit].fruit.name === item.cargo) return null;
    return {
        refusal: CargoRefusal.Refused,
        detail: `This crate takes ${fruit}s for ${blends[recipe].name}.`,
    };
}
