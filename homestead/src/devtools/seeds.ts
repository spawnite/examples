import type { PlaytestAction } from "@spawnite/devtools";
import {
    requireActionAuthority,
    type DevtoolsActionContext,
} from "@spawnite/engine/devtools";
import {
    addCoins,
    CommandStatus,
    findWalletHolder,
    readAuthorityWorld,
    readGameSeconds,
    readLocalCharacter,
    setTrait,
    type Authority,
    type World,
} from "@spawnite/engine/core";
import { removeItem } from "@spawnite/engine/inventory";
import { harbourOrder, harbourOrderCoins } from "../farm/harbourRoad";
import { findWoodlotPatch, GuideTrait } from "../farm/guide";
import { HoeState, HoeTrait } from "../farm/hoe";
import { FarmMap, FarmMapTrait } from "../farm/maps";
import { MineMilestoneTrait } from "../farm/mine";
import { MineDoor, MineRoom } from "../farm/mineRooms";
import { GuideMoment, MomentsTrait } from "../farm/momentState";
import { newFarm } from "../farm/newFarm";
import { openPatch } from "../farm/plot";
import { keepMouthOpen } from "../farm/save";
import { workingsSpots } from "../maps/mineInsidePlaces";
import { playtestActions } from "./playtestActions";

//  Unity's and Unreal's editors play from a saved level, and Godot runs a
//  scene by itself, and none ships a game's progress to start from. Studios
//  keep debug saves or a cheat menu that skips a chapter, as Stardew
//  Valley's debug commands do. These are that cheat menu, built from the
//  playtest steps, so a seed follows the game's rules as they change
//  rather than a stored save that goes stale with the save's shape.

/** Each seed: a farm as a player has it on reaching a map, in the order
 *  a player meets the maps. Each holds every seed before it. */
export enum Seed {
    Glade = "glade",
    Farm = "farm",
    Village = "village",
    Harbour = "harbour",
    Mine = "mine",
    Workings = "workings",
    BuiltFarm = "built-farm",
}

/** What a seed needs from the page or the test that loads it. */
export interface SeedDriver {
    /** Runs the world on until what the last step started stands, such
     *  as a villager who moves into a house just repaired. */
    settle: () => Promise<void>;
    /** Resolves once `map`'s scene stands, its entities spawned and its
     *  land restored, after a step asked to go there. */
    showMap: (map: FarmMap) => Promise<void>;
}

/** What a seed's play is handed: the step's context, its authority and
 *  world, and a way to run a playtest step by name. */
interface SeedStage {
    authority: Authority;
    world: World;
    runStep: (name: string) => Promise<void>;
    settle: SeedDriver["settle"];
}

/** One seed: its map, the step's name, what the player holds there, the
 *  lessons its map teaches, and what a player does on its map before
 *  the next seed, ending on the way there. */
interface SeedRule {
    seed: Seed;
    map: FarmMap;
    name: string;
    holds: string;
    taught: readonly GuideMoment[];
    play?: (stage: SeedStage) => Promise<void>;
}

/** The coins a player arrives at the village with: one crate of Hazel's
 *  bread, a house's repair or more, as houses.ts prices them. */
// ponytail: a round figure, not a measured run's purse. A playthrough's
// telemetry would give the real one.
const villageArrivalCoins = 480;

