import {
    emitEvent,
    readEach,
    readField,
    readGameSecondsAfter,
    readTrait,
    readUnixSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import {
    addCargo,
    CargoStoreTrait,
    countCargo,
    hasCargoRoom,
    type CargoInput,
} from "@spawnite/engine/carrying";
import { HelperTrait } from "../workers/helpers";
import { calculateGoldenAtSeconds, isGoldenAt } from "./golden";
import { calculateGrowthSeconds } from "../weather/weather";
import { type Fruit, sockets } from "../land/layout";
import {
    PickTrait,
    SocketTrait,
    TreeShakenEvent,
    socketQuery,
    findJuicery,
    readJuicery,
} from "./stations";
import { fruits, mostHarvests, fallSeconds } from "./recipes";
import { harvestRampSeconds, JuiceryTrait } from "./upgrades";

/** The most fruit a tree of `fruit` holds: its harvests, waiting. */
function calculateFruitCapacity(fruit: Fruit): number {
    return fruits[fruit].perHarvest * mostHarvests;
}

/** The most fruit a socket's store holds: its tree's three harvests. */
export function calculateTreeCapacity(socket: number): number {
    return calculateFruitCapacity(sockets[socket].fruit);
}

/** Whether `tree` has room for one more harvest of its own fruit. */
export function isHarvestRoomLeft(tree: Entity, fruit: Fruit) {
    return (
        countCargo(tree) + fruits[fruit].perHarvest <=
        calculateFruitCapacity(fruit)
    );
}

/** The island's harvests counted along the ramp: none on a fresh
 *  island, its length on one saved before the ramp. */
function readRampHarvests(world: World) {
    const juicery = readJuicery(world);
    return juicery ? juicery.rampHarvests : harvestRampSeconds.length;
}

/** Seconds a tree of `fruit`'s next harvest takes on the growth clock,
 *  with the island `rampHarvests` along the ramp. */
function readHarvestSeconds(fruit: Fruit, rampHarvests: number) {
    const { growSeconds } = fruits[fruit];
    return rampHarvests < harvestRampSeconds.length
        ? Math.min(harvestRampSeconds[rampHarvests], growSeconds)
        : growSeconds;
}

/** A socket's place in the ramp's order. */
type RampPlace = Pick<
    TraitRecord<typeof SocketTrait>,
    "socket" | "growStartedAtSeconds"
>;

/** Whether a tree at `place` grows its next harvest ahead of one at
 *  `other` along the ramp: started earlier on the growth clock, or on the
 *  same second at a lower socket. */
function isRampAhead(place: RampPlace, other: RampPlace) {
    return (
        place.growStartedAtSeconds < other.growStartedAtSeconds ||
        (place.growStartedAtSeconds === other.growStartedAtSeconds &&
            place.socket < other.socket)
    );
}

/** The growing trees, planted with room for a harvest, whose next
 *  harvests come before `place`'s along the ramp. */
function countRampAhead(world: World, place: RampPlace) {
    let ahead = 0;
    readEach(world, socketQuery, ([socket], tree) => {
        if (
            socket.planted &&
            isHarvestRoomLeft(tree, socket.fruit) &&
            isRampAhead(socket, place)
        )
            ahead++;
    });
    return ahead;
}

/** Seconds the next harvest of the tree at `socket` takes on the growth
 *  clock, which a page's grow timer reads. Along the ramp it takes the
 *  island's place on it plus the growing trees ahead of it, so the ramp's
 *  harvests ripen in the order their trees started and each tree's time
 *  stays fixed as the others ripen; past the ramp, its fruit's time. */
export function readNextHarvestSeconds(
    world: World,
    socket: RampPlace & { fruit: Fruit },
) {
    const rampHarvests = readRampHarvests(world);
    if (rampHarvests >= harvestRampSeconds.length)
        return fruits[socket.fruit].growSeconds;
    return readHarvestSeconds(
        socket.fruit,
        rampHarvests + countRampAhead(world, socket),
    );
}

/** The growing tree first in the ramp's order, or null for none. */
/** The place of the tree `findRampFirst` has found so far, kept at module
 *  scope so a step's search makes no object. */
const rampFirstPlace: RampPlace = { socket: 0, growStartedAtSeconds: 0 };

function findRampFirst(world: World): Entity | null {
    let first: Entity | null = null;
    readEach(world, socketQuery, ([socket], tree) => {
        if (!socket.planted || !isHarvestRoomLeft(tree, socket.fruit)) return;
        if (first !== null && !isRampAhead(socket, rampFirstPlace)) return;
        first = tree;
        rampFirstPlace.socket = socket.socket;
        rampFirstPlace.growStartedAtSeconds = socket.growStartedAtSeconds;
    });
    return first;
}

/** Grows the harvests the ramp holds that are due, one at a time from the
 *  tree first in its order, so a catch-up after a restart grows what the
 *  steps would have, in the same order. Returns the island's place on the
 *  ramp after them. */
function growRampHarvests(
    step: AuthoritativeStep,
    { now, wallNow }: HarvestClocks,
) {
    let rampHarvests = readRampHarvests(step.world);
    while (rampHarvests < harvestRampSeconds.length) {
        const tree = findRampFirst(step.world);
        const socket = tree && readTrait(tree, SocketTrait);
        if (!tree || !socket) break;
        const growSeconds = readHarvestSeconds(socket.fruit, rampHarvests);
        const ripeAt = socket.growStartedAtSeconds + growSeconds;
        if (now < ripeAt) break;
        addCargo(
            step,
            tree,
            drawHarvest({
                socket: socket.socket,
                fruit: socket.fruit,
                ripenedAtSeconds:
                    socket.growStartedAtSeconds === 0
                        ? wallNow
                        : readRipenedAtSeconds(step.world, {
                              growthSeconds: ripeAt,
                              wallNow,
                              growthNow: now,
                          }),
                grown: socket.grown,
            }),
        );
        setTrait(step, tree, SocketTrait, {
            growStartedAtSeconds: ripeAt,
            grown: socket.grown + fruits[socket.fruit].perHarvest,
        });
        rampHarvests++;
    }
    return rampHarvests;
}

/** The growth clock and the wall clock a step grows its trees on. */
interface HarvestClocks {
    now: number;
    wallNow: number;
}

/** Grows each planted tree a harvest every `growSeconds` of its fruit's
 *  row of the growth clock while it has room for one, up to `mostHarvests`
 *  waiting, the island's first along `harvestRampSeconds`. A full tree's
 *  clock waits until a pick, which restarts it. */
export function growTrees(step: AuthoritativeStep) {
    const now = calculateGrowthSeconds(step.world);
    const wallNow = readUnixSeconds(step);
    const rampBefore = readRampHarvests(step.world);
    const rampHarvests = growRampHarvests(step, { now, wallNow });
    const juicery = findJuicery(step.world);
    if (juicery && rampHarvests !== rampBefore)
        setTrait(step, juicery, JuiceryTrait, { rampHarvests });
    if (rampHarvests < harvestRampSeconds.length) return;
    readEach(step.world, socketQuery, ([socket], tree) => {
        if (!socket.planted) return;
        const { perHarvest, growSeconds } = fruits[socket.fruit];
        let { growStartedAtSeconds, grown } = socket;
        //  A tree the island opened with has no stamp: its harvests
        //  ripened as the island opened, so a fresh island holds no gold.
        const isOpening = growStartedAtSeconds === 0;
        while (
            now - growStartedAtSeconds >= growSeconds &&
            isHarvestRoomLeft(tree, socket.fruit)
        ) {
            const ripenedAtSeconds = isOpening
                ? wallNow
                : readRipenedAtSeconds(step.world, {
                      growthSeconds: growStartedAtSeconds + growSeconds,
                      wallNow,
                      growthNow: now,
                  });
            addCargo(
                step,
                tree,
                drawHarvest({
                    socket: socket.socket,
                    fruit: socket.fruit,
                    ripenedAtSeconds,
                    grown,
                }),
            );
            growStartedAtSeconds += growSeconds;
            grown += perHarvest;
        }
        if (grown !== socket.grown)
            setTrait(step, tree, SocketTrait, { growStartedAtSeconds, grown });
    });
}

/** What `readRipenedAtSeconds` reads: the growth-clock stamp a harvest
 *  ripened at, and both clocks now. */
interface RipenedAtOptions {
    growthSeconds: number;
    wallNow: number;
    growthNow: number;
}

/** The wall-clock second a harvest ripened, from its growth stamp: the
 *  growth clock's inverse, since a fruit's hours ripe stay on the wall.
 *  The clock runs ahead of the wall by the rain behind it, never less as
 *  time goes on, so the second lies within that lead of the stamp and a
 *  search over whole seconds finds it. */
function readRipenedAtSeconds(
    world: World,
    { growthSeconds, wallNow, growthNow }: RipenedAtOptions,
) {
    let low = Math.floor(growthSeconds - (growthNow - wallNow));
    let high = Math.min(Math.ceil(growthSeconds), Math.floor(wallNow));
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (calculateGrowthSeconds(world, middle) < growthSeconds)
            low = middle + 1;
        else high = middle;
    }
    return high;
}

