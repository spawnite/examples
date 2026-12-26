import type { Position } from "@spawnite/engine";
import { act } from "react";
import { expect } from "vitest";
import {
    addLinearVelocity,
    CharacterTrait,
    editTrait,
    holdInput,
    InteractChoiceTrait,
    OneShotClipTrait,
    playClip,
    ProductOwnership,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    TalkingTrait,
    TurnTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    quaternionToYaw,
    TransformTrait,
    yawToQuaternion,
} from "@spawnite/engine";
import { countItem } from "@spawnite/engine/inventory";
import {
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
} from "@spawnite/engine/testing";
import {
    BuildStageTrait,
    GatherableKind,
    GatherableMachine,
    GatherableTrait,
    readVillagerDay,
    VillagerTrait,
} from "../../src/kits/diorama-village";
import { SwingAct } from "../../src/kits/diorama-village/characters";
import { wrapTurn } from "../../src/kits/diorama-village/schedule";
import { harbourDayPlaces, jobHours, smithDay } from "../../src/farm/days";
import {
    craftStreetRules,
    findCraftStreet,
    forgeOffers,
} from "../../src/farm/craftStreet";
import { farm } from "../../src/farm/farm.plugin";
import {
    ForgeRefusal,
    ForgeTrait,
    forgeTool,
    splashWideCan,
} from "../../src/farm/forge";
import { FarmItem } from "../../src/farm/items";
import {
    horseArrivalSeconds,
    horses,
    isMounted,
} from "../../src/farm/horse.plugin";
import {
    isTended,
    isThirsty,
    PlotMachine,
    PlotTrait,
    WateredTrait,
} from "../../src/farm/plot";
import { OrderTrait } from "@spawnite/engine/orders";
import { type SavedLand } from "../../src/farm/save";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { QuayHandLoadTrait } from "../../src/farm/quay";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { villagePlaces } from "../../src/maps/villagePlaces";
import {
    findAt,
    findSavedLand,
    give,
    it,
    openSavedHarbour,
    openVillage,
    press,
    pressFromPath,
    readCoins,
    readPosition,
    readSwingStand,
    readRecord,
    standAt,
    stepStanding,
    swingSeconds,
    type Farmyard,
} from "./farmyard";
import { ForgeTool, ForgedTrait, isForged } from "../../src/farm/forged";
import { addTrait, setTrait } from "../writes";

//  The smith's forge on the harbour's craft street: each of its three
//  tools forged once for the mine's ore and coins at the anvil, in the
//  shops' hours, and what each changes where the player works.

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

/** Stands the clock at `hour`. */
function setHour({ farm: game }: Pick<Farmyard, "farm">, hour: number) {
    setTimeOfDay(requireAuthority(game.world), hour);
    stepSeconds(game, 0.1);
}

/** The harbour with its street built outright, at ten in the morning. */
async function openBuiltStreet(scene: Parameters<typeof openSavedHarbour>[0]) {
    const yard = await openSavedHarbour(scene, null);
    const street =
        findCraftStreet(yard.farm.world) ?? expect.unreachable("no street");
    setTrait(requireAuthority(yard.farm.world), street, BuildStageTrait, {
        stage: craftStreetRules.buildStages,
    });
    setHour(yard, 10);
    await act(async () => undefined);
    return yard;
}

/** Where the player stands at the anvil, on the lane before it. */
const atAnvil: Position = [
    harbourPlaces.forgeAnvil[0] - 0.5,
    1.5,
    harbourPlaces.forgeAnvil[2],
];

/** Sends the player's forging of `tool`, as the forge's panel does, and
 *  lets it land. */
function sendForge(yard: Yard, tool: ForgeTool) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.forgeTool,
        payload: { tool },
    });
    stepSeconds(yard.farm, swingSeconds);
}

/** The refusal a forging of `tool` meets now, or null where it forges. */
const tryForge = (yard: Yard, tool: ForgeTool) =>
    runAuthoritativeSystemForTest(
        {
            world: yard.farm.world,
            step: (steps = 1) =>
                stepSeconds(yard.farm, steps / readTickRate(yard.farm.world)),
        },
        (step) => forgeTool(step, { buyer: yard.character, tool }),
    );

