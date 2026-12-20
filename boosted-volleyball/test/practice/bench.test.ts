// @vitest-environment node
import {
    CommandStatus,
    createQuery,
    isPlayer,
    readEach,
    sendCommand,
    type BotInput,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import {
    PracticeCourtTrait,
    readEntityCourt,
    runInCourt,
    sharedCourt,
} from "../../src/arena/courts";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { courtsBench, courtsBenchBot } from "../../src/practice/bench";
import { readActivityStamp } from "../../src/practice/activity";
import { DrillKind, drills, readDrill } from "../../src/practice/drills";

//  The courts bench's row names four players, each on a court of their
//  own running the Dig drill, and its rows cannot show where the players
//  stood. This runs the bench's own room rule and bot over four pages.

const was = process.env.BENCH_COURTS;
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
    if (was === undefined) delete process.env.BENCH_COURTS;
    else process.env.BENCH_COURTS = was;
});

/** One move of the bench's bot on `world`, its sends answered by the
 *  room as a page's are. */
function moveBenchBot(world: World, player: Entity, sent: Promise<unknown>[]) {
    courtsBenchBot.play?.({
        world,
        player,
        controlled: [],
        character: null,
        input: { set: () => undefined } satisfies BotInput,
        moveSeconds: 1,
        send: (name, payload) => {
            //  The payload as the bot sent it, with no field filled in here.
            const expected = {
                drill: DrillKind.Dig,
                ...readActivityStamp(world),
            };
            expect(name).toBe(drills.commands.startDrill.name);
            expect(payload).toStrictEqual(expected);
            sent.push(sendCommand(world, drills.commands.startDrill, expected));
        },
    });
}

it("puts each of the courts bench's four players on a court of their own running the Dig drill", async () => {
    process.env.BENCH_COURTS = "1";
    const room = await startTestRoom({
        game,
        scene: () => null,
        seed: 1,
        testPlugins: [courtsBench()],
    });
    close = () => room.close();
    const pages = [];
    for (const name of ["Ada", "Bo", "Cy", "Di"])
        pages.push(
            await room.joinPage({
                name,
                seed: pages.length + 1,
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
            }),
        );
    await room.play(1);
    const sent: Promise<unknown>[] = [];
    for (let move = 0; move < 4; move += 1) {
        for (const page of pages) moveBenchBot(page.world, page.player, sent);
        await room.play(1);
    }
    expect(sent.length).toBeGreaterThanOrEqual(pages.length);
    for (const answer of await Promise.all(sent))
        expect(answer).toMatchObject({ status: CommandStatus.Accepted });
    const courts = pages.map((page) => readEntityCourt(page.player));
    expect(new Set(courts).size).toBe(pages.length);
    expect(courts).not.toContain(sharedCourt);
    for (const court of courts)
        expect(
            runInCourt(room.world, court, () => readDrill(room.world).drill),
        ).toBe(DrillKind.Dig);
    //  Each court in use holds three entities of its own beside its car and
    //  its player, so the bench row's entity count reads the courts: four
    //  add twelve to the shared room's.
    const owned = new Map<number, number>();
    readEach(room.world, courtEntities, ([{ court }], entity) => {
        if (court !== sharedCourt && !isPlayer(entity) && !entity.has(CarTrait))
            owned.set(court, (owned.get(court) ?? 0) + 1);
    });
    expect([...owned.values()]).toEqual(courts.map(() => 3));
}, 60_000);

const courtEntities = createQuery(PracticeCourtTrait);
