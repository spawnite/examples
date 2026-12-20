// @vitest-environment node
import { expect, it } from "vitest";
import {
    addOrSetTrait,
    createQuery,
    DownedTrait,
    findCharacter,
    HealthTrait,
    readTrait,
    readPlayers,
    readPlayerId,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { sendCommand } from "@spawnite/engine";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import {
    createDevtoolsActionContext,
    removePlayer,
    setCreatorClaim,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { countItem, HotbarTrait, inventory } from "@spawnite/engine/inventory";
import { playtestActions } from "../../src/devtools/playtestActions";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { Band, readBand } from "../../src/gathering/bands";
import { readPurse } from "../../src/gathering/purse";
import { Material, Tool, ToolItem } from "../../src/gathering/resources";
import { isRichNode } from "../../src/gathering/rich";
import { isChoppedTrunk } from "../../src/gathering/bite";
import { isSwingTarget } from "../../src/gathering/GatheringNodes";
import {
    GatherSitesTrait,
    readWorldScatter,
} from "../../src/gathering/scatter";
import { NodeStatesTrait, readSiteYield } from "../../src/gathering/nodes";
import { type PlacedSite } from "../../src/gathering/forestSites";
import { nodeGathers, NodeKind } from "../../src/gathering/kinds";
import {
    findPlayerGroup,
    GroupTrait,
    setGroupRecord,
} from "../../src/group/group";
import { groups } from "../../src/group/groups.plugin";
import { readRoster } from "../../src/group/membership";
import { groupCap } from "../../src/group/roster";
import { ChestTrait } from "../../src/home/traits";
import {
    findGroupHome,
    LanternTrait,
    readTankSeconds,
} from "../../src/lantern/lantern";
import { designValley, gameValley } from "../../src/lantern/valley";
import { judgePlanting, LanternRefusal } from "../../src/lantern/claims";
import { readLanternLights } from "../../src/lantern/lantern";
import { playtestNeighbour } from "../../src/devtools/night";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";

import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { readHelpedNight, SiegeStage, SiegeTrait } from "../../src/night/siege";
import {
    measureLength,
    readTickRate,
    readUnixSeconds,
} from "@spawnite/engine/core";
import { StandInTrait } from "../../src/weapons/check";
import { WeaponId } from "../../src/weapons/arms";
import { selectGun } from "../weapons/inHand";
import { sendUse } from "../quickUse/use";
import { readCooldownRemainingSeconds } from "@spawnite/engine/cooldowns";
import { KeeperBotTrait, keeperBotAside } from "../../src/devtools/keeperBot";
import { builderLoad, playtest } from "../../src/devtools/playtest.plugin";
import { SeatBotTrait } from "../../src/devtools/seats";
import { readLanternLights as readNightLights } from "../../src/night/lanterns";
import { isInCircle } from "../../src/night/list";
import { readPuts } from "../../src/night/setup";
import { openDeepNight } from "../deep/nightScene";
import { spawnTestLantern } from "../group/fixtures";
import {
    healCooldown,
    HealItem,
    HealUseTrait,
    readHealInUse,
} from "../../src/deep/heals";
import { isClearedOn, isSmallTree } from "../../src/gathering/clearing";

/** A plain marked tree's wood, which the rich tree place picks by. */
const treeYield = nodeGathers[NodeKind.MarkedTree].yield;

//  The play check's states in one or two presses: each action run as the
//  Play tools run it, its commands answered by the world that decides, and
//  the state it promises read back from that world.

/** Open ground between two of the forest edge's roads, 108 m from the
 *  Pine, where a home may stand, as the home's own tests plant there. */
const homeGround = { x: 150, z: 154 } as const;

/** The forest edge at dusk, with Ada joined as the game's creator on open
 *  ground, facing north. */
async function openAsCreator() {
    const scene = await openDeepNight({
        second: cycleSeconds - nightSeconds - 30,
        map: "forest-edge",
    });
    const joined = scene.join("ada", homeGround.x, homeGround.z);
    setCreatorClaim(scene.world, joined.player, true);
    scene.step(0.5);
    return { scene, ...joined };
}

type Scene = Awaited<ReturnType<typeof openAsCreator>>["scene"];

/** An action context whose sends reach `scene`'s world, each followed by
 *  a step, as a page's would. */
function sendInScene(scene: Scene): DevtoolsActionContext {
    return createDevtoolsActionContext(scene.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(scene.world, handle, payload, ...options);
            scene.step(0.6);
            return sent;
        },
    });
}

/** Runs the action named `name` in `scene` and answers its line. */
async function run(scene: Scene, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    return await action.run(sendInScene(scene));
}

/** Ada's group's home, or a throw. */
function readHome(world: World, account: string) {
    const group = findPlayerGroup(world, account);
    const home = group && findGroupHome(world, group);
    if (!group || !home) throw new Error("Ada's group keeps no home.");
    return { group, home };
}

const chests = createQuery(ChestTrait, TransformTrait);
const sieges = createQuery(SiegeTrait);
const standIns = createQuery(StandInTrait, ShadeTrait, TransformTrait);
const creatures = createQuery(ShadeTrait, TransformTrait);