const pickaxe = forgeOffers[ForgeTool.Pickaxe];

/** Garrick, the smith, on the built street. */
function findSmith({ farm: game }: Pick<Farmyard, "farm">): Entity {
    const smith = game.world
        .query(VillagerTrait)
        .find((entity) => readVillagerDay(entity)?.schedule === smithDay.name);
    return smith ?? expect.unreachable("no smith on the street");
}

/** Radians within which a strike faces the forge stop's way. */
const facingTolerance = 0.05;

/** The hammer strikes `smith` starts over `seconds`, or until
 *  `afterArrivalSeconds` past the step he walks into a stop where it is
 *  given, those he starts while he walks his day rather than keeping a
 *  stop, and those that face another way than the forge stop's. */
function countStrikes(
    { farm: game }: Pick<Farmyard, "farm">,
    smith: Entity,
    seconds: number,
    afterArrivalSeconds = Infinity,
) {
    const tick = 1 / readTickRate(game.world);
    const anvilYaw = harbourDayPlaces.forge.facingRadians ?? 0;
    let strikes = 0;
    let walkingStrikes = 0;
    let turnedStrikes = 0;
    let plays = smith.get(OneShotClipTrait)?.plays ?? 0;
    let endAt = seconds;
    let hasWalked = false;
    for (let at = 0; at < endAt; at += tick) {
        stepSeconds(game, tick);
        const isAtStop = !!readVillagerDay(smith)?.isAtScheduledStop;
        if (!isAtStop) hasWalked = true;
        else if (hasWalked && endAt === seconds)
            endAt = Math.min(seconds, at + afterArrivalSeconds);
        const clip = smith.get(OneShotClipTrait);
        if (!clip || clip.plays === plays) continue;
        plays = clip.plays;
        if (clip.name !== SwingAct.Build) continue;
        strikes += 1;
        if (!readVillagerDay(smith)?.isAtScheduledStop) walkingStrikes += 1;
        const rotation =
            smith.get(TransformTrait)?.rotation ??
            expect.unreachable("no smith's turn");
        const yaw = quaternionToYaw(rotation);
        if (Math.abs(wrapTurn(yaw - anvilYaw)) > facingTolerance)
            turnedStrikes += 1;
    }
    return { strikes, walkingStrikes, turnedStrikes };
}

/** Steps until `smith` keeps his stop, stood there as he sets out. The
 *  walks the cases read are `countStrikes`', and stay live. */
const waitAtStop = (yard: Pick<Farmyard, "farm">, smith: Entity) =>
    stepStanding(
        yard,
        smith,
        () => !!readVillagerDay(smith)?.isAtScheduledStop,
        90,
    );

it("hammers at the forge on a loop while the forge works", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    waitAtStop(yard, smith);
    expect(readVillagerDay(smith)?.place).toBe("forge");

    const { strikes, walkingStrikes } = countStrikes(yard, smith, 8);

    //  A strike, then a breath of 1.2 to 2.2 s, as every work loop.
    expect(strikes).toBeGreaterThanOrEqual(3);
    expect(walkingStrikes).toBe(0);
}, 60_000);

it("puts the hammer down for the noon hour and his walk to lunch, and takes it up after", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    waitAtStop(yard, smith);

    setHour(yard, jobHours.noon + 0.02);
    expect(countStrikes(yard, smith, 10).strikes).toBe(0);

    setHour(yard, jobHours.afterNoon + 0.02);
    const back = countStrikes(yard, smith, 60, 5);
    expect(back.walkingStrikes).toBe(0);
    expect(back.strikes).toBeGreaterThan(0);
    //  Arrived from the square's side, he still strikes facing the anvil.
    expect(back.turnedStrikes).toBe(0);
}, 90_000);

it("strikes nothing on his walk to the anvil at the morning's start", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    setHour(yard, jobHours.start - 1);
    waitAtStop(yard, smith);
    expect(countStrikes(yard, smith, 3).strikes).toBe(0);

    setHour(yard, jobHours.start + 0.01);
    const morning = countStrikes(yard, smith, 60, 5);

    expect(morning.walkingStrikes).toBe(0);
    expect(morning.strikes).toBeGreaterThan(0);
    //  Arrived from the inn's side, he still strikes facing the anvil.
    expect(morning.turnedStrikes).toBe(0);
}, 90_000);

