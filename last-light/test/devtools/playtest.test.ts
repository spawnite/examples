// @vitest-environment node
import { expect, it, onTestFinished } from "vitest";
import {
    findNearestSignalSite,
    readLiveSignals,
    readSignalWait,
} from "../../src/map/signals.plugin";
import {
    createGameWorld,
    createQuery,
    DayClockTrait,
    destroy,
    findCommandResult,
    findTimeOfDay,
    InteractChoiceTrait,
    InteractTrait,
    InvulnerableTrait,
    measureLength,
    readConditionsHold,
    readInteractCenter,
    requireAuthority,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { ChestTrait } from "../../src/home/traits";
import { core, coreGame, sendCommand } from "@spawnite/engine";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import {
    createDevtoolsActionContext,
    dropPlayer,
    rejoinPlayer,
    removePlayer,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    addItem,
    closeStorage,
    countItem,
    countItemSpace,
    StorageSessionTrait,
} from "@spawnite/engine/inventory";
import { Band, readBand } from "../../src/gathering/bands";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import {
    cycleSeconds,
    NightPhase,
    nightSeconds,
    readCycleClock,
    readCycleSecond,
} from "../../src/night/clock";
import { readSunDegrees } from "../../src/night/sunHeight";
import { GunCheckStage, WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { stages, StandInTrait } from "../../src/weapons/check";
import { playtest } from "../../src/devtools/playtest.plugin";
import { healLoad } from "../../src/devtools/kit";
import { HealItem } from "../../src/deep/heals";
import { countRoundsInBag } from "../../src/weapons/rules";
import {
    findPlaytestPlace,
    PlaytestCreature,
    PlaytestFuel,
    PlaytestGift,
    PlaytestPlace,
    PlaytestRefusal,
    readYaw,
} from "../../src/devtools/playtest";
import { playtestActions } from "../../src/devtools/playtestActions";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { GroupTrait } from "../../src/group/group";
import { Spark } from "../../src/lantern/sparks";
import { HealthTrait, readPlayerId, setTrait } from "@spawnite/engine/core";
import { spawnTestGroup, spawnTestLantern } from "../group/fixtures";
import { reservationRadius } from "../../src/lantern/land";
import {
    FuelWarning,
    LanternTrait,
    lastWarningSeconds,
    lowFuelShare,
    readLanternLight,
    readTankSeconds,
} from "../../src/lantern/lantern";
import {
    Material,
    NodeKind,
    readMaterialStack,
    readRiseCost,
    Tool,
    ToolItem,
} from "../../src/gathering/resources";
import {
    GatherSitesTrait,
    readWorldScatter,
} from "../../src/gathering/scatter";
import { readMaterials } from "../../src/gathering/materials";
import { NodeStatesTrait } from "../../src/gathering/nodes";
import { isWithinSwingReach } from "../../src/gathering/bite";
import { readBarkRadius } from "../../src/gathering/forestSites";
import { openDeepNight } from "../deep/nightScene";
import { openDeep } from "../deep/scene";
import { pvpCache, roadPosts, sulfurWorkings } from "../../src/landmarks/sites";

//  Last Light's gameplay testing: the creator's own commands the devtools'
//  Play tools send from a button each, answered on the world that decides.

/** The forest edge at dusk, with Ada joined as the game's creator. */
async function openAsCreator() {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "forest-edge",
    });
    const joined = scene.join("ada", 0, 0);
    setCreatorClaim(scene.world, joined.player, true);
    scene.step(0.5);
    return { scene, ...joined };
}

/** Sends `handle` with `payload`, steps, and reads the settled result. */
async function sendAndStep<Result>(
    scene: Awaited<ReturnType<typeof openAsCreator>>["scene"],
    sent: Promise<Result>,
) {
    scene.step(0.1);
    return await sent;
}

it("gives a gun with its rounds, in place of its family's other gun", async () => {
    const { scene, character } = await openAsCreator();

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.give, {
            gift: PlaytestGift.DoubleActionRevolver,
        }),
    );

    expect(result).toMatchObject({ status: "accepted" });
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(1);
    expect(countItem(character, WeaponId.Revolver)).toBe(0);
    expect(
        countItem(character, "revolver-charcoal-rounds"),
    ).toBeGreaterThanOrEqual(12);
    for (const gift of [
        PlaytestGift.BlackwoodRevolver,
        PlaytestGift.HeartwoodRevolver,
    ]) {
        //  Past the command's rate, which refuses a gift sent at once.
        scene.step(1);
        const refit = await sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.give, { gift }),
        );
        expect(refit, gift).toMatchObject({ status: "accepted" });
    }
    expect(countItem(character, WeaponId.HeartwoodRevolver)).toBe(1);
    expect(countItem(character, WeaponId.BlackwoodRevolver)).toBe(0);
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(0);
}, 30_000);

/** An action context whose sends reach `scene`'s world, each followed by
 *  a step, as a page's would. */
