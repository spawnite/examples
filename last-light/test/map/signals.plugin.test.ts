// @vitest-environment node
import { expect } from "vitest";
import {
    CommandStatus,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    readWritableWorld,
    removePlayer,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { bandOneFort } from "../../src/landmarks/sites";
import {
    readLiveSignals,
    readSignalWait,
    SignalRefusal,
    signalMarkSeconds,
    signals,
    signalWaitSeconds,
} from "../../src/map/signals.plugin";

//  Signal for help on the room: a player at a guarded site marks it for
//  every player for 3 minutes, waits 5 before the next, and is refused
//  from past the site. The mark names the site and its end alone.

const fort = bandOneFort.middle;

/** A world of the game with each named player seated `away` metres east
 *  of the band-1 fort's middle, the first the page's own. */
function setUp(
    createTestWorld: CreateTestWorld,
    seats: readonly (readonly [name: string, away: number])[],
) {
    const made = createTestWorld({ plugins: game.plugins });
    const seated: Record<string, PlayerEntity> = {};
    for (const [name, away] of seats)
        seated[name] = addPlayer(made.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(made.world, {
                position: { x: fort.x + away, y: 0, z: fort.z },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    return { ...made, seated };
}

type Made = ReturnType<typeof setUp>;

/** The page's own player signals the fort; answers the room's result. */
function signalFromPage(made: Made) {
    const sent = sendCommand(made.world, signals.commands.signal, {
        site: bandOneFort.id,
    });
    made.step();
    return sent;
}

/** `player` signals the fort, as its own page would. */
function signalAs(made: Made, player: PlayerEntity) {
    writeCommand(requireAuthority(made.world), player, {
        command: signals.commands.signal,
        payload: { site: bandOneFort.id },
    });
    made.step();
}

it("marks the site for every player for 3 minutes, naming no player, and starts the sender's 5 minute wait", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, [["ada", 10]]);
    const now = readUnixSeconds(made.world);
    expect(await signalFromPage(made)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(readLiveSignals(made.world)).toEqual([
        { site: bandOneFort.id, endsAtSeconds: now + signalMarkSeconds },
    ]);
    expect(readSignalWait(made.seated.ada)).toBe(now + signalWaitSeconds);
});

it("refuses a signal from past 60 m of the site", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, [["ben", 61]]);
    expect(await signalFromPage(made)).toMatchObject({
        status: CommandStatus.Refused,
        reason: SignalRefusal.NotAtSite,
    });
    expect(readLiveSignals(made.world)).toEqual([]);
});

it("refuses the same player's next signal inside 5 minutes, takes it after, and lets another player signal meanwhile", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, [
        ["ada", 10],
        ["cy", -10],
    ]);
    const writable = readWritableWorld(made.world);
    const start = readUnixSeconds(made.world);
    await signalFromPage(made);
    setUnixSeconds(writable, start + signalWaitSeconds - 5);
    //  Past the command's own rate, one a second.
    made.step(60);
    expect(await signalFromPage(made)).toMatchObject({
        status: CommandStatus.Refused,
        reason: SignalRefusal.Waiting,
    });
    const before = readLiveSignals(made.world)[0]?.endsAtSeconds ?? 0;
    signalAs(made, made.seated.cy);
    //  One mark a site: cy's signal moved its end.
    const marks = readLiveSignals(made.world);
    expect(marks.map((mark) => mark.site)).toEqual([bandOneFort.id]);
    expect(marks[0]?.endsAtSeconds).toBeGreaterThan(before);
    setUnixSeconds(writable, start + signalWaitSeconds + 1);
    made.step(60);
    expect(await signalFromPage(made)).toMatchObject({
        status: CommandStatus.Accepted,
    });
});

it("keeps a player's wait through a leave and a join inside 5 minutes", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, [
        ["cy", -10],
        ["ada", 10],
    ]);
    const start = readUnixSeconds(made.world);
    signalAs(made, made.seated.ada);
    expect(readSignalWait(made.seated.ada)).toBe(start + signalWaitSeconds);
    removePlayer(made.world, made.seated.ada);
    made.step(60);
    expect(made.seated.ada.isAlive()).toBe(false);
    const again = addPlayer(made.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x: fort.x + 10, y: 0, z: fort.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    made.step();
    expect(readSignalWait(again)).toBe(start + signalWaitSeconds);
    const before = readLiveSignals(made.world)[0]?.endsAtSeconds;
    signalAs(made, again);
    expect(readLiveSignals(made.world)[0]?.endsAtSeconds).toBe(before);
});

it("takes an ended mark off the ledger", async ({ createTestWorld }) => {
    const made = setUp(createTestWorld, [["ada", 10]]);
    const start = readUnixSeconds(made.world);
    await signalFromPage(made);
    expect(readLiveSignals(made.world)).toHaveLength(1);
    const writable = readWritableWorld(made.world);
    setUnixSeconds(writable, start + signalMarkSeconds + 1);
    made.step();
    //  Gone from the ledger itself, not only from the live read.
    setUnixSeconds(writable, start);
    expect(readLiveSignals(made.world)).toEqual([]);
});
