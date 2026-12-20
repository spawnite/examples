// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import { it, setUnixSeconds } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { readBellLine } from "../../src/map/valleyCard";
import { BellWaitTrait } from "../../src/night/admission";
import { PineEventTrait } from "../../src/pine/eventTrait";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { LanternDepositTrait, NightBillTrait } from "../../src/night/setup";
import { LanternTrait } from "../../src/lantern/lantern";
import { readRiseCost, type Material } from "../../src/gathering/resources";
import { joinKeeper } from "../join";
import { openNight } from "../night/scene";
import {
    spawnTestGroup,
    setTestGroup,
    spawnTestLantern,
} from "../group/fixtures";

//  The bell's line on the map's valley card.

const { plugins } = game;
const start = 1_800_000_000;

it("waits for the bill while the home burns, and says when its lantern is out", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    spawnTestLantern(world, { planter: "ada", members: ["ada"] });
    spawnTestLantern(world, {
        position: [300, 0, 0],
        planter: "bo",
        members: ["bo"],
        emptyAtSeconds: start - 60,
    });
    //  No page holds ada's bill, so what her lantern holds is unknown.
    expect(readBellLine(world, "ada", false)).toEqual({
        words: "Checking",
        isReady: false,
    });
    //  A dry lantern starts no night.
    expect(readBellLine(world, "bo", false)).toEqual({
        words: "Lantern out",
        isReady: false,
    });
    expect(readBellLine(world, "ada", true)).toEqual({
        words: "Under way",
        isReady: false,
    });
    expect(readBellLine(world, "zed", false)).toBeNull();
});

it("reads the bell not ready while its night settles or its ring waits for room", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const held = spawnTestLantern(world, { planter: "ada", members: ["ada"] });
    const waiting = spawnTestLantern(world, {
        position: [300, 0, 0],
        planter: "bo",
        members: ["bo"],
    });
    const authority = requireAuthority(world);
    spawn(authority, {
        traits: [SiegeTrait({ lantern: held, stage: SiegeStage.Held })],
    });
    spawn(authority, {
        traits: [BellWaitTrait({ lantern: waiting, ahead: 2 })],
    });
    expect(readBellLine(world, "ada", false)).toEqual({
        words: "Settling",
        isReady: false,
    });
    expect(readBellLine(world, "bo", false)).toEqual({
        words: "3rd in line",
        isReady: false,
    });
    //  From the Pine's first wave to its end, the wait names the fight.
    spawn(authority, {
        traits: [PineEventTrait({ firstWaveAtSeconds: start - 30 })],
    });
    expect(readBellLine(world, "bo", false)).toEqual({
        words: "3rd after the Pine",
        isReady: false,
    });
});

it("gives no line to a group with no home, and waits for the bill to read a held day's clock", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    spawnTestGroup(world, { leader: "cy", members: ["cy"] });
    expect(readBellLine(world, "cy", false)).toBeNull();
    //  A level-1 home held its rise a minute ago. The day's clock is the
    //  picked night's, and the pick comes with the bill.
    const home = spawnTestLantern(world, { planter: "ada", members: ["ada"] });
    setTestGroup(world, home, { riseHeldAtSeconds: start - 60 });
    expect(readBellLine(world, "ada", false)).toEqual({
        words: "Checking",
        isReady: false,
    });
});

it("reads the home's bill once the page holds it: short until the lantern holds the rise, wherever the reader stands, with the picked night's clock", async () => {
    const night = await openNight({ second: 300 });
    const { player } = joinKeeper(night.world, { name: "ada" });
    const ada = readPlayerId(player);
    const authority = requireAuthority(night.world);
    //  The room writes each member's bill four times a second.
    const stepBills = () => {
        for (let each = 0; each < 20; each++) night.step(1 / 60);
    };
    //  The home stands far from ada, so she is outside its ring.
    const home = spawnTestLantern(night.world, {
        position: [200, 0, 200],
        leader: ada,
        level: 2,
    });
    stepBills();
    expect(readBellLine(night.world, ada, false)).toEqual({
        words: "Not ready",
        isReady: false,
    });
    const group = home.get(LanternTrait)?.group;
    if (!group) throw new Error("The home has no group.");
    const rise = readRiseCost(3);
    addOrSetTrait(authority, group, LanternDepositTrait, {
        puts: Object.entries(rise).map(([material, count]) => ({
            account: ada,
            material: material as Material,
            count,
        })),
    });
    stepBills();
    expect(readBellLine(night.world, ada, false)).toEqual({
        words: "Ready",
        isReady: true,
    });
    //  The rise held a minute ago and the replay half a minute ago: the
    //  night to level 3 needs no wait for them.
    const now = readUnixSeconds(night.world);
    setTestGroup(night.world, home, {
        riseHeldAtSeconds: now - 60,
        replayHeldAtSeconds: now - 30,
    });
    expect(readBellLine(night.world, ada, false)).toEqual({
        words: "Ready",
        isReady: true,
    });
    //  At level 4 each waits for the nightfall after its hold, which the
    //  card names with no clock to watch, Rise's then Repeat's.
    setTestGroup(night.world, home, { level: 4 });
    setTrait(authority, player, NightBillTrait, { isRise: true });
    expect(readBellLine(night.world, ada, false)).toEqual({
        words: "Free at nightfall",
        isReady: false,
    });
    setTrait(authority, player, NightBillTrait, { isRise: false });
    expect(readBellLine(night.world, ada, false)).toEqual({
        words: "Free at nightfall",
        isReady: false,
    });
    //  A bill still of another home is no bill of this one.
    setTrait(authority, player, NightBillTrait, { home: "another" });
    expect(readBellLine(night.world, ada, false)).toEqual({
        words: "Checking",
        isReady: false,
    });
});