function sendInScene(
    scene: Awaited<ReturnType<typeof openAsCreator>>["scene"],
): DevtoolsActionContext {
    return createDevtoolsActionContext(scene.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(scene.world, handle, payload, ...options);
            scene.step(0.6);
            return sent;
        },
    });
}

/** Whether every day clock of `world` runs. */
function isClockRunning(
    world: Awaited<ReturnType<typeof openAsCreator>>["scene"]["world"],
) {
    return world
        .query(DayClockTrait)
        .every((clock) => clock.get(DayClockTrait)?.pausedAtSeconds === null);
}

it("takes a stand check's hour from a hold that stands, gives the clock back running on Clear, and clears the check as the page drops", async () => {
    const { scene, player } = await openAsCreator();
    const context = sendInScene(scene);

    await findAction("Hour: night").run(context);
    await findAction("Stand check: rifle range").run(context);
    expect(findTimeOfDay(scene.world)).toBeCloseTo(
        stages[GunCheckStage.RifleRange].hour,
        1,
    );
    await findAction("Stand check: clear").run(context);
    expect(readConditionsHold(scene.world)?.startHour).toBeUndefined();
    expect(isClockRunning(scene.world)).toBe(true);

    await findAction("Stand check: start rim").run(context);
    expect(isClockRunning(scene.world)).toBe(false);
    //  The stand-ins gone, as killed ones go: the clock is still the
    //  check's.
    for (const standIn of scene.world.query(createQuery(StandInTrait)))
        destroy(requireAuthority(scene.world), standIn);
    scene.step(0.1);
    dropPlayer(scene.world, player);
    scene.step(0.1);

    expect(isClockRunning(scene.world)).toBe(true);
}, 60_000);

it("gives the gun into a full bag and the rounds the bag has room for", async () => {
    const { scene, character } = await openAsCreator();
    addItem(requireAuthority(scene.world), character, {
        item: "revolver-charcoal-rounds",
        count: 5000,
    });

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.give, {
            gift: PlaytestGift.Rifle,
        }),
    );

    expect(result).toMatchObject({
        status: "accepted",
        value: { isHeld: true, rounds: 0 },
    });
    expect(countItem(character, WeaponId.Rifle)).toBe(1);
    expect(countItem(character, "rifle-charcoal-rounds")).toBe(0);
}, 30_000);

it("clears a stand check whose creator leaves on purpose, and runs the clock again", async () => {
    const { scene, player } = await openAsCreator();
    await findAction("Stand check: start rim").run(sendInScene(scene));
    expect(isClockRunning(scene.world)).toBe(false);

    removePlayer(scene.world, player);
    scene.step(0.1);

    expect(scene.world.query(createQuery(StandInTrait))).toHaveLength(0);
    expect(isClockRunning(scene.world)).toBe(true);
}, 30_000);

it("runs the clock again once a hold that stood over the check's creator going is gone", async () => {
    const { scene, player } = await openAsCreator();
    const context = sendInScene(scene);
    await findAction("Stand check: start rim").run(context);
    await context.send(core.commands.holdTimeOfDay, {
        hour: 12,
        running: false,
    });

    //  The headless world keeps the hold through the drop, as a room
    //  keeps another creator's.
    dropPlayer(scene.world, player);
    scene.step(0.1);
    expect(isClockRunning(scene.world)).toBe(false);
    rejoinPlayer(scene.world, player);
    await context.send(core.commands.releaseTimeOfDay, {});

    expect(isClockRunning(scene.world)).toBe(true);
}, 30_000);

it("gives the hatchet", async () => {
    const { scene, character } = await openAsCreator();

    await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.give, {
            gift: PlaytestGift.Hatchet,
        }),
    );

    expect(countItem(character, "axe")).toBeGreaterThanOrEqual(1);
}, 30_000);

it("gives a stack of wood on top of what the bag holds, and says so where the bag takes only part", async () => {
    const { scene, character } = await openAsCreator();
    const stack = readMaterialStack(Material.Wood);
    const give = () =>
        sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.give, {
                gift: PlaytestGift.Wood,
            }),
        );
    const before = countItem(character, Material.Wood);

    expect(await give()).toMatchObject({ value: { isHeld: true } });
    expect(countItem(character, Material.Wood)).toBe(before + stack);

    //  Room for less than a stack: the bag takes what fits.
    addItem(requireAuthority(scene.world), character, {
        item: Material.Wood,
        count: countItemSpace(character, Material.Wood) - 1,
    });
    //  Past the pace the room holds a page's commands to.
    scene.step(1);
    expect(await give()).toMatchObject({ value: { isHeld: false } });
}, 30_000);

it("makes the creator's character invulnerable and back, and lets it go as the page drops", async () => {
    const { scene, player, character } = await openAsCreator();

    await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.invulnerable, {
            on: true,
        }),
    );
    expect(character.has(InvulnerableTrait)).toBe(true);
    await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.invulnerable, {
            on: false,
        }),
    );
    expect(character.has(InvulnerableTrait)).toBe(false);

    await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.invulnerable, {
            on: true,
        }),
    );
    dropPlayer(scene.world, player);
    scene.step(0.1);

    expect(character.has(InvulnerableTrait)).toBe(false);
}, 30_000);