it("plants a home 3 m ahead with a chest in its light and a full tank, and says the plant rule's refusal", async () => {
    const { scene, player } = await openAsCreator();

    const line = await run(scene, "Home: plant here, with a chest");

    expect(line).toMatch(/chest in its light/);
    const { home } = readHome(scene.world, readPlayerId(player));
    const at = home.get(TransformTrait)!.position;
    expect(Math.hypot(at.x - homeGround.x, at.z - homeGround.z)).toBeCloseTo(
        3,
        0,
    );
    const [chest] = scene.world.query(chests);
    const chestAt = chest?.get(TransformTrait)?.position;
    expect(
        chestAt && Math.hypot(chestAt.x - at.x, chestAt.z - at.z),
    ).toBeLessThan(6);
    expect(home.get(LanternTrait)!.emptyAtSeconds).toBeCloseTo(
        readUnixSeconds(scene.world) + readTankSeconds(1),
        -1,
    );

    //  The group keeps its home: the plant rule's own words.
    await expect(
        Promise.resolve(run(scene, "Home: plant here, with a chest")),
    ).rejects.toThrow(/Your group keeps its home/);
}, 60_000);

it("stands the character before open ground from the plaza, where the plant rule refuses, so the next press plants there", async () => {
    const { scene, player, character } = await openAsCreator();
    scene.moveTo(character, gameValley.pine.x + 10, gameValley.pine.z + 10);
    await expect(
        Promise.resolve(run(scene, "Home: plant here, with a chest")),
    ).rejects.toThrow(/Too near the Pine/);

    await run(scene, "Place: open ground for a home");
    expect(await run(scene, "Home: plant here, with a chest")).toMatch(
        /Your home stands 3 m ahead/,
    );
    readHome(scene.world, readPlayerId(player));
}, 60_000);

it("raises the home through the game's own rise to a named level and one level up, and refuses a level it stands at", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");

    expect(await run(scene, "Home: level 4")).toMatch(/level 4/);
    const { group, home } = readHome(scene.world, readPlayerId(player));
    expect(group.get(GroupTrait)?.level).toBe(4);
    expect(group.get(GroupTrait)?.heldNights).toBe(3);
    expect(home.get(LanternTrait)!.emptyAtSeconds).toBeCloseTo(
        readUnixSeconds(scene.world) + readTankSeconds(4),
        -1,
    );

    expect(await run(scene, "Home: one level up")).toMatch(/level 5/);
    expect(group.get(GroupTrait)?.level).toBe(5);
    await expect(Promise.resolve(run(scene, "Home: level 4"))).rejects.toThrow(
        /at that level or above/,
    );
}, 60_000);

it("rings a ward night on call, brings its next wave and holds it", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    scene.step(0.5);
    expect(await run(scene, "Night: ring the bell now")).toMatch(
        /a ward night/,
    );
    scene.step(1);
    const { home } = readHome(scene.world, readPlayerId(player));
    const siege = scene.world
        .query(sieges)
        .find((each) => each.get(SiegeTrait)?.lantern === home);
    if (!siege) throw new Error("The bell called no night.");

    await run(scene, "Night: next wave now");
    scene.step(1);
    expect(siege.get(SiegeTrait)).toMatchObject({
        stage: SiegeStage.Wave,
        wave: 1,
    });
    await run(scene, "Night: next wave now");
    scene.step(1);
    expect(siege.get(SiegeTrait)?.wave).toBe(2);

    await run(scene, "Night: hold the night now");
    expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Held);
}, 90_000);

it("rings the bell again after a held night, once its settlement has paid", async () => {
    const { scene } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Night: ring the bell now");
    scene.step(1);
    await run(scene, "Night: hold the night now");
    scene.step(1);

    expect(await run(scene, "Night: ring the bell now")).toMatch(
        /a ward night/,
    );
    scene.step(1);
    const running = scene.world
        .query(sieges)
        .filter((each) => each.get(SiegeTrait)?.stage === SiegeStage.Ready);
    expect(running).toHaveLength(1);
}, 90_000);

it("refuses the next wave of a ward night held back to its dusk, which waits for the nightfall", async () => {
    const { scene } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Night: ring the bell now");
    await run(scene, "Hour: dusk");

    await expect(
        Promise.resolve(run(scene, "Night: next wave now")),
    ).rejects.toThrow(/waits for the nightfall/);
}, 60_000);

it("loses the night under way, so the day track's lost result shows", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Night: ring the bell now");
    scene.step(1);
    const { home } = readHome(scene.world, readPlayerId(player));
    const siege = scene.world
        .query(sieges)
        .find((each) => each.get(SiegeTrait)?.lantern === home);

    expect(await run(scene, "Night: lose the night now")).toMatch(/lost/);
    expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Lost);
    await expect(
        Promise.resolve(run(scene, "Night: lose the night now")),
    ).rejects.toThrow(/No night is under way/);
}, 60_000);

it("rings a night on call once a night, and ends it unfinished", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");

    expect(await run(scene, "Night: ring the bell now")).toMatch(
        /a ward night/,
    );
    scene.step(1);
    const { home } = readHome(scene.world, readPlayerId(player));
    const siege = scene.world
        .query(sieges)
        .find((each) => each.get(SiegeTrait)?.lantern === home);
    expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
    //  A second press before the first wave is the same night.
    expect(await run(scene, "Night: ring the bell now")).toMatch(
        /a ward night/,
    );
    await run(scene, "Night: next wave now");
    scene.step(1);
    await expect(
        Promise.resolve(run(scene, "Night: ring the bell now")),
    ).rejects.toThrow(/called tonight's night already/);

    await run(scene, "Night: end the night unfinished");
    expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Retreat);
    await expect(
        Promise.resolve(run(scene, "Night: next wave now")),
    ).rejects.toThrow(/No night is under way/);
}, 90_000);

