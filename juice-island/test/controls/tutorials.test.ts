import {
    CommandStatus,
    findCommandResult,
    findController,
    readField,
    readPlayerId,
    readTrait,
    requireAuthority,
    WorldStanding,
    writeCommand,
} from "@spawnite/engine/core";
import { topLevel } from "../../src/land/levels";
import {
    completeTutorial,
    isTutorialCompleted,
    resetTutorials,
    skipTutorials,
    tutorials,
    TutorialsSkipTrait,
    TutorialsTrait,
    type Tutorial,
} from "@spawnite/engine/tutorials";
import { expect, it } from "vitest";
import { addCargo, countCargo, removeCargo } from "@spawnite/engine/carrying";
import { readOrder } from "@spawnite/engine/orders";
import {
    addPlayer,
    dropPlayer,
    setHeldWorld,
    setWorldStanding,
} from "@spawnite/engine/testing";
import { setTrait } from "@spawnite/engine/core";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { chain } from "../../src/juice/chain";
import {
    countPlantedTrees,
    findJuicery,
    findPressPart,
    findSocket,
    readHelpers,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { lime, limeJuice } from "../../src/juice/cargo";
import { calculateTreePrice, JuiceryTrait } from "../../src/juice/upgrades";
import { findHopper } from "../../src/juice/hoppers";
import { findTreasury } from "../../src/juice/treasury";
import {
    HopperSide,
    isChoreTaught,
    OrderKind,
    OrderStage,
    teachableChores,
    type TeachableChore,
} from "../../src/workers/helpers";
import {
    choreTutorials,
    findChoreHoleTap,
    findChoreMarker,
    findChorePointer,
    findWalkSpot,
    islandIntroTutorial,
    lobbyIntroTutorial,
    plantTutorial,
    readChoreHole,
    readChoreHoleCircle,
    tapTravelPixels,
    walkTutorial,
    zoomTutorial,
    type ChoreHole,
    type ChoreHoleCircle,
} from "../../src/controls/tutorials";
import {
    PerspectiveCamera,
    Raycaster,
    Vector2,
    Vector3,
    type Ray,
} from "three";
import { fruits } from "../../src/juice/recipes";
import { harvestRampSeconds } from "../../src/juice/upgrades";
import { characterInputs, sendPlayerInput } from "@spawnite/engine/core";
import { addWorker } from "@spawnite/engine/orders";
import {
    readHomeSpot,
    readSpoutStand,
    readTreeStand,
} from "../../src/workers/workplaces";
import {
    boatLoadSpot,
    calculateDockPoint,
    counterStand,
    handleSpot,
    sockets,
    treeSpacing,
    westHopperSpot,
    type Spot,
} from "../../src/land/layout";
import {
    findGroundTarget,
    findTapOrder,
    TapKind,
} from "../../src/controls/tap";
import {
    findGuideStep,
    GuideAction,
    GuideStepKind,
} from "../../src/hud/OpeningGuide";
import {
    join,
    openBareIslandAt,
    play,
    renderIsland,
    sendOrder,
    spawnWorker,
    standAt,
    stands,
    step,
    teachChores,
    wait,
    type World,
} from "../island";
import type { Entity, PlayerEntity } from "@spawnite/engine/core";

const [firstHarvestSeconds] = harvestRampSeconds;

//  The island's first tutorial: a player who may plant is shown the
//  lime plot, and the player's own planting completes it.

/** The tutorials due for `player` that draw a step, leaving out the
 *  scenes' captions, which point at nothing and stand beside every step. */
const readEligible = (player: Entity) =>
    player
        .get(TutorialsTrait)
        ?.eligible.filter((name) => !captionNames.includes(name));
const captionNames = [islandIntroTutorial.name, lobbyIntroTutorial.name];

/** Sends the shop's `plantTree` for `socket` from `character`'s player. */
function plant(world: World, character: Entity, socket: number) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: chain.commands.plantTree,
        payload: {
            socket,
            price: calculateTreePrice(countPlantedTrees(world)),
        },
    });
    step(world);
    return findCommandResult(world, sender, sent)?.status;
}

it("keeps the island's and the lobby's captions due from a player's join until the page completes each", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    const isDue = (tutorial: Tutorial) =>
        ada.player.get(TutorialsTrait)?.eligible.includes(tutorial.name) ??
        false;
    expect(isDue(islandIntroTutorial)).toBe(true);
    expect(isDue(lobbyIntroTutorial)).toBe(true);

    completeTutorial(requireAuthority(world), ada.player, islandIntroTutorial);
    step(world);
    expect(isDue(islandIntroTutorial)).toBe(false);
    expect(isDue(lobbyIntroTutorial)).toBe(true);
});