/** Steps until `smith` starts a strike, and returns its play. */
function waitForStrike({ farm: game }: Pick<Farmyard, "farm">, smith: Entity) {
    const before = smith.get(OneShotClipTrait)?.plays ?? 0;
    stepUntil(game, () => smith.get(OneShotClipTrait)?.plays !== before, {
        maxSeconds: 10,
    });
    const strike =
        smith.get(OneShotClipTrait) ?? expect.unreachable("no strike");
    expect(strike.name).toBe(SwingAct.Build);
    return strike;
}

it.for([jobHours.noon, jobHours.end])(
    "stops a strike under way on the tick the forge's hours end at %s, before he moves, and starts none after",
    { timeout: 60_000 },
    async (closing, { scene }) => {
        const yard = await openBuiltStreet(scene);
        const smith = findSmith(yard);
        setHour(yard, closing - 0.5);
        waitAtStop(yard, smith);
        const strike = waitForStrike(yard, smith);

        //  The hour ends during the strike's raise.
        setTimeOfDay(requireAuthority(yard.farm.world), closing);
        const stand = { ...readPosition(smith) };
        stepUntil(
            yard.farm,
            () => (smith.get(OneShotClipTrait)?.stopAtSeconds ?? 0) > 0,
            { maxSeconds: 0.2 },
        );

        //  Stopped where he stood, before any walk off: a held smith
        //  finishes no strike at a shut forge.
        const clip = smith.get(OneShotClipTrait);
        expect(clip?.plays).toBe(strike.plays);
        expect(clip?.stopAtSeconds).toBeGreaterThan(0);
        const at = readPosition(smith);
        expect(Math.hypot(at.x - stand.x, at.z - stand.z)).toBeLessThan(0.05);
        expect(countStrikes(yard, smith, 10).strikes).toBe(0);
    },
);

it("leaves a play another system starts on him, of the same clip, when the forge's hours end", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    setHour(yard, jobHours.noon - 0.5);
    waitAtStop(yard, smith);
    waitForStrike(yard, smith);
    const { world } = yard.farm;
    //  A game's own hammer play over the loop's, as a sale's would.
    const own = playClip(requireAuthority(world), smith, SwingAct.Build);

    setTimeOfDay(requireAuthority(world), jobHours.noon);
    stepSeconds(yard.farm, 0.1);

    const clip = smith.get(OneShotClipTrait);
    expect(clip?.plays).toBe(own);
    expect(clip?.stopAtSeconds).toBe(0);
}, 60_000);

it("stops the loop's strike as the hours end while a talk holds his routine", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    setHour(yard, jobHours.noon - 0.5);
    waitAtStop(yard, smith);
    const strike = waitForStrike(yard, smith);
    const { world } = yard.farm;
    addTrait(requireAuthority(world), smith, TalkingTrait);

    setTimeOfDay(requireAuthority(world), jobHours.noon);
    stepSeconds(yard.farm, 0.1);

    const clip = smith.get(OneShotClipTrait);
    expect(clip?.plays).toBe(strike.plays);
    expect(clip?.stopAtSeconds).toBeGreaterThan(0);
}, 60_000);

it("ends a turn away he was making when he strikes, though he already faces his post", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    waitAtStop(yard, smith);
    const { world } = yard.farm;
    const tick = 1 / readTickRate(world);
    const postYaw = harbourDayPlaces.forge.facingRadians ?? 0;
    let plays = smith.get(OneShotClipTrait)?.plays ?? 0;
    let strikes = 0;
    let turnsLeft = 0;
    for (let at = 0; at < 8; at += tick) {
        //  Facing his post, but a long turn away under way.
        const authority = requireAuthority(world);
        yawToQuaternion(
            postYaw,
            editTrait(authority, smith, TransformTrait).rotation,
        );
        const turn = editTrait(authority, smith, TurnTrait);
        yawToQuaternion(postYaw + Math.PI / 2, turn.target);
        turn.turnSecondsLeft = 3;
        stepSeconds(yard.farm, tick);
        const clip = smith.get(OneShotClipTrait);
        if (!clip || clip.plays === plays) continue;
        plays = clip.plays;
        strikes += 1;
        if ((smith.get(TurnTrait)?.turnSecondsLeft ?? 0) > 0) turnsLeft += 1;
    }
    expect(strikes).toBeGreaterThanOrEqual(2);
    expect(turnsLeft).toBe(0);
}, 60_000);

