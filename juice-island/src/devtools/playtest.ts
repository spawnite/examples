import {
    defineCommand,
    definePlugin,
    defineSystem,
    editList,
    Phase,
    readCommands,
    readTrait,
    readUnixSeconds,
    setTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import {
    boatRows,
    BoatState,
    BoatTrait,
    castOff,
    findBoat,
    sailSeconds,
} from "../dock/boat";
import { isSocketOpen } from "../juice/chain";
import {
    findHelpers,
    findJuicery,
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../juice/stations";
import { IslandUpgrade } from "../juice/recipes";
import {
    readIslandLevel,
    islandUpgrades,
    JuiceryTrait,
    type Juicery,
} from "../juice/upgrades";
import { readTreasury } from "../juice/treasury";
import { findNextLevel, findOpeningLevel, IslandFeature } from "../land/levels";
import { allChores, HelpersTrait } from "../workers/helpers";
import { sockets } from "../land/layout";
import { calculateGrowthSeconds } from "../weather/weather";

//  The creator's own staging commands, which the devtools' playtest
//  actions send: the room answers them in a room game and the page in a
//  game played alone, and the engine refuses every seat but the creator's.

/** What the core frame owns: the orange orchard, the east side and the
 *  east press, as a play check buys them from a fresh island. */
const coreFrameUpgrades = [
    IslandUpgrade.OrangeOrchard,
    IslandUpgrade.NorthEastLimes,
    IslandUpgrade.EastOranges,
    IslandUpgrade.SouthEastPlot,
    IslandUpgrade.SecondPress,
];
/** The level that sells every one of the core frame's upgrades. */
const coreFrameLevel = Math.max(
    ...coreFrameUpgrades.map((upgrade) =>
        findOpeningLevel(islandUpgrades[upgrade].feature),
    ),
);
/** The treasury the core frame leaves, short of the next tree. */
const coreFrameCoins = 411;
/** The fewest workers the core frame shows at work. */
const coreFrameWorkers = 2;
/** How long the core frame's trees have grown, so they bear fruit. */
const coreFrameGrownSeconds = 80;

/** The moored boat's order, a large one of limes and oranges by its row
 *  in `boatRows`, and the crates on its deck. */
const mooredAsks = [400, 300];
const mooredCrates = 4;
/** The longest wait the boat's record holds, about 18 hours, so a staged
 *  boat stays through any shot. The opening boat is untimed and waits for
 *  its full load however long this is. */
const longestWaitSeconds = 65535;

/** Why the room refuses a staging command. */
export enum StagingRefusal {
    /** The island's scene has not mounted its Juicery or its boat yet. */
    Unmounted = "unmounted",
    /** No boat stands at the dock to cast off. */
    NotMoored = "not-moored",
}

const staging = { creator: true, refusals: Object.values(StagingRefusal) };

export const playtest = definePlugin(() => ({
    name: "playtest",
    commands: {
        /** Buys the core frame's upgrades and plants every open socket. */
        stageCoreFrame: defineCommand({}, staging),
        /** Moors a boat at the dock with a large order and the longest
         *  wait its record holds. */
        moorBoat: defineCommand({}, staging),
        /** Casts any moored boat off early, loaded or not. */
        castOffBoat: defineCommand({}, staging),
        /** Meets the next island level's goal and fills the treasury to
         *  its price, so "Upgrade island" is for sale. */
        meetLevelGoal: defineCommand({}, staging),
    },
    systems: [
        defineSystem({
            name: "stageCoreFrame",
            phase: Phase.Rules,
            answers: ["stageCoreFrame"],
            run: stageCoreFrame,
        }),
        defineSystem({
            name: "moorBoat",
            phase: Phase.Rules,
            answers: ["moorBoat"],
            run: moorBoat,
        }),
        defineSystem({
            name: "castOffBoat",
            phase: Phase.Rules,
            answers: ["castOffBoat"],
            run: castOffMooredBoat,
        }),
        defineSystem({
            name: "meetLevelGoal",
            phase: Phase.Rules,
            answers: ["meetLevelGoal"],
            run: meetLevelGoal,
        }),
    ],
}));

function stageCoreFrame(step: AuthoritativeStep) {
    for (const command of readCommands(
        step,
        playtest.commands.stageCoreFrame,
    )) {
        const entity = findJuicery(step.world);
        const owned = entity && readTrait(entity, JuiceryTrait);
        const held = readTreasury(step.world);
        if (!entity || !owned || !held) {
            command.refuse(StagingRefusal.Unmounted);
            continue;
        }
        //  A level raised starts its goal's count again.
        const bought: Partial<Juicery> =
            owned.level < coreFrameLevel
                ? { level: coreFrameLevel, goalCount: 0 }
                : {};
        for (const upgrade of coreFrameUpgrades)
            bought[islandUpgrades[upgrade].field] = true;
        setTrait(step, entity, JuiceryTrait, bought);
        const juicery = { ...owned, ...bought };
        const grownFrom =
            calculateGrowthSeconds(step.world) - coreFrameGrownSeconds;
        for (const [index, { fruit }] of sockets.entries()) {
            const socket = findSocket(step.world, index);
            if (!socket || !isSocketOpen(juicery, index)) continue;
            if (readTrait(socket, SocketTrait)?.planted) continue;
            setTrait(step, socket, SocketTrait, {
                planted: true,
                fruit,
                growStartedAtSeconds: grownFrom,
            });
        }
        setTrait(step, held.treasury, TreasuryTrait, { coins: coreFrameCoins });
        //  The tutorials are skipped, so the workers take every chore.
        const helpers = findHelpers(step.world);
        if (helpers)
            setTrait(step, helpers, HelpersTrait, {
                workers: Math.max(
                    readTrait(helpers, HelpersTrait)?.workers ?? 0,
                    coreFrameWorkers,
                ),
                taughtChores: allChores,
                takenOverChores: allChores,
            });
        command.accept();
    }
}

function moorBoat(step: AuthoritativeStep) {
    for (const command of readCommands(step, playtest.commands.moorBoat)) {
        const entity = findBoat(step.world);
        const boat = entity && readTrait(entity, BoatTrait);
        if (!entity || !boat) {
            command.refuse(StagingRefusal.Unmounted);
            continue;
        }
        //  A moored boat needs its dock, which its level opens.
        const juicery = findJuicery(step.world);
        const dockLevel = findOpeningLevel(IslandFeature.Dock);
        if (
            juicery &&
            readIslandLevel(readTrait(juicery, JuiceryTrait)) < dockLevel
        )
            setTrait(step, juicery, JuiceryTrait, {
                level: dockLevel,
                goalCount: 0,
            });
        setTrait(step, entity, BoatTrait, {
            state: BoatState.Moored,
            arrivesAtSeconds: readUnixSeconds(step.world) - sailSeconds,
            waitLeftSeconds: longestWaitSeconds,
            stacked: mooredCrates,
            order: boat.chosen,
            offers: {},
        });
        editList(step, entity, BoatTrait.fields.asks).copyFrom(
            boatRows.map((_, row) => mooredAsks[row] ?? 0),
        );
        for (const field of [BoatTrait.fields.loaded, BoatTrait.fields.loose])
            editList(step, entity, field).copyFrom(boatRows.map(() => 0));
        command.accept();
    }
}

/** Casts any moored boat off early, loaded or not, through the boat's own
 *  `castOff`, as the islanders do once an order ends. */
function castOffMooredBoat(step: AuthoritativeStep) {
    for (const command of readCommands(step, playtest.commands.castOffBoat)) {
        const entity = findBoat(step.world);
        const boat = entity && readTrait(entity, BoatTrait);
        if (!entity || !boat) {
            command.refuse(StagingRefusal.Unmounted);
            continue;
        }
        if (boat.state !== BoatState.Moored) {
            command.refuse(StagingRefusal.NotMoored);
            continue;
        }
        castOff(step, entity, boat);
        command.accept();
    }
}

function meetLevelGoal(step: AuthoritativeStep) {
    for (const command of readCommands(step, playtest.commands.meetLevelGoal)) {
        const entity = findJuicery(step.world);
        const held = readTreasury(step.world);
        const juicery = entity && readTrait(entity, JuiceryTrait);
        const next = findNextLevel(readIslandLevel(juicery));
        if (!entity || !held || !next?.goal) {
            command.refuse(StagingRefusal.Unmounted);
            continue;
        }
        setTrait(step, entity, JuiceryTrait, { goalCount: next.goal.count });
        setTrait(step, held.treasury, TreasuryTrait, {
            coins: Math.max(held.coins, next.price),
        });
        command.accept();
    }
}