it("stands four common Ashen side by side at 8 m and a siege's crowd round the character, and clears them", async () => {
    const { scene, character } = await openAsCreator();
    const from = character.get(TransformTrait)!.position.clone();

    await run(scene, "Creature: four common Ashen at 8 m");
    const four = scene.world.query(standIns);
    expect(four).toHaveLength(4);
    for (const each of four) {
        expect(each.get(ShadeTrait)?.kind).toBe(ShadeKind.Shade);
        const at = each.get(TransformTrait)!.position;
        //  8 m ahead, and up to 3 m aside.
        expect(Math.hypot(at.x - from.x, at.z - from.z)).toBeGreaterThan(7);
        expect(Math.hypot(at.x - from.x, at.z - from.z)).toBeLessThan(9);
    }

    await run(scene, "Creature: a siege's crowd round me");
    expect(scene.world.query(standIns)).toHaveLength(16);

    expect(await run(scene, "Creature: clear all near me")).toMatch(
        /^16 creatures/,
    );
    expect(
        scene.world.query(creatures).filter((each) => {
            const at = each.get(TransformTrait)!.position;
            return Math.hypot(at.x - from.x, at.z - from.z) <= 100;
        }),
    ).toHaveLength(0);
}, 60_000);

it("stands the character past the Deep's line on its road, and refuses a place the map lacks", async () => {
    const { scene, character } = await openAsCreator();

    await run(scene, "Place: the Deep's line, inside");
    const at = character.get(TransformTrait)!.position;
    const fromPine = Math.hypot(
        at.x - gameValley.pine.x,
        at.z - gameValley.pine.z,
    );
    expect(fromPine).toBeCloseTo(
        designValley.lineRadius * gameValley.scale + 15,
        0,
    );
    expect(readBand(at.x, at.z)).toBe(Band.First);

    //  The forest edge's map stops at 300 m: the road posts stand off it.
    await expect(
        Promise.resolve(run(scene, "Place: the south-east road post")),
    ).rejects.toThrow(/has no such place/);
}, 60_000);