it("shows a fresh island's player planting, and the player's own planting completes it", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    expect(readEligible(ada.player)).toEqual([plantTutorial.name]);

    expect(plant(world, ada.character, 0)).toBe(CommandStatus.Accepted);
    step(world);

    expect(isTutorialCompleted(ada.player, plantTutorial)).toBe(true);
    //  The walk step follows the planting.
    expect(readEligible(ada.player)).toEqual([
        walkTutorial.name,
        zoomTutorial.name,
    ]);
});

it("leaves a crewmate's tutorial to complete when that crewmate plants", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    const bo = join(world, { name: "Bo" });
    step(world);

    expect(plant(world, bo.character, 0)).toBe(CommandStatus.Accepted);
    step(world);

    expect(isTutorialCompleted(bo.player, plantTutorial)).toBe(true);
    //  Bo's tree spent the treasury, so Ada waits for the next price.
    expect(isTutorialCompleted(ada.player, plantTutorial)).toBe(false);
});

//  The chores' tutorials: each points at a chore a tap does, once to each
//  player, and the player's accepted tap completes it and teaches the
//  island the chore.

/** A lime socket of the bare island's open plot. */
const limeSocket = 0;

/** Plants `socket` with two limes ripe on it. */
function ripen(world: World, socket: number) {
    const writer = requireAuthority(world);
    const tree = findSocket(world, socket)!;
    setTrait(writer, tree, SocketTrait, { planted: true });
    addCargo(writer, tree, [{ cargo: lime }, { cargo: lime }]);
}

/** The bare island with one worker at home, as the chores find it. */
async function openWithWorker() {
    const island = await openBareIslandAt(topLevel);
    const worker = spawnWorker(island.world, 0, readHomeSpot(0));
    return { ...island, worker };
}

const isEligible = (player: Entity, chore: keyof typeof choreTutorials) =>
    readEligible(player)?.includes(choreTutorials[chore].name) ?? false;

it("points a visitor's taps at a ripe tree, stands down while the worker walks, and ends as the pick is done", async () => {
    const { world, worker } = await openWithWorker();
    //  A second worker stays free, so only the order under way stands the
    //  pointer down.
    spawnWorker(world, 1, readHomeSpot(1));
    const { player: visitor } = join(world, { name: "Bo" });
    setWorldStanding(world, visitor, WorldStanding.Visitor);
    step(world);
    expect(isEligible(visitor, OrderKind.Pick)).toBe(false);

    //  A second ripe tree stays free too.
    ripen(world, limeSocket);
    ripen(world, limeSocket + 1);
    step(world);
    expect(isEligible(visitor, OrderKind.Pick)).toBe(true);

    expect(sendOrder(world, visitor, OrderKind.Pick, limeSocket)).toEqual({
        accepted: true,
    });
    step(world);
    //  The pointer stands down while the worker walks, so the dim lets the
    //  visitor play on, and the pick done ends it and teaches the island.
    expect(isEligible(visitor, OrderKind.Pick)).toBe(false);
    expect(isTutorialCompleted(visitor, choreTutorials[OrderKind.Pick])).toBe(
        false,
    );
    standAt(worker, readTreeStand(limeSocket));
    play(world, 3);
    standAt(worker, westHopperSpot(0));
    play(world, 3);
    expect(isTutorialCompleted(visitor, choreTutorials[OrderKind.Pick])).toBe(
        true,
    );
    expect(isChoreTaught(readHelpers(world), OrderKind.Pick)).toBe(true);
});

