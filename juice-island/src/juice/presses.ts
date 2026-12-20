import {
    emitEvent,
    findOverlappingTargets,
    findController,
    readEach,
    readField,
    readTrait,
    readUnixSeconds,
    addTrait,
    setTrait,
    transact,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addCargo,
    countCargo,
    hasCargoRoom,
    moveCargo,
    removeCargo,
    type CargoFilterInput,
} from "@spawnite/engine/carrying";
import { HopperSide, prepRate } from "../workers/helpers";
import {
    chooseDress,
    PressTrait,
    HandleTrait,
    PressStartedEvent,
    OpeningStep,
    pressQuery,
    handleQuery,
    readJuicery,
    findPressPart,
} from "./stations";
import {
    Recipe,
    type BlendIngredient,
    type BlendRow,
    blends,
    isBlend,
    handleReach,
    juices,
    fruitFilter,
} from "./recipes";
import { type Juicery, readBottleSeconds } from "./upgrades";
import {
    findHopper,
    countHopperNeed,
    hopperSides,
    isPressRunning,
    blendFilters,
} from "./hoppers";
import {
    isPressPrepped,
    workerTargets,
    isConnected,
    HeldTrait,
} from "./stationUsers";
import { payOpeningStep } from "./treasury";

/** Gives each handle to one body in its reach, as a station meets it:
 *  keeping it while the body stays and its player is connected, and
 *  dropping it when the body leaves. A player's character takes it before
 *  its presser, whom `stationUser` admits, even from the presser, which
 *  takes it back once no player is in reach. */
export function holdHandles(step: AuthoritativeStep) {
    const world = step.world;
    readEach(world, handleQuery, ([handle], entity) => {
        let holder: Entity | null = null;
        let presser: Entity | null = null;
        const inReach = findOverlappingTargets(step, entity, {
            radius: handleReach,
            targets: workerTargets,
        });
        for (const body of inReach) {
            const player = findController(world, body);
            if (player && !isConnected(player)) continue;
            if (!player) presser ??= body;
            else if (body === handle.holder) {
                holder = body;
                break;
            } else holder ??= body;
        }
        holder ??= presser;
        if (holder !== handle.holder)
            setTrait(step, entity, HandleTrait, { holder });
    });
}

/** The crate a press takes its next fruit from: the fuller of its two
 *  hoppers, so their heaps go down together. */
function chooseHopper(hopper: Entity, east: Entity) {
    return countCargo(east) > countCargo(hopper) ? east : hopper;
}

/** A press's crates, which its step reads. */
interface PressCrates {
    west: Entity;
    east: Entity;
    spout: Entity;
    vat: Entity;
}

/** The press's next bottle, written into one scratch so the step makes no
 *  object a bottle: the crate its fruit comes from, the fruit it may take
 *  there, the blend it pours or null for the fruit's own juice, and its
 *  time against a plain bottle's. */
const nextBottle = {
    from: null as Entity | null,
    filter: fruitFilter,
    blend: null as BlendRow | null,
    timeScale: 1,
};

/** Finds the press's next bottle, in this order: the vat's batch,
 *  then a fruit its blend leaves stray, pressed plain, then plain juice
 *  from the fuller hopper on a press set to plain. False while it has
 *  nothing to press or no room for the bottle. */
function chooseNextBottle(
    crates: PressCrates,
    recipe: Recipe,
    batchRecipe: Recipe,
) {
    if (!hasCargoRoom(crates.spout, 1)) return false;
    if (isBlend(batchRecipe) && countCargo(crates.vat) > 0) {
        nextBottle.from = crates.vat;
        nextBottle.filter = fruitFilter;
        nextBottle.blend = blends[batchRecipe];
        nextBottle.timeScale = nextBottle.blend.pressTimeScale;
        return true;
    }
    nextBottle.blend = null;
    nextBottle.timeScale = 1;
    if (isBlend(recipe)) {
        const filters = blendFilters.get(recipe)!;
        if (countCargo(crates.west, filters.westStray) > 0) {
            nextBottle.from = crates.west;
            nextBottle.filter = filters.westStray;
            return true;
        }
        if (countCargo(crates.east, filters.eastStray) > 0) {
            nextBottle.from = crates.east;
            nextBottle.filter = filters.eastStray;
            return true;
        }
        return false;
    }
    const from = chooseHopper(crates.west, crates.east);
    if (countCargo(from) === 0) return false;
    nextBottle.from = from;
    nextBottle.filter = fruitFilter;
    return true;
}