it("gives the pick, a builder's load and heals, and the reset brings health, the lamp and the tank back", async () => {
    const { scene, character, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");

    expect(await run(scene, "Give: the pick")).toMatch(/pick is in your bag/);
    expect(countItem(character, Tool.Pick)).toBe(1);
    expect(await run(scene, "Give: a builder's load")).toContain(
        `${builderLoad[Material.Wood]} wood`,
    );
    expect(countItem(character, "heartwood")).toBe(
        builderLoad[Material.Heartwood],
    );
    //  Its haul waits in the bag until the player banks it.
    scene.step(0.5);
    expect(readPurse(player)).toBe(0);
    expect(countItem(character, "ember")).toBe(14);
    const bandagesBefore = countItem(character, HealItem.Bandage);
    const tonicsBefore = countItem(character, HealItem.Tonic);
    expect(await run(scene, "Give: heals")).toMatch(
        /Added 5 bandages and 3 tonics/,
    );
    expect(countItem(character, HealItem.Bandage) - bandagesBefore).toBe(5);
    expect(countItem(character, HealItem.Tonic) - tonicsBefore).toBe(3);

    await run(scene, "Home: tank dry");
    await run(scene, "Creature: a common Ashen at 8 m");
    setTrait(requireAuthority(scene.world), character, HealthTrait, {
        current: 20,
        maximum: 100,
    });
    await run(scene, "State: reset");

    expect(character.get(HealthTrait)?.current).toBe(100);
    const { home } = readHome(scene.world, readPlayerId(player));
    expect(home.get(LanternTrait)!.emptyAtSeconds).toBeGreaterThan(
        readUnixSeconds(scene.world),
    );
    expect(scene.world.query(standIns)).toHaveLength(0);
}, 60_000);

it("ends a heal under way and the heal's cooldown at the reset, drawing again only the slot the heal put away", async () => {
    const { scene, character, player } = await openAsCreator();
    await run(scene, "Give: heals");
    const hurt = () =>
        setTrait(requireAuthority(scene.world), character, HealthTrait, {
            current: 20,
            maximum: 100,
        });
    const bandage = () => sendUse(scene.world, character, HealItem.Bandage);
    hurt();
    void bandage();
    scene.step(1);
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
    await run(scene, "State: reset");
    expect(readHealInUse(character)).toBeNull();

    //  A heal begun with empty hands ends with them empty.
    selectGun(scene.world, { player, character }, null);
    scene.step(0.5);
    expect(
        readTrait(character, HotbarTrait)?.selectedHotbarSlot ?? null,
    ).toBeNull();
    hurt();
    void bandage();
    scene.step(1);
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
    await run(scene, "State: reset");
    expect(readHealInUse(character)).toBeNull();
    expect(
        readTrait(character, HotbarTrait)?.selectedHotbarSlot ?? null,
    ).toBeNull();

    //  A pick on the reset's own step, later than the press, is the hand
    //  drawn: the reset does not draw the slot the heal put away over it.
    selectGun(scene.world, { player, character }, WeaponId.Revolver);
    scene.step(0.5);
    hurt();
    void bandage();
    scene.step(1);
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
    void sendCommand(
        scene.world,
        inventory.commands.select,
        { hotbarSlot: 2 },
        { entity: character },
    );
    await run(scene, "State: reset");
    expect(readHealInUse(character)).toBeNull();
    expect(readTrait(character, HotbarTrait)?.selectedHotbarSlot).toBe(2);

    //  A reset on the use's last tick ends it before it finishes: the
    //  bandage stays in the bag.
    hurt();
    const kept = countItem(character, HealItem.Bandage);
    void bandage();
    const tick = 1 / readTickRate(scene.world);
    scene.step(tick);
    while ((readTrait(character, HealUseTrait)?.secondsLeft ?? 0) > tick * 1.5)
        scene.step(tick);
    expect(readHealInUse(character)).toBe(HealItem.Bandage);
    await run(scene, "State: reset");
    expect(readHealInUse(character)).toBeNull();
    expect(countItem(character, HealItem.Bandage)).toBe(kept);

    hurt();
    void bandage();
    scene.step(3);
    expect(
        readCooldownRemainingSeconds(character, healCooldown),
    ).toBeGreaterThan(0);
    await run(scene, "State: reset");
    expect(readCooldownRemainingSeconds(character, healCooldown)).toBe(0);
}, 60_000);

it("stands a keeper bot to the right with the revolver drawn, raises and lowers it, and dismisses it", async () => {
    const { scene, character, player } = await openAsCreator();
    await expect(Promise.resolve(run(scene, "Shooter: aim"))).rejects.toThrow(
        /no keeper bot/,
    );

    await run(scene, "Shooter: a keeper bot beside me");
    const bots = readPlayers(scene.world).filter(
        (player) => player.get(KeeperBotTrait) !== undefined,
    );
    expect(bots).toHaveLength(1);
    const [keeperBot] = bots;
    if (!keeperBot) throw new Error("The room stood no keeper bot.");
    const bot = findCharacter(scene.world, keeperBot);
    if (!bot) throw new Error("The keeper bot has no character.");
    const from = character.get(TransformTrait)!.position;
    const at = bot.get(TransformTrait)!.position;
    //  Ada faces -z, so her right is +x.
    expect(at.x - from.x).toBeCloseTo(keeperBotAside, 0);
    expect(at.z - from.z).toBeCloseTo(0, 0);
    expect(countItem(bot, WeaponId.Revolver)).toBe(1);
    //  Drawn: the weapons' first hotbar slot, the start revolver's.
    expect(readTrait(bot, HotbarTrait)?.selectedHotbarSlot).toBe(0);

    //  The room writes the aim as the bot's input: the room test reads it.
    await run(scene, "Shooter: aim");
    expect(keeperBot.get(KeeperBotTrait)?.isAiming).toBe(true);
    await run(scene, "Shooter: lower");
    expect(keeperBot.get(KeeperBotTrait)?.isAiming).toBe(false);

    await run(scene, "Shooter: dismiss");
    scene.step(0.5);
    expect(
        readPlayers(scene.world).filter(
            (player) => player.get(KeeperBotTrait) !== undefined,
        ),
    ).toHaveLength(0);

    //  A bot leaves with the creator who stood it.
    await run(scene, "Shooter: a keeper bot beside me");
    removePlayer(scene.world, player);
    scene.step(0.5);
    expect(
        readPlayers(scene.world).filter(
            (each) => each.get(KeeperBotTrait) !== undefined,
        ),
    ).toHaveLength(0);
}, 60_000);

it.each([
    ["20 m ahead", -20],
    ["90 m ahead", -90],
    ["12 m behind", 12],
])(
    "lays the keeper bot knocked out in the creator's group %s",
    async (where, along) => {
        const { scene, character, player } = await openAsCreator();
        const name = `Group: a knocked-out member ${where}`;
        await expect(Promise.resolve(run(scene, name))).rejects.toThrow(
            /no group/,
        );
        await run(scene, "Home: plant here, with a chest");

        await run(scene, name);
        scene.step(0.5);
        const [keeperBot] = readPlayers(scene.world).filter(
            (each) => each.get(KeeperBotTrait) !== undefined,
        );
        if (!keeperBot) throw new Error("The room stood no keeper bot.");
        const bot = findCharacter(scene.world, keeperBot);
        if (!bot) throw new Error("The keeper bot has no character.");
        expect(bot.has(DownedTrait)).toBe(true);
        expect(
            findPlayerGroup(scene.world, readPlayerId(player))?.get(GroupTrait)
                ?.members,
        ).toContain(readPlayerId(keeperBot));
        //  Ada faces -z, so ahead is -z.
        const from = character.get(TransformTrait)!.position;
        const at = bot.get(TransformTrait)!.position;
        expect(at.x - from.x).toBeCloseTo(0, 0);
        expect(at.z - from.z).toBeCloseTo(along, 0);
    },
    60_000,
);

it("refuses to lay the keeper bot down for a group that takes no member, and sends the bot out", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    const group = findPlayerGroup(scene.world, readPlayerId(player));
    const record = group?.get(GroupTrait);
    if (!group || !record) throw new Error("The creator has no group.");
    //  A full group, as a siege's held join refuses alike.
    setGroupRecord(requireAuthority(scene.world), group, {
        members: [
            ...record.members,
            ...Array.from(
                { length: groupCap - record.members.length },
                (_, at) => `stand-in-${at}`,
            ),
        ],
    });

    await expect(
        Promise.resolve(run(scene, "Group: a knocked-out member 20 m ahead")),
    ).rejects.toThrow(/takes no member now/);
    scene.step(0.5);
    expect(
        readPlayers(scene.world).filter(
            (each) => each.get(KeeperBotTrait) !== undefined,
        ),
    ).toHaveLength(0);
}, 60_000);

it("refuses to lay the keeper bot down while the group's siege holds joins, and holds no seat for it", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Night: ring the bell now");

    await expect(
        Promise.resolve(run(scene, "Group: a knocked-out member 20 m ahead")),
    ).rejects.toThrow(/takes no member now/);
    scene.step(0.5);
    const group = findPlayerGroup(scene.world, readPlayerId(player));
    expect(group && readRoster(group).heldJoins).toEqual([]);
    expect(
        readPlayers(scene.world).filter(
            (each) => each.get(KeeperBotTrait) !== undefined,
        ),
    ).toHaveLength(0);
}, 60_000);