it("points at a running press's handle while its spout is empty", async () => {
    const { world } = await openWithWorker();
    const ada = addPlayer(world, { name: "Ada" });
    addCargo(
        requireAuthority(world),
        findHopper(world, { press: 0, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
    step(world, 2);

    expect(isEligible(ada, OrderKind.Hold)).toBe(true);
    expect(isEligible(ada, OrderKind.Carry)).toBe(false);
});

it("stands a chore's pointer down while the player's own islander works, though a worker stands free", async () => {
    const { world } = await openWithWorker();
    const ada = join(world);
    addWorker(requireAuthority(world), ada.character);
    addCargo(
        requireAuthority(world),
        findHopper(world, { press: 0, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
    ripen(world, limeSocket);
    step(world, 2);
    expect(isEligible(ada.player, OrderKind.Hold)).toBe(true);

    //  The pick takes the player's own islander, and the free worker a
    //  tap on the press would send teaches the player nothing.
    expect(sendOrder(world, ada.player, OrderKind.Pick, limeSocket)).toEqual({
        accepted: true,
    });
    step(world);
    expect(isEligible(ada.player, OrderKind.Hold)).toBe(false);
});

it("leaves a crew player's chore undone and the island untaught when the worker the player sent does it", async () => {
    const { world, worker } = await openWithWorker();
    const ada = join(world);
    addWorker(requireAuthority(world), ada.character);
    ripen(world, limeSocket);
    ripen(world, limeSocket + 1);
    step(world);
    //  The player's own islander takes the first pick, so the second
    //  tap sends the worker.
    sendOrder(world, ada.player, OrderKind.Pick, limeSocket);
    expect(
        sendOrder(world, ada.player, OrderKind.Pick, limeSocket + 1),
    ).toEqual({ accepted: true });
    standAt(worker, readTreeStand(limeSocket + 1));
    play(world, 3);
    standAt(worker, westHopperSpot(0));
    play(world, 3);

    expect(
        isTutorialCompleted(ada.player, choreTutorials[OrderKind.Pick]),
    ).toBe(false);
    expect(isChoreTaught(readHelpers(world), OrderKind.Pick)).toBe(false);
});

it("still points a player who joins a taught island at each chore once", async () => {
    const { world } = await openWithWorker();
    teachChores(world, teachableChores);
    ripen(world, limeSocket);
    const bo = addPlayer(world, { name: "Bo" });
    step(world);

    expect(isEligible(bo, OrderKind.Pick)).toBe(true);
});

it("leaves a chore untaught when its player leaves mid-tutorial, for the next player to be shown", async () => {
    const { world } = await openWithWorker();
    ripen(world, limeSocket);
    const ada = addPlayer(world, { name: "Ada" });
    step(world);
    expect(isEligible(ada, OrderKind.Pick)).toBe(true);

    dropPlayer(world, ada);
    step(world);
    expect(isChoreTaught(readHelpers(world), OrderKind.Pick)).toBe(false);

    const bo = addPlayer(world, { name: "Bo" });
    step(world);
    expect(isEligible(bo, OrderKind.Pick)).toBe(true);
});

it("points at the moored boat, not the counter, for bottles a boat that moors first wants", async () => {
    const { world } = await openWithWorker();
    const ada = addPlayer(world, { name: "Ada" });
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 0,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [4, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        Array.from({ length: 4 }, () => ({ cargo: limeJuice })),
    );
    step(world);

    expect(isEligible(ada, OrderKind.Load)).toBe(true);
    expect(isEligible(ada, OrderKind.Carry)).toBe(false);
});

it("points a second player at the boat while the first player's loader works it", async () => {
    const { world } = await openWithWorker();
    spawnWorker(world, 1, readHomeSpot(1));
    const ada = addPlayer(world, { name: "Ada" });
    const bo = addPlayer(world, { name: "Bo" });
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 0,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [8, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        Array.from({ length: 8 }, () => ({ cargo: limeJuice })),
    );
    step(world);
    expect(sendOrder(world, ada, OrderKind.Load)).toEqual({ accepted: true });
    step(world);

    expect(isEligible(bo, OrderKind.Load)).toBe(true);
});

it("points at the carry again after the visitor's carry found its spout emptied", async () => {
    const { world, worker } = await openWithWorker();
    const visitor = addPlayer(world, { name: "Bo" });
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    const fill = () =>
        addCargo(
            requireAuthority(world),
            spout,
            Array.from({ length: 2 }, () => ({ cargo: limeJuice })),
        );
    fill();
    step(world);
    expect(isEligible(visitor, OrderKind.Carry)).toBe(true);

    expect(sendOrder(world, visitor, OrderKind.Carry, 0)).toEqual({
        accepted: true,
    });
    removeCargo(requireAuthority(world), spout, { count: 2 });
    standAt(worker, readSpoutStand(0));
    play(world, 2);
    expect(isTutorialCompleted(visitor, choreTutorials[OrderKind.Carry])).toBe(
        false,
    );

    fill();
    step(world);
    expect(isEligible(visitor, OrderKind.Carry)).toBe(true);
});

it("ends a pick's pointer again on the next pick after the player asks to see the tutorials again", async () => {
    const { world, worker } = await openWithWorker();
    const ada = addPlayer(world, { name: "Ada" });
    const pick = () => {
        ripen(world, limeSocket);
        step(world);
        expect(sendOrder(world, ada, OrderKind.Pick, limeSocket)).toEqual({
            accepted: true,
        });
        standAt(worker, readTreeStand(limeSocket));
        play(world, 3);
        standAt(worker, westHopperSpot(0));
        play(world, 3);
    };
    pick();
    const tutorial = choreTutorials[OrderKind.Pick];
    expect(isTutorialCompleted(ada, tutorial)).toBe(true);

    writeCommand(requireAuthority(world), ada, {
        command: tutorials.commands.reset,
        payload: {},
    });
    step(world, 2);
    expect(isTutorialCompleted(ada, tutorial)).toBe(false);
    pick();
    expect(isTutorialCompleted(ada, tutorial)).toBe(true);
});

it("marks the pointer's thing, then the thing a worker works, and the boat only while a tap or a loader works it", async () => {
    const { world } = await openWithWorker();
    const ada = addPlayer(world, { name: "Ada" });
    ripen(world, limeSocket);
    step(world);
    //  The pointer's own thing, which the page hides while it draws.
    expect(findChoreMarker(world, ada, OrderKind.Pick)).toBe(limeSocket);

    expect(sendOrder(world, ada, OrderKind.Pick, limeSocket)).toEqual({
        accepted: true,
    });
    //  Ada's own order is under way, so a second player sees the marker.
    const bo = addPlayer(world, { name: "Bo" });
    expect(findChoreMarker(world, ada, OrderKind.Pick)).toBe(-1);
    expect(findChoreMarker(world, bo, OrderKind.Pick)).toBe(limeSocket);

    expect(findChoreMarker(world, ada, OrderKind.Load)).toBe(-1);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 0,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [4, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    //  A boat moored before its bottles takes none: a tap there sends
    //  nobody.
    expect(findChoreMarker(world, ada, OrderKind.Load)).toBe(-1);

    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(
        requireAuthority(world),
        spout,
        Array.from({ length: 4 }, () => ({ cargo: limeJuice })),
    );
    expect(findChoreMarker(world, bo, OrderKind.Load)).toBe(0);
    //  A second worker loads them all, and still marks the boat.
    const loader = spawnWorker(world, 1, readSpoutStand(0));
    standAt(loader, readSpoutStand(0));
    expect(sendOrder(world, ada, OrderKind.Load)).toEqual({ accepted: true });
    play(world, 2);
    expect(countCargo(spout)).toBe(0);
    expect(readOrder(loader)?.kind).toBe(OrderKind.Load);
    expect(findChoreMarker(world, bo, OrderKind.Load)).toBe(0);
    //  The boat sails, and the loader walks its bottles to the counter.
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Away,
    });
    step(world);
    expect(readOrder(loader)?.stage).toBe(OrderStage.Sell);
    expect(findChoreMarker(world, bo, OrderKind.Load)).toBe(-1);
});

it("stands no marker for a visitor on an island with no worker, whose tap would send nobody", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const visitor = addPlayer(world, { name: "Bo" });
    ripen(world, limeSocket);
    step(world);
    expect(findChoreMarker(world, visitor, OrderKind.Pick)).toBe(-1);

    spawnWorker(world, 0, readHomeSpot(0));
    step(world);
    expect(findChoreMarker(world, visitor, OrderKind.Pick)).toBe(limeSocket);
});

it("counts a hold once, so a reset mid-hold waits for the next hold", async () => {
    const { world, worker } = await openWithWorker();
    const ada = addPlayer(world, { name: "Ada" });
    const hopper = findHopper(world, { press: 0, side: HopperSide.West })!;
    const hold = () => {
        addCargo(
            requireAuthority(world),
            hopper,
            Array(4).fill({ cargo: lime }),
        );
        step(world, 2);
        expect(sendOrder(world, ada, OrderKind.Hold, 0)).toEqual({
            accepted: true,
        });
        standAt(worker, handleSpot(0));
        play(world, 1);
    };
    const tutorial = choreTutorials[OrderKind.Hold];
    hold();
    expect(isTutorialCompleted(ada, tutorial)).toBe(true);

    writeCommand(requireAuthority(world), ada, {
        command: tutorials.commands.reset,
        payload: {},
    });
    play(world, 1);
    expect(isTutorialCompleted(ada, tutorial)).toBe(false);

    //  The press runs dry and the hold ends; the next hold counts.
    removeCargo(requireAuthority(world), hopper, { count: countCargo(hopper) });
    play(world, 40);
    expect(readOrder(worker)).toBeUndefined();
    hold();
    expect(isTutorialCompleted(ada, tutorial)).toBe(true);
});

//  The walk step: right after the player's first tree, the hand points at
//  the ground beside it, and the player's islander arriving there ends it.

const isWalkEligible = (player: Entity) =>
    readEligible(player)?.includes(walkTutorial.name) ?? false;

it("shows the walk step once the player has planted, and ends it as the player's islander arrives", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    expect(isWalkEligible(ada.player)).toBe(false);

    expect(plant(world, ada.character, 0)).toBe(CommandStatus.Accepted);
    step(world);
    expect(isWalkEligible(ada.player)).toBe(true);

    standAt(ada.character, findWalkSpot(world, ada.player)!);
    step(world, 2);
    expect(isTutorialCompleted(ada.player, walkTutorial)).toBe(true);
    expect(isWalkEligible(ada.player)).toBe(false);
});

it("points at the ground beside the planted tree, where a tap walks rather than selects", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    plant(world, ada.character, 0);
    const [x, , z] = findWalkSpot(world, ada.player)!;
    const [treeX, treeZ] = sockets[0].spot;
    expect(Math.hypot(x - treeX, z - treeZ)).toBeLessThan(treeSpacing);
    expect(findGroundTarget(world, { x, z })).toBeNull();
});

it("holds the pick's pointer back until the walk step ends", async () => {
    const { world } = await openWithWorker();
    const ada = join(world);
    step(world);
    plant(world, ada.character, limeSocket);
    play(world, firstHarvestSeconds + 1);
    expect(readEligible(ada.player)).toEqual([
        walkTutorial.name,
        zoomTutorial.name,
    ]);

    standAt(ada.character, findWalkSpot(world, ada.player)!);
    step(world, 2);
    expect(readEligible(ada.player)).toEqual([
        choreTutorials[OrderKind.Pick].name,
        zoomTutorial.name,
    ]);
});

it("lets the player go straight to the stand after picking without the walk tap", async () => {
    const { world } = await openBareIslandAt(1);
    const { player, character } = join(world);
    addWorker(requireAuthority(world), character);
    step(world);
    expect(plant(world, character, limeSocket)).toBe(CommandStatus.Accepted);
    step(world);
    expect(isWalkEligible(player)).toBe(true);
    wait(world, firstHarvestSeconds + 1);
    expect(sendOrder(world, player, OrderKind.Pick, limeSocket)).toEqual({
        accepted: true,
    });
    step(world);
    expect(isWalkEligible(player)).toBe(false);
    walkThrough(world, character, [
        readTreeStand(limeSocket),
        readTreeStand(limeSocket),
    ]);
    expect(countCargo(character)).toBe(2);
    expect(isTutorialCompleted(player, walkTutorial)).toBe(true);
    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Deposit);
});

it("points a crewmate's walk step beside the sapling the crewmate planted", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    const bo = join(world, { name: "Bo" });
    step(world);
    plant(world, ada.character, 3);
    wait(world, firstHarvestSeconds);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 1000,
    });

    plant(world, bo.character, 0);
    const [x, , z] = findWalkSpot(world, bo.player)!;
    const [treeX, treeZ] = sockets[0].spot;
    expect(Math.hypot(x - treeX, z - treeZ)).toBeLessThan(treeSpacing);
});

