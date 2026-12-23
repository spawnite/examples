import {
    addOrSetTrait,
    createQuery,
    findEntity,
    Not,
    removeTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type World,
} from "@spawnite/engine/core";
import {
    FieldAct,
    GatherableMachine,
    GatherableTrait,
    measureFieldAct,
    plantGatherable,
    PlantPayment,
    strikeGatherable,
    swingBeats,
} from "../kits/diorama-village";
import { FarmItem } from "./items";
import {
    findJobCrate,
    findNearestStation,
    isCarryingGoods,
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    findProductiveRate,
    longestFieldActSeconds,
    measureWalkSeconds,
    readCrateRoom,
    VillagerJob,
    workCrate,
    type JobKind,
    type JobRate,
    type JobWork,
    type LeaveStationsOptions,
    type RateOptions,
} from "./jobs";
import { defineCrateOutlet } from "./crateOutlet";
import type { JobLand, LandSpot, StandingJobLand } from "./jobs/land";
import { FarmMap, LeftMapTrait } from "./maps";
import { faceTo } from "./plot";
import { woodlotTree } from "./woodlot";

//  The woodlot, the woodcutter's standing job: he plants every empty spot
//  without a seed of the player's, fells each tree he planted once it
//  stands grown, and stacks its wood and the seeds its fells drop in a
//  crate by the lot's gate. Graveyard Keeper's woodcutting zombie fells
//  and stacks, and Stardew Valley's tappers wait on a planted tree; here a
//  tree the player planted stays the player's to fell.

/** The woodlot job's numbers: the farm's rules. */
export const woodlotRules = {
    //  A round of the lot's six spots fells 6 to 12 wood and drops about
    //  three seeds; three rounds, about ten minutes of the lot's growth,
    //  fill the crate, so the player comes back to it, and a long time
    //  away fills it whole.
    /** The units the crate holds, wood and seeds together. */
    crateRoom: 36,
};

//  A fell gives 1 or 2 wood, under the six of the wage's one in six, so
//  the woodcutter keeps no wage of it, by the rule every villager keeps.

/** What the woodlot job stacks and carries. */
const woodlotGoods = { goods: [FarmItem.Wood, FarmItem.TreeSeed] } as const;

const spots = createQuery(GatherableTrait, TransformTrait, Not(LeftMapTrait));

/** Whether `spot` is a woodlot spot: a planted tree's. */
const isWoodlotSpot = (spot: Entity) =>
    spot.get(GatherableTrait)?.isPlanted === true;

/** Whether `spot` has a step of the job now: an empty spot to plant, or a
 *  grown tree of his to fell. */
const hasSpotWork = (spot: Entity) =>
    isWoodlotSpot(spot) &&
    (spot.has(GatherableMachine.is.empty) ||
        (spot.has(GatherableMachine.is.whole) &&
            spot.get(JobHeldTrait)?.job === VillagerJob.Woodlot));

/** Whether the woodlot stands bought: its spots mount once it opens. */
const isWoodlotOpen = (world: World) =>
    !!findEntity(world, spots, isWoodlotSpot);

//  Written in place by each read.
const nextWork: JobWork = { station: null, blocked: null };

/** What the woodcutter does next: his wood and seeds to the crate, then
 *  the spot nearest him with a step. A full crate stops the job. */
function readWoodlotWork(world: World, woodcutter: Entity): JobWork {
    nextWork.station = null;
    nextWork.blocked = null;
    const crate = findJobCrate(world, VillagerJob.Woodlot);
    if (!crate || readCrateRoom(world, crate, woodlotRules.crateRoom) === 0) {
        nextWork.blocked = JobBlock.CrateFull;
        return nextWork;
    }
    if (isCarryingGoods(woodcutter, woodlotGoods)) {
        nextWork.station = crate;
        return nextWork;
    }
    nextWork.station = findNearestStation(world, woodcutter, {
        query: spots,
        hasWork: hasSpotWork,
    });
    return nextWork;
}

/** Plants an empty `spot` or swings once at his grown tree there, facing
 *  it; whether he did either. The last swing fells it, and the tree is
 *  his no longer. A spot or a woodcutter on a map the player left is not
 *  his to work, which the kit's actions cannot know. */