it("refuses to dismiss a keeper bot that its group's siege holds", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: a knocked-out member 20 m ahead");
    const members = () =>
        findPlayerGroup(scene.world, readPlayerId(player))?.get(GroupTrait)
            ?.members ?? [];
    expect(members()).toHaveLength(2);

    //  A siege holds every leave until it settles, so it holds the
    //  dismissal too, and the bot stays.
    await run(scene, "Night: ring the bell now");
    await expect(
        Promise.resolve(run(scene, "Shooter: dismiss")),
    ).rejects.toThrow(/holds the keeper bot/);
    expect(members()).toHaveLength(2);
}, 60_000);

it("takes a dismissed keeper bot out of its group once no siege holds it", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: a knocked-out member 20 m ahead");
    await run(scene, "Shooter: dismiss");
    scene.step(0.5);
    expect(
        findPlayerGroup(scene.world, readPlayerId(player))?.get(GroupTrait)
            ?.members,
    ).toEqual([readPlayerId(player)]);
}, 60_000);

it("keeps a keeper bot whose creator left in its group through a siege, and sends it out once the night settles", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: a knocked-out member 20 m ahead");
    const { group } = readHome(scene.world, readPlayerId(player));
    const keeperBots = () =>
        readPlayers(scene.world).filter(
            (each) => each.get(KeeperBotTrait) !== undefined,
        );
    const [bot] = keeperBots();
    if (!bot) throw new Error("No keeper bot.");
    const id = readPlayerId(bot);
    await run(scene, "Night: ring the bell now");
    scene.step(1);
    //  As though its creator had left the room.
    setTrait(requireAuthority(scene.world), bot, KeeperBotTrait, {
        by: "gone",
        isAiming: false,
        heading: 0,
    });
    scene.step(1);
    expect(keeperBots()).toEqual([bot]);
    expect(group.get(GroupTrait)?.members).toContain(id);

    await run(scene, "Night: hold the night now");
    scene.step(2);
    expect(group.get(GroupTrait)?.members).not.toContain(id);
    expect(keeperBots()).toEqual([]);
}, 60_000);

it("keeps a keeper bot in the room while its group's siege holds it as its creator leaves", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: a knocked-out member 20 m ahead");
    const { group } = readHome(scene.world, readPlayerId(player));
    const [bot] = readPlayers(scene.world).filter(
        (each) => each.get(KeeperBotTrait) !== undefined,
    );
    if (!bot) throw new Error("No keeper bot.");
    await run(scene, "Night: ring the bell now");
    scene.step(1);

    removePlayer(scene.world, player);
    scene.step(1);
    //  The siege refuses the bot's leave, so it stays rather than leave its
    //  account in the group for a later bot to take.
    expect(readPlayers(scene.world)).toContain(bot);
    expect(group.get(GroupTrait)?.members).toContain(readPlayerId(bot));
}, 60_000);

it("lays a keeper bot already in the group down again while its siege runs", async () => {
    const { scene } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: a knocked-out member 20 m ahead");
    await run(scene, "Night: ring the bell now");

    await run(scene, "Group: a knocked-out member 90 m ahead");
    scene.step(0.5);
    const [keeperBot] = readPlayers(scene.world).filter(
        (each) => each.get(KeeperBotTrait) !== undefined,
    );
    const bot = keeperBot && findCharacter(scene.world, keeperBot);
    expect(bot && bot.has(DownedTrait)).toBe(true);
}, 60_000);

it("stands the creator within a swing's reach of the nearest rich node, and gives the second and the third axe and pick, each in place of the other tiers", async () => {
    const { scene, character } = await openAsCreator();
    //  The map's sites, as the scene's gathering lists them in a room.
    addOrSetTrait(
        requireAuthority(scene.world),
        scene.world,
        GatherSitesTrait,
        {
            sites: [],
        },
    );
    const line = await run(scene, "Place: the nearest rich node");
    expect(line).toMatch(/rich node/);
    expect(line).toContain("When some of the pay fits in the bag");
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character stands nowhere.");
    const scatter = readWorldScatter(scene.world);
    if (!scatter) throw new Error("The forest edge placed no sites.");
    const nearest = scatter.sites.reduce((best, site) =>
        Math.hypot(site.x - feet.x, site.z - feet.z) <
        Math.hypot(best.x - feet.x, best.z - feet.z)
            ? site
            : best,
    );
    expect(isRichNode(scene.world, nearest)).toBe(true);
    expect(Math.hypot(nearest.x - feet.x, nearest.z - feet.z)).toBeLessThan(
        3.5,
    );
    //  The first swing lands with no step.
    expect(isSwingTarget(scene.world, nearest, undefined, character)).toBe(
        true,
    );

    const held = () =>
        [
            Tool.Axe,
            ToolItem.BlackwoodAxe,
            ToolItem.HeartwoodAxe,
            Tool.Pick,
            ToolItem.BlackwoodPick,
            ToolItem.HeartwoodPick,
        ].map((item) => countItem(character, item));
    expect(await run(scene, "Give: the second axe and pick")).toMatch(
        /blackwood axe and the blackwood pick are in your bag/,
    );
    expect(held()).toEqual([0, 1, 0, 0, 1, 0]);
    expect(await run(scene, "Give: the third axe and pick")).toMatch(
        /heartwood axe and the heartwood pick are in your bag/,
    );
    expect(held()).toEqual([0, 0, 1, 0, 0, 1]);
    //  The hatchet takes the axe back to its first tier.
    await run(scene, "Give: the hatchet");
    expect(held()).toEqual([1, 0, 0, 0, 0, 1]);
}, 60_000);