/** Moves a whole batch of the press's blend into its vat at once, while
 *  the vat is empty, no stray waits to be pressed plain and the spout has
 *  room. Answers the blend it took, or null. */
function takeBatch(
    step: AuthoritativeStep,
    crates: PressCrates,
    recipe: Recipe,
) {
    if (!isBlend(recipe) || countCargo(crates.vat) > 0) return null;
    if (!hasCargoRoom(crates.spout, 1)) return null;
    const { west, east } = blends[recipe];
    const filters = blendFilters.get(recipe)!;
    if (
        countCargo(crates.west, filters.westStray) > 0 ||
        countCargo(crates.east, filters.eastStray) > 0 ||
        countCargo(crates.west, filters.west) < west.count ||
        countCargo(crates.east, filters.east) < east.count
    )
        return null;
    const taken = transact(step, () => {
        moveWhole(step, crates.west, crates.vat, west.count, filters.west);
        moveWhole(step, crates.east, crates.vat, east.count, filters.east);
    });
    return taken.isApplied ? recipe : null;
}

/** Moves `count` of `filter`'s fruit from `from` to `to`, or throws, so
 *  the transaction it runs in takes all or none. */
function moveWhole(
    step: AuthoritativeStep,
    from: Entity,
    to: Entity,
    count: number,
    filter: CargoFilterInput,
) {
    const moved = moveCargo(step, { from, to, count, filter });
    if (moved.count !== count)
        throw new Error("chain.ts: the vat took part of a batch.");
}

/** Pours the press's next bottle into its spout: the oldest fruit
 *  `nextBottle` names, pressed into its own juice or the vat's blend,
 *  wearing the fruit's data and the island's dress. */
function pourBottle(
    step: AuthoritativeStep,
    spout: Entity,
    juicery: Juicery | undefined,
) {
    return transact(step, () => {
        const [fruit] = removeCargo(step, nextBottle.from!, {
            filter: nextBottle.filter,
        }).items;
        const juice = nextBottle.blend
            ? nextBottle.blend.juice
            : fruit && juices.get(fruit.cargo);
        if (!fruit || !juice) throw new Error("The press holds no fruit.");
        const dress = chooseDress(step.world, juicery, fruit.cargo, juice);
        const data =
            fruit.data && dress
                ? { ...fruit.data, ...dress }
                : (fruit.data ?? dress);
        const bottle = addCargo(step, spout, {
            cargo: juice,
            ...(data && { data }),
        });
        if (bottle.count !== 1) throw new Error("The spout is full.");
    });
}

/** One press's crates, or null while one is not yet mounted. */
function findPressCrates(world: World, press: number, west: Entity) {
    const east = findPressPart(world, { part: "eastHopper", press });
    const spout = findPressPart(world, { part: "spout", press });
    const vat = findPressPart(world, { part: "vat", press });
    return east && spout && vat ? { west, east, spout, vat } : null;
}

/** Seconds a bottle's end may drift before the room writes it again: a
 *  step's rounding moves it by far less, and a page counts whole seconds. */
const endDriftSeconds = 0.05;

/** Whether a bottle's end moved from `kept` to `next` enough to write. */
function hasEndMoved(kept: number, next: number) {
    if ((kept === 0) !== (next === 0)) return true;
    return Math.abs(next - kept) > endDriftSeconds;
}

/** Presses each press's fruit into bottles every `bottleSeconds` of wall
 *  clock since its stamp, a blend's taking its `pressTimeScale` times as
 *  long, twice as fast while the handle is held, and a quarter faster
 *  again while it is prepped. The press pours its vat first, then a stray
 *  fruit as plain juice, then takes its blend's next whole batch, or
 *  presses plain juice. A full spout crate or nothing to press pauses it,
 *  with the rest of its fruit kept. */
