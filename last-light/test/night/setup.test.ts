// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    addOrSetTrait,
    CommandStatus,
    createQuery,
    definePlugin,
    defineSystem,
    destroy,
    findCommandResult,
    HealthTrait,
    Phase,
    readControlled,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    spawn,
    stepUntil,
    teleport,
    writeCommand,
    type AuthoritativeStep,
    type PlayerEntity,
    type Plugin,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { addInventory, addItem, countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { EmberSource } from "../../src/gathering/materials";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import { Material, type Materials } from "../../src/gathering/resources";
import { GroupTrait, setGroupRecord } from "../../src/group/group";
import { acceptInvitation, inviteToGroup } from "../../src/group/membership";
import { countSleepingPieces, foldPieces } from "../../src/home/dormant";
import { readPieceCentre } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { HomeReturnTrait, ReturnWait } from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readTankSeconds, type LanternLevel } from "../../src/lantern/lantern";
import { startRefusalLines } from "../../src/lantern/lines";
import { Spark } from "../../src/lantern/sparks";
import { BoostStep } from "../../src/night/boost";
import { NightDifficulty } from "../../src/night/difficulty";
import { readLanternLights } from "../../src/night/lanterns";
import { readFullFlame } from "../../src/night/table";
import {
    askToJoin,
    findCard,
    readCardHelpers,
    readCircleMetres,
    setNightOpen,
} from "../../src/night/list";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { NightRecordTrait, readListAccounts } from "../../src/night/record";
import { restSeconds } from "../../src/night/rest";
import {
    HelperBillTrait,
    LanternDepositTrait,
    NightBillTrait,
} from "../../src/night/setup";
import { NightLedgerTrait } from "../../src/night/settlement";
import {
    columnLeaveSeconds,
    endSiege,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { dawnSeconds } from "../../src/night/clock";
import { combatMarkSeconds, CombatMarkTrait } from "../../src/pvp/mark";
import {
    readTestGroup,
    setTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import { openNight, type NightScene } from "./scene";

//  A home's night before its start, through the room's commands: what each
//  player puts in and takes back, the pick every member shares, and the one
//  check a start makes. The rise to level 4 asks 45 embers and 96 sulfur,
//  and a depth-1 spark.

const noon = dawnSeconds + 300;
const { Standard, Hard } = NightDifficulty;
const sieges = createQuery(SiegeTrait, NightRecordTrait);

const { Ember, Sulfur } = Material;

/** A home at level 3 of Ada and `members`, Ada and each of `here` standing
 *  3 m from its lantern with `bag` to spend. */
async function openHome({
    level = 3,
    members = ["ben", "cy"],
    here = members,
    bag = { ember: 60, sulfur: 160 },
    sparks = [Spark.Any],
    plugins = [],
}: {
    level?: LanternLevel;
    members?: readonly string[];
    here?: readonly string[];
    bag?: Materials;
    sparks?: readonly Spark[];
    plugins?: readonly Plugin[];
} = {}) {
    const scene = await openNight({ second: noon, lanterns: [], plugins });
    const players: Record<string, PlayerEntity> = {};
    const join = (account: string, x: number) => {
        const character = spawnBareCharacter(scene.world, {
            position: new Vector3(x, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(scene.world, {
            name: account,
            account,
            controlled: character,
        });
        const authority = requireAuthority(scene.world);
        addInventory(authority, character, 24);
        for (const [material, count] of Object.entries(bag) as [
            Material,
            number,
        ][])
            if (material === Material.Ember)
                addToPurse(authority, player, count);
            else addItem(authority, character, { item: material, count });
        players[account] = player;
        return player;
    };
    join("ada", 3);
    for (const account of here) join(account, 3);
    const lantern = spawnTestLantern(scene.world, {
        level,
        emptyAtSeconds: readUnixSeconds(scene.world) + readTankSeconds(level),
        planter: "ada",
        isPrefab: true,
    });
    setTestGroup(scene.world, lantern, {
        members: ["ada", ...members],
        sparks: [...sparks],
    });
    scene.step(1 / 60);
    const group = readTestGroup(lantern);
    const ask = (
        account: string,
        key:
            | "putIn"
            | "takeBack"
            | "pickNight"
            | "start"
            | "openNight"
            | "dismiss",
        payload: object,
    ) => {
        const sent = writeCommand(
            requireAuthority(scene.world),
            players[account],
            {
                command: nightPlugin.commands[key],
                payload: { lantern, ...payload } as never,
            },
        );
        scene.step(1 / 60);
        const answer = findCommandResult(scene.world, players[account], sent);
        return answer?.status === CommandStatus.Refused
            ? answer.reason
            : answer?.status;
    };
    const walk = (account: string, x: number) => {
        const [character] = readControlled(scene.world, players[account]);
        runAuthoritativeSystemForTest(
            { world: scene.world, step: () => scene.step(1 / 60) },
            (step) =>
                teleport(step, character, { position: new Vector3(x, 0, 0) }),
        );
        //  Past the next look at who stands in the ring.
        scene.step(0.3);
    };
    const circle = () =>
        readCircleMetres(readLanternLights(scene.world)[0].radius);
    return {
        scene,
        players,
        lantern,
        group,
        join,
        walk,
        ask,
        circle,
        puts: () => group.get(LanternDepositTrait)?.puts ?? [],
        held: (account: string) => ({
            ember: readPurse(players[account]),
            sulfur: countItem(
                readControlled(scene.world, players[account])[0],
                Material.Sulfur,
            ),
        }),
        bill: (account: string) => players[account].get(NightBillTrait),
        helperBill: (account: string) => players[account].get(HelperBillTrait),
        putIn: (
            account: string,
            material: Material,
            count: number,
            from = EmberSource.Any,
        ) => ask(account, "putIn", { material, count, from }),
        carried: (account: string) =>
            countItem(readControlled(scene.world, players[account])[0], Ember),
        takeBack: (account: string, material: Material, count: number) =>
            ask(account, "takeBack", { material, count }),
        start: (
            account: string,
            isRise = true,
            difficulty = Standard,
            boost = BoostStep.None,
        ) => ask(account, "start", { isRise, difficulty, boost }),
        pick: (
            account: string,
            isRise: boolean,
            difficulty = Standard,
            boost = BoostStep.None,
        ) => ask(account, "pickNight", { isRise, difficulty, boost }),
        record: () => scene.world.queryFirst(sieges)?.get(NightRecordTrait),
    };
}

const { Accepted } = CommandStatus;

/** Ends the running night at `stage` and settles it. */
function endNight(scene: NightScene, stage: SiegeStage.Held | SiegeStage.Lost) {
    const siege = scene.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    runAuthoritativeSystemForTest(
        { world: scene.world, step: () => scene.step(1 / 60) },
        (step) => endSiege(step, siege, stage),
    );
    scene.step(1 / 60);
}

describe("putting in", () => {
    it("takes a player's own embers and materials into their spot, and no more than the total needs", async () => {
        const home = await openHome();
        expect(home.putIn("ada", Ember, 23)).toBe(Accepted);
        expect(home.held("ada")).toEqual({ ember: 37, sulfur: 160 });
        expect(home.putIn("ben", Sulfur, 792)).toBe(Accepted);
        expect(home.held("ben")).toEqual({ ember: 60, sulfur: 64 });
        //  Only 22 embers are still due.
        expect(home.putIn("cy", Ember, 60)).toBe(Accepted);
        expect(home.held("cy")).toEqual({ ember: 38, sulfur: 160 });
        expect(home.putIn("ada", Ember, 1)).toBe("not-needed");
        expect(home.putIn("ada", Material.Wood, 1)).toBe("not-needed");
        expect(home.puts()).toEqual([
            { account: "ada", material: "ember", count: 23 },
            { account: "ben", material: "sulfur", count: 96 },
            { account: "cy", material: "ember", count: 22 },
        ]);
    });

    it("takes nothing from a player who holds none, stands outside the ring, or is not of the home", async () => {
        const home = await openHome({ bag: { sulfur: 8 }, here: ["ben"] });
        expect(home.putIn("ada", Ember, 5)).toBe("too-few");
        home.walk("ben", home.circle() + 2);
        expect(home.putIn("ben", Sulfur, 8)).toBe("too-far");
        home.join("dee", 3);
        expect(home.putIn("dee", Sulfur, 8)).toBe("not-yours");
        expect(home.puts()).toEqual([]);
    });

    it("takes nothing while the home's night is fought", async () => {
        const home = await openHome({ level: 1, sparks: [] });
        expect(home.start("ada")).toBe(Accepted);
        expect(home.putIn("ada", Ember, 1)).toBe("not-now");
    });
});

describe("taking back", () => {
    it("gives a player their own and never another's", async () => {
        const home = await openHome();
        home.putIn("ada", Ember, 30);
        home.putIn("ben", Sulfur, 96);
        expect(home.takeBack("ben", Ember, 5)).toBe("none-in");
        expect(home.takeBack("ada", Ember, 10)).toBe(Accepted);
        expect(home.held("ada").ember).toBe(40);
        expect(home.takeBack("ada", Ember, 99)).toBe(Accepted);
        expect(home.held("ada").ember).toBe(60);
        expect(home.puts()).toEqual([
            { account: "ben", material: "sulfur", count: 96 },
        ]);
    });

    it("keeps in the lantern what a full bag has no room for", async () => {
        const home = await openHome({ bag: { sulfur: 96 } });
        expect(home.putIn("ada", Sulfur, 96)).toBe(Accepted);
        const [character] = readControlled(home.scene.world, home.players.ada);
        addItem(requireAuthority(home.scene.world), character, {
            item: Material.Wood,
            //  More than any bag holds.
            count: 100_000,
        });
        expect(home.takeBack("ada", Sulfur, 96)).toBe("bag-full");
        expect(home.puts()).toHaveLength(1);
    });
});

describe("whose puts count", () => {
    it("leaves a member's in the lantern as they step out of the ring, uncounted, and counts them again as they come back, the latest past the need going back", async () => {
        const home = await openHome();
        home.putIn("ben", Ember, 40);
        home.walk("ben", home.circle() + 2);
        expect(home.putIn("ada", Ember, 45)).toBe(Accepted);
        expect(home.puts()).toHaveLength(2);
        home.walk("ben", 3);
        //  85 of 45: Ada's 40 latest go back.
        expect(home.puts()).toEqual([
            { account: "ben", material: "ember", count: 40 },
            { account: "ada", material: "ember", count: 5 },
        ]);
        expect(home.held("ada").ember).toBe(55);
    });

    it("gives a player who leaves the home theirs back, owed to one away", async () => {
        const home = await openHome();
        home.putIn("ben", Ember, 10);
        home.putIn("cy", Sulfur, 40);
        removePlayer(home.scene.world, home.players.cy);
        setTestGroup(home.scene.world, home.lantern, { members: ["ada"] });
        home.scene.step(0.3);
        expect(home.puts()).toEqual([]);
        expect(home.held("ben").ember).toBe(60);
        expect(home.scene.world.get(NightLedgerTrait)?.owed).toEqual({
            cy: { sulfur: 40 },
        });
    });
});

describe("the pick", () => {
    it("is every member's to change, and every member's window shows it", async () => {
        const home = await openHome();
        home.scene.step(0.3);
        expect(home.bill("ben")).toMatchObject({
            isRise: true,
            difficulty: Standard,
        });
        expect(home.pick("ben", false, Hard)).toBe(Accepted);
        expect(home.bill("ada")).toMatchObject({
            isRise: false,
            difficulty: Hard,
        });
    });

    it("opens hard only on a replay, and no replay before level 2", async () => {
        const home = await openHome();
        expect(home.pick("ada", true, Hard)).toBe("not-open");
        const first = await openHome({ level: 1, sparks: [] });
        expect(first.pick("ada", false)).toBe("not-open");
    });

    it("leaves what is put in for the next level under a replay, which spends none of it", async () => {
        const home = await openHome();
        home.putIn("ada", Ember, 20);
        home.pick("ada", false);
        expect(home.start("ben", false)).toBe(Accepted);
        expect(home.puts()).toHaveLength(1);
        expect(home.record()).toMatchObject({
            isRise: false,
            stake: {},
            deposits: [],
        });
    });

    it("gives a member off a replay's list theirs back at its start, and keeps the list's", async () => {
        const home = await openHome();
        home.putIn("ada", Ember, 20);
        home.putIn("cy", Ember, 15);
        home.walk("cy", home.circle() + 2);
        home.pick("ada", false);
        expect(home.start("ben", false)).toBe(Accepted);
        expect(home.puts()).toEqual([
            { account: "ada", material: "ember", count: 20 },
        ]);
        expect(home.held("cy").ember).toBe(60);
    });
});

describe("each member's bill", () => {
    it("shows every member's spot and who is in, wherever the member stands, and leaves with the home", async () => {
        const home = await openHome({ here: ["ben"] });
        home.putIn("ada", Ember, 5);
        home.walk("ben", home.circle() + 40);
        expect(home.bill("ben")).toMatchObject({
            spots: [
                { account: "ada", isIn: true },
                { account: "ben", isIn: false },
                { account: "cy", isIn: false },
            ],
            puts: [{ account: "ada", material: "ember", count: 5 }],
        });
        setTestGroup(home.scene.world, home.lantern, { members: ["ada"] });
        home.scene.step(0.3);
        expect(home.bill("ben")).toBeUndefined();
    });

    it("names each helper on the card, and whether a start would list them", async () => {
        const home = await openHome();
        expect(home.ask("ada", "openNight", { isOpen: true })).toBe(Accepted);
        home.join("dee", 3);
        writeCommand(requireAuthority(home.scene.world), home.players.dee, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
        home.scene.step(0.3);
        expect(home.bill("ada")?.helpers).toEqual([
            { account: "dee", isIn: true, isInside: true },
        ]);
        home.walk("dee", home.circle() + 2);
        expect(home.bill("ada")?.helpers).toEqual([]);
    });

    it("names the home it was written for", async () => {
        const home = await openHome();
        home.scene.step(0.3);
        expect(home.bill("ada")?.home).toBe(home.group.get(GroupTrait)?.id);
        expect(home.bill("ada")?.home).not.toBe("");
    });

    it("lists no member among the helpers, though the card still holds them", async () => {
        const home = await openHome();
        expect(home.ask("ada", "openNight", { isOpen: true })).toBe(Accepted);
        home.join("dee", 3);
        writeCommand(requireAuthority(home.scene.world), home.players.dee, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
        home.scene.step(0.3);
        setGroupRecord(requireAuthority(home.scene.world), home.group, {
            members: [...(home.group.get(GroupTrait)?.members ?? []), "dee"],
        });
        home.scene.step(0.3);
        expect(home.bill("ada")?.helpers).toEqual([]);
        expect(home.bill("ada")?.spots).toContainEqual({
            account: "dee",
            isIn: true,
        });
    });

    it("reaches no player outside the home", async () => {
        const home = await openHome();
        const dee = home.join("dee", 3);
        home.scene.step(0.3);
        expect(dee.has(NightBillTrait)).toBe(false);
    });
});

/** Fills the rise's need: 23, 15 and 7 embers, and Ben's 96 sulfur. */
function fill(home: Awaited<ReturnType<typeof openHome>>) {
    home.putIn("ada", Ember, 23);
    home.putIn("ben", Ember, 15);
    home.putIn("cy", Ember, 7);
    home.putIn("ben", Sulfur, 96);
}

describe("the start", () => {
    it("refuses a short total and spends nothing", async () => {
        const home = await openHome();
        home.putIn("ada", Ember, 45);
        home.putIn("ben", Sulfur, 88);
        expect(home.start("ada")).toBe("short");
        expect(home.puts()).toHaveLength(2);
        expect(home.record()).toBeUndefined();
    });

    it("refused short, leaves in the lantern what is past the need, which only a start or the next look gives back", async () => {
        const home = await openHome();
        //  As between two looks at the ring: Ada's 5 past the need, counted,
        //  and the sulfur eight short.
        const puts = [
            { account: "ada", material: Ember, count: 50 },
            { account: "ben", material: Sulfur, count: 88 },
        ];
        addOrSetTrait(
            requireAuthority(home.scene.world),
            home.group,
            LanternDepositTrait,
            { puts },
        );
        expect(home.start("ada")).toBe("short");
        expect(home.puts()).toEqual(puts);
    });

    it("by any member inside the ring spends exactly the need, and records who put in what", async () => {
        const home = await openHome();
        fill(home);
        expect(home.start("cy")).toBe(Accepted);
        expect(home.puts()).toEqual([]);
        const record = home.record();
        expect(record).toMatchObject({
            isRise: true,
            staker: "cy",
            stake: { ember: 45, sulfur: 96 },
            deposits: [
                { account: "ada", embers: 23 },
                { account: "ben", embers: 15 },
                { account: "cy", embers: 7 },
            ],
            sources: [{ material: "sulfur", count: 96, from: "ben" }],
        });
        expect([...readListAccounts([...(record?.list ?? [])])].sort()).toEqual(
            ["ada", "ben", "cy"],
        );
    });

    it("counts no put of a member outside the ring, and gives it back at the start", async () => {
        const home = await openHome();
        fill(home);
        home.walk("cy", home.circle() + 2);
        expect(home.start("ada")).toBe("short");
        home.putIn("ada", Ember, 7);
        expect(home.start("ada")).toBe(Accepted);
        expect(home.puts()).toEqual([]);
        expect(home.held("cy").ember).toBe(60);
        expect(home.record()?.deposits).not.toContainEqual(
            expect.objectContaining({ account: "cy" }),
        );
    });

    it("is refused outside the ring, to a stranger, with a pick another changed, with no spark and while the bell rests", async () => {
        const home = await openHome();
        fill(home);
        home.walk("cy", home.circle() + 2);
        expect(home.start("cy")).toBe("too-far");
        home.join("dee", 3);
        expect(home.start("dee")).toBe("not-yours");
        home.pick("ben", false);
        expect(home.start("ada")).toBe("changed");
        home.pick("ben", true);
        setTestGroup(home.scene.world, home.lantern, { sparks: [] });
        expect(home.start("ada")).toBe("no-spark");
        setGroupRecord(requireAuthority(home.scene.world), home.group, {
            restEndsAtSeconds: readUnixSeconds(home.scene.world) + restSeconds,
        });
        //  Past the commands' rate.
        home.scene.step(1);
        expect(home.start("ada")).toBe("resting");
        expect(home.record()).toBeUndefined();
    });

    it("names the day's held rise when the window's first pick, the rise, is pressed while it is held", async () => {
        const home = await openHome();
        setGroupRecord(requireAuthority(home.scene.world), home.group, {
            riseHeldAtSeconds: readUnixSeconds(home.scene.world),
        });
        home.scene.step(0.3);
        //  The window opens on the next rise, locked until it frees.
        expect(home.bill("ada")?.isRise).toBe(true);
        expect(home.start("ada")).toBe("already-rung");
        expect(startRefusalLines["already-rung"]).toBe(
            "This night can start at nightfall: the home held one today",
        );
        expect(home.record()).toBeUndefined();
    });

    it("names the level cap when a stale rise press reaches a home that can only replay", async () => {
        const home = await openHome({ level: 12 });
        home.scene.step(0.3);
        expect(home.bill("ada")?.isRise).toBe(false);
        expect(home.start("ada")).toBe("at-top");
        expect(home.record()).toBeUndefined();
        expect(startRefusalLines["at-top"]).toBe(
            "This home is already at level 12. Replay this level",
        );
        expect(startRefusalLines["not-open"]).toBe(
            "Hold this night at the difficulty before to open that one",
        );
    });

    it("keeps a tenth of a lost stake and gives each payer their share of the rest", async () => {
        const home = await openHome();
        fill(home);
        home.start("ada");
        endNight(home.scene, SiegeStage.Lost);
        expect([home.held("ada"), home.held("ben"), home.held("cy")]).toEqual([
            { ember: 60 - 23 + 21, sulfur: 160 },
            { ember: 60 - 15 + 13, sulfur: 150 },
            { ember: 60 - 7 + 6, sulfur: 160 },
        ]);
    });

    it("keeps a held rise's stake, and the lantern is empty for the next level", async () => {
        const home = await openHome();
        fill(home);
        home.start("ada");
        endNight(home.scene, SiegeStage.Held);
        expect(home.group.get(GroupTrait)?.level).toBe(4);
        expect(home.puts()).toEqual([]);
        expect(home.held("ben").sulfur).toBe(64);
    });

    it("needs nothing put in for a first night", async () => {
        const home = await openHome({ level: 1, sparks: [], members: [] });
        expect(home.start("ada")).toBe(Accepted);
        expect(home.record()).toMatchObject({ isRise: true, stake: {} });
        expect(home.start("ada")).toBe("not-now");
    });
});

describe("the boost", () => {
    //  The night to level 4 pays 45 each, so the flame's step costs 5 a
    //  head on the rise and 3 on the level-4 replay, which pays 22.
    const { Flame } = BoostStep;

    it("is bought for every head on the list with the rise's stake, and the start spends both", async () => {
        const home = await openHome();
        expect(home.pick("ada", true, Standard, Flame)).toBe(Accepted);
        home.putIn("ada", Ember, 38);
        home.putIn("ben", Ember, 15);
        home.putIn("cy", Ember, 7);
        home.putIn("ben", Sulfur, 96);
        expect(home.start("cy")).toBe("changed");
        expect(home.start("cy", true, Standard, Flame)).toBe(Accepted);
        expect(home.puts()).toEqual([]);
        expect(home.record()).toMatchObject({
            stake: { ember: 45, sulfur: 96 },
            boostEmbers: 15,
        });
        const siege = home.scene.world.queryFirst(sieges)?.get(SiegeTrait);
        expect(siege?.boost).toBe(Flame);
        //  The flame's step holds a fifth more flame for the three.
        expect(siege?.fullFlame).toBeCloseTo(readFullFlame(3) * 1.2, 5);
        expect(home.held("ada").ember).toBe(22);
        //  The first wave's opening writes the full flame again.
        const isWave = () =>
            home.scene.world.queryFirst(sieges)?.get(SiegeTrait)?.stage ===
            SiegeStage.Wave;
        stepUntil(home.scene, isWave, { maxSeconds: 60 });
        expect(
            home.scene.world.queryFirst(sieges)?.get(SiegeTrait)?.fullFlame,
        ).toBeCloseTo(readFullFlame(3) * 1.2, 5);
    }, 60_000);

    it("refuses a start short of the boost and spends nothing", async () => {
        const home = await openHome();
        home.pick("ada", true, Standard, Flame);
        home.putIn("ada", Ember, 45);
        home.putIn("ben", Sulfur, 96);
        expect(home.start("ada", true, Standard, Flame)).toBe("short");
        expect(home.puts()).toHaveLength(2);
        expect(home.record()).toBeUndefined();
    });

    it("opens from the night to level 4", async () => {
        const home = await openHome({ level: 2 });
        expect(home.pick("ada", true, Standard, Flame)).toBe("not-open");
        expect(home.pick("ada", true, Standard)).toBe(Accepted);
    });

    it("spends a replay's boost from the latest puts and keeps the rest for the rise", async () => {
        const home = await openHome({ level: 4 });
        home.pick("ada", false, Standard, Flame);
        home.putIn("ada", Ember, 20);
        home.putIn("ben", Ember, 10);
        expect(home.start("ben", false, Standard, Flame)).toBe(Accepted);
        expect(home.puts()).toEqual([
            { account: "ada", material: Ember, count: 20 },
            { account: "ben", material: Ember, count: 1 },
        ]);
        expect(home.record()).toMatchObject({
            isRise: false,
            stake: {},
            boostEmbers: 9,
        });
    });
});

describe("the retry", () => {
    const { Flame } = BoostStep;

    it("opens a lost night's setup on its last choices, for every member", async () => {
        const home = await openHome({ level: 4 });
        home.pick("ada", false, Hard, Flame);
        home.putIn("ada", Ember, 30);
        expect(home.start("ben", false, Hard, Flame)).toBe(Accepted);
        home.scene.step(0.3);
        endNight(home.scene, SiegeStage.Lost);
        home.scene.step(0.3);
        for (const account of ["ada", "ben", "cy"])
            expect(home.bill(account), account).toMatchObject({
                isRise: false,
                difficulty: Hard,
                boost: Flame,
            });
        //  Start's own checks still decide, as the bell's rest after a
        //  loss from level 4.
        home.scene.step(1);
        expect(home.start("cy", false, Hard, Flame)).toBe("resting");
    });

    it("opens a lost rise on the rise again, and a held night on the first pick", async () => {
        const lost = await openHome();
        fill(lost);
        expect(lost.start("ada")).toBe(Accepted);
        endNight(lost.scene, SiegeStage.Lost);
        lost.scene.step(0.3);
        expect(lost.bill("ben")).toMatchObject({
            isRise: true,
            difficulty: Standard,
            boost: BoostStep.None,
        });
        const held = await openHome({ level: 4 });
        held.pick("ada", false, Hard);
        expect(held.start("ben", false, Hard)).toBe(Accepted);
        endNight(held.scene, SiegeStage.Held);
        held.scene.step(0.3);
        expect(held.bill("ben")).toMatchObject({
            difficulty: Standard,
            boost: BoostStep.None,
        });
    });
});

/** Opens `home`'s night and puts Dee, standing in its ring, on its card as
 *  a helper with 60 embers. */
function enrolDee(home: Awaited<ReturnType<typeof openHome>>) {
    expect(home.ask("ada", "openNight", { isOpen: true })).toBe(Accepted);
    const dee = home.players.dee ?? home.join("dee", 3);
    writeCommand(requireAuthority(home.scene.world), dee, {
        command: nightPlugin.commands.enrol,
        payload: {},
    });
    home.scene.step(0.3);
    return dee;
}

describe("a helper's spot", () => {
    it("takes a card helper's embers into their own spot and keeps them, and nothing else", async () => {
        const home = await openHome();
        enrolDee(home);
        expect(home.putIn("dee", Ember, 10)).toBe(Accepted);
        expect(home.putIn("dee", Sulfur, 8)).toBe("not-needed");
        home.scene.step(0.6);
        expect(home.puts()).toEqual([
            { account: "dee", material: "ember", count: 10 },
        ]);
        expect(home.takeBack("dee", Ember, 4)).toBe(Accepted);
        expect(home.held("dee").ember).toBe(54);
        expect(home.pick("dee", false)).toBe("not-yours");
    });

    it("counts a helper's embers toward the home's need, a head on the list", async () => {
        const home = await openHome();
        enrolDee(home);
        home.putIn("dee", Ember, 25);
        home.putIn("ada", Ember, 20);
        home.putIn("ben", Sulfur, 96);
        expect(home.start("ada")).toBe(Accepted);
        expect(home.record()?.deposits).toContainEqual({
            account: "dee",
            embers: 25,
        });
    });

    it("gives the helper's whole deposit back when a member takes them off the card", async () => {
        const home = await openHome();
        const dee = enrolDee(home);
        home.putIn("dee", Ember, 10);
        expect(home.ask("ben", "dismiss", { helper: dee })).toBe(Accepted);
        home.scene.step(0.3);
        expect(home.puts()).toEqual([]);
        expect(home.held("dee").ember).toBe(60);
    });

    it("takes a helper who steps out of the circle off the card and gives theirs back", async () => {
        const home = await openHome();
        enrolDee(home);
        home.putIn("dee", Ember, 10);
        home.walk("dee", home.circle() + 2);
        expect(home.puts()).toEqual([]);
        expect(home.held("dee").ember).toBe(60);
        expect(home.bill("ada")?.helpers).toEqual([]);
    });

    it("gives a marked helper who steps out their embers back to the bag, as a marked take-back does", async () => {
        const home = await openHome();
        const dee = enrolDee(home);
        home.putIn("dee", Ember, 10);
        addOrSetTrait(
            requireAuthority(home.scene.world),
            dee,
            CombatMarkTrait,
            {
                untilSeconds:
                    readUnixSeconds(home.scene.world) + combatMarkSeconds,
            },
        );
        home.walk("dee", home.circle() + 2);
        expect(home.puts()).toEqual([]);
        expect(home.carried("dee")).toBe(10);
        expect(home.held("dee").ember).toBe(50);
    });

    it("starts the night without a helper who stepped out, and gives theirs back", async () => {
        const home = await openHome();
        enrolDee(home);
        home.putIn("dee", Ember, 10);
        home.putIn("ada", Ember, 45);
        home.putIn("ben", Sulfur, 96);
        home.walk("dee", home.circle() + 2);
        //  The helper's embers no longer count, so a member makes them up.
        expect(home.start("ada")).toBe("short");
        home.putIn("ada", Ember, 10);
        expect(home.start("ada")).toBe(Accepted);
        const record = home.record();
        expect(record?.stake).toEqual({ ember: 45, sulfur: 96 });
        expect(
            [...readListAccounts([...(record?.list ?? [])])].sort(),
        ).not.toContain("dee");
        expect(record?.deposits).not.toContainEqual(
            expect.objectContaining({ account: "dee" }),
        );
        expect(home.puts()).toEqual([]);
        expect(home.held("dee").ember).toBe(60);
    });

    it("keeps a helper on one card: an ask at a second home takes them off the first, theirs back", async () => {
        const home = await openHome();
        const dee = enrolDee(home);
        home.putIn("dee", Ember, 10);
        //  A second open home whose circle overlaps the first's.
        const circle = home.circle();
        const other = spawnTestLantern(home.scene.world, {
            position: [2 * circle - 6, 0, 0],
            level: 3,
            leader: "eve",
        });
        home.scene.step(1 / 60);
        runAuthoritativeSystemForTest(
            {
                world: home.scene.world,
                step: () => home.scene.step(1 / 60),
            },
            (step) => {
                const light = readLanternLights(home.scene.world).find(
                    ({ entity }) => entity === other,
                );
                if (!light) throw new Error("No second light.");
                setNightOpen(step, light, true);
            },
        );
        //  Inside both circles, nearer the second.
        home.walk("dee", circle - 2);
        writeCommand(requireAuthority(home.scene.world), dee, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
        home.scene.step(0.3);
        expect(readCardHelpers(home.scene.world, other)).toContain("dee");
        expect(readCardHelpers(home.scene.world, home.lantern)).not.toContain(
            "dee",
        );
        expect(home.puts()).toEqual([]);
        expect(home.held("dee").ember).toBe(60);
        expect(home.helperBill("dee")?.home).toBe(
            readTestGroup(other).get(GroupTrait)?.id,
        );
    });

    it("keeps a helper on one card whoever asks the room to place them", async () => {
        const home = await openHome();
        enrolDee(home);
        home.putIn("dee", Ember, 10);
        const other = spawnTestLantern(home.scene.world, {
            position: [2 * home.circle() - 6, 0, 0],
            level: 3,
            leader: "eve",
        });
        //  Inside both circles.
        home.walk("dee", home.circle() - 2);
        home.scene.step(1 / 60);
        runAuthoritativeSystemForTest(
            {
                world: home.scene.world,
                step: () => home.scene.step(1 / 60),
            },
            (step) => {
                const light = readLanternLights(home.scene.world).find(
                    ({ entity }) => entity === other,
                );
                if (!light) throw new Error("No second light.");
                setNightOpen(step, light, true);
                expect(askToJoin(step, light, "dee")).toBeNull();
            },
        );
        home.scene.step(0.3);
        expect(readCardHelpers(home.scene.world, other)).toEqual(["dee"]);
        expect(readCardHelpers(home.scene.world, home.lantern)).not.toContain(
            "dee",
        );
        expect(home.held("dee").ember).toBe(60);
    });

    it("gives a trimmed helper theirs back as members fill the ring", async () => {
        const many = ["ben", "cy", "eve", "fay", "gus", "hal", "ivy"];
        const home = await openHome({ members: many, here: ["ben"] });
        enrolDee(home);
        home.putIn("dee", Ember, 10);
        for (const account of many.slice(1)) home.join(account, 3);
        home.scene.step(0.3);
        expect(home.puts()).toEqual([]);
        expect(home.held("dee").ember).toBe(60);
    });

    it("owes a helper who left the room theirs", async () => {
        const home = await openHome();
        const dee = enrolDee(home);
        home.putIn("dee", Ember, 10);
        removePlayer(home.scene.world, dee);
        home.scene.step(0.3);
        expect(home.puts()).toEqual([]);
        expect(home.scene.world.get(NightLedgerTrait)?.owed).toEqual({
            dee: { ember: 10 },
        });
    });

    it("gives a helper theirs back when the home closes its night or the room forgets its card", async () => {
        const home = await openHome();
        enrolDee(home);
        home.putIn("dee", Ember, 10);
        expect(home.ask("ada", "openNight", { isOpen: false })).toBe(Accepted);
        home.scene.step(0.3);
        expect(home.held("dee").ember).toBe(60);
        enrolDee(home);
        home.putIn("dee", Ember, 10);
        //  A restart forgets the card, which is never saved.
        const card = findCard(home.scene.world, home.lantern);
        if (!card) throw new Error("No card.");
        destroy(requireAuthority(home.scene.world), card);
        home.scene.step(0.3);
        expect(home.puts()).toEqual([]);
        expect(home.held("dee").ember).toBe(60);
    });

    it("gives a lost night's helper their share of the stake back", async () => {
        const home = await openHome();
        enrolDee(home);
        home.putIn("dee", Ember, 25);
        home.putIn("ada", Ember, 20);
        home.putIn("ben", Sulfur, 96);
        expect(home.start("ada")).toBe(Accepted);
        endNight(home.scene, SiegeStage.Lost);
        //  A tenth of the 45 is kept, 5 rounded up: Dee's 25 of 45 share
        //  the 40 back, 22 rounded down.
        expect(home.held("dee").ember).toBe(60 - 25 + 22);
    });

    it("writes the host's bill on the helper's page alone, and takes it off with the helper", async () => {
        const home = await openHome();
        const dee = enrolDee(home);
        home.putIn("dee", Ember, 10);
        home.scene.step(0.3);
        expect(home.helperBill("dee")).toMatchObject({
            home: home.group.get(GroupTrait)?.id,
            helpers: [{ account: "dee", isIn: true, isInside: true }],
            puts: [{ account: "dee", material: "ember", count: 10 }],
        });
        expect(home.helperBill("ada")).toBeUndefined();
        expect(dee.has(NightBillTrait)).toBe(false);
        home.walk("dee", home.circle() + 2);
        expect(home.helperBill("dee")).toBeUndefined();
    });
});

describe("a home that sleeps", () => {
    it("refuses the bell on the step its member accepts an invitation", async () => {
        let acceptBeforeBell: ((step: AuthoritativeStep) => void) | undefined;
        const joining = definePlugin(() => ({
            name: "join-before-bell",
            systems: [
                defineSystem({
                    name: "acceptBeforeBell",
                    phase: Phase.Rules,
                    before: [nightPlugin.systems.advanceNight],
                    run: (step) => acceptBeforeBell?.(step),
                }),
            ],
        }));
        const home = await openHome({
            level: 1,
            sparks: [],
            members: [],
            plugins: [joining()],
        });
        const world = home.scene.world;
        const writer = requireAuthority(world);
        const visitor = home.join("visitor", 3);
        runAuthoritativeSystemForTest(
            { world, step: () => home.scene.step(1 / 60) },
            (step) => {
                expect(
                    inviteToGroup(
                        step,
                        home.group,
                        "ada",
                        { player: readPlayerId(visitor), name: "visitor" },
                        readUnixSeconds(world),
                    ),
                ).toBeNull();
                const cell = [6, 0, 6] as const;
                const torch = spawn(step, {
                    position: readPieceCentre({
                        piece: HomePiece.Torch,
                        cell,
                        quarterTurns: 0,
                    }),
                    traits: [
                        PieceTrait({
                            piece: HomePiece.Torch,
                            x: 6,
                            y: 0,
                            z: 6,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: "ada",
                            isStored: false,
                            storedBy: "",
                        }),
                        LanternPieceTrait({ lantern: home.lantern }),
                    ],
                });
                foldPieces(
                    step,
                    world,
                    home.lantern,
                    [torch],
                    readUnixSeconds(world),
                );
            },
        );
        removePlayer(world, home.players.ada);
        acceptBeforeBell = (step) => {
            acceptBeforeBell = undefined;
            expect(
                acceptInvitation(
                    step,
                    home.group,
                    { player: readPlayerId(visitor), name: "visitor" },
                    readUnixSeconds(world),
                ),
            ).toBeNull();
        };
        const bell = writeCommand(writer, visitor, {
            command: nightPlugin.commands.start,
            payload: {
                lantern: home.lantern,
                isRise: true,
                difficulty: Standard,
                boost: BoostStep.None,
            },
        });
        home.scene.step(1 / 60);

        expect(home.group.get(GroupTrait)?.members).toContain(
            readPlayerId(visitor),
        );
        expect(findCommandResult(world, visitor, bell)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-now",
        });
        expect(countSleepingPieces(world)).toBe(1);
        for (let tick = 0; tick < 3; tick++) home.scene.step(1 / 60);
        expect(home.start("visitor")).toBe(Accepted);
    });

    it("refuses the bell while its home stands again, and rings it once every piece stands", async () => {
        const home = await openHome({ level: 1, sparks: [], members: [] });
        const world = home.scene.world;
        const writer = requireAuthority(world);
        //  Forty torches clear of the lantern and its members, asleep.
        const torches = Array.from({ length: 40 }, (_, index) =>
            spawn(writer, {
                position: readPieceCentre({
                    piece: HomePiece.Torch,
                    cell: [6 + (index % 10), 0, 6 + Math.floor(index / 10)],
                    quarterTurns: 0,
                }),
                traits: [
                    PieceTrait({
                        piece: HomePiece.Torch,
                        x: 6 + (index % 10),
                        y: 0,
                        z: 6 + Math.floor(index / 10),
                        quarterTurns: 0,
                        variant: "",
                        placedBy: "ada",
                        isStored: false,
                        storedBy: "",
                    }),
                    LanternPieceTrait({ lantern: home.lantern }),
                ],
            }),
        );
        foldPieces(
            writer,
            world,
            home.lantern,
            torches,
            readUnixSeconds(world),
        );
        // The bell reaches the room on the first eligible wake step.
        expect(home.start("ada")).toBe("not-now");
        for (let step = 0; step < 10; step++) home.scene.step(1 / 60);
        expect(home.start("ada")).toBe(Accepted);
    });

    it("leaves a cleared sleeping piece asleep through the fight and the sweep's return", async () => {
        const home = await openHome({ level: 1, sparks: [], members: [] });
        const world = home.scene.world;
        const writer = requireAuthority(world);
        const placed = {
            piece: HomePiece.Torch,
            cell: [6, 0, 6],
            quarterTurns: 0,
        } as const;
        const record = {
            piece: placed.piece,
            x: 6,
            y: 0,
            z: 6,
            quarterTurns: 0,
            variant: "",
            placedBy: "ada",
            isStored: false,
            storedBy: "",
        };
        const torch = spawn(writer, {
            position: readPieceCentre(placed),
            traits: [
                PieceTrait(record),
                LanternPieceTrait({ lantern: home.lantern }),
            ],
        });
        foldPieces(
            writer,
            world,
            home.lantern,
            [torch],
            readUnixSeconds(world),
        );
        const blocker = spawn(writer, {
            traits: [PieceTrait({ ...record, placedBy: "" })],
        });
        // Establish the obstruction on a wake turn before ringing.
        home.scene.step(0.05);
        expect(home.lantern.get(HomeReturnTrait)).toMatchObject({
            waiting: 1,
            reason: ReturnWait.InTheWay,
        });
        expect(home.start("ada")).toBe(Accepted);
        expect(countSleepingPieces(world)).toBe(1);

        destroy(writer, blocker);
        home.scene.step(0.05);
        expect(countSleepingPieces(world)).toBe(1);
        endNight(home.scene, SiegeStage.Held);
        expect(countSleepingPieces(world)).toBe(1);

        setUnixSeconds(world, readUnixSeconds(world) + columnLeaveSeconds + 1);
        home.scene.step(0.1);
        expect(countSleepingPieces(world)).toBe(0);
    });
});

describe("embers carried and banked", () => {
    it("puts a drag's embers in from the source it names, and a press's carried first", async () => {
        const home = await openHome();
        const ada = readControlled(home.scene.world, home.players.ada)[0];
        addItem(requireAuthority(home.scene.world), ada, {
            item: Ember,
            count: 10,
        });
        home.scene.step(1 / 60);
        expect(home.putIn("ada", Ember, 4, EmberSource.Banked)).toBe(Accepted);
        expect(home.carried("ada")).toBe(10);
        expect(home.held("ada").ember).toBe(56);
        expect(home.putIn("ada", Ember, 6, EmberSource.Carried)).toBe(Accepted);
        expect(home.carried("ada")).toBe(4);
        expect(home.held("ada").ember).toBe(56);
        //  A press: the 4 carried, then 3 banked.
        expect(home.putIn("ada", Ember, 7)).toBe(Accepted);
        expect(home.carried("ada")).toBe(0);
        expect(home.held("ada").ember).toBe(53);
        expect(home.putIn("ada", Ember, 1, EmberSource.Carried)).toBe(
            "too-few",
        );
        expect(home.puts()).toEqual([
            { account: "ada", material: "ember", count: 17 },
        ]);
    });

    it("gives a stake taken back to the bank whichever source it came from, so no ember is made or lost", async () => {
        const home = await openHome();
        const ada = readControlled(home.scene.world, home.players.ada)[0];
        addItem(requireAuthority(home.scene.world), ada, {
            item: Ember,
            count: 10,
        });
        home.scene.step(1 / 60);
        expect(home.putIn("ada", Ember, 10, EmberSource.Carried)).toBe(
            Accepted,
        );
        expect(home.putIn("ada", Ember, 5, EmberSource.Banked)).toBe(Accepted);
        expect(home.takeBack("ada", Ember, 15)).toBe(Accepted);
        expect(home.carried("ada")).toBe(0);
        expect(home.held("ada").ember).toBe(70);
        expect(home.puts()).toEqual([]);
    });

    it("gives a marked player's stake back to the bag, so a put never banks past the mark", async () => {
        const home = await openHome();
        const authority = requireAuthority(home.scene.world);
        const ada = readControlled(home.scene.world, home.players.ada)[0];
        addItem(authority, ada, { item: Ember, count: 10 });
        home.scene.step(1 / 60);
        expect(home.putIn("ada", Ember, 10, EmberSource.Carried)).toBe(
            Accepted,
        );
        addOrSetTrait(authority, home.players.ada, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(home.scene.world) + combatMarkSeconds,
        });
        expect(home.takeBack("ada", Ember, 10)).toBe(Accepted);
        expect(home.carried("ada")).toBe(10);
        expect(home.held("ada").ember).toBe(60);
    });
});