/** The seeds, in order. Seed N is seed N-1 and its map's play. */
export const seedRules: readonly SeedRule[] = [
    {
        seed: Seed.Glade,
        map: FarmMap.Glade,
        name: "Start at the glade",
        holds: "a new farm, waking on the glade at its first step",
        taught: [
            GuideMoment.Title,
            GuideMoment.Run,
            GuideMoment.FirstWood,
            GuideMoment.ThoughtWake,
            GuideMoment.ThoughtNearAxe,
            GuideMoment.ThoughtFellOaks,
            GuideMoment.ThoughtCraftWeapon,
            GuideMoment.ThoughtTrainPost,
            GuideMoment.ThoughtDodgeDummy,
            GuideMoment.ThoughtTravelFarm,
        ],
        play: async ({ runStep }) => {
            await runStep("Win the glade's lessons");
            await runStep("To the farm");
        },
    },
    {
        seed: Seed.Farm,
        map: FarmMap.Farm,
        name: "Start at the farm",
        holds: "the glade's lessons won and the sword, at the farm's lane with its areas held",
        taught: [
            GuideMoment.Sleep,
            GuideMoment.Neighbour,
            GuideMoment.AnotherCrop,
            GuideMoment.NewPlot,
            GuideMoment.Plate,
            GuideMoment.Book,
            GuideMoment.Bag,
        ],
        play: async ({ authority, world, runStep }) => {
            await runStep("Clear the meadow");
            setTrait(authority, world, HoeTrait, { state: HoeState.Taken });
            await runStep("Reach the hand-over");
            //  Hazel moves in as the step lands, then takes the job.
            await runStep("Hire the villagers");
            endCheer(authority, world);
            const character = requireCharacter(world);
            addCoins(
                authority,
                findWalletHolder(world, character),
                villageArrivalCoins,
            );
            await runStep("To the village");
        },
    },
    {
        seed: Seed.Village,
        map: FarmMap.Village,
        name: "Start at the village",
        holds: "the farm cleared, the mill and the bakery built, Hazel at work and a crate's coins, at the village's road",
        taught: [
            GuideMoment.Inn,
            GuideMoment.Home,
            GuideMoment.VillagePlot,
            GuideMoment.Woodlot,
            GuideMoment.Barn,
            GuideMoment.VillageBakery,
            GuideMoment.Larder,
            GuideMoment.Cart,
            GuideMoment.Customers,
        ],
        play: async ({ authority, world, runStep, settle }) => {
            await runStep("Open the village bakery");
            await runStep("Repair the village houses");
            //  Alder's woodlot bought, so his job opens to the hire.
            // ponytail: opened free, as the purse is a round figure.
            const woodlot = findWoodlotPatch(world);
            if (!woodlot) throw new Error("The village has no woodlot.");
            openPatch(authority, world, woodlot);
            //  Its spots mount with the scene, and the hire reads them.
            await settle();
            await runStep("Hire the villagers");
            await runStep("Hire Tobin");
            await runStep("Meet the harbour road's steps");
            //  The order handed over and paid, as its press does.
            const character = requireCharacter(world);
            removeItem(authority, character, {
                item: harbourOrder.item,
                count: harbourOrder.count,
            });
            addCoins(
                authority,
                findWalletHolder(world, character),
                harbourOrderCoins,
            );
            await runStep("To the harbour");
        },
    },
    {
        seed: Seed.Harbour,
        map: FarmMap.Harbour,
        name: "Start at the harbour",
        holds: "the village's houses whole, its bakery open, its four villagers at work and the order paid, at the harbour's road",
        taught: [
            GuideMoment.Ship,
            GuideMoment.SpecialRequest,
            GuideMoment.Hill,
            GuideMoment.HillHouse,
            GuideMoment.Store,
            GuideMoment.Shops,
            GuideMoment.Smith,
        ],
        play: async ({ runStep }) => {
            await runStep("Build the quay");
            await runStep("Open the hill");
            await runStep("Build the craft street");
            await runStep("Hire the villagers");
            //  The jump keeps the harbour with the mine road's steps met,
            //  Corin's load of a ship among them.
            await runStep("To the mine");
        },
    },
    {
        seed: Seed.Mine,
        map: FarmMap.Mine,
        name: "Start at the mine",
        holds: "the harbour's quay, hill and craft street built and its villagers at work, at the mine's road",
        taught: [],
        play: async ({ authority, world, runStep }) => {
            //  A seam spent at a cave mouth, the chapter's first pip.
            setTrait(authority, world, MineMilestoneTrait, {
                isMouthSeamMined: true,
            });
            await runStep("Open the main mouth");
            await runStep("To the workings");
        },
    },
    {
        seed: Seed.Workings,
        map: FarmMap.MineInside,
        name: "Start at the workings",
        holds: "a seam spent at a cave mouth and the main mouth open, at the workings' landing inside it",
        taught: [],
        play: async ({ authority, world, runStep, settle }) => {
            //  The chapter's rooms each done: a seam spent in the
            //  workings, the drift crossed, Isla hired and the vein cut.
            keepMouthOpen(authority, world, MineDoor.West);
            //  Her job opens with the drift, and her handshake's event
            //  marks her pip, as play does.
            await settle();
            await runStep("Hire the villagers");
            setTrait(authority, world, MineMilestoneTrait, {
                firstSeams: {
                    [MineRoom.Workings]: workingsSpots.northCopper.id,
                },
                isDriftCrossed: true,
                isVeinCut: true,
            });
            await runStep("Open the foundry");
            await runStep("To the farm");
        },
    },
    {
        seed: Seed.BuiltFarm,
        map: FarmMap.Farm,
        name: "Start at the built farm",
        holds: "every map open and the mine's chapter done, its rooms open, Isla hired, the vein cut and the smith's three tools forged, back on the farm",
        taught: [],
    },
];

/** The address's parameter a dev page loads a seed by, such as
 *  `?start=village`. */
export const seedParameter = "start";

/** The seed `value` names, or undefined where it names none. */
export const findSeed = (value: string) =>
    seedRules.find(({ seed }) => seed === value)?.seed;

/** How often a wait on the page reads the world, in milliseconds. */
const pollMilliseconds = 50;

/** How long a wait on the page holds before it gives up, in seconds. */
const waitLimitSeconds = 60;

/** The game seconds a page lets run after a step, for what it started to
 *  stand, such as a villager's move into a house. */