export function pressFruit(step: AuthoritativeStep) {
    const now = readUnixSeconds(step);
    const juicery = readJuicery(step.world);
    const seconds = readBottleSeconds(juicery);
    readEach(step.world, pressQuery, ([press], west) => {
        const crates = findPressCrates(step.world, press.press, west);
        if (!crates) return;
        let batchRecipe =
            takeBatch(step, crates, press.recipe) ?? press.batchRecipe;
        let canPress = chooseNextBottle(crates, press.recipe, batchRecipe);
        let startedAtSeconds = 0;
        let rate = 1;
        let held =
            press.startedAtSeconds === 0
                ? 0
                : (readField(west, HeldTrait, "seconds") ?? 0);
        if (canPress) {
            startedAtSeconds =
                press.startedAtSeconds === 0 ? now : press.startedAtSeconds;
            const handle = findPressPart(step.world, {
                part: "handle",
                press: press.press,
            });
            const holder = handle && readField(handle, HandleTrait, "holder");
            rate =
                (holder ? 2 : 1) *
                (isPressPrepped(step.world, press.press, holder)
                    ? prepRate
                    : 1);
            held += step.deltaSeconds * (rate - 1);
        }
        while (
            canPress &&
            now - startedAtSeconds + held >= seconds * nextBottle.timeScale
        ) {
            const bottleSecondsTaken = seconds * nextBottle.timeScale;
            startedAtSeconds -= held;
            held = 0;
            //  A bottle refused waits for fruit, and its time does not run.
            if (!pourBottle(step, crates.spout, juicery).isApplied) {
                canPress = false;
                break;
            }
            payOpeningStep(step, step.world, OpeningStep.BottlePressed);
            startedAtSeconds += bottleSecondsTaken;
            batchRecipe = takeBatch(step, crates, press.recipe) ?? batchRecipe;
            canPress = chooseNextBottle(crates, press.recipe, batchRecipe);
        }
        if (!canPress) {
            startedAtSeconds = 0;
            held = 0;
        }
        const endsAtSeconds = canPress
            ? now +
              (seconds * nextBottle.timeScale -
                  (now - startedAtSeconds) -
                  held) /
                  rate
            : 0;
        if (!west.has(HeldTrait)) addTrait(step, west, HeldTrait);
        if (held !== readField(west, HeldTrait, "seconds"))
            setTrait(step, west, HeldTrait, { seconds: held });
        if (
            startedAtSeconds !== press.startedAtSeconds ||
            batchRecipe !== press.batchRecipe ||
            hasEndMoved(press.endsAtSeconds, endsAtSeconds)
        )
            setTrait(step, west, PressTrait, {
                startedAtSeconds,
                batchRecipe,
                endsAtSeconds,
            });
        if (press.startedAtSeconds === 0 && startedAtSeconds !== 0)
            emitEvent(step, PressStartedEvent, { press: press.press });
    });
}

/** What a press is doing, as the recipe board shows it. */
export enum PressWork {
    /** Pouring the blend in its vat. */
    Pouring = "pouring",
    /** Pressing plain juice, or a stray fruit its blend left. */
    Pressing = "pressing",
    /** Its spout crate is full. */
    SpoutFull = "spout-full",
    /** Its blend waits for fruit to start a batch. */
    Waiting = "waiting",
    /** It has no fruit. */
    Idle = "idle",
}

/** A press as the recipe board shows it: its recipe, what it does now,
 *  the blend its vat pours and the bottles left, and the fruit its next
 *  batch still needs at each hopper. */
export interface PressReport {
    recipe: Recipe;
    work: PressWork;
    batchRecipe: Recipe;
    bottlesLeft: number;
    needs: BlendIngredient[];
}

/** Press `press`'s report, or null before its crates are mounted. */
export function readPressReport(
    world: World,
    press: number,
): PressReport | null {
    const west = findHopper(world, { press, side: HopperSide.West });
    const crates = west && findPressCrates(world, press, west);
    const record = west && readTrait(west, PressTrait);
    if (!crates || !record) return null;
    const { recipe, batchRecipe } = record;
    const bottlesLeft = countCargo(crates.vat);
    const needs: BlendIngredient[] = [];
    if (isBlend(recipe))
        for (const side of hopperSides) {
            const hopper = side === HopperSide.East ? crates.east : crates.west;
            const ingredient =
                side === HopperSide.East
                    ? blends[recipe].east
                    : blends[recipe].west;
            const count = countHopperNeed(
                hopper,
                recipe,
                side,
                ingredient.fruit,
            );
            if (count) needs.push({ fruit: ingredient.fruit, count });
        }
    const work = !hasCargoRoom(crates.spout, 1)
        ? PressWork.SpoutFull
        : bottlesLeft > 0
          ? PressWork.Pouring
          : isPressRunning(world, press)
            ? PressWork.Pressing
            : needs.length > 0
              ? PressWork.Waiting
              : PressWork.Idle;
    return { recipe, work, batchRecipe, bottlesLeft, needs };
}