const creatures = createQuery(StandInTrait, ShadeTrait, TransformTrait);

it("spawns a creature of a kind at a distance ahead, which the stand check's clear takes away", async () => {
    const { scene, character } = await openAsCreator();

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.spawnCreature, {
            creature: PlaytestCreature.Heavy,
            distance: 20,
            count: 1,
            isRing: false,
        }),
    );

    expect(result).toMatchObject({ status: "accepted" });
    const [breaker] = scene.world.query(creatures);
    if (!breaker) throw new Error("The command spawned no creature.");
    expect(breaker.get(ShadeTrait)?.kind).toBe(ShadeKind.Breaker);
    const from = character.get(TransformTrait)!.position;
    const at = breaker.get(TransformTrait)!.position;
    expect(Math.hypot(at.x - from.x, at.z - from.z)).toBeCloseTo(20, 0);

    await sendAndStep(
        scene,
        sendCommand(scene.world, arms.commands.standCheck, {
            stage: GunCheckStage.Clear,
        }),
    );
    expect(scene.world.query(creatures)).toHaveLength(0);
}, 30_000);

it("spawns a guardian at 20 m ahead at depth 1's health for one player", async () => {
    const { scene, character } = await openAsCreator();

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.spawnCreature, {
            creature: PlaytestCreature.Guardian,
            distance: 20,
            count: 1,
            isRing: false,
        }),
    );

    expect(result).toMatchObject({ status: "accepted" });
    const [guardian] = scene.world.query(creatures);
    if (!guardian) throw new Error("The command spawned no guardian.");
    expect(guardian.get(ShadeTrait)?.kind).toBe(ShadeKind.Guardian);
    expect(guardian.get(HealthTrait)).toEqual({
        current: 2000,
        maximum: 2000,
    });
    const from = character.get(TransformTrait)!.position;
    const at = guardian.get(TransformTrait)!.position;
    expect(Math.hypot(at.x - from.x, at.z - from.z)).toBeCloseTo(20, 0);
}, 30_000);

it("lists the forts' and the heart's places, the guardian and another group's signal among the play tools", () => {
    const names = playtestActions.map(formatPlaytestActionName);
    expect(names).toContain("Place: the depth-1 fort");
    expect(names).toContain("Place: a depth-3 fort");
    expect(names).toContain("Place: the PvP zone's fort");
    expect(names).toContain("Place: the heart");
    expect(names).toContain("Creature: a guardian at 20 m");
    expect(names).toContain("State: another group's signal");
});

it("raises another group's signal at the site nearest the creator, starting no wait of the creator's", async () => {
    const { scene, player, character } = await openAsCreator();
    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.raiseSignal, {}),
    );
    expect(result).toMatchObject({ status: "accepted" });
    const at = character.get(TransformTrait)!.position;
    const nearest = findNearestSignalSite(scene.world, at);
    expect(readLiveSignals(scene.world).map((mark) => mark.site)).toEqual([
        nearest?.id,
    ]);
    expect(readSignalWait(player)).toBe(0);
}, 30_000);

it("teleports the creator to each named place, each depth inside its depth", async () => {
    const { scene, player, character } = await openAsCreator();
    const bands = {
        [PlaytestPlace.FirstBand]: Band.First,
        [PlaytestPlace.SecondBand]: Band.Second,
        [PlaytestPlace.ThirdBand]: Band.Third,
    };

    for (const place of [
        PlaytestPlace.Spawn,
        PlaytestPlace.PineChest,
        PlaytestPlace.FirstBand,
        PlaytestPlace.SecondBand,
        PlaytestPlace.ThirdBand,
    ]) {
        const result = await sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.teleportTo, {
                place,
            }),
        );
        expect({ place, result }).toMatchObject({
            result: { status: "accepted" },
        });
        const found = findPlaytestPlace(scene.world, player, place);
        if (!found) throw new Error(`${place} stood nowhere.`);
        const at = character.get(TransformTrait)!.position;
        expect(Math.hypot(at.x - found.x, at.z - found.z)).toBeLessThan(1.5);
        if (place in bands)
            expect(readBand(found.x, found.z)).toBe(
                bands[place as keyof typeof bands],
            );
        //  The engine's four commands a second, burst two.
        scene.step(0.5);
    }
}, 60_000);