const settleSeconds = 0.2;

// ponytail: polls the world on a timer, since the engine hands a devtools
// action no promise for a scene that has mounted or a step that has run.
// An engine wait on those would take this out.
/** Resolves once `isMet` reads true on a later poll, and throws naming
 *  `what` past the limit. */
async function waitUntil(isMet: () => boolean, what: string) {
    const deadline = performance.now() + waitLimitSeconds * 1000;
    while (!isMet()) {
        if (performance.now() > deadline)
            throw new Error(
                `A seed waited ${waitLimitSeconds} s for ${what}, which never came: reload the page and run it again.`,
            );
        await new Promise((resolve) => setTimeout(resolve, pollMilliseconds));
    }
}

/** The driver for a page: it waits on the world as its frames step it. */
export function createPageSeedDriver(world: World): SeedDriver {
    const settle = async () => {
        const from = readGameSeconds(world);
        await waitUntil(
            () => readGameSeconds(world) >= from + settleSeconds,
            "the world to run on",
        );
    };
    return {
        settle,
        showMap: async (map) => {
            await waitUntil(() => {
                const at = world.get(FarmMapTrait);
                return at?.map === map && at.requested === null;
            }, `the ${map} to show`);
            await settle();
        },
    };
}

/** The player's character, which a seed's coins and goods go to. */
function requireCharacter(world: World) {
    const character = readLocalCharacter(world);
    if (!character) throw new Error("A seed found no character to give to.");
    return character;
}

/** Marks `taught` done, so none of those lessons shows again. */
function markTaught(
    authority: Authority,
    world: World,
    taught: readonly GuideMoment[],
) {
    const { due = [], done = [] } = world.get(MomentsTrait) ?? {};
    setTrait(authority, world, MomentsTrait, {
        due: due.filter((moment) => !taught.includes(moment)),
        done: [...new Set([...done, ...taught])],
    });
}

/** Ends a road's cheer before its lead runs out, as a load does, so the
 *  chapter's end shows on no map: a player saw it on the map left. */
function endCheer(authority: Authority, world: World) {
    setTrait(authority, world, GuideTrait, {
        cheerTo: null,
        cheerStartsAtSeconds: null,
        gatheredAtSeconds: null,
    });
}

/** Whether a seed is loading, so a second press waits for it. */
let isLoading = false;

/** Starts the farm over and plays it up to `seed`'s map: each earlier
 *  seed's play, its map's lessons marked done, then the morning there. */
export async function loadSeed(
    context: DevtoolsActionContext,
    seed: Seed,
    driver: SeedDriver,
) {
    const authority = requireActionAuthority(context);
    const target = seedRules.findIndex((rule) => rule.seed === seed);
    const rule = seedRules[target];
    if (!rule) throw new Error(`No seed is named "${seed}".`);
    if (isLoading)
        throw new Error(
            `"${rule.name}" waits for the seed loading now: run it again once that one stands.`,
        );
    isLoading = true;
    try {
        const world = readAuthorityWorld(authority, rule.name);
        const runStep = async (name: string) => {
            const step = playtestActions.find((each) => each.name === name);
            if (!step) throw new Error(`A seed names no step "${name}".`);
            await step.run(context);
            await driver.settle();
        };
        const stage = { authority, world, runStep, settle: driver.settle };
        const started = context.send(newFarm.commands.start, {});
        await driver.settle();
        const result = await started;
        if (result.status !== CommandStatus.Accepted)
            throw new Error(
                result.status === CommandStatus.Refused
                    ? `New farm refused the reset (${result.reason}): run "${rule.name}" again in a moment.`
                    : `New farm did not answer: run "${rule.name}" again.`,
            );
        await driver.showMap(FarmMap.Glade);
        for (const earlier of seedRules.slice(0, target)) {
            await earlier.play?.(stage);
            markTaught(authority, world, earlier.taught);
            const next = seedRules[seedRules.indexOf(earlier) + 1];
            if (!next) continue;
            await driver.showMap(next.map);
            //  The mine's road opens as the player arrives there.
            endCheer(authority, world);
        }
        if (target > 0) await runStep("Morning");
        return `${rule.name} stands: ${rule.holds}.`;
    } finally {
        isLoading = false;
    }
}

/** The step that loads `rule`'s seed on the page. */
const createSeedAction = (rule: SeedRule): PlaytestAction => ({
    name: rule.name,
    subgroup: "Start at",
    run: (context) =>
        loadSeed(context, rule.seed, createPageSeedDriver(context.world)),
});

/** The seeds' steps, which head the Play tools under "Start at". */
const seedActions: readonly PlaytestAction[] = seedRules.map(createSeedAction);

/** The Start at steps, on a development page alone: a built page, the
 *  creator's included, keeps its farm from a reset at one press. */
export const readSeedActions = () => (import.meta.env.DEV ? seedActions : []);