function workSpot(step: AuthoritativeStep, spot: Entity, woodcutter: Entity) {
    if (
        !hasSpotWork(spot) ||
        spot.has(LeftMapTrait) ||
        woodcutter.has(LeftMapTrait)
    )
        return false;
    const at = spot.get(TransformTrait)?.position;
    if (at) faceTo(step, woodcutter, at);
    if (spot.has(GatherableMachine.is.empty)) {
        const planted = plantGatherable(step, spot, {
            actor: woodcutter,
            payment: PlantPayment.Free,
        });
        if (planted.refusal) return false;
        addOrSetTrait(step, spot, JobHeldTrait, { job: VillagerJob.Woodlot });
        return true;
    }
    if (strikeGatherable(step, spot, { actor: woodcutter }).refusal)
        return false;
    if (!spot.has(GatherableMachine.is.whole))
        removeTrait(step, spot, JobHeldTrait);
    return true;
}

/** Seconds one round of a spot takes the woodcutter: the
 *  planting, the tree's growth, its swings, and its stump's clearing. */
const spotRoundSeconds =
    measureFieldAct(FieldAct.Stoop).seconds +
    Object.values(woodlotTree.plant.growSeconds).reduce(
        (sum, seconds) => sum + seconds,
        0,
    ) +
    woodlotTree.hits * swingBeats.swingSeconds +
    woodlotTree.depletedSeconds;

/** Seconds a fell of a tree standing keeps the woodcutter busy beside his
 *  walk: the swings. */
const swingsSeconds = woodlotTree.hits * swingBeats.swingSeconds;

/** Seconds a fell keeps the woodcutter busy beside his walk: the
 *  planting and the swings. */
const fellActSeconds = measureFieldAct(FieldAct.Stoop).seconds + swingsSeconds;

/** Whether the woodcutter works `spot` through skipped time: a woodlot
 *  spot that stands empty, holds a tree of his, or holds a stump, which
 *  clears to an empty spot of his. A tree the player planted stays the
 *  player's while it stands. */
const isWoodlotRunSpot = (spot: Readonly<LandSpot>) =>
    spot.heldBy === VillagerJob.Woodlot || spot.isEmpty || spot.isDepleted;

//  Written in place by each read.
const woodlotRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};
const woodlotRound = {
    spots: 0,
    labour: 0,
    longest: 0,
    step: 0,
    grownAt: -Infinity,
};

/** Seconds the woodcutter's longest single act takes: a planting or a
 *  swing. */
const longestWoodlotActSeconds = Math.max(
    longestFieldActSeconds,
    swingBeats.swingSeconds,
);

const woodlotRoundOptions = {
    speed: 0,
    crate: [0, 0, 0] as Readonly<Position>,
    seeded: false,
};

/** Adds `spot`'s share of a round to the woodcutter's pace, where he
 *  works it: his acts and his walk to the crate and back, and its tree's
 *  round. A seeded round takes only the trees of his growing or whole as
 *  the run began, each felled once it is grown, so a spot standing empty
 *  waits for the round after rather than holding them back. */
function countWoodlotRound(spot: Readonly<LandSpot>) {
    if (!isWoodlotRunSpot(spot)) return;
    const { speed, crate, seeded } = woodlotRoundOptions;
    const grownAtSeconds =
        spot.heldBy === VillagerJob.Woodlot ? spot.grownAtSeconds : null;
    if (seeded && grownAtSeconds === null) return;
    const leg = measureWalkSeconds({ speed, from: spot.stand, to: crate });
    const walk = 2 * leg;
    woodlotRound.spots += 1;
    woodlotRound.step = Math.max(
        woodlotRound.step,
        leg + longestWoodlotActSeconds,
    );
    if (seeded) {
        // ponytail: the last tree to grow holds back the rest, so a lot of
        // staggered ages lands its first round late by the spread: fewer goods
        // than live play, never more. A landing per station would lift it.
        woodlotRound.labour += swingsSeconds + walk;
        woodlotRound.grownAt = Math.max(
            woodlotRound.grownAt,
            grownAtSeconds ?? 0,
        );
        return;
    }
    woodlotRound.labour += fellActSeconds + walk;
    woodlotRound.longest = Math.max(
        woodlotRound.longest,
        spotRoundSeconds + walk,
    );
}