it("stands the creator in swing reach of the nearest standing Blackwood and Heartwood, past a felled one and the other kind", async () => {
    const { scene, player, character } = await openAsCreator();
    const feet = character.get(TransformTrait)!.position;
    const site = (id: string, kind: NodeKind, east: number) => ({
        id,
        kind,
        x: feet.x + east,
        z: feet.z + 4,
    });
    scene.world.add(
        GatherSitesTrait({
            sites: [
                site("blackwood-felled", NodeKind.Blackwood, 8),
                site("heartwood-near", NodeKind.Heartwood, 12),
                site("blackwood-near", NodeKind.Blackwood, 16),
                site("blackwood-far", NodeKind.Blackwood, 30),
                site("heartwood-felled", NodeKind.Heartwood, -8),
                site("heartwood-far", NodeKind.Heartwood, -30),
            ],
        }),
    );
    setTrait(requireAuthority(scene.world), scene.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map(
            (
                [
                    ["blackwood-felled", NodeKind.Blackwood],
                    ["heartwood-felled", NodeKind.Heartwood],
                ] as const
            ).map(([id, kind]) => [id, { kind, health: 0, dawnsLeft: 1 }]),
        ),
    });
    const sites = readWorldScatter(scene.world)?.sites ?? [];
    for (const [place, wanted] of [
        [PlaytestPlace.Blackwood, "blackwood-near"],
        [PlaytestPlace.Heartwood, "heartwood-near"],
    ] as const) {
        const found = findPlaytestPlace(scene.world, player, place);
        if (!found) throw new Error(`${place} stood nowhere.`);
        const nearest = [...sites].sort(
            (a, b) =>
                Math.hypot(a.x - found.x, a.z - found.z) -
                Math.hypot(b.x - found.x, b.z - found.z),
        )[0];
        expect({ place, site: nearest.id }).toEqual({ place, site: wanted });
        expect(
            isWithinSwingReach(found, nearest, readBarkRadius(nearest)),
        ).toBe(true);
    }
    expect(
        playtestActions
            .map(formatPlaytestActionName)
            .filter((name) => /nearest (?:blackwood|heartwood)/.test(name)),
    ).toEqual(["Place: the nearest blackwood", "Place: the nearest heartwood"]);
}, 30_000);

it("stands the creator 3 m before the nearest ore rock and sulfur vein with health left, facing it, past a spent one and the other kind", async () => {
    const { scene, player, character } = await openAsCreator();
    const feet = character.get(TransformTrait)!.position;
    //  Nearer than the scene's own rocks, the nearest 13 m off.
    const site = (id: string, kind: NodeKind, east: number) => ({
        id,
        kind,
        x: feet.x + east,
        z: feet.z + 6,
    });
    scene.world.add(
        GatherSitesTrait({
            sites: [
                site("ore-spent", NodeKind.OreOutcrop, 3),
                site("sulfur-near", NodeKind.SulfurVein, 5),
                site("ore-near", NodeKind.OreOutcrop, 7),
                site("ore-far", NodeKind.OreOutcrop, 30),
                site("sulfur-spent", NodeKind.SulfurVein, -3),
                site("sulfur-far", NodeKind.SulfurVein, -30),
            ],
        }),
    );
    setTrait(requireAuthority(scene.world), scene.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map(
            (
                [
                    ["ore-spent", NodeKind.OreOutcrop],
                    ["sulfur-spent", NodeKind.SulfurVein],
                ] as const
            ).map(([id, kind]) => [id, { kind, health: 0, dawnsLeft: 1 }]),
        ),
    });
    const sites = readWorldScatter(scene.world)?.sites ?? [];
    for (const [place, wanted] of [
        [PlaytestPlace.OreRock, "ore-near"],
        [PlaytestPlace.SulfurVein, "sulfur-near"],
    ] as const) {
        const found = findPlaytestPlace(scene.world, player, place);
        if (!found) throw new Error(`${place} stood nowhere.`);
        const rock = sites.find(({ id }) => id === wanted);
        if (!rock) throw new Error(`No site ${wanted}.`);
        //  3 m before it on the side toward the character, facing it:
        //  `readYaw` takes the way from the rock to the spot.
        expect(Math.hypot(rock.x - found.x, rock.z - found.z)).toBeCloseTo(
            3,
            5,
        );
        expect(Math.hypot(feet.x - found.x, feet.z - found.z)).toBeCloseTo(
            Math.hypot(feet.x - rock.x, feet.z - rock.z) - 3,
            5,
        );
        expect(found.facing).toBeCloseTo(
            readYaw(found.x - rock.x, found.z - rock.z),
            5,
        );
    }
    //  A home's land clears the rocks on it: the place passes them for the
    //  nearest one a pick can still mine.
    const home = { x: feet.x + 7, z: feet.z + 6 };
    spawnTestLantern(scene.world, { position: [home.x, feet.y, home.z] });
    for (const [place, kind] of [
        [PlaytestPlace.OreRock, NodeKind.OreOutcrop],
        [PlaytestPlace.SulfurVein, NodeKind.SulfurVein],
    ] as const) {
        const found = findPlaytestPlace(scene.world, player, place);
        if (!found) throw new Error(`${place} stood nowhere.`);
        const rock = sites.find(
            (each) =>
                each.kind === kind &&
                Math.abs(Math.hypot(each.x - found.x, each.z - found.z) - 3) <
                    1e-4,
        );
        expect(rock).toBeDefined();
        expect(Math.hypot(rock!.x - home.x, rock!.z - home.z)).toBeGreaterThan(
            reservationRadius,
        );
    }
    expect(
        playtestActions
            .map(formatPlaytestActionName)
            .filter((name) => /nearest (?:ore rock|sulfur vein)/.test(name)),
    ).toEqual([
        "Place: the nearest ore rock",
        "Place: the nearest sulfur vein",
    ]);
}, 30_000);