it("keeps a push he takes on the tick he turns to strike", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const smith = findSmith(yard);
    waitAtStop(yard, smith);
    const { world } = yard.farm;
    const tick = 1 / readTickRate(world);
    let plays = smith.get(OneShotClipTrait)?.plays ?? 0;
    let strikes = 0;
    let pushedStrikes = 0;
    //  A light shove each tick, side to side, so he stays at his stop.
    for (let at = 0; at < 8; at += tick) {
        const side = Math.round(at / tick) % 2 === 0 ? 0.4 : -0.4;
        addLinearVelocity(requireAuthority(world), smith, {
            x: side,
            y: 0,
            z: 0,
        });
        stepSeconds(yard.farm, tick);
        const clip = smith.get(OneShotClipTrait);
        if (!clip || clip.plays === plays) continue;
        plays = clip.plays;
        strikes += 1;
        const push = smith.get(CharacterTrait)?.externalVelocity;
        if (push && Math.hypot(push.x, push.z) > 0) pushedStrikes += 1;
    }
    expect(strikes).toBeGreaterThanOrEqual(2);
    expect(pushedStrikes).toBe(strikes);
}, 60_000);

it("forges a tool at the anvil for its ore and coins, once", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    give(
        yard,
        { [FarmItem.CopperOre]: pickaxe.copperOre + 1 },
        pickaxe.coins + 5,
    );
    await standAt(yard, atAnvil);

    sendForge(yard, ForgeTool.Pickaxe);

    expect(isForged(yard.farm.world, ForgeTool.Pickaxe)).toBe(true);
    expect(isForged(yard.farm.world, ForgeTool.Axe)).toBe(false);
    expect(countItem(yard.character, FarmItem.CopperOre)).toBe(1);
    expect(readCoins(yard)).toBe(5);
    give(yard, { [FarmItem.CopperOre]: pickaxe.copperOre }, pickaxe.coins);
    expect(tryForge(yard, ForgeTool.Pickaxe)).toBe(ForgeRefusal.Forged);
    expect(countItem(yard.character, FarmItem.CopperOre)).toBe(
        pickaxe.copperOre + 1,
    );
}, 60_000);

it("gets a rider off at the anvil, so the forging's handover plays on foot", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    give(yard, { [FarmItem.CopperOre]: pickaxe.copperOre }, pickaxe.coins);
    await standAt(yard, atAnvil);
    setOwnedProductsForTest(yard.farm.world, yard.player, {
        horse: ProductOwnership.Bought,
    });
    holdInput(yard.farm, horses.inputs.ride, true);
    stepSeconds(yard.farm, 0.05);
    holdInput(yard.farm, horses.inputs.ride, false);
    stepSeconds(yard.farm, horseArrivalSeconds);
    const mounted = isMounted(yard.character);

    sendForge(yard, ForgeTool.Pickaxe);

    expect(mounted).toBe(true);
    expect(isForged(yard.farm.world, ForgeTool.Pickaxe)).toBe(true);
    expect(isMounted(yard.character)).toBe(false);
}, 60_000);

/** Spots beside the anvil's stump on either flank, round it from the
 *  lane toward the smith, where the farmer's body stands clear of every
 *  solid and about a metre from Garrick. */
const besideTheSmith: Position[] = [
    [
        harbourPlaces.forgeAnvil[0] + 1.02,
        1.5,
        harbourPlaces.forgeAnvil[2] - 0.6,
    ],
    [
        harbourPlaces.forgeAnvil[0] + 1.02,
        1.5,
        harbourPlaces.forgeAnvil[2] + 0.6,
    ],
];

/** Whether the player's press would choose the forge's anvil now. */
const isAtAnvil = ({ player }: Pick<Yard, "player">) =>
    !!player.get(InteractChoiceTrait)?.interactable?.has(ForgeTrait);