it("stands the creator within a stroke's reach of the nearest Deep node", async () => {
    const { scene, character } = await openAsCreator();
    addOrSetTrait(
        requireAuthority(scene.world),
        scene.world,
        GatherSitesTrait,
        { sites: [] },
    );
    expect(await run(scene, "Place: the nearest Deep node")).toMatch(
        /past the line/,
    );
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character stands nowhere.");
    const scatter = readWorldScatter(scene.world);
    if (!scatter) throw new Error("The map placed no sites.");
    const nearest = scatter.sites.reduce((best, site) =>
        measureLength(site.x - feet.x, site.z - feet.z) <
        measureLength(best.x - feet.x, best.z - feet.z)
            ? site
            : best,
    );
    expect(readBand(nearest.x, nearest.z)).toBeGreaterThanOrEqual(Band.First);
    expect(isSwingTarget(scene.world, nearest, undefined, character)).toBe(
        true,
    );
}, 60_000);

it("stands the creator within a swing's reach of the nearest whole rich tree", async () => {
    const { scene, character } = await openAsCreator();
    addOrSetTrait(
        requireAuthority(scene.world),
        scene.world,
        GatherSitesTrait,
        { sites: [] },
    );
    expect(await run(scene, "Place: the nearest rich tree")).toMatch(
        /rich tree/,
    );
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character stands nowhere.");
    const scatter = readWorldScatter(scene.world);
    if (!scatter) throw new Error("The map placed no sites.");
    const nearest = scatter.sites.reduce((best, site) =>
        measureLength(site.x - feet.x, site.z - feet.z) <
        measureLength(best.x - feet.x, best.z - feet.z)
            ? site
            : best,
    );
    expect(nearest.kind).toBe(NodeKind.MarkedTree);
    expect(readSiteYield(nearest)).toBe(treeYield);
    expect(isRichNode(scene.world, nearest)).toBe(true);
    expect(measureLength(nearest.x - feet.x, nearest.z - feet.z)).toBeLessThan(
        3.5,
    );
    //  The first chop lands with no step.
    expect(isSwingTarget(scene.world, nearest, undefined, character)).toBe(
        true,
    );
}, 60_000);

it.each([
    {
        other: "a rich band-4 ore outcrop, another kind of the same yield",
        isOther: (site: PlacedSite) =>
            site.kind === NodeKind.OreOutcrop &&
            readSiteYield(site) === treeYield,
    },
    {
        other: "a rich marked tree of another yield",
        isOther: (site: PlacedSite) =>
            isChoppedTrunk(site.kind) &&
            site.kind === NodeKind.MarkedTree &&
            readSiteYield(site) !== treeYield,
    },
])(
    "stands the creator by a rich marked tree of its kind's yield, never by $other beside them",
    async ({ isOther }) => {
        const { scene, character } = await openAsCreator();
        const authority = requireAuthority(scene.world);
        addOrSetTrait(authority, scene.world, GatherSitesTrait, { sites: [] });
        const scatter = readWorldScatter(scene.world);
        if (!scatter) throw new Error("The map placed no sites.");
        //  A dawn that draws such a node rich: about one swing node in
        //  thirty is.
        const findOther = () =>
            scatter.sites.find(
                (site) =>
                    !isClearedOn(scene.world, site) &&
                    isRichNode(scene.world, site) &&
                    isOther(site),
            );
        const start = readUnixSeconds(scene.world);
        let other = findOther();
        for (let dawn = 1; !other && dawn < 120; dawn++) {
            setUnixSeconds(scene.world, start + dawn * cycleSeconds);
            other = findOther();
        }
        if (!other) throw new Error("No such rich node in 120 dawns.");
        teleport(authority, character, {
            position: new Vector3(other.x + 1, other.y, other.z),
        });
        scene.step(0.5);
        expect(await run(scene, "Place: the nearest rich tree")).toMatch(
            /rich tree/,
        );
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada's character stands nowhere.");
        const near = scatter.sites.filter(
            (site) => measureLength(site.x - feet.x, site.z - feet.z) < 3.5,
        );
        expect(near.map((site) => site.id)).not.toContain(other.id);
        expect(
            near.some(
                (site) =>
                    site.kind === NodeKind.MarkedTree &&
                    readSiteYield(site) === treeYield &&
                    isRichNode(scene.world, site),
            ),
        ).toBe(true);
    },
    60_000,
);

it("stands the creator by the nearest rich tree a home's land has not cleared", async () => {
    const { scene, character } = await openAsCreator();
    addOrSetTrait(
        requireAuthority(scene.world),
        scene.world,
        GatherSitesTrait,
        { sites: [] },
    );
    const scatter = readWorldScatter(scene.world);
    if (!scatter) throw new Error("The map placed no sites.");
    //  A small rich tree of the stand inside the line, which a home's land
    //  clears.
    const small = scatter.sites.find(
        (site) =>
            site.struckFirst !== undefined &&
            site.tree !== undefined &&
            isSmallTree(site.tree.height) &&
            isRichNode(scene.world, site),
    );
    if (!small) throw new Error("No small rich tree stands this dawn.");
    const readNearest = () => {
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada's character stands nowhere.");
        return scatter.sites.reduce((best, site) =>
            measureLength(site.x - feet.x, site.z - feet.z) <
            measureLength(best.x - feet.x, best.z - feet.z)
                ? site
                : best,
        );
    };
    const standBy = async () => {
        teleport(requireAuthority(scene.world), character, {
            position: new Vector3(small.x + 1, small.y, small.z),
        });
        scene.step(0.5);
        expect(await run(scene, "Place: the nearest rich tree")).toMatch(
            /rich tree/,
        );
    };
    await standBy();
    expect(readNearest().id).toBe(small.id);
    spawnTestLantern(scene.world, { position: [small.x, small.y, small.z] });
    expect(isClearedOn(scene.world, small)).toBe(true);
    await standBy();
    //  Stood within reach of another rich tree, which no home has cleared.
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character stands nowhere.");
    const near = scatter.sites.filter(
        (site) => measureLength(site.x - feet.x, site.z - feet.z) < 3.5,
    );
    expect(near.map((site) => site.id)).not.toContain(small.id);
    expect(
        near.some(
            (site) =>
                isChoppedTrunk(site.kind) &&
                isRichNode(scene.world, site) &&
                !isClearedOn(scene.world, site),
        ),
    ).toBe(true);
}, 60_000);