it("gives a visitor with no islander no walk step", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    const visitor = addPlayer(world, { name: "Bo" });
    step(world);
    plant(world, ada.character, 0);
    completeTutorial(requireAuthority(world), visitor, plantTutorial);
    step(world);

    expect(isWalkEligible(ada.player)).toBe(true);
    expect(isWalkEligible(visitor)).toBe(false);
});

it("completes the walk step for a player who walks by the movement keys before it shows", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    sendPlayerInput(ada.character, characterInputs.move, { x: 0, y: 1 });
    step(world);
    expect(isTutorialCompleted(ada.player, walkTutorial)).toBe(true);

    plant(world, ada.character, 0);
    step(world);
    expect(isWalkEligible(ada.player)).toBe(false);
});

it("keeps a crewmate's walk step beside the crewmate's own tree as it bears, and ends it only there", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    const bo = join(world, { name: "Bo" });
    step(world);
    //  Ada's tree stands nearest the plots' middle, and has borne.
    plant(world, ada.character, 3);
    const besideAda = findWalkSpot(world, ada.player)!;
    wait(world, firstHarvestSeconds);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 1000,
    });
    //  Bo waits beside Ada's tree, and plants farther out.
    standAt(bo.character, besideAda);
    plant(world, bo.character, 0);
    const shown = findWalkSpot(world, bo.player)!;
    expect(shown).not.toEqual(besideAda);

    wait(world, fruits.lime.growSeconds);
    step(world, 2);
    expect(findWalkSpot(world, bo.player)).toEqual(shown);
    expect(isWalkEligible(bo.player)).toBe(true);

    standAt(bo.character, shown);
    step(world, 2);
    expect(isTutorialCompleted(bo.player, walkTutorial)).toBe(true);
});