/** One harvest's goods, each fruit with the second it turns golden, or
 *  none for a fruit that never does, written into one scratch list. */
const harvestScratch: CargoInput[] = [];

/** What a harvest's draw reads: its tree, its ripening second, and the
 *  fruit its tree grew before it, which places each fruit among the
 *  tree's, so harvests that ripen on one second draw apart. */
interface HarvestDraw {
    socket: number;
    fruit: Fruit;
    ripenedAtSeconds: number;
    grown: number;
}

function drawHarvest({ socket, fruit, ripenedAtSeconds, grown }: HarvestDraw) {
    const row = fruits[fruit];
    harvestScratch.length = row.perHarvest;
    for (let index = 0; index < row.perHarvest; index++) {
        const goldenAtSeconds = calculateGoldenAtSeconds({
            socket,
            ripenedAtSeconds,
            index: grown + index,
            scaleHours: row.goldenHours,
        });
        harvestScratch[index] =
            goldenAtSeconds === null
                ? { cargo: row.fruit }
                : { cargo: row.fruit, data: { goldenAtSeconds } };
    }
    return harvestScratch;
}

/** How many of a tree's fruit `picker` may take: all of them for a
 *  player's character, and for a hire all but the golden ones, which it
 *  leaves for the crew. */
export function countPickable(world: World, tree: Entity, picker: Entity) {
    if (!picker.has(HelperTrait)) return countCargo(tree);
    return countPlain(tree, readUnixSeconds(world));
}