it("stands the creator in reach of their own home lantern, its press the lantern's beside the home's chest, and refuses one with no home", async () => {
    const { scene, character, player } = await openAsCreator();
    const send = () =>
        sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.teleportTo, {
                place: PlaytestPlace.HomeLantern,
            }),
        );
    expect(await send()).toMatchObject({
        status: "refused",
        reason: PlaytestRefusal.NoHome,
    });
    await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.readyNight, { night: 5 }),
    );
    const home = scene.world.queryFirst(createQuery(LanternTrait));
    const at = home?.get(TransformTrait)?.position;
    if (!at) throw new Error("No home.");
    //  The home's chest 2.6 m south of its lantern, beside the old spot.
    const chest = scene.world.queryFirst(createQuery(ChestTrait));
    const placed = chest?.get(TransformTrait);
    if (!chest || !placed) throw new Error("No chest.");
    teleport(requireAuthority(scene.world), chest, {
        position: new Vector3(at.x, placed.position.y, at.z + 2.6),
        rotation: placed.rotation,
    });
    scene.step(0.5);
    expect(await send()).toMatchObject({ status: "accepted" });
    const feet = character.get(TransformTrait)?.position;
    expect(
        measureLength((feet?.x ?? 0) - at.x, (feet?.z ?? 0) - at.z),
    ).toBeLessThan(3);
    scene.step(0.3);
    expect(player.get(InteractChoiceTrait)?.interactable).toBe(home);
    //  Clear of every other prompt, so a page that turns the character,
    //  and so breaks a near tie toward what it faces, still opens the
    //  lantern.
    const center = new Vector3();
    const reach = (entity: Entity) => {
        const from = readInteractCenter(entity, center);
        return measureLength(
            (from?.x ?? 0) - (feet?.x ?? 0),
            (from?.z ?? 0) - (feet?.z ?? 0),
        );
    };
    const others = scene.world
        .query(InteractTrait)
        .filter((entity) => entity !== home)
        .map(reach);
    expect(Math.min(...others) - reach(home)).toBeGreaterThan(1);
}, 30_000);

it("stands the creator ready for night 10 with the level's whole kit: its best revolver and long gun with their rounds, its best axe and pick, a heal group, and no gun or tool of an earlier tier", async () => {
    const { scene, character } = await openAsCreator();
    //  A bag left from earlier checks: the start revolver, an earlier long
    //  gun and the first tools.
    for (const gift of [PlaytestGift.Revolver, PlaytestGift.Rifle])
        await sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.give, { gift }),
        );
    expect(
        await sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.readyNight, {
                night: 10,
            }),
        ),
    ).toMatchObject({ status: "accepted" });
    const held = (items: readonly string[]) =>
        items.map((item) => countItem(character, item));
    expect(held([WeaponId.HeartwoodRevolver, WeaponId.HeartwoodRifle])).toEqual(
        [1, 1],
    );
    expect(
        held([WeaponId.Revolver, WeaponId.Rifle, WeaponId.SingleShotRifle]),
    ).toEqual([0, 0, 0]);
    expect(held([ToolItem.HeartwoodAxe, ToolItem.HeartwoodPick])).toEqual([
        1, 1,
    ]);
    expect(
        held([
            Tool.Axe,
            Tool.Pick,
            ToolItem.BlackwoodAxe,
            ToolItem.BlackwoodPick,
        ]),
    ).toEqual([0, 0, 0, 0]);
    expect(held([HealItem.Bandage, HealItem.Tonic])).toEqual([
        healLoad[HealItem.Bandage],
        healLoad[HealItem.Tonic],
    ]);
    expect(
        countRoundsInBag(character, WeaponId.HeartwoodRevolver),
    ).toBeGreaterThan(0);
    expect(
        countRoundsInBag(character, WeaponId.HeartwoodRifle),
    ).toBeGreaterThan(0);
}, 30_000);