it("keeps the walk step beside the player's first tree when the player plants again mid-walk", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 1000,
    });
    expect(plant(world, ada.character, 0)).toBe(CommandStatus.Accepted);
    const shown = findWalkSpot(world, ada.player)!;
    step(world);
    expect(isWalkEligible(ada.player)).toBe(true);

    expect(plant(world, ada.character, 3)).toBe(CommandStatus.Accepted);
    expect(findWalkSpot(world, ada.player)).toEqual(shown);
    standAt(ada.character, shown);
    step(world, 2);
    expect(isTutorialCompleted(ada.player, walkTutorial)).toBe(true);
});

it("points the walk step beside the tree planted after Show tutorials again", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    step(world);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 1000,
    });
    plant(world, ada.character, 0);
    const first = findWalkSpot(world, ada.player)!;
    standAt(ada.character, first);
    step(world, 2);
    expect(isTutorialCompleted(ada.player, walkTutorial)).toBe(true);

    resetTutorials(requireAuthority(world), ada.player);
    stands.delete(ada.character);
    step(world);
    expect(plant(world, ada.character, 3)).toBe(CommandStatus.Accepted);
    expect(findWalkSpot(world, ada.player)).not.toEqual(first);
});

//  An island teaches every player who arrives, a visitor too, and a
//  player who chose Skip tutorials sees no step on any island.

