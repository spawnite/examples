// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepUntil,
    type Position,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import type { Scene } from "@spawnite/engine/testing";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait } from "../../src/farm/jobs";
import { bakery, mill } from "../../src/farm/workshops";
import {
    bakerySidePosition,
    crateSidePosition,
    millSidePosition,
    spawnPosition,
} from "../../src/scenes/Farm";
import { openHiredFarm } from "./cartYard";
import { readLoaves } from "./farmJobYard";
import {
    findWorkshop,
    it,
    readPosition,
    standAt,
    standOnFloorAt,
    type Farmyard,
} from "./farmyard";
import { keepPlayerWheat, requireHand } from "./jobYard";

//  A villager walks on past a player who stays in their way 3 s, so a
//  player at a station's press spot keeps no worker from it.

/** The most a player in her way may add to one walk of hers: the 3 s she
 *  waits for them, and the steps past them. */
const mostHeldSeconds = 5;

/** On the mill's lane, where Hazel's walk from the bakery turns to its
 *  door. */
const millLanePosition: Position = [15.5, 1.5, 12.15];

/** One of Hazel's jobs: the goods that send her, a spot on her way there
 *  about 3 s short of where a player meets her, and whether she has done
 *  what she went for. */
interface HazelWork {
    item: FarmItem;
    count: number;
    start: Position;
    isDone: (yard: Farmyard) => boolean;
}

/** A job of hers with the player at `place`, on her way to it. */
interface HazelWalk {
    work: HazelWork;
    place: Position;
}

const isHeldFor = (yard: Farmyard, recipe: string) =>
    findWorkshop(yard, recipe).has(JobHeldTrait);

const bakeFlour: HazelWork = {
    item: FarmItem.Flour,
    count: bakery.most * bakery.input.count,
    start: [5.6, 1.5, -4.1],
    isDone: (yard) => isHeldFor(yard, bakery.name),
};
const grindWheat: HazelWork = {
    item: FarmItem.Wheat,
    count: mill.most * mill.input.count,
    start: [12.8, 1.5, 8.9],
    isDone: (yard) => isHeldFor(yard, mill.name),
};
const stackBread: HazelWork = {
    item: FarmItem.Bread,
    count: 6,
    start: [8.55, 1.5, -2.95],
    isDone: (yard) => readLoaves(yard) > 0,
};

const walks: Record<string, HazelWalk> = {
    "bake with the player at the bakery's door": {
        work: bakeFlour,
        place: bakerySidePosition,
    },
    "grain with the player at the mill's door": {
        work: grindWheat,
        place: millSidePosition,
    },
    "grain with the player on the lane to the mill": {
        work: grindWheat,
        place: millLanePosition,
    },
    "bread with the player before the crate": {
        work: stackBread,
        place: crateSidePosition,
    },
};

/** The game seconds Hazel takes to walk to and do `work`, with the player
 *  at `place`. */
async function measureWork(scene: Scene, work: HazelWork, place: Position) {
    const yard = await openHiredFarm(scene);
    const { farm, character } = yard;
    //  Past the minutes she may start late, so she is at work already.
    setTimeOfDay(requireAuthority(farm.world), jobHours.start + 0.5);
    keepPlayerWheat(yard);
    await standAt(yard, place);
    const hand = requireHand(yard);
    const stood = readPosition(character).clone();
    const { item, count } = work;
    addItem(requireAuthority(farm.world), hand, { item, count });
    //  Her order first: stood off her post with none, she walks back to it.
    stepUntil(farm, () => hand.has(OrderTrait), { maxSeconds: 30 });
    const [x, y, z] = work.start;
    standOnFloorAt(yard, hand, { x, y, z }, "her walk's start");
    const startedAt = readGameSeconds(farm.world);
    stepUntil(farm, () => work.isDone(yard), { maxSeconds: 20 });
    const seconds = readGameSeconds(farm.world) - startedAt;
    const moved = readPosition(character).distanceTo(stood);
    await farm.unmount();
    //  She walks by without shoving the player off the station's prompt.
    expect(moved).toBeLessThan(0.3);
    return seconds;
}

/** The seconds each job takes with the player away, measured once for the
 *  walks that share it. */
const awaySeconds = new Map<HazelWork, number>();

it.for(Object.entries(walks))(
    "puts in her %s about when she does with the player away",
    { timeout: 120_000 },
    async ([, { work, place }], { scene }) => {
        const away =
            awaySeconds.get(work) ??
            (await measureWork(scene, work, spawnPosition));
        awaySeconds.set(work, away);
        const near = await measureWork(scene, work, place);

        expect(near).toBeLessThan(away + mostHeldSeconds);
    },
);