it("opens the chest a player faces before a nearer lantern beside it, and stands the home chest's place where its press is the chest", async () => {
    const { scene, character, player } = await openAsCreator();
    await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.readyNight, { night: 5 }),
    );
    const home = scene.world.queryFirst(createQuery(LanternTrait));
    const at = home?.get(TransformTrait)?.position;
    const chest = scene.world.queryFirst(createQuery(ChestTrait));
    const placed = chest?.get(TransformTrait);
    if (!home || !at || !chest || !placed) throw new Error("No home.");
    const authority = requireAuthority(scene.world);
    //  The chest 2 m east of the lantern, inside the lantern's 3 m reach.
    teleport(authority, chest, {
        position: new Vector3(at.x + 2, placed.position.y, at.z),
        rotation: placed.rotation,
    });
    //  The character 1.8 m from the chest and facing it, the lantern 1.2 m
    //  off to its side: the lantern nearer, the chest faced.
    const x = at.x + 0.55;
    const z = at.z + Math.sqrt(1.2 ** 2 - 0.55 ** 2);
    teleport(authority, character, {
        position: new Vector3(x, placed.position.y, z),
        rotation: new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            readYaw(x - (at.x + 2), z - at.z),
        ),
        keepVelocity: false,
    });
    scene.step(0.3);
    expect(player.get(InteractChoiceTrait)?.interactable).toBe(chest);
    //  The Interact key, as the page sends it: on the room's choice, which
    //  opens the chest's storage.
    const press = () => {
        const target = player.get(InteractChoiceTrait)?.interactable;
        if (!target) throw new Error("Nothing to press.");
        const id = writeCommand(authority, player, {
            command: behaviours.commands.interact,
            payload: { target, clicked: false },
            entity: character,
        });
        scene.step(0.1);
        return findCommandResult(scene.world, player, id);
    };
    expect(press()).toMatchObject({ status: "accepted" });
    expect(character.get(StorageSessionTrait)?.storage).toBe(chest);
    closeStorage(authority, character);
    expect(
        await sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.teleportTo, {
                place: PlaytestPlace.HomeChest,
            }),
        ),
    ).toMatchObject({ status: "accepted" });
    scene.step(0.3);
    expect(player.get(InteractChoiceTrait)?.interactable).toBe(chest);
    expect(press()).toMatchObject({ status: "accepted" });
    expect(character.get(StorageSessionTrait)?.storage).toBe(chest);
}, 30_000);

it("refuses the home chest to a creator whose group has no home chest", async () => {
    const { scene } = await openAsCreator();

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.teleportTo, {
            place: PlaytestPlace.HomeChest,
        }),
    );

    expect(result).toMatchObject({
        status: "refused",
        reason: PlaytestRefusal.NoHomeChest,
    });
}, 30_000);

it("grants the creator's group a spark of the chosen depth, beside the ones it holds, for a rise before a guardian or the Pine pays one", async () => {
    const { scene, player } = await openAsCreator();
    const group = spawnTestGroup(scene.world, {
        leader: readPlayerId(player),
        sparks: [Spark.BandOne],
    });

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.grantSpark, {
            spark: Spark.BandTwo,
        }),
    );

    expect(result).toMatchObject({ status: "accepted" });
    expect(group.get(GroupTrait)?.sparks).toEqual([
        Spark.BandOne,
        Spark.BandTwo,
    ]);
}, 30_000);

it("puts the materials of the group's next rise in the creator's bag", async () => {
    const { scene, player } = await openAsCreator();
    spawnTestGroup(scene.world, {
        leader: readPlayerId(player),
        level: 4,
    });

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.giveRiseCost, {}),
    );

    expect(result).toMatchObject({
        status: "accepted",
        value: { isWhole: true },
    });
    expect(readMaterials(scene.world, player)).toMatchObject(readRiseCost(5));
}, 30_000);

it("refuses the next rise's materials at the top level, and says when the bag took only part", async () => {
    const { scene, player, character } = await openAsCreator();
    const group = spawnTestGroup(scene.world, {
        leader: readPlayerId(player),
        level: 12,
    });
    const top = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.giveRiseCost, {}),
    );
    expect(top).toMatchObject({
        status: "refused",
        reason: PlaytestRefusal.TopLevel,
    });

    setTrait(requireAuthority(scene.world), group, GroupTrait, {
        ...group.get(GroupTrait)!,
        members: [readPlayerId(player)],
        sparks: [],
        level: 4,
    });
    //  Every free slot fills with ore, so nothing of the rise fits.
    for (let slot = 0; slot < 64; slot++)
        if (
            addItem(requireAuthority(scene.world), character, {
                item: "ore",
                count: readMaterialStack("ore"),
            }) === 0
        )
            break;
    const short = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.giveRiseCost, {}),
    );
    expect(short).toMatchObject({
        status: "accepted",
        value: { isWhole: false },
    });
}, 30_000);

it("sets the creator's home's tank to full, to each warning or dry", async () => {
    const { scene, player } = await openAsCreator();
    const home = spawnTestLantern(scene.world, {
        leader: readPlayerId(player),
        level: 4,
        position: [0, 0, 0],
    });
    const setFuel = async (fuel: PlaytestFuel) => {
        //  A second between, under the command's rate.
        scene.step(1);
        const result = await sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.setFuel, { fuel }),
        );
        expect(result).toMatchObject({ status: "accepted" });
    };
    const read = () => readLanternLight(scene.world, home);
    await setFuel(PlaytestFuel.Quarter);
    expect(read()?.warning).toBe(FuelWarning.Quarter);
    expect(read()?.fuelSeconds).toBeGreaterThan(lastWarningSeconds);
    expect(read()?.fuelSeconds).toBeLessThan(readTankSeconds(4) * lowFuelShare);
    await setFuel(PlaytestFuel.Last);
    expect(read()?.warning).toBe(FuelWarning.Last);
    await setFuel(PlaytestFuel.Dry);
    expect(read()?.isLit).toBe(false);
    await setFuel(PlaytestFuel.Full);
    expect(read()?.fuelSeconds).toBeCloseTo(readTankSeconds(4), -1);
}, 30_000);