it("points a visitor at a chore the island's owner was already taught", async () => {
    const { world } = await openWithWorker();
    const owner = addPlayer(world, { name: "Owner" });
    setHeldWorld(world, { ownerPlayerId: readPlayerId(owner) });
    setWorldStanding(world, owner, WorldStanding.Owner);
    const visitor = addPlayer(world, { name: "Bo" });
    setWorldStanding(world, visitor, WorldStanding.Visitor);
    completeTutorial(
        requireAuthority(world),
        owner,
        choreTutorials[OrderKind.Pick],
    );
    ripen(world, limeSocket);
    step(world);

    expect(isEligible(visitor, OrderKind.Pick)).toBe(true);
    expect(isEligible(owner, OrderKind.Pick)).toBe(false);
});

it("shows no step to a player who chose Skip tutorials", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const ada = join(world);
    skipTutorials(requireAuthority(world), ada.player);
    step(world, 2);

    expect(readEligible(ada.player)).toEqual([]);
    expect(ada.player.get(TutorialsSkipTrait)?.skipped).toBe(true);
});

//  The whole tutorial walked from a fresh island, as the player meets it:
//  each step shows, every press in its hole does what it asks, the room
//  takes the order, and the step ends.

/** The core frame's eye, which the island's camera opens on. */
const coreEye = new Vector3(1, 51, 68);

/** The canvas the walk presses on, a phone held sideways, in CSS pixels. */
const canvasSize = { width: 800, height: 360 };

/** A camera at the core frame's eye, turned to `hole`'s middle. */
function aimAt({ position }: ChoreHole) {
    const camera = new PerspectiveCamera(
        40,
        canvasSize.width / canvasSize.height,
        0.1,
        500,
    );
    camera.position.copy(coreEye);
    camera.lookAt(...position);
    camera.updateMatrixWorld();
    return camera;
}

/** Rays from `camera` through a grid of points over `circle`, out to
 *  `share` of its radius, and through its rim alone where `share` is past
 *  one. */
function listCircleRays(
    camera: PerspectiveCamera,
    circle: ChoreHoleCircle,
    share: number,
) {
    const rays: Ray[] = [];
    const caster = new Raycaster();
    const steps = 6;
    for (let across = -steps; across <= steps; across++)
        for (let down = -steps; down <= steps; down++) {
            const reach = across * across + down * down;
            if (reach > steps * steps) continue;
            if (share > 1 && reach < steps * steps) continue;
            const x = circle.x + (across / steps) * share * circle.radius;
            const y = circle.y + (down / steps) * share * circle.radius;
            caster.setFromCamera(
                new Vector2(
                    (x / canvasSize.width) * 2 - 1,
                    1 - (y / canvasSize.height) * 2,
                ),
                camera,
            );
            rays.push(caster.ray.clone());
        }
    return rays;
}

/** Checks that `chore`'s step shows `player` alone, that every press in
 *  the hole the overlay draws is the step's and none past the travel a
 *  tap may make from it is,
 *  and sends the step's order, which the room must take. */
function pressStep(world: World, player: PlayerEntity, chore: TeachableChore) {
    //  The zoom hint, due from the first tree on, draws no step of the
    //  engine's, so it never stands beside one.
    expect(
        readEligible(player)?.filter((name) => name !== zoomTutorial.name),
    ).toEqual([choreTutorials[chore].name]);
    const index = findChorePointer(world, player, chore);
    expect(index).toBeGreaterThanOrEqual(0);
    const camera = aimAt(readChoreHole(chore, index));
    const view = { camera, size: canvasSize };
    const circle = readChoreHoleCircle(chore, index, view)!;
    for (const ray of listCircleRays(camera, circle, 0.98))
        expect(findChoreHoleTap(world, player, { chore, ray, ...view })).toBe(
            index,
        );
    const pastRim = (circle.radius + tapTravelPixels + 2) / circle.radius;
    for (const ray of listCircleRays(camera, circle, pastRim))
        expect(findChoreHoleTap(world, player, { chore, ray, ...view })).toBe(
            -1,
        );
    expect(sendOrder(world, player, chore, index)).toEqual({
        accepted: true,
    });
    return index;
}