/** Counts into `woodlotRound` a round of the spots he works on `land`, or
 *  with `seeded` of only those growing or whole as the run began. */
function countWoodlotRounds(land: JobLand, seeded: boolean) {
    woodlotRound.spots = 0;
    woodlotRound.labour = 0;
    woodlotRound.longest = 0;
    woodlotRound.step = 0;
    woodlotRound.grownAt = -Infinity;
    woodlotRoundOptions.seeded = seeded;
    land.eachSpot(countWoodlotRound);
}

/** The woodcutter's pace through skipped time: a batch is a fell of every
 *  spot he works, planted from empty as the run starts. Each fell gives
 *  the tree's mean wood and its drop's share of a seed, so every page
 *  counts the same night, and the run stacks the whole units of the sum. His first batch
 *  lands once he has worked every spot and the slowest has grown, and a
 *  batch comes after as fast as his labour or a tree's round allows. The
 *  seeded round fells what he had growing as the run began, his labour
 *  starting once the last of it is grown. */
function readWoodlotRate(
    land: JobLand,
    { seeded }: RateOptions = { seeded: false },
): JobRate | null {
    const crate = land.findCratePlace(VillagerJob.Woodlot);
    if (!crate) return null;
    woodlotRoundOptions.speed =
        land.readVillager(VillagerJob.Woodlot)?.speed ?? 0;
    woodlotRoundOptions.crate = crate;
    countWoodlotRounds(land, seeded);
    if (seeded && woodlotRound.grownAt === -Infinity)
        countWoodlotRounds(land, false);
    delete woodlotRate.startsAtSeconds;
    if (woodlotRound.grownAt > -Infinity)
        woodlotRate.startsAtSeconds = woodlotRound.grownAt;
    const { min, max } = woodlotTree.gives;
    woodlotRate.batchGoods[FarmItem.Wood] =
        (woodlotRound.spots * (min + max)) / 2;
    woodlotRate.batchGoods[FarmItem.TreeSeed] =
        woodlotRound.spots * (woodlotTree.drop?.chance ?? 0);
    woodlotRate.labourSeconds = woodlotRound.labour;
    woodlotRate.readySeconds = woodlotRound.longest;
    woodlotRate.longestStepSeconds = woodlotRound.step;
    return findProductiveRate(woodlotRate, woodlotGoods.goods);
}

//  Written in place by each call.
const felledSpots = new Set<string>();

/** Leaves every spot he works felled at his last batch's landing: a round
 *  of his fells them all. */
function leaveWoodlotSpots(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { atSeconds }: LeaveStationsOptions,
) {
    felledSpots.clear();
    land.eachSpot((spot) => {
        if (isWoodlotRunSpot(spot)) felledSpots.add(spot.at);
    });
    land.fellSpots(step, { keys: felledSpots, atSeconds });
}

/** The woodcutter's job on the village: the woodlot's spots, planted and
 *  felled, their wood and seeds stacked in the crate by its gate. */
export const woodlotJob: JobKind = {
    map: FarmMap.Village,
    goods: woodlotGoods.goods,
    outlet: defineCrateOutlet(VillagerJob.Woodlot, woodlotRules.crateRoom),
    isOpen: isWoodlotOpen,
    hireLine: "Hire to run the woodlot",
    readMissing: (world) =>
        isWoodlotOpen(world) ? null : "Runs the woodlot once it is bought",
    stackLine: "Stacking wood",
    readWork: readWoodlotWork,
    work: (step, station, woodcutter) =>
        station.has(JobCrateTrait)
            ? workCrate(step, station, woodcutter, {
                  goods: woodlotJob.goods,
                  room: woodlotRules.crateRoom,
              })
            : workSpot(step, station, woodcutter),
    readRate: readWoodlotRate,
    leaveStations: leaveWoodlotSpots,
};