it("stands the creator by a whole rich tree, never by one whose harvest is under way, rich or plain", async () => {
    const { scene, character } = await openAsCreator();
    const authority = requireAuthority(scene.world);
    addOrSetTrait(authority, scene.world, GatherSitesTrait, { sites: [] });
    const scatter = readWorldScatter(scene.world);
    if (!scatter) throw new Error("The map placed no sites.");
    const isOpenTree = (site: (typeof scatter.sites)[number]) =>
        isChoppedTrunk(site.kind) && !isClearedOn(scene.world, site);
    const rich = scatter.sites.find(
        (site) => isOpenTree(site) && isRichNode(scene.world, site),
    );
    const plain = scatter.sites.find(
        (site) => isOpenTree(site) && !isRichNode(scene.world, site),
    );
    if (!rich || !plain) throw new Error("No rich and plain tree this dawn.");
    //  The rich one half struck in a plain dawn, the plain one in a rich:
    //  neither is whole, so neither is the place.
    const held = scene.world.get(NodeStatesTrait);
    const half = { health: 6, dawnsLeft: 0 };
    setTrait(authority, scene.world, NodeStatesTrait, {
        checkedKey: held?.checkedKey ?? "",
        nodes: new Map([
            [
                rich.id,
                { kind: rich.kind, ...half, keptYield: 8, isKeptRich: false },
            ],
            [
                plain.id,
                { kind: plain.kind, ...half, keptYield: 24, isKeptRich: true },
            ],
        ]),
    });
    /** The sites within 3.5 m once the creator, stood 1 m from `site`,
     *  asks for the nearest rich tree. */
    const placeBeside = async (site: { x: number; y: number; z: number }) => {
        teleport(authority, character, {
            position: new Vector3(site.x + 1, site.y, site.z),
        });
        scene.step(0.5);
        expect(await run(scene, "Place: the nearest rich tree")).toMatch(
            /rich tree/,
        );
        const feet = character.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada's character stands nowhere.");
        return scatter.sites
            .filter(
                (each) => measureLength(each.x - feet.x, each.z - feet.z) < 3.5,
            )
            .map((each) => each.id);
    };
    expect(await placeBeside(plain)).not.toContain(plain.id);
    expect(await placeBeside(rich)).not.toContain(rich.id);
}, 60_000);

