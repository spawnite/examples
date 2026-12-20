import {
    emitEvent,
    findController,
    findEntity,
    readEach,
    readField,
    readSecondsUntil,
    readUnixSeconds,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    CargoRefusal,
    moveCargo,
    readRecovery,
    type CargoData,
    type CargoItem,
    type CargoTransferCheckContext,
} from "@spawnite/engine/carrying";
import { HelperJob, HelperTrait, IslandWorkerTrait } from "../workers/helpers";
import { isGoldenAt } from "./golden";
import { calculateGrowthSeconds } from "../weather/weather";
import { sockets } from "../land/layout";
import {
    PickTrait,
    IslandCrateTrait,
    SocketTrait,
    FruitPickedEvent,
    socketQuery,
    pickQuery,
    crateQuery,
    helperQuery,
    findJuicery,
    noteFirstGolden,
} from "./stations";
import { fruits, socketReach } from "./recipes";
import { JuiceryTrait } from "./upgrades";
import { isHarvestRoomLeft, countPickable, shakeTree } from "./harvest";
import { isIslandPeopled, isConnected } from "./stationUsers";

/** Each picker shakes every ripe tree within reach while a player is on. */
export function pickForHelpers(step: AuthoritativeStep) {
    if (!isIslandPeopled(step.world)) return;
    readEach(step.world, helperQuery, ([helper], picker) => {
        if (helper.job !== HelperJob.Picker) return;
        const at = readField(picker, TransformTrait, "position");
        if (!at) return;
        readEach(step.world, socketQuery, ([socket], tree) => {
            if (!socket.planted) return;
            const [x, z] = sockets[socket.socket].spot;
            if (
                Math.hypot(at.x - x, at.z - z) <= socketReach &&
                countPickable(step.world, tree, picker) > 0
            )
                shakeTree(step, tree, picker);
        });
    });
}

/** Whether `picker` is still on the island to catch the picker's fruit:
 *  alive, and the picker's player connected. */
function isCatching(world: World, picker: Entity) {
    if (picker.has(HelperTrait) || picker.has(IslandWorkerTrait))
        return picker.isAlive() && isIslandPeopled(world);
    const player = findController(world, picker);
    return player !== null && isConnected(player);
}

/** Drops each shake still falling into `picker`'s basket, its fruit
 *  staying on the tree, as for a picker who left. */
export function dropPicks(step: AuthoritativeStep, picker: Entity) {
    readEach(step.world, pickQuery, ([pick], tree) => {
        if (pick.picker === picker)
            setTrait(step, tree, PickTrait, { picker: null, count: 0 });
    });
}

/** A shaken tree's fruit lands: what fell and still fits goes into the
 *  picker's basket, the rest staying on the tree. A picker who left or
 *  dropped drops the pick. */
export function landPicks(step: AuthoritativeStep) {
    const now = calculateGrowthSeconds(step.world);
    landingSeconds = readUnixSeconds(step);
    readEach(step.world, pickQuery, ([pick, socket], tree) => {
        if (!pick.picker || readSecondsUntil(step, pick.landsAtSeconds) > 0)
            return;
        if (pick.count > 0 && isCatching(step.world, pick.picker)) {
            const wasFull = !isHarvestRoomLeft(tree, socket.fruit);
            const picked = moveCargo(step, {
                from: tree,
                to: pick.picker,
                count: pick.count,
                data: gradeFruit,
            });
            noteFirstGolden(step, pick.picker, socket.fruit, picked.items);
            if (picked.count > 0) {
                setFirstFruitPicked(step);
                emitEvent(step, FruitPickedEvent, {
                    picker: pick.picker,
                    fruit: fruits[socket.fruit].fruit.name,
                    count: picked.count,
                });
            }
            //  A full tree's clock starts again from this pick.
            if (wasFull && picked.count > 0)
                setTrait(step, tree, SocketTrait, {
                    growStartedAtSeconds: now,
                });
        }
        setTrait(step, tree, PickTrait, {
            picker: null,
            count: 0,
            landsAtSeconds: 0,
        });
    });
}

/** The wall clock at this step's landings, which `gradeFruit` reads. */
let landingSeconds = 0;
const goldenFruitData: CargoData = { golden: true };

/** A fruit's state as it lands in a basket, for good: golden once its
 *  golden second has come, plain otherwise, its draw left on the tree. */
function gradeFruit(item: DeepReadonly<CargoItem>) {
    return isGoldenAt(item, landingSeconds) ? goldenFruitData : undefined;
}

/** Keeps that the island has picked its first fruit. */
function setFirstFruitPicked(step: AuthoritativeStep) {
    const juicery = findJuicery(step.world);
    if (juicery && !readField(juicery, JuiceryTrait, "isFirstFruitPicked"))
        setTrait(step, juicery, JuiceryTrait, { isFirstFruitPicked: true });
}

/** Writes the recovery store's count onto the island crate. */
export function countCrate(step: AuthoritativeStep) {
    const crate = findEntity(step.world, crateQuery);
    if (!crate) return;
    let count = 0;
    for (const stack of readRecovery(step.world)) count += stack.count;
    if (count !== readField(crate, IslandCrateTrait, "count"))
        setTrait(step, crate, IslandCrateTrait, { count });
}

/** A hire leaves a tree's golden fruit for the crew: the pick's move
 *  takes the plain fruit behind it. */
export function checkAtTree({
    world,
    from,
    carrier,
    item,
}: CargoTransferCheckContext) {
    if (!from?.has(SocketTrait) || !carrier?.has(HelperTrait)) return null;
    if (!isGoldenAt(item, readUnixSeconds(world))) return null;
    return {
        refusal: CargoRefusal.Refused,
        detail: "A hire leaves golden fruit for the crew.",
    };
}