it("sets the tank of a scene's fixture whose light the creator stands in, for a creator with no home", async () => {
    const { scene } = await openAsCreator();
    const fixture = spawnTestLantern(scene.world, {
        leader: "",
        members: [],
        planter: "",
        position: [0, 0, 0],
    });
    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.setFuel, {
            fuel: PlaytestFuel.Dry,
        }),
    );
    expect(result).toMatchObject({ status: "accepted" });
    expect(readLanternLight(scene.world, fixture)?.isLit).toBe(false);
}, 30_000);

it("leaves another group's home alone when the creator stands in its light", async () => {
    const { scene, player } = await openAsCreator();
    const stranger = spawnTestLantern(scene.world, {
        leader: "zed",
        position: [0, 0, 0],
    });
    const own = spawnTestLantern(scene.world, {
        leader: readPlayerId(player),
        position: [200, 0, 200],
    });
    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.setFuel, {
            fuel: PlaytestFuel.Dry,
        }),
    );
    expect(result).toMatchObject({ status: "accepted" });
    expect(readLanternLight(scene.world, stranger)?.isLit).toBe(true);
    expect(readLanternLight(scene.world, own)?.isLit).toBe(false);
}, 30_000);

it("refuses a tank's setting to a creator in no group, or whose group keeps no home", async () => {
    const { scene, player } = await openAsCreator();
    const setDry = () =>
        sendAndStep(
            scene,
            sendCommand(scene.world, playtest.commands.setFuel, {
                fuel: PlaytestFuel.Dry,
            }),
        );
    expect(await setDry()).toMatchObject({
        status: "refused",
        reason: PlaytestRefusal.NoGroup,
    });
    spawnTestGroup(scene.world, { leader: readPlayerId(player) });
    scene.step(1);
    expect(await setDry()).toMatchObject({
        status: "refused",
        reason: PlaytestRefusal.NoHome,
    });
}, 30_000);

it("refuses a spark to a creator in no group", async () => {
    const { scene } = await openAsCreator();

    const result = await sendAndStep(
        scene,
        sendCommand(scene.world, playtest.commands.grantSpark, {
            spark: Spark.Any,
        }),
    );

    expect(result).toMatchObject({
        status: "refused",
        reason: PlaytestRefusal.NoGroup,
    });
}, 30_000);

//  The buttons the Play tools draw: each sends its command, and a refusal
//  throws its line, as a playtest action refuses.

/** An action context whose send answers `answer` and keeps what it sent. */
function recordSends(answer: unknown) {
    const world = createGameWorld(coreGame);
    onTestFinished(() => world.destroy());
    const sent: { handle: unknown; payload: unknown }[] = [];
    const context = createDevtoolsActionContext(world, {
        send: (handle, payload, ...options) => {
            void options;
            sent.push({ handle, payload });
            //  One settled answer stands for any handle's result.
            return Promise.resolve(answer) as never;
        },
    });
    return { sent, context };
}

/** The action named `name`. */
function findAction(name: string) {
    const found = playtestActions.find(
        (action) => formatPlaytestActionName(action) === name,
    );
    if (!found) throw new Error(`No action is named ${name}.`);
    return found;
}

it("names each action once, and lists a gift, a place, a creature, a stand and an hour", () => {
    const names = playtestActions.map(formatPlaytestActionName);
    expect(new Set(names).size).toBe(names.length);
    for (const name of [
        "Give: the double-action revolver",
        "Give: the hatchet",
        "Give: a stack of wood",
        "Place: the Pine chest",
        "Creature: a heavy at 20 m",
        "Stand check: rifle range",
        "Hour: night",
        "State: invulnerable on",
        "Home: a depth-1 spark",
        "Home: a depth-4 spark",
        "Home: a Pine spark",
        "Give: the next rise's materials",
        "Home: tank at the first warning",
        "Home: tank dry",
    ])
        expect(names).toContain(name);
});

it("grants the spark its button names", async () => {
    const { sent, context } = recordSends({ status: "accepted" });

    const line = await findAction("Home: a depth-2 spark").run(context);

    expect(sent).toEqual([
        {
            handle: playtest.commands.grantSpark,
            payload: { spark: Spark.BandTwo },
        },
    ]);
    expect(line).toMatch(/depth-2 spark/);
});

it("sends the command its button names, and says what landed", async () => {
    const { sent, context } = recordSends({
        status: "accepted",
        value: { isHeld: true, rounds: 18 },
    });

    const line = await findAction("Give: the double-action revolver").run(
        context,
    );

    expect(sent).toEqual([
        {
            handle: playtest.commands.give,
            payload: { gift: PlaytestGift.DoubleActionRevolver },
        },
    ]);
    expect(line).toMatch(/18 crafted revolver rounds/);
});

