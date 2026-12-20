// @vitest-environment node
import { Vector3 } from "three";
import { expect } from "vitest";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { readControlled, readPlayerId, teleport } from "@spawnite/engine/core";
import { readLanternLights } from "../../src/night/lanterns";
import {
    AskRefusal,
    askToJoin,
    clearCard,
    findCard,
    NightCardTrait,
    readCardHelpers,
    readCircleMetres,
    readClockLists,
    readStartList,
    NightCardRoomTrait,
    removeHelper,
    setNightOpen,
    trimHelpers,
} from "../../src/night/list";
import { NightRole } from "../../src/night/record";
import { rosterCap } from "../../src/night/table";
import { groundY, makeSite, site, type Site } from "../home/site";
import { setTestGroup } from "../group/fixtures";

//  Who fights a home night: the card before its bell, and the list the
//  bell fixes from it and from the circle.

/** A player `account` standing `metres` east of the site's lantern. */
function joinAt(made: Site, account: string, metres: number) {
    const character = spawnBareCharacter(made.world, {
        position: new Vector3(site.x + metres, groundY, site.z),
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    return addPlayer(made.world, {
        name: account,
        account,
        controlled: character,
    });
}

/** The site's lantern as the night reads it. */
const readLantern = (made: Site) => {
    const [lantern] = readLanternLights(made.world);
    if (!lantern) throw new Error("No lantern.");
    return lantern;
};

/** The site's home of Ada and `members`, its circle's radius, and Ada's
 *  id. */
function makeHome(
    createTestWorld: Parameters<typeof makeSite>[0],
    members: string[],
) {
    const made = makeSite(createTestWorld);
    const ada = readPlayerId(made.player);
    setTestGroup(made.world, made.lantern, { members: [ada, ...members] });
    const circle = readCircleMetres(readLantern(made).radius);
    return { made, ada, circle };
}

const asks = (made: Site, account: string) =>
    runAuthoritativeSystemForTest(made, (step) =>
        askToJoin(step, readLantern(made), account),
    );

const openNight = (made: Site, isOpen: boolean) =>
    runAuthoritativeSystemForTest(made, (step) =>
        setNightOpen(step, readLantern(made), isOpen),
    );

const listOf = (made: Site, ringer: string) =>
    readStartList(made.world, readLantern(made), ringer);

it("lists the ringer and each member inside the circle at the bell, and no member outside it", async ({
    createTestWorld,
}) => {
    const { made, ada, circle } = makeHome(createTestWorld, ["ben", "cy"]);
    joinAt(made, "ben", circle - 1);
    joinAt(made, "cy", circle + 2);
    expect(listOf(made, ada)).toEqual([
        { account: ada, role: NightRole.Member },
        { account: "ben", role: NightRole.Member },
    ]);
});

it("keeps a night closed until a member opens it: a helper's ask is refused, and a stranger is on no list", async ({
    createTestWorld,
}) => {
    const { made, ada } = makeHome(createTestWorld, []);
    joinAt(made, "dee", 3);
    expect(asks(made, "dee")).toBe(AskRefusal.Closed);
    expect(listOf(made, ada).map(({ account }) => account)).toEqual([ada]);
});

it("lists a helper who asked inside an open night's circle, in the order they asked, and none who stepped out before the bell", async ({
    createTestWorld,
}) => {
    const { made, ada, circle } = makeHome(createTestWorld, []);
    openNight(made, true);
    joinAt(made, "dee", 3);
    const eve = joinAt(made, "eve", 4);
    expect(asks(made, "eve")).toBeNull();
    expect(asks(made, "dee")).toBeNull();
    expect(listOf(made, ada)).toEqual([
        { account: ada, role: NightRole.Member },
        { account: "eve", role: NightRole.Helper },
        { account: "dee", role: NightRole.Helper },
    ]);
    //  Eve walks out of the circle before the bell: on the card, off the
    //  list.
    const [character] = readControlled(made.world, eve);
    runAuthoritativeSystemForTest(made, (step) =>
        teleport(step, character, {
            position: new Vector3(site.x + circle + 3, groundY, site.z),
        }),
    );
    expect(listOf(made, ada).map(({ account }) => account)).toEqual([
        ada,
        "dee",
    ]);
});

it("takes a removed helper off the card, refuses their ask again before the bell, and closes the night with every helper off", async ({
    createTestWorld,
}) => {
    const { made, ada } = makeHome(createTestWorld, []);
    openNight(made, true);
    joinAt(made, "dee", 3);
    joinAt(made, "eve", 4);
    asks(made, "dee");
    asks(made, "eve");
    expect(
        runAuthoritativeSystemForTest(made, (step) =>
            removeHelper(step, readLantern(made), "dee"),
        ),
    ).toBe(true);
    expect(asks(made, "dee")).toBe(AskRefusal.Removed);
    expect(listOf(made, ada).map(({ account }) => account)).toEqual([
        ada,
        "eve",
    ]);
    openNight(made, false);
    expect(
        findCard(made.world, made.lantern)?.get(NightCardTrait),
    ).toMatchObject({ isOpen: false, helpers: [] });
    expect(listOf(made, ada).map(({ account }) => account)).toEqual([ada]);
    //  The bell clears what the card held, and the home's choice stays.
    openNight(made, true);
    runAuthoritativeSystemForTest(made, (step) =>
        clearCard(step, made.lantern),
    );
    const card = findCard(made.world, made.lantern);
    expect(card?.get(NightCardTrait)).toMatchObject({
        isOpen: true,
        helpers: [],
    });
    expect(card?.get(NightCardRoomTrait)?.removed).toEqual([]);
});

it("keeps who a member took off the card on the room alone, off the card the pages hold", async ({
    createTestWorld,
}) => {
    const { made } = makeHome(createTestWorld, []);
    openNight(made, true);
    joinAt(made, "dee", 3);
    asks(made, "dee");
    runAuthoritativeSystemForTest(made, (step) =>
        removeHelper(step, readLantern(made), "dee"),
    );
    const card = findCard(made.world, made.lantern);
    expect(JSON.stringify(card?.get(NightCardTrait))).not.toContain("dee");
    expect(card?.get(NightCardRoomTrait)?.removed).toEqual(["dee"]);
});

it("refuses a helper's ask on the home's first night, before its group has rung its bell", async ({
    createTestWorld,
}) => {
    const { made } = makeHome(createTestWorld, []);
    setTestGroup(made.world, made.lantern, { hasRung: false });
    openNight(made, true);
    joinAt(made, "dee", 3);
    expect(asks(made, "dee")).toBe(AskRefusal.FirstNight);
    setTestGroup(made.world, made.lantern, { hasRung: true });
    expect(asks(made, "dee")).toBeNull();
});

it("counts toward the cap only the helpers on the card who stand inside the circle and are not members", async ({
    createTestWorld,
}) => {
    const { made, circle } = makeHome(createTestWorld, []);
    openNight(made, true);
    const crew = [1, 2, 3, 4, 5, 6, 7].map((index) =>
        joinAt(made, `h${index}`, 1 + index * 0.5),
    );
    for (const index of [1, 2, 3, 4, 5, 6, 7])
        expect(asks(made, `h${index}`)).toBeNull();
    //  One steps out of the circle: a new helper inside takes the place.
    const [character] = readControlled(made.world, crew[0]);
    runAuthoritativeSystemForTest(made, (step) =>
        teleport(step, character, {
            position: new Vector3(site.x + circle + 3, groundY, site.z),
        }),
    );
    joinAt(made, "h8", 6);
    expect(asks(made, "h8")).toBeNull();
    joinAt(made, "h9", 7);
    expect(asks(made, "h9")).toBe(AskRefusal.Full);
});

it("refuses a helper's ask once the members inside and the helpers on the card fill the list, and lists members first", async ({
    createTestWorld,
}) => {
    const members = ["m1", "m2", "m3", "m4", "m5", "m6"];
    const { made, ada } = makeHome(createTestWorld, members);
    openNight(made, true);
    members.forEach((account, index) => joinAt(made, account, 2 + index));
    joinAt(made, "h1", 10);
    joinAt(made, "h2", 11);
    expect(asks(made, "h1")).toBeNull();
    expect(asks(made, "h2")).toBe(AskRefusal.Full);
    const list = listOf(made, ada);
    expect(list).toHaveLength(rosterCap);
    expect(list.at(-1)).toEqual({ account: "h1", role: NightRole.Helper });
});

it("lists a clock-rung bell's planter first wherever they stand, and the circle until eight", async ({
    createTestWorld,
}) => {
    const { made, ada, circle } = makeHome(createTestWorld, []);
    runAuthoritativeSystemForTest(made, (step) =>
        teleport(step, made.character, {
            position: new Vector3(site.x + circle + 50, groundY, site.z),
        }),
    );
    for (const index of [1, 2, 3, 4, 5, 6, 7, 8])
        joinAt(made, `b${index}`, index);
    const listOfBell = (ringer: string) => {
        const lantern = readLantern(made);
        const [list] = readClockLists(
            made.world,
            [{ lantern, ringer }],
            new Set(),
        );
        return list;
    };
    const list = listOfBell(ada);
    expect(list).toHaveLength(rosterCap);
    expect(list[0]).toEqual({ account: ada, role: NightRole.Member });
    expect(list.map(({ account }) => account)).not.toContain("b8");
    //  With no planter to list, all eight are on it.
    expect(listOfBell("").map(({ account }) => account)).toEqual(
        [1, 2, 3, 4, 5, 6, 7, 8].map((index) => `b${index}`),
    );
});

it("asks nothing of a member: a member inside is on the list without a card", async ({
    createTestWorld,
}) => {
    const { made } = makeHome(createTestWorld, ["ben"]);
    joinAt(made, "ben", 3);
    expect(asks(made, "ben")).toBeNull();
    expect(findCard(made.world, made.lantern)).toBeUndefined();
});

it("takes the latest helper off the card as a member steps into a full ring", async ({
    createTestWorld,
}) => {
    const members = ["m1", "m2", "m3", "m4", "m5", "m6"];
    const { made } = makeHome(createTestWorld, members);
    openNight(made, true);
    members
        .slice(0, 5)
        .forEach((account, index) => joinAt(made, account, 2 + index));
    joinAt(made, "h1", 10);
    joinAt(made, "h2", 11);
    expect(asks(made, "h1")).toBeNull();
    expect(asks(made, "h2")).toBeNull();
    const trim = () =>
        runAuthoritativeSystemForTest(made, (step) =>
            trimHelpers(step, readLantern(made)),
        );
    trim();
    expect(readCardHelpers(made.world, made.lantern)).toEqual(["h1", "h2"]);
    joinAt(made, "m6", 9);
    trim();
    expect(readCardHelpers(made.world, made.lantern)).toEqual(["h1"]);
});