it("opens the anvil to a farmer on the lane before it, and neither its card nor a forging to one round its stump beside the smith", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const axe = forgeOffers[ForgeTool.Axe];
    give(yard, { [FarmItem.CopperOre]: axe.copperOre }, axe.coins);
    for (const spot of besideTheSmith) {
        await standAt(yard, spot);
        expect(isAtAnvil(yard), JSON.stringify(spot)).toBe(false);
        expect(tryForge(yard, ForgeTool.Axe)).toBe(ForgeRefusal.TooFar);
    }
    expect(countItem(yard.character, FarmItem.CopperOre)).toBe(axe.copperOre);
    expect(readCoins(yard)).toBe(axe.coins);

    await standAt(yard, atAnvil);
    expect(isAtAnvil(yard)).toBe(true);
    expect(tryForge(yard, ForgeTool.Axe)).toBeNull();
}, 60_000);

it("refuses a forging before the street stands, in the smith's noon hour, away from the anvil, or short of its ore or coins, taking nothing", async ({
    scene,
}) => {
    const shut = await openSavedHarbour(scene, null);
    setHour(shut, 10);
    give(shut, { [FarmItem.CopperOre]: 50 }, 5000);
    await standAt(shut, atAnvil);
    expect(tryForge(shut, ForgeTool.Axe)).toBe(ForgeRefusal.StreetShut);
    await shut.farm.unmount();

    const yard = await openBuiltStreet(scene);
    const axe = forgeOffers[ForgeTool.Axe];
    give(yard, { [FarmItem.CopperOre]: axe.copperOre - 1 }, axe.coins - 1);
    await standAt(yard, atAnvil);
    expect(tryForge(yard, ForgeTool.Axe)).toBe(ForgeRefusal.ShortCopperOre);
    expect(readCoins(yard)).toBe(axe.coins - 1);

    give(yard, { [FarmItem.CopperOre]: 1 });
    expect(tryForge(yard, ForgeTool.Axe)).toBe(ForgeRefusal.ShortCoins);
    expect(countItem(yard.character, FarmItem.CopperOre)).toBe(axe.copperOre);

    give(yard, {}, 1);
    setHour(yard, 12.5);
    expect(tryForge(yard, ForgeTool.Axe)).toBe(ForgeRefusal.SmithAway);
    setHour(yard, 10);
    await standAt(yard, [atAnvil[0] - 4, atAnvil[1], atAnvil[2]]);
    expect(tryForge(yard, ForgeTool.Axe)).toBe(ForgeRefusal.TooFar);
    expect(countItem(yard.character, FarmItem.CopperOre)).toBe(axe.copperOre);
    expect(readCoins(yard)).toBe(axe.coins);
    expect(isForged(yard.farm.world, ForgeTool.Axe)).toBe(false);
}, 60_000);

/** Swings at `oak` from its south `times`, a player's pace. */
async function swingAt(yard: Yard, oak: Entity, times: number) {
    await standAt(yard, readSwingStand(oak));
    for (let index = 0; index < times; index++) {
        if (index > 0) stepSeconds(yard.farm, swingSeconds);
        press(yard, oak);
    }
}

it("fells an oak in two swings with the forged axe, where the starting one takes four", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const [first, second] = [...yard.farm.world.query(GatherableTrait)].filter(
        (entity) => entity.get(GatherableTrait)?.kind === GatherableKind.Tree,
    );
    if (!first || !second) throw new Error("no oaks on the harbour");

    await swingAt(yard, first, 2);
    expect(first.get(GatherableTrait)?.hits).toBe(2);
    expect(GatherableMachine.read(first).value).toBe("whole");

    setTrait(requireAuthority(yard.farm.world), yard.farm.world, ForgedTrait, {
        tools: [ForgeTool.Axe],
    });
    stepSeconds(yard.farm, swingSeconds);
    await swingAt(yard, second, 2);
    expect(GatherableMachine.read(second).value).toBe("depleted");
    expect(countItem(yard.character, FarmItem.Wood)).toBeGreaterThan(0);
}, 60_000);

/** Presses `plot` from its path until it stands sown and growing. */
async function sowPlot(yard: Farmyard, plot: Entity) {
    for (let press = 0; press < 3 && !isGrowing(plot); press++) {
        stepSeconds(yard.farm, swingSeconds);
        await pressFromPath(yard, plot);
    }
    stepSeconds(yard.farm, 0.2);
    expect(isGrowing(plot)).toBe(true);
}