it("holds the hour at night through the engine's time command", async () => {
    const { sent, context } = recordSends({ status: "accepted" });

    await findAction("Hour: night").run(context);

    expect(sent[0]?.handle).toBe(core.commands.holdTimeOfDay);
});

it("holds the dusk at its sunset and the night with most of its afterglow gone, so the two look apart, with the night's bell still open", async () => {
    const readHeldSecond = async (name: string) => {
        const { sent, context } = recordSends({ status: "accepted" });
        await findAction(name).run(context);
        expect(sent).toHaveLength(1);
        const { hour } = sent[0].payload as { hour: number };
        return readCycleSecond(hour);
    };
    const dusk = await readHeldSecond("Hour: dusk");
    const night = await readHeldSecond("Hour: night");
    expect(readCycleClock(dusk).phase).toBe(NightPhase.Dusk);
    //  The sun setting: under the dusk's start, at 2.2 degrees, still up.
    expect(readSunDegrees(dusk)).toBeGreaterThan(0);
    expect(readSunDegrees(dusk)).toBeLessThan(1.5);
    const nightClock = readCycleClock(night);
    expect(nightClock.phase).toBe(NightPhase.Night);
    //  Most of the way to the 12.8 degrees under where the night is whole.
    expect(readSunDegrees(night)).toBeLessThan(-8);
    //  A press of the bell still lands in its window.
    expect(nightClock.bellSecondsLeft).toBeGreaterThanOrEqual(20);
});

it("lets the hold on the hour go before a stand check, which sets its own", async () => {
    const { sent, context } = recordSends({ status: "accepted" });

    await findAction("Stand check: rifle range").run(context);

    expect(sent).toEqual([
        { handle: core.commands.releaseTimeOfDay, payload: {} },
        {
            handle: arms.commands.standCheck,
            payload: { stage: GunCheckStage.RifleRange },
        },
    ]);
});

it("throws the refusal's line where the world refused", async () => {
    const { context } = recordSends({
        status: "refused",
        reason: PlaytestRefusal.NoHomeChest,
    });

    await expect(
        Promise.resolve(findAction("Place: the home chest").run(context)),
    ).rejects.toThrow(/home chest/);
});

it.each([
    [PlaytestRefusal.NoCreature, /within 100 m/],
    [
        PlaytestRefusal.StrikeRefused,
        /refused one, or .* leave a guard standing/,
    ],
    [PlaytestRefusal.SiteNotClearable, /has not stood yet/],
])(
    "throws its line where a site's strike is refused %s",
    async (reason, line) => {
        const { context } = recordSends({ status: "refused", reason });

        await expect(
            Promise.resolve(
                findAction("Site: clear the nearest guarded site").run(context),
            ),
        ).rejects.toThrow(line);
    },
);

it("stands the creator outside the first sulfur working and beside the PvP zone's cache, each facing it", async () => {
    //  Both rows moved onto the meadow, keeping their ids.
    const working = { ...sulfurWorkings[0], middle: { x: -25, z: 25 } };
    const cache = { ...pvpCache, middle: { x: 25, z: 25 } };
    const scene = await openDeep({ sites: [working, cache] });
    const { player } = scene.join("ada", 0, 0);
    for (const [place, site, out] of [
        [PlaytestPlace.SulfurWorking, working, 20],
        [PlaytestPlace.PvpCache, cache, 6],
    ] as const) {
        const found = findPlaytestPlace(scene.world, player, place);
        if (!found) throw new Error(`${place} stood nowhere.`);
        expect(
            Math.hypot(found.x - site.middle.x, found.z - site.middle.z),
        ).toBeCloseTo(out, 3);
    }
    expect(
        playtestActions
            .map(formatPlaytestActionName)
            .filter((name) => /working|cache/.test(name)),
    ).toEqual(["Place: a sulfur working", "Place: the PvP zone's cache"]);
}, 30_000);

it("stands the creator in the north-west road post's light, facing it, where a walk out crosses into the PvP zone", async () => {
    //  The row moved onto the meadow, keeping its id.
    const post = { ...roadPosts[2], middle: { x: -20, z: 20 } };
    const scene = await openDeep({ sites: [post] });
    const { player } = scene.join("ada", 0, 0);
    const found = findPlaytestPlace(
        scene.world,
        player,
        PlaytestPlace.NorthWestPost,
    );
    if (!found) throw new Error("The north-west post stood nowhere.");
    expect(post.id).toBe("post-north-west");
    expect(
        Math.hypot(found.x - post.middle.x, found.z - post.middle.z),
    ).toBeCloseTo(7, 3);
    expect(
        playtestActions
            .map(formatPlaytestActionName)
            .filter((name) => /road post/.test(name)),
    ).toEqual([
        "Place: the south-east road post",
        "Place: the north-west road post",
    ]);
    //  The button sends the north-west post's place, not the first post's.
    const { sent, context } = recordSends({ status: "accepted" });
    await findAction("Place: the north-west road post").run(context);
    expect(sent).toContainEqual({
        handle: playtest.commands.teleportTo,
        payload: { place: PlaytestPlace.NorthWestPost },
    });
}, 30_000);