it("stands the creator as a helper on a neighbour's night, the fire held to its level", async () => {
    const { scene, player } = await openAsCreator();
    expect(await run(scene, "Night: help a neighbour's night")).toMatch(
        /held to level 2/,
    );
    scene.step(1);
    expect(readHelpedNight(scene.world, readPlayerId(player))).toEqual({
        level: 2,
    });
    //  A second press while that night runs is refused.
    await expect(
        Promise.resolve(run(scene, "Night: help a neighbour's night")),
    ).rejects.toThrow(/help a neighbour's night already/);
}, 90_000);

it("stands a neighbour's home ahead with no night rung, which a plant aim beside it reads, and takes it away", async () => {
    const { scene, player, character } = await openAsCreator();
    const feet = { ...character.get(TransformTrait)!.position };
    const readNeighbours = () =>
        readLanternLights(scene.world).filter(
            (light) =>
                light.entity.get(LanternTrait)?.planter === playtestNeighbour,
        );
    expect(await run(scene, "Home: a neighbour's home ahead")).toMatch(
        /50 m ahead/,
    );
    const [neighbour] = readNeighbours();
    const { x, z } = neighbour.position;
    expect(measureLength(x - feet.x, z - feet.z)).toBeCloseTo(50, 0);
    expect(
        scene.world
            .query(sieges)
            .filter(
                (siege) => siege.get(SiegeTrait)?.lantern === neighbour.entity,
            ),
    ).toEqual([]);
    //  An aim 5 m toward it lies 45 m from its post: crowded, though the
    //  two lands' rings leave 5 m of woods between them.
    const aim = {
        x: feet.x + (x - feet.x) / 10,
        z: feet.z + (z - feet.z) / 10,
    };
    expect(judgePlanting(scene.world, { player, ...aim }).refusal).toBe(
        LanternRefusal.OthersLand,
    );
    //  A second press moves it: one neighbour's home stands.
    await run(scene, "Home: a neighbour's home ahead");
    expect(readNeighbours()).toHaveLength(1);

    expect(await run(scene, "Home: take the neighbour's home away")).toMatch(
        /is gone/,
    );
    expect(readNeighbours()).toEqual([]);
    expect(judgePlanting(scene.world, { player, ...aim }).refusal).toBeNull();
    expect(await run(scene, "Home: take the neighbour's home away")).toMatch(
        /No neighbour's home stood/,
    );
}, 90_000);

it("names each action once, by the game's words, each under its group's heading", () => {
    const names = playtestActions.map(formatPlaytestActionName);
    expect(new Set(names).size).toBe(names.length);
    const groups = new Set(playtestActions.map((action) => action.group));
    expect([...groups]).toEqual([
        "Place",
        "Hour",
        "Outfit",
        "Creature",
        "Site",
        "Home",
        "Night",
        "Give",
        "Stand check",
        "Shooter",
        "Group",
        "State",
        "Hitch",
        "Looks",
    ]);
    for (const name of names)
        expect(name).not.toMatch(/\b(shade|caster|breaker)\b/i);
});

it("joins no home whose night is fought, and leaves no join held there", async () => {
    const { scene } = await openAsCreator();
    const lantern = spawnTestLantern(scene.world, {
        leader: "bob",
        position: [homeGround.x + 12, 0, homeGround.z + 9],
    });
    spawn(requireAuthority(scene.world), {
        traits: [SiegeTrait({ lantern, isSettled: false })],
    });
    await expect(
        Promise.resolve(run(scene, "Group: join the nearest home")),
    ).rejects.toThrow();
    const group = lantern.get(LanternTrait)?.group;
    if (!group) throw new Error("No group.");
    expect(readRoster(group).heldJoins).toEqual([]);
}, 60_000);

it("joins the nearest home but the sender's own, and stands inside its ring", async () => {
    const { scene, character } = await openAsCreator();
    await expect(
        Promise.resolve(run(scene, "Group: join the nearest home")),
    ).rejects.toThrow(/No other group keeps a home/);

    const lantern = spawnTestLantern(scene.world, {
        leader: "bob",
        position: [homeGround.x + 12, 0, homeGround.z + 9],
    });
    await run(scene, "Group: join the nearest home");
    const group = lantern.get(LanternTrait)?.group;
    expect(group).toBeDefined();
    expect(findPlayerGroup(scene.world, "ada")).toBe(group);
    const at = lantern.get(TransformTrait)!.position;
    const feet = character.get(TransformTrait)!.position;
    expect(measureLength(feet.x - at.x, feet.z - at.z)).toBeCloseTo(3, 0);
}, 60_000);

it("seats a group of eight at the creator's lantern, each bot with its share put in, and sends them away", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await sendInScene(scene).send(playtest.commands.raiseHome, {
        level: 11,
    });
    const account = readPlayerId(player);

    await run(scene, "Group: eight players at the lantern");
    const { group, home } = readHome(scene.world, account);
    const members = group.get(GroupTrait)?.members ?? [];
    expect(members).toHaveLength(groupCap);
    expect(
        readPlayers(scene.world)
            .filter((each) => each.has(SeatBotTrait))
            .map((each) => each.get(SeatBotTrait)?.by),
    ).toEqual(Array(groupCap - 1).fill(account));
    const light = readNightLights(scene.world).find(
        (each) => each.entity === home,
    );
    if (!light) throw new Error("Ada's home has no light.");
    for (const member of members.slice(1))
        expect(isInCircle(scene.world, light, member)).toBe(true);
    //  Each bot's sixteenth of the rise to level 12's 600 embers.
    expect(
        readPuts(group)
            .filter((put) => put.material === Material.Ember)
            .map((put) => put.count),
    ).toEqual(Array(groupCap - 1).fill(37));

    await run(scene, "Group: five players at the lantern");
    expect(group.get(GroupTrait)?.members).toHaveLength(5);
    await run(scene, "Group: send the seated players away");
    expect(group.get(GroupTrait)?.members).toEqual([account]);
    expect(
        readPlayers(scene.world).filter((each) => each.has(SeatBotTrait)),
    ).toHaveLength(0);
}, 60_000);

it("keeps a seated bot whose creator left in its group through a siege, and sends it out once the night settles", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: five players at the lantern");
    const { group } = readHome(scene.world, readPlayerId(player));
    const [bot] = readPlayers(scene.world).filter((each) =>
        each.has(SeatBotTrait),
    );
    if (!bot) throw new Error("No seated bot.");
    const id = readPlayerId(bot);
    await run(scene, "Night: ring the bell now");
    scene.step(1);
    //  As though its creator had left the room.
    setTrait(requireAuthority(scene.world), bot, SeatBotTrait, {
        by: "gone",
    });
    scene.step(1);
    expect(group.get(GroupTrait)?.members).toContain(id);
    expect(readPlayers(scene.world)).toContain(bot);

    await run(scene, "Night: hold the night now");
    scene.step(2);
    expect(group.get(GroupTrait)?.members).not.toContain(id);
    expect(
        readPlayers(scene.world).filter((each) => each.has(SeatBotTrait)),
    ).toHaveLength(3);
}, 60_000);

it("takes a bot the room no longer holds out of its group once no siege holds it, as a room closed mid-siege brings one back", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    const { group } = readHome(scene.world, readPlayerId(player));
    const members = () => group.get(GroupTrait)?.members ?? [];
    await run(scene, "Night: ring the bell now");
    scene.step(1);
    //  As a record saved mid-siege comes back: a seated bot's account,
    //  with no bot of the room behind it.
    setGroupRecord(requireAuthority(scene.world), group, {
        members: [...members(), "bot-90"],
    });
    scene.step(2);
    expect(members()).toContain("bot-90");

    await run(scene, "Night: hold the night now");
    scene.step(2);
    expect(members()).toEqual([readPlayerId(player)]);
}, 60_000);

it("sends a creator's seated bots out of the group the creator left", async () => {
    const { scene, player } = await openAsCreator();
    await run(scene, "Home: plant here, with a chest");
    await run(scene, "Group: five players at the lantern");
    const { group } = readHome(scene.world, readPlayerId(player));
    expect(group.get(GroupTrait)?.members).toHaveLength(5);

    await sendInScene(scene).send(groups.commands.leave, {});
    scene.step(2);
    expect(group.get(GroupTrait)?.members ?? []).toEqual([]);
    expect(
        readPlayers(scene.world).filter((each) => each.has(SeatBotTrait)),
    ).toEqual([]);
}, 60_000);