/** Walks `character` through `spots`, a second at each. */
function walkThrough(world: World, character: Entity, spots: Spot[]) {
    for (const spot of spots) {
        standAt(character, spot);
        play(world, 1);
    }
}

it("lights the bow, sail and pier inside one Load target", () => {
    const size = { width: 1440, height: 900 };
    const camera = new PerspectiveCamera(
        40,
        size.width / size.height,
        0.1,
        500,
    );
    camera.position.set(4, 24, 60);
    camera.lookAt(4, 0, 31);
    camera.updateMatrixWorld();
    const circle = readChoreHoleCircle(OrderKind.Load, 0, { camera, size })!;
    for (const spot of [
        boatLoadSpot,
        calculateDockPoint({ along: 18, across: 4.4, height: 0.55 }),
        calculateDockPoint({ along: 14, across: 4.4, height: 6 }),
    ]) {
        const point = new Vector3(...spot).project(camera);
        const dx = ((1 + point.x) * size.width) / 2 - circle.x;
        const dy = ((1 - point.y) * size.height) / 2 - circle.y;
        expect(Math.hypot(dx, dy)).toBeLessThan(circle.radius);
    }
});

it("walks a fresh island's whole tutorial, every press in each step's hole doing what the step asks", async () => {
    const { world } = await openBareIslandAt(2);
    const ada = join(world);
    addWorker(requireAuthority(world), ada.character);
    step(world);

    //  Plant, then walk beside the tree.
    expect(readEligible(ada.player)).toEqual([plantTutorial.name]);
    expect(plant(world, ada.character, limeSocket)).toBe(
        CommandStatus.Accepted,
    );
    step(world);
    expect(readEligible(ada.player)).toEqual([
        walkTutorial.name,
        zoomTutorial.name,
    ]);
    walkThrough(world, ada.character, [findWalkSpot(world, ada.player)!]);
    expect(isTutorialCompleted(ada.player, walkTutorial)).toBe(true);

    //  Pick the ripe tree, then drop the fruit off at the press's hopper:
    //  the pick's pointer hides while the first fruit waits in the basket,
    //  and the guide points at the press.
    play(world, firstHarvestSeconds + 1);
    const tree = pressStep(world, ada.player, OrderKind.Pick);
    walkThrough(world, ada.character, [
        readTreeStand(tree),
        readTreeStand(tree),
    ]);
    //  The tree ripe again, which a player who had dropped fruit off
    //  before would be pointed back at.
    addCargo(requireAuthority(world), findSocket(world, tree)!, [
        { cargo: lime },
        { cargo: lime },
    ]);
    expect(findChorePointer(world, ada.player, OrderKind.Pick)).toBe(-1);
    expect(findGuideStep(world, ada.player)?.action).toBe(GuideAction.Deposit);
    expect(sendOrder(world, ada.player, OrderKind.Deposit, 0)).toEqual({
        accepted: true,
    });
    walkThrough(world, ada.character, [westHopperSpot(0)]);
    expect(
        isTutorialCompleted(ada.player, choreTutorials[OrderKind.Pick]),
    ).toBe(true);

    //  Hold the running press's handle until it runs dry.
    step(world, 2);
    const press = pressStep(world, ada.player, OrderKind.Hold);
    walkThrough(world, ada.character, [handleSpot(press)]);
    expect(
        isTutorialCompleted(ada.player, choreTutorials[OrderKind.Hold]),
    ).toBe(true);
    for (let second = 0; second < 120 && readOrder(ada.character); second++)
        play(world, 1);
    expect(readOrder(ada.character)).toBeUndefined();

    //  Carry its bottles to the counter.
    step(world, 2);
    pressStep(world, ada.player, OrderKind.Carry);
    walkThrough(world, ada.character, [
        readSpoutStand(press),
        readSpoutStand(press),
        counterStand,
        counterStand,
    ]);
    expect(
        isTutorialCompleted(ada.player, choreTutorials[OrderKind.Carry]),
    ).toBe(true);

    //  Load the boat that moors at the dock the next level opens.
    const authority = requireAuthority(world);
    setTrait(authority, findJuicery(world)!, JuiceryTrait, { level: 3 });
    setTrait(authority, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 0,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [4, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    addCargo(
        authority,
        findPressPart(world, { part: "spout", press })!,
        Array.from({ length: 4 }, () => ({ cargo: limeJuice })),
    );
    //  The dock's stations mount as the level opens it.
    await renderIsland(world);
    step(world, 2);
    pressStep(world, ada.player, OrderKind.Load);
    walkThrough(world, ada.character, [
        readSpoutStand(press),
        readSpoutStand(press),
    ]);
    walkThrough(world, ada.character, [
        boatLoadSpot,
        boatLoadSpot,
        boatLoadSpot,
    ]);

    expect(
        isTutorialCompleted(ada.player, choreTutorials[OrderKind.Load]),
    ).toBe(true);
}, 60_000);

it("plays the first boat from a fresh level 3 to a full load through the tap its pointer names, the guide's line naming the same", async () => {
    const { world } = await openBareIslandAt(3);
    const ada = join(world);
    addWorker(requireAuthority(world), ada.character);
    step(world);
    //  The island's first tree and the walk beside it, as any island
    //  that reached level 3 has them.
    plant(world, ada.character, limeSocket);
    step(world);
    walkThrough(world, ada.character, [findWalkSpot(world, ada.player)!]);
    const authority = requireAuthority(world);
    //  The first boat moors at an empty spout, asking four limes.
    setTrait(authority, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 0,
        arrivesAtSeconds: 1,
        waitLeftSeconds: 300,
        asks: [4, 0, 0, 0],
        loaded: [0, 0, 0, 0],
    });
    const spout = findPressPart(world, { part: "spout", press: 0 })!;
    const readLoaded = () => readTrait(findBoat(world)!, BoatTrait)!.loaded[0];
    const boat = { kind: TapKind.Boat, index: 0 };
    //  The dock's stations mount as the level opens it.
    await renderIsland(world);
    step(world, 2);

    //  Nothing to load yet: neither the hand nor the line names the boat,
    //  whose tap sends nobody and opens its bubble.
    expect(findChorePointer(world, ada.player, OrderKind.Load)).toBe(-1);
    expect(findGuideStep(world, ada.player)?.action).not.toBe(GuideAction.Load);
    expect(findTapOrder(world, boat)).toBeNull();

    //  The press pours the four: the hand and the line both name the boat,
    //  and a tap on the press sells none of them.
    addCargo(
        authority,
        spout,
        Array.from({ length: 4 }, () => ({ cargo: limeJuice })),
    );
    step(world, 2);
    const guide = findGuideStep(world, ada.player);
    expect(guide?.action).toBe(GuideAction.Load);
    expect(guide?.kind === GuideStepKind.Work && guide.marker.target).toEqual(
        boat,
    );
    expect(
        findTapOrder(world, { kind: TapKind.Press, index: 0 })?.kind,
    ).not.toBe(OrderKind.Carry);

    //  Every press in the hole round the boat sends the load.
    expect(pressStep(world, ada.player, OrderKind.Load)).toBe(0);
    //  The hand stands down while the islander works it.
    step(world);
    expect(findChorePointer(world, ada.player, OrderKind.Load)).toBe(-1);
    walkThrough(world, ada.character, [readSpoutStand(0), readSpoutStand(0)]);
    //  The way to the boat passes the counter, which buys none of them.
    standAt(ada.character, counterStand);
    step(world, 30);
    expect(countCargo(ada.character)).toBe(4);
    walkThrough(world, ada.character, [
        boatLoadSpot,
        boatLoadSpot,
        boatLoadSpot,
    ]);
    expect(readLoaded()).toBe(4);
    expect(
        isTutorialCompleted(ada.player, choreTutorials[OrderKind.Load]),
    ).toBe(true);
}, 60_000);

it("shows the zoom hint once the player's first tree is planted, until the player's own zoom, and again after Show tutorials again", async () => {
    const { world } = await openWithWorker();
    const ada = join(world);
    step(world);
    const plant = plantTutorial;
    const isZoomDue = () =>
        readEligible(ada.player)?.includes(zoomTutorial.name) ?? false;
    expect(isZoomDue()).toBe(false);

    completeTutorial(requireAuthority(world), ada.player, plant);
    step(world);
    expect(isZoomDue()).toBe(true);

    //  The page's call as the player zooms.
    const run = readField(ada.player, TutorialsTrait, "run");
    const zoomed = writeCommand(requireAuthority(world), ada.player, {
        command: tutorials.commands.complete,
        payload: { tutorial: zoomTutorial.name, run: run ?? 0 },
    });
    step(world);
    expect(findCommandResult(world, ada.player, zoomed)?.status).toBe(
        CommandStatus.Accepted,
    );
    expect(isTutorialCompleted(ada.player, zoomTutorial)).toBe(true);
    expect(isZoomDue()).toBe(false);

    //  Show tutorials again: the hint waits for the first tree again.
    resetTutorials(requireAuthority(world), ada.player);
    step(world);
    expect(isZoomDue()).toBe(false);
    completeTutorial(requireAuthority(world), ada.player, plant);
    step(world);
    expect(isZoomDue()).toBe(true);
});