const isGrowing = (plot: Entity) =>
    !!plot.get(PlotTrait)?.waitStartAtSeconds &&
    !plot.has(PlotMachine.is.tilled) &&
    !plot.has(PlotMachine.is.fallow);

it("waters the plots within reach of the one poured on with the wide can, a tended one among them and none past it, and that one alone without it", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    //  The middle plot's soil lies 3 m from the first's; the south plot's
    //  about 4.2 m off, past the reach.
    const [, besidePlace, farPlace] = villagePlaces.plots;
    const beside =
        findAt(yard.farm, PlotTrait, besidePlace.position) ??
        expect.unreachable("no plot beside the first");
    await sowPlot(yard, yard.plot);
    await sowPlot(yard, beside);
    const far =
        findAt(yard.farm, PlotTrait, farPlace.position) ??
        expect.unreachable("no south plot");
    await sowPlot(yard, far);

    stepSeconds(yard.farm, swingSeconds);
    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 0.1);
    expect(yard.plot.get(WateredTrait)?.state).toBe(
        yard.plot.get(PlotTrait)?.state,
    );
    expect(beside.get(WateredTrait)?.state ?? null).toBeNull();
    const before = beside.get(PlotTrait)?.waitStartAtSeconds;

    //  With the forged can, the same pour reaches the plots beside.
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, ForgedTrait, {
        tools: [ForgeTool.WateringCan],
    });
    //  A hand tends the plot beside, so the player's own press waters it
    //  not; the forged can's splash from the poured plot still does. The
    //  hand's order and the splash stand in one step.
    expect(isThirsty(beside)).toBe(true);
    expect(isThirsty(far)).toBe(true);
    runAuthoritativeSystemForTest(
        {
            world: yard.farm.world,
            step: (steps = 1) =>
                stepSeconds(yard.farm, steps / readTickRate(yard.farm.world)),
        },
        (step) => {
            yard.farm.world.spawn(
                OrderTrait({ kind: "forge-test-tending", station: beside }),
            );
            expect(isTended(step.world, beside)).toBe(true);
            splashWideCan(step, yard.plot);
        },
    );
    expect(beside.get(WateredTrait)?.state).toBe(beside.get(PlotTrait)?.state);
    expect(beside.get(PlotTrait)?.waitStartAtSeconds).toBeLessThan(
        before ?? Infinity,
    );
    expect(far.get(WateredTrait)?.state ?? null).toBeNull();

    //  A player's own pour runs the splash through the farm's system: a
    //  press on the south plot waters the middle one, 3 m off, once its
    //  stage takes water again.
    setTrait(requireAuthority(yard.farm.world), beside, WateredTrait, {
        state: null,
    });
    expect(isThirsty(beside)).toBe(true);
    stepSeconds(yard.farm, swingSeconds);
    await pressFromPath(yard, far);
    stepSeconds(yard.farm, 0.1);
    //  A watering marks the stage it sped, which may have run on since.
    expect(far.get(WateredTrait)?.state ?? null).not.toBeNull();
    expect(beside.get(WateredTrait)?.state ?? null).not.toBeNull();
}, 150_000);

it("keeps the tools forged through a save", async ({ scene }) => {
    const yard = await openBuiltStreet(scene);
    const can = forgeOffers[ForgeTool.WateringCan];
    give(yard, { [FarmItem.CopperOre]: can.copperOre }, can.coins);
    await standAt(yard, atAnvil);
    sendForge(yard, ForgeTool.WateringCan);
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, GuideTrait, {
        step: GuideStep.OpenHill,
    });
    setTrait(
        requireAuthority(yard.farm.world),
        yard.farm.world,
        QuayHandLoadTrait,
        { isShipLoadedByHand: true },
    );
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const land = findSavedLand(record) as SavedLand | null;
    expect(land?.forged).toEqual([ForgeTool.WateringCan]);
    expect(land?.isMouthSeamMined).toBe(false);

    const back = await openSavedHarbour(scene, record);
    expect(isForged(back.farm.world, ForgeTool.WateringCan)).toBe(true);
}, 120_000);
