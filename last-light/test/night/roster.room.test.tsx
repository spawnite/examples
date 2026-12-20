// @vitest-environment node
import { BoostStep } from "../../src/night/boost";
import { afterEach, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    CommandStatus,
    createQuery,
    readControlled,
    readPlayerId,
    readPlayers,
    sendCommand,
    teleport,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { readWritableWorld } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { readLanternLights } from "../../src/night/lanterns";
import { Entity as SceneEntity, Landscape } from "@spawnite/engine";
import {
    createNightClockProps,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import { NightDifficulty } from "../../src/night/difficulty";
import { night, nightPrefab } from "../../src/night/night.plugin";
import {
    findCard,
    NightCardRoomTrait,
    NightCardTrait,
    readCircleMetres,
} from "../../src/night/list";
import { NightPayTrait } from "../../src/night/pay";
import {
    NightOutcome,
    NightRecordTrait,
    NightRole,
} from "../../src/night/record";
import { readStakeBack } from "../../src/night/rest";
import { NightResultTrait } from "../../src/night/result";
import { BoardTallyTrait } from "../../src/board/tally";
import { BoardColumn } from "../../src/board/rules";
import {
    endSiege,
    readSealedAccounts,
    SealedRosterTrait,
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { rosterCap } from "../../src/night/table";
import { LanternTrait, type LanternLevel } from "../../src/lantern/lantern";
import { setTestGroup, spawnTestLantern } from "../group/fixtures";
import { readRiseCost } from "../../src/gathering/resources";
import { giveMaterials } from "./saveFixture";
import { startPageNight } from "./pageStart";

//  The night's list in a room, each order sent over the wire from a page:
//  the home opens its night, helpers ask onto its card, a member takes one
//  off, and the bell fixes the list from the card and the circle. Nobody
//  joins after it.

/** The engine's meadow a second into the night, with the night's own
 *  entity, as the game's scene stands it. */
function NightLane() {
    return (
        <Landscape
            map="meadow"
            {...createNightClockProps(cycleSeconds - nightSeconds + 1)}
        >
            <SceneEntity prefab={nightPrefab} />
        </Landscape>
    );
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

const lanterns = createQuery(LanternTrait);
const sieges = createQuery(SiegeTrait);
const results = createQuery(NightResultTrait);

/** A room with a page for each of `names`, a home of `members` planted at
 *  the first page's feet, and each page's character `metres[index]` east
 *  of the lantern. */
async function openHome(
    names: readonly string[],
    members: readonly string[],
    metres: readonly number[],
    level: LanternLevel = 1,
) {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const pages: TestPage[] = [];
    for (const name of names) pages.push(await opened.joinPage({ name }));
    const accounts = pages.map((page) => readPlayerId(page.player));
    await opened.runAuthoritativeSystem((step) => {
        const [first] = readControlled(opened.world, pages[0].player);
        const at = first?.get(TransformTrait)?.position;
        if (!at) throw new Error("The first page has no character.");
        const feet = { x: at.x, y: at.y, z: at.z };
        const world = readWritableWorld(opened.world);
        const lantern = spawnTestLantern(world, {
            position: [feet.x, feet.y, feet.z],
            planter: accounts[0],
        });
        setTestGroup(world, lantern, {
            leader: accounts[0],
            members: members.map((name) => accounts[names.indexOf(name)]),
            level,
        });
        pages.forEach((page, index) => {
            const [character] = readControlled(opened.world, page.player);
            if (character)
                teleport(step, character, {
                    position: new Vector3(
                        feet.x + metres[index],
                        feet.y,
                        feet.z + 1,
                    ),
                });
        });
    });
    await opened.play(0.5);
    const send = async <Result,>(sent: Promise<Result>) =>
        opened.playUntil(sent);
    return { opened, pages, accounts, send };
}

/** The page's own copy of the home's lantern. */
function findPageLantern(world: World): Entity {
    const lantern = world.queryFirst(lanterns);
    if (!lantern) throw new Error("The page holds no lantern.");
    return lantern;
}

/** The page's own copy of the player `account`. */
function findPagePlayer(world: World, account: string) {
    const player = readPlayers(world).find(
        (each) => readPlayerId(each) === account,
    );
    if (!player) throw new Error(`The page holds no player ${account}.`);
    return player;
}

/** A command's answer as one word: its refusal, or its status. */
const statusOf = (result: { status: CommandStatus; reason?: unknown }) =>
    result.status === CommandStatus.Refused
        ? String(result.reason)
        : result.status;

it("fixes the list at the bell: a member in the circle, never one outside, a helper on the card, none removed, and no stranger on a closed night", async () => {
    const names = ["ada", "ben", "cal", "dee", "eve", "fay"];
    //  Cal stands past the wall; everyone else inside the circle.
    const { opened, pages, accounts, send } = await openHome(
        names,
        ["ada", "ben", "cal"],
        [1, 2, 0, 3, 4, 5],
    );
    const [ada, ben, cal, dee, eve, fay] = pages;
    const [light] = readLanternLights(opened.world);
    await opened.runAuthoritativeSystem((step) => {
        const [character] = readControlled(opened.world, cal.player);
        if (character)
            teleport(step, character, {
                position: new Vector3(
                    light.x + readCircleMetres(light.radius) + 4,
                    light.y,
                    light.z,
                ),
            });
    });
    await opened.play(0.5);
    const ask = (page: TestPage) =>
        send(sendCommand(page.world, night.commands.enrol, {}));
    //  Closed until a member opens it: the stranger is refused.
    expect(statusOf(await ask(fay))).toBe("closed");
    expect(
        statusOf(
            await send(
                sendCommand(ada.world, night.commands.openNight, {
                    lantern: findPageLantern(ada.world),
                    isOpen: true,
                }),
            ),
        ),
    ).toBe(CommandStatus.Accepted);
    expect(statusOf(await ask(dee))).toBe(CommandStatus.Accepted);
    expect(statusOf(await ask(eve))).toBe(CommandStatus.Accepted);
    //  Ben, a member who will not ring, takes Eve off the card.
    expect(
        statusOf(
            await send(
                sendCommand(ben.world, night.commands.dismiss, {
                    lantern: findPageLantern(ben.world),
                    helper: findPagePlayer(ben.world, accounts[4]),
                }),
            ),
        ),
    ).toBe(CommandStatus.Accepted);
    //  Who was taken off stays the room's: no page's card names Eve.
    await opened.play(0.5);
    for (const page of [ada, dee, fay]) {
        const card = findCard(page.world, findPageLantern(page.world));
        expect(card?.get(NightCardTrait)?.helpers).toEqual([accounts[3]]);
        expect(card?.has(NightCardRoomTrait)).toBe(false);
    }
    expect(
        statusOf(
            await send(
                sendCommand(ada.world, night.commands.start, {
                    lantern: findPageLantern(ada.world),
                    isRise: true,
                    difficulty: NightDifficulty.Standard,
                    boost: BoostStep.None,
                }),
            ),
        ),
    ).toBe(CommandStatus.Accepted);
    const siege = opened.world.queryFirst(sieges);
    if (!siege) throw new Error("The bell called no night.");
    expect(new Set(readSealedAccounts(siege))).toEqual(
        new Set([accounts[0], accounts[1], accounts[3]]),
    );
    //  Nobody joins once it rang: not the stranger, nor Cal from outside.
    expect(statusOf(await ask(fay))).toBe("not-now");
    expect(statusOf(await ask(cal))).toBe("too-far");
    expect(readSealedAccounts(siege)).toHaveLength(3);
}, 120_000);

it.each([0, 1])(
    "names no starter on a page that stands by, and gives no page another's receipt: the member at %i puts the stake in and starts",
    async (rings) => {
        const { opened, pages, accounts, send } = await openHome(
            ["ada", "ben", "fay"],
            ["ada", "ben"],
            [1, 2, 3],
            2,
        );
        const [ada, ben, fay] = pages;
        await opened.runAuthoritativeSystem(() => {
            for (const page of [ada, ben])
                giveMaterials(
                    readWritableWorld(opened.world),
                    page.player,
                    readRiseCost(3),
                );
        });
        await opened.play(0.5);
        await send(
            startPageNight(
                pages[rings].world,
                findPageLantern(pages[rings].world),
            ),
        );
        await opened.play(0.5);
        const seen = fay.world.queryFirst(sieges);
        if (!seen) throw new Error("Fay's page holds no night.");
        expect(readSealedAccounts(seen)).toEqual(accounts.slice(0, 2).sort());
        expect(seen.has(NightRecordTrait)).toBe(false);
        expect(seen.has(SiegeRosterTrait)).toBe(false);
        await opened.runAuthoritativeSystem((step) => {
            const siege = opened.world.queryFirst(sieges);
            if (!siege) throw new Error("The bell called no night.");
            endSiege(step, siege, SiegeStage.Held);
        });
        await opened.play(1);
        const paid = (page: TestPage) =>
            accounts.filter((account) =>
                findPagePlayer(page.world, account).has(NightPayTrait),
            );
        expect(paid(ada)).toEqual([accounts[0]]);
        expect(paid(ben)).toEqual([accounts[1]]);
        expect(paid(fay)).toEqual([]);
        //  The stake is its payer's alone.
        const staked = [ada, ben].map(
            (page, index) =>
                findPagePlayer(page.world, accounts[index]).get(NightPayTrait)
                    ?.nights[0]?.stake ?? null,
        );
        expect(staked[rings]).toEqual(readRiseCost(3));
        expect(staked[1 - rings]).toEqual({});
    },
    120_000,
);

it("gives each listed player's page every listed player's creatures, damage and revives once the night settles, beside no other's pay, a page off the list none, and every page the word it was kept", async () => {
    const { opened, pages, accounts, send } = await openHome(
        ["ada", "ben", "fay"],
        ["ada", "ben"],
        [1, 2, 3],
        2,
    );
    const [ada, ben, fay] = pages;
    await opened.runAuthoritativeSystem(() =>
        giveMaterials(
            readWritableWorld(opened.world),
            ada.player,
            readRiseCost(3),
        ),
    );
    await opened.play(0.5);
    await send(startPageNight(ada.world, findPageLantern(ada.world)));
    await opened.play(0.5);
    await opened.runAuthoritativeSystem((step) => {
        const siege = opened.world.queryFirst(sieges);
        if (!siege) throw new Error("The bell called no night.");
        const tallied = (damage: number, embers: number, revives: number) => ({
            damage: { value: damage, reachedAtSeconds: 1 },
            embers: { value: embers, reachedAtSeconds: embers > 0 ? 1 : 0 },
            revives: { value: revives, reachedAtSeconds: 1 },
        });
        addOrSetTrait(step, siege, BoardTallyTrait, {
            players: {
                [accounts[0]]: tallied(1_010, 0, 1),
                [accounts[1]]: tallied(860, 2, 0),
            },
            order: [accounts[0], accounts[1]],
            names: {},
            kills: { [accounts[0]]: 31, [accounts[1]]: 27 },
            revives: [],
        });
        endSiege(step, siege, SiegeStage.Held);
    });
    await opened.play(1);
    //  Fay stands in the room but is on no list: the night's stats are
    //  its own players' alone.
    expect(
        fay.world.queryFirst(results)?.get(NightResultTrait),
    ).toBeUndefined();
    for (const page of [ada, ben]) {
        const result = page.world.queryFirst(results)?.get(NightResultTrait);
        expect(result?.rows).toEqual([
            {
                account: accounts[0],
                name: "ada",
                role: NightRole.Member,
                creatures: 31,
                damage: 1_010,
                flame: 0,
                revives: 1,
                leads: [BoardColumn.Damage, BoardColumn.Revives],
            },
            {
                account: accounts[1],
                name: "ben",
                role: NightRole.Member,
                creatures: 27,
                damage: 860,
                flame: 2,
                revives: 0,
                leads: [BoardColumn.Embers],
            },
        ]);
    }
    //  Each player's pay stays that player's own.
    expect(findPagePlayer(ada.world, accounts[1]).has(NightPayTrait)).toBe(
        false,
    );
    //  Every page learns the result was kept, so a listed page that holds
    //  its pay before its rows waits for them rather than opening the card.
    for (const page of pages)
        expect(
            page.world
                .queryFirst(sieges)
                ?.get(SiegeTrait)
                ?.sealedRoster?.get(SealedRosterTrait)?.isResultKept,
        ).toBe(true);
}, 120_000);

it("sends each listed page its own pay alone: a held replay's 41-ember pot pays each of two members 20, and a lost rise gives the stake back to its staker's page alone", async () => {
    //  A home at level 3 with nothing put in rings its own level's replay,
    //  whose authored standard pot is 41: a replay pays half, to every
    //  member whole.
    const { opened, pages, accounts, send } = await openHome(
        ["ada", "ben"],
        ["ada", "ben"],
        [1, 2],
        3,
    );
    const [ada, ben] = pages;
    await send(startPageNight(ada.world, findPageLantern(ada.world)));
    await opened.play(0.5);
    await opened.runAuthoritativeSystem((step) => {
        const siege = opened.world.queryFirst(sieges);
        if (!siege) throw new Error("The bell called no night.");
        expect(siege.get(NightRecordTrait)).toMatchObject({
            isRise: false,
            pot: 41,
        });
        endSiege(step, siege, SiegeStage.Held);
    });
    await opened.play(1);
    const ownPay = (page: TestPage, index: number) =>
        findPagePlayer(page.world, accounts[index]).get(NightPayTrait)
            ?.nights[0];
    for (const [index, page] of [ada, ben].entries()) {
        expect(ownPay(page, index)).toMatchObject({
            isRise: false,
            outcome: NightOutcome.Held,
            pot: 20,
            stake: {},
            stakeBack: {},
        });
        //  No page holds the other member's pay.
        expect(
            findPagePlayer(page.world, accounts[1 - index]).has(NightPayTrait),
        ).toBe(false);
    }
}, 120_000);

it("gives a lost rise's stake back on its staker's page alone, and the other member's page no stake and nothing back", async () => {
    const { opened, pages, accounts, send } = await openHome(
        ["ada", "ben"],
        ["ada", "ben"],
        [1, 2],
        2,
    );
    const [ada, ben] = pages;
    await opened.runAuthoritativeSystem(() =>
        giveMaterials(
            readWritableWorld(opened.world),
            ada.player,
            readRiseCost(3),
        ),
    );
    await opened.play(0.5);
    await send(startPageNight(ada.world, findPageLantern(ada.world)));
    await opened.play(0.5);
    await opened.runAuthoritativeSystem((step) => {
        const siege = opened.world.queryFirst(sieges);
        if (!siege) throw new Error("The bell called no night.");
        endSiege(step, siege, SiegeStage.Lost);
    });
    await opened.play(1);
    const ownPay = (page: TestPage, index: number) =>
        findPagePlayer(page.world, accounts[index]).get(NightPayTrait)
            ?.nights[0];
    expect(ownPay(ada, 0)).toMatchObject({
        isRise: true,
        outcome: NightOutcome.Lost,
        stake: readRiseCost(3),
        stakeBack: readStakeBack(readRiseCost(3)),
    });
    expect(ownPay(ben, 1)).toMatchObject({
        isRise: true,
        outcome: NightOutcome.Lost,
        stake: {},
        stakeBack: {},
    });
}, 120_000);

it("refuses the ask that would pass eight on the card as full", async () => {
    const names = Array.from({ length: rosterCap + 1 }, (_, i) => `Bot${i}`);
    const { opened, pages, send } = await openHome(
        names,
        ["Bot0"],
        names.map((_, index) => 1 + index * 0.5),
    );
    await send(
        sendCommand(pages[0].world, night.commands.openNight, {
            lantern: findPageLantern(pages[0].world),
            isOpen: true,
        }),
    );
    const results: (string | CommandStatus)[] = [];
    for (const page of pages.slice(1))
        results.push(
            statusOf(
                await send(sendCommand(page.world, night.commands.enrol, {})),
            ),
        );
    expect(results).toEqual([
        ...new Array(rosterCap - 1).fill(CommandStatus.Accepted),
        "full",
    ]);
    await send(
        sendCommand(pages[0].world, night.commands.start, {
            lantern: findPageLantern(pages[0].world),
            isRise: true,
            difficulty: NightDifficulty.Standard,
            boost: BoostStep.None,
        }),
    );
    const siege = opened.world.queryFirst(sieges);
    if (!siege) throw new Error("The bell called no night.");
    expect(readSealedAccounts(siege)).toHaveLength(rosterCap);
}, 120_000);