/** How many of a tree's fruit fit in `picker`'s basket. */
function countFitting(world: World, tree: Entity, picker: Entity) {
    let count = countPickable(world, tree, picker);
    while (count > 0 && !hasCargoRoom(picker, count)) count--;
    return count;
}

/** A press at a tree shakes it, and what fits in the picker's basket
 *  begins to fall, unless the tree's last pick is still falling. */
export function shakeTree(
    step: AuthoritativeStep,
    tree: Entity,
    picker: Entity,
) {
    const pick = readTrait(tree, PickTrait);
    const socket = readField(tree, SocketTrait, "socket");
    if (!pick || pick.picker || socket === undefined) return;
    const count = countFitting(step.world, tree, picker);
    if (count === 0) return;
    setTrait(step, tree, PickTrait, {
        picker,
        count,
        landsAtSeconds: readGameSecondsAfter(step, fallSeconds),
    });
    emitEvent(step, TreeShakenEvent, {
        socket,
        picker,
        count,
        kept: countCargo(tree) - count,
    });
}

/** A tree's fruit not golden at `unixSeconds`: what a hire picks. */
export function countPlain(tree: Entity, unixSeconds: number) {
    let count = 0;
    for (const item of readTrait(tree, CargoStoreTrait)?.items ?? [])
        if (!isGoldenAt(item, unixSeconds)) count++;
    return count;
}
