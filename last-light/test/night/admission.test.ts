// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    CommandStatus,
    createQuery,
    DownedTrait,
    editTrait,
    findCharacter,
    findCommandResult,
    Refusal,
    HealthTrait,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    teleportActor,
    TransformTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import {
    BellWaitTrait,
    findBellWait,
    fitsHomeNight,
    readHeldPlaces,
    RingAnswer,
} from "../../src/night/admission";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { NightDifficulty } from "../../src/night/difficulty";
import { readNightKnobs, setNightKnobs } from "../../src/night/knobs";
import { readLanternLights } from "../../src/night/lanterns";
import { readBellWait } from "../../src/night/homeNight";
import { readBellOffer } from "../../src/night/bellOffer";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { playtest } from "../../src/devtools/playtest.plugin";
import {
    readSealedAccounts,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import {
    arenaPastRim,
    bellOfferSeconds,
    composeNight,
    readNightAliveCap,
    startingKnobs,
} from "../../src/night/table";
import { LanternTrait } from "../../src/lantern/lantern";
import { setTestGroup } from "../group/fixtures";
import { openNight, stepPastReady, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  The one limit a busy room applies: a wait at the bell. Every running
//  night holds its places by heads for the list its bell fixed, the
//  Pine holds its whole share, a ring past the room's bound waits at its
//  bell, first come first served, and a place that frees is offered to it.
//  A night once admitted is never cut.

vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
const sieges = createQuery(SiegeTrait);
const waits = createQuery(BellWaitTrait);

/** Writes the room's bound as `bound`, with `fill` places a stand-in
 *  night holds against it. */
function setBound(night: NightScene, bound: number, fill = 0) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => setNightKnobs(step, { aliveBound: bound, boundFill: fill }),
    );
}

/** A player standing beside the lantern at `x`. */
function joinAt(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x + 2, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

/** `player` rings the bell beside them; the answer's status. */
const ring = (night: NightScene, player: PlayerEntity) =>
    answerRing(night, player)?.status;

/** `player` rings the bell beside them; the answer. */
function answerRing(
    night: NightScene,
    player: PlayerEntity,
    difficulty = NightDifficulty.Standard,
) {
    const sent = writeStart(night.world, player, { difficulty });
    night.step(1 / 60);
    return findCommandResult(night.world, player, sent);
}

const siegeAt = (night: NightScene, x: number) =>
    night.world.query(sieges).find((siege) => {
        const at = siege.get(TransformTrait)?.position;
        return at !== undefined && Math.abs(at.x - x) < 1;
    });
/** Ends the night at `x`, lost, so its places free. */
function endNight(night: NightScene, x: number) {
    const siege = siegeAt(night, x);
    if (!siege) throw new Error(`No night at ${x}.`);
    setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Lost });
    night.step(1 / 60);
}

/** Stands `player`'s character at `x`, `z`. */
function moveTo(night: NightScene, player: PlayerEntity, x: number, z: number) {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    const authority = requireAuthority(night.world);
    editTrait(authority, character, TransformTrait).position.set(x, 0, z);
    teleportActor(authority, character);
    night.step(1 / 60);
}

/** Makes the lantern at `x` the home of `members`, the first its leader. */
function setHome(night: NightScene, x: number, members: string[]) {
    const lantern = lanternAt(night, x);
    setTestGroup(night.world, lantern, { leader: members[0], members });
    setTraitForTest(lantern, LanternTrait, { planter: members[0] });
}
const lanternAt = (night: NightScene, x: number) => {
    const lantern = readLanternLights(night.world).find(
        (each) => Math.abs(each.x - x) < 1,
    );
    if (!lantern) throw new Error(`No lantern at ${x}.`);
    return lantern.entity;
};

describe("the room's places", () => {
    it.each([
        { level: 1, caps: [3, 6, 8, 10, 12, 14, 15, 17] },
        { level: 2, caps: [3, 6, 8, 10, 12, 14, 15, 17] },
        { level: 3, caps: [5, 9, 13, 17, 20, 23, 25, 28] },
        { level: 4, caps: [5, 9, 13, 17, 20, 23, 25, 28] },
        { level: 7, caps: [8, 14, 20, 26, 32, 36, 40, 44] },
        { level: 12, caps: [8, 14, 20, 26, 32, 36, 40, 44] },
    ])(
        "fits the level $level alive cap for every roster and difficulty",
        ({ level, caps }) => {
            for (const [index, cap] of caps.entries()) {
                const defenders = index + 1;
                for (const difficulty of [
                    NightDifficulty.Standard,
                    NightDifficulty.Extreme,
                ]) {
                    const plan = composeNight(level, defenders, difficulty);
                    expect(plan.aliveCap).toBe(cap);
                    expect(
                        fitsHomeNight(
                            { level, defenders, heldPlaces: 150 - cap },
                            { ...startingKnobs, aliveBound: 150 },
                        ),
                    ).toBe(true);
                    expect(
                        fitsHomeNight(
                            { level, defenders, heldPlaces: 151 - cap },
                            { ...startingKnobs, aliveBound: 150 },
                        ),
                    ).toBe(false);
                }
            }
        },
    );

    it("fits a replay at the held level's cap", () => {
        // A replay of level 4 takes five places. A rise to level 5 needs eight.
        expect(
            fitsHomeNight(
                { level: 4, defenders: 1, heldPlaces: 145 },
                { ...startingKnobs, aliveBound: 150 },
            ),
        ).toBe(true);
        expect(
            fitsHomeNight(
                { level: 5, defenders: 1, heldPlaces: 145 },
                { ...startingKnobs, aliveBound: 150 },
            ),
        ).toBe(false);
    });

    it("fits a first night at its cut cap and holds it from the bell through the wave", async () => {
        const night = await openNight({ second: nightStart + 1 });
        expect(readHeldPlaces(night.world)).toBe(0);
        // The stand-in leaves exactly three places while the Pine is idle.
        setBound(night, 100, 97);
        const ada = joinAt(night, "ada", 0);
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 0)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        expect(readHeldPlaces(night.world)).toBe(100);
        stepPastReady(night);
        expect(readHeldPlaces(night.world)).toBe(100);
    }, 60_000);

    it("holds a first night's six places for two sealed defenders", async () => {
        const night = await openNight({ second: nightStart + 1 });
        setHome(night, 0, ["ada", "ben"]);
        const ada = joinAt(night, "ada", 0);
        joinAt(night, "ben", 1);
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(readHeldPlaces(night.world)).toBe(6);
    }, 60_000);

    it("offers an Extreme replay space for its held level", async () => {
        const night = await openNight({ second: nightStart + 1, level: 4 });
        const lantern = lanternAt(night, 0);
        setTestGroup(night.world, lantern, {
            heldDifficulties: { 4: NightDifficulty.Hard },
        });
        const ada = joinAt(night, "ada", 0);
        setBound(night, 100, 100);
        expect(answerRing(night, ada, NightDifficulty.Extreme)?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readBellWait(night.world, lantern)?.offeredSeconds).toBe(0);
        // A level 4 replay fits in five places. A rise to level 5 needs eight.
        setBound(night, 100, 95);
        night.step(1 / 60);
        expect(readBellWait(night.world, lantern)?.offeredSeconds).toBe(60);
        expect(answerRing(night, ada, NightDifficulty.Extreme)?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(siegeAt(night, 0)?.get(SiegeTrait)).toMatchObject({
            level: 4,
            stage: SiegeStage.Ready,
            difficulty: NightDifficulty.Extreme,
        });
    }, 60_000);
});

describe("a ring past the room's bound", () => {
    /** Two lanterns 60 m apart. A stand-in holds 87 of the room's 100
     *  places, so only one 8-creature solo night fits. */
    async function openFull() {
        const night = await openNight({
            second: nightStart + 1,
            level: 5,
            lanterns: [
                [-30, 0],
                [30, 0],
            ],
        });
        setBound(night, 100, 87);
        return night;
    }

    it("waits at its bell with no night called, is offered a place once one frees, and starts its night only on a ring", async () => {
        const night = await openFull();
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(ring(night, ben)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 30)).toBeUndefined();
        const lantern = lanternAt(night, 30);
        expect(findBellWait(night.world, lantern)).toBeDefined();
        //  When Ada's night ends, eight places fit and the offer opens.
        endNight(night, -30);
        night.step(1);
        expect(siegeAt(night, 30)).toBeUndefined();
        const offered = findBellWait(night.world, lantern)?.get(BellWaitTrait);
        expect(offered?.offeredUntilSeconds).toBeCloseTo(
            readUnixSeconds(night.world) + bellOfferSeconds - 1,
            0,
        );
        expect(readBellWait(night.world, lantern)).toMatchObject({
            offeredSeconds: bellOfferSeconds - 1,
        });
        expect(ring(night, ben)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 30)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        expect(night.world.query(waits)).toHaveLength(0);
    }, 60_000);

    it("passes a lapsed offer to the next wait, which keeps the missed one's turn behind it, and says so", async () => {
        const night = await openNight({
            second: nightStart + 1,
            level: 5,
            lanterns: [
                [-40, 0],
                [0, 0],
                [40, 0],
            ],
        });
        //  Ada's 8 and the stand-in's 87 leave 5 places.
        setBound(night, 100, 87);
        const ada = joinAt(night, "ada", -40);
        const ben = joinAt(night, "ben", 0);
        const cara = joinAt(night, "cara", 40);
        ring(night, ada);
        ring(night, ben);
        ring(night, cara);
        const wait = (x: number) =>
            findBellWait(night.world, lanternAt(night, x))?.get(BellWaitTrait);
        endNight(night, -40);
        night.step(1);
        expect(wait(0)?.offeredUntilSeconds).toBeGreaterThan(0);
        expect(wait(40)).toMatchObject({ ahead: 1, offeredUntilSeconds: -1 });
        //  Nobody at Ben's home rings: Cara's wait is offered next, and
        //  Ben's keeps its turn behind it.
        night.step(bellOfferSeconds + 1);
        night.step(1);
        expect(wait(40)).toMatchObject({ ahead: 0 });
        expect(wait(40)?.offeredUntilSeconds).toBeGreaterThan(0);
        expect(wait(0)).toMatchObject({
            ahead: 1,
            offeredUntilSeconds: -1,
            isMissed: true,
        });
        expect(readBellWait(night.world, lanternAt(night, 0))).toEqual({
            ahead: 1,
            offeredSeconds: 0,
            isMissed: true,
            isPineHeld: false,
        });
        expect(ring(night, cara)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 40)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        expect(siegeAt(night, 0)).toBeUndefined();
    }, 60_000);

    it("lists the circle as it stands at the ring on the offered place, and lets the card change while the ring waits", async () => {
        const night = await openFull();
        //  The press's list of two holds 14, and waits beside Ada's 8; the
        //  list of three at the ring holds 20, and fits once Ada's ends.
        setBound(night, 100, 80);
        setHome(night, 30, ["ben", "cy", "dee"]);
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        const cy = joinAt(night, "cy", 31);
        const dee = joinAt(night, "dee", 30);
        moveTo(night, dee, 30, 200);
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(ring(night, ben)).toBe(CommandStatus.Accepted);
        expect(findBellWait(night.world, lanternAt(night, 30))).toBeDefined();
        //  While the ring waits, the home opens its night and Eve asks:
        //  nothing is fixed until the ring on an offered place.
        writeCommand(requireAuthority(night.world), ben, {
            command: nightPlugin.commands.openNight,
            payload: { lantern: lanternAt(night, 30), isOpen: true },
        });
        night.step(1 / 60);
        const eve = joinAt(night, "eve", 32);
        const asked = writeCommand(requireAuthority(night.world), eve, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
        night.step(1 / 60);
        expect(findCommandResult(night.world, eve, asked)?.status).toBe(
            CommandStatus.Accepted,
        );
        //  Cy walks off and Dee walks in, then a place frees and Dee rings.
        moveTo(night, cy, 30, 220);
        moveTo(night, dee, 31, 1);
        endNight(night, -30);
        night.step(1);
        expect(ring(night, dee)).toBe(CommandStatus.Accepted);
        const siege = siegeAt(night, 30);
        expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);
        expect(siege && [...readSealedAccounts(siege)].sort()).toEqual([
            "ben",
            "dee",
            "eve",
        ]);
    }, 60_000);

    it("keeps a wait when the bell is rung again, which only Stop waiting ends", async () => {
        const night = await openFull();
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        ring(night, ada);
        ring(night, ben);
        const [wait] = night.world.query(waits);
        expect(answerRing(night, ben)).toMatchObject({
            status: CommandStatus.Refused,
            reason: RingAnswer.Waiting,
        });
        expect([...night.world.query(waits)]).toEqual([wait]);
    }, 60_000);

    it("refuses a ring before the offer as waiting whatever its difficulty, and a locked one on the offer as a changed night", async () => {
        const night = await openFull();
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        ring(night, ada);
        ring(night, ben);
        expect(answerRing(night, ben, NightDifficulty.Extreme)).toMatchObject({
            status: CommandStatus.Refused,
            reason: RingAnswer.Waiting,
        });
        endNight(night, -30);
        night.step(1);
        const readUntil = () =>
            findBellWait(night.world, lanternAt(night, 30))?.get(BellWaitTrait)
                ?.offeredUntilSeconds ?? -1;
        const until = readUntil();
        expect(until).toBeGreaterThan(0);
        //  A pick of a locked night is refused, so the start names another.
        expect(answerRing(night, ben, NightDifficulty.Extreme)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "changed",
        });
        //  The offer keeps its clock for a ring at an open difficulty.
        expect(readUntil()).toBe(until);
        expect(ring(night, ben)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 30)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
    }, 60_000);

    it("reads the offer inside and outside the circle for a member of its home", async () => {
        const night = await openFull();
        //  The page's player is the first to join.
        const ben = joinAt(night, "ben", 30);
        const ada = joinAt(night, "ada", -30);
        setHome(night, 30, ["ben"]);
        ring(night, ada);
        ring(night, ben);
        endNight(night, -30);
        night.step(1);
        const home = lanternAt(night, 30).get(LanternTrait)?.group ?? null;
        const other = lanternAt(night, -30).get(LanternTrait)?.group ?? null;
        const light = readLanternLights(night.world).find(
            (each) => Math.abs(each.x - 30) < 1,
        );
        if (!light) throw new Error("No light.");
        moveTo(night, ben, 30 + light.radius + 10, 0);
        const inside = readBellOffer(night.world, home);
        expect(inside?.seconds).toBeGreaterThan(50);
        expect(inside?.isInCircle).toBe(true);
        expect(readBellOffer(night.world, other)).toBeNull();
        expect(readBellOffer(night.world, null)).toBeNull();
        moveTo(night, ben, 30 + light.radius + arenaPastRim + 2, 0);
        const outside = readBellOffer(night.world, home);
        expect(outside?.seconds).toBeGreaterThan(50);
        expect(outside?.isInCircle).toBe(false);
    }, 60_000);

    it("refuses a ring on the offer whose list outgrew its place, taking nothing and keeping the offer and its clock", async () => {
        const night = await openFull();
        setHome(night, 30, ["ben", "cy"]);
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        const cy = joinAt(night, "cy", 31);
        moveTo(night, cy, 30, 200);
        ring(night, ada);
        ring(night, ben);
        endNight(night, -30);
        night.step(1);
        const lantern = lanternAt(night, 30);
        const offered = findBellWait(night.world, lantern)?.get(BellWaitTrait);
        expect(offered?.offeredUntilSeconds).toBeGreaterThan(0);
        //  The stand-in's 87 and the pair's 14 exceed 100.
        moveTo(night, cy, 31, 0);
        expect(answerRing(night, ben)).toMatchObject({
            status: CommandStatus.Refused,
            reason: RingAnswer.NoRoom,
        });
        expect(siegeAt(night, 30)).toBeUndefined();
        expect(findBellWait(night.world, lantern)?.get(BellWaitTrait)).toEqual(
            offered,
        );
        //  Cy steps out again: the same offer starts the night.
        moveTo(night, cy, 30, 200);
        expect(ring(night, ben)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 30)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
    }, 60_000);

    it("refuses a stop to a wait from outside the lantern's group, and from a ringer knocked out", async () => {
        const night = await openFull();
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        const cal = joinAt(night, "cal", 30);
        //  Ben's own lantern, which Cal's group does not hold.
        const lantern = lanternAt(night, 30);
        setTestGroup(night.world, lantern, { leader: "ben", members: ["ben"] });
        setTraitForTest(lantern, LanternTrait, { planter: "ben" });
        ring(night, ada);
        ring(night, ben);
        const [wait] = night.world.query(waits);
        const stop = (player: PlayerEntity) => {
            const sent = writeCommand(requireAuthority(night.world), player, {
                command: nightPlugin.commands.stopWaiting,
                payload: { wait },
            });
            night.step(1 / 60);
            return findCommandResult(night.world, player, sent);
        };
        expect(stop(cal)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-yours",
        });
        const character = findCharacter(night.world, ben);
        if (!character) throw new Error("No character.");
        addOrSetTrait(requireAuthority(night.world), character, DownedTrait);
        expect(stop(ben)).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.Downed,
        });
    }, 60_000);

    it("keeps the home's wait when the member who rang leaves or lies down, for another member's ring at their own difficulty and bag, and drops it with no member in the room", async () => {
        const night = await openFull();
        setHome(night, 30, ["ben", "cy"]);
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        const cy = joinAt(night, "cy", 31);
        ring(night, ada);
        //  Fourteen for two waits beside Ada's 8. It fits after hers ends.
        setBound(night, 100, 80);
        ring(night, ben);
        expect(night.world.query(waits)).toHaveLength(1);
        const character = findCharacter(night.world, ben);
        if (!character) throw new Error("No character for Ben.");
        addOrSetTrait(requireAuthority(night.world), character, DownedTrait);
        night.step(1 / 60);
        expect(night.world.query(waits)).toHaveLength(1);
        removePlayer(night.world, ben);
        endNight(night, -30);
        night.step(1);
        expect(
            findBellWait(night.world, lanternAt(night, 30))?.get(BellWaitTrait)
                ?.offeredUntilSeconds,
        ).toBeGreaterThan(0);
        expect(ring(night, cy)).toBe(CommandStatus.Accepted);
        const siege = siegeAt(night, 30);
        expect(siege && readSealedAccounts(siege)).toEqual(["cy"]);
        //  A wait whose last member leaves the room goes.
        const dee = joinAt(night, "dee", -30);
        setHome(night, -30, ["dee"]);
        setBound(night, 100, 87);
        expect(ring(night, dee)).toBe(CommandStatus.Accepted);
        expect(night.world.query(waits)).toHaveLength(1);
        removePlayer(night.world, dee);
        night.step(1 / 60);
        expect(night.world.query(waits)).toHaveLength(0);
    }, 60_000);

    it("stops waiting by its own command, which a night that already started refuses, leaving it rung", async () => {
        const night = await openFull();
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        ring(night, ada);
        ring(night, ben);
        const stop = (wait: Entity) => {
            const sent = writeCommand(requireAuthority(night.world), ben, {
                command: nightPlugin.commands.stopWaiting,
                payload: { wait },
            });
            night.step(1 / 60);
            return findCommandResult(night.world, ben, sent);
        };
        const shown = night.world.query(waits)[0];
        expect(stop(shown)?.status).toBe(CommandStatus.Accepted);
        expect(night.world.query(waits)).toHaveLength(0);
        //  Rung again: a stop still naming the wait it saw leaves the new
        //  one standing.
        ring(night, ben);
        const again = night.world.query(waits)[0];
        expect(stop(shown)?.status).toBe(CommandStatus.Refused);
        expect([...night.world.query(waits)]).toEqual([again]);
        //  Rung on the place offered as Ada's night ends, before a stop
        //  sent late arrives: the stop touches nothing.
        endNight(night, -30);
        night.step(1);
        ring(night, ben);
        const flares = siegeAt(night, 30)?.get(SiegeTrait)?.flares;
        expect(stop(again)?.status).toBe(CommandStatus.Refused);
        expect(siegeAt(night, 30)?.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Ready,
            flares,
        });
    }, 60_000);

    it("counts each wait's place in the queue on the room, and keeps who rang off every page", async () => {
        const night = await openNight({
            second: nightStart + 1,
            level: 5,
            lanterns: [
                [-60, 0],
                [0, 0],
                [60, 0],
            ],
        });
        //  The stand-in and Ada's 8 leave 5 places. Both other nights wait.
        setBound(night, 100, 87);
        const ada = joinAt(night, "ada", -60);
        const ben = joinAt(night, "ben", 0);
        const cara = joinAt(night, "cara", 60);
        ring(night, ada);
        ring(night, ben);
        ring(night, cara);
        night.step(1 / 60);
        const ahead = (x: number) =>
            findBellWait(night.world, lanternAt(night, x))?.get(BellWaitTrait)
                ?.ahead;
        expect([ahead(0), ahead(60)]).toEqual([0, 1]);
        //  The wait a page holds names its lantern and its place alone.
        expect(
            Object.keys(
                findBellWait(night.world, lanternAt(night, 0))?.get(
                    BellWaitTrait,
                ) ?? {},
            ).sort(),
        ).toEqual(["ahead", "isMissed", "lantern", "offeredUntilSeconds"]);
        //  Ben's wait taken back, Cara's moves up.
        writeCommand(requireAuthority(night.world), ben, {
            command: nightPlugin.commands.stopWaiting,
            payload: { wait: findBellWait(night.world, lanternAt(night, 0))! },
        });
        night.step(1 / 60);
        night.step(1 / 60);
        expect(ahead(60)).toBe(0);
    }, 60_000);

    it("drops a stale wait behind a blocked one at once, so the places behind it stay true", async () => {
        const night = await openNight({
            second: nightStart + 1,
            level: 5,
            lanterns: [
                [-90, 0],
                [-30, 0],
                [30, 0],
                [90, 0],
            ],
        });
        //  Ada's 8 beside the stand-in leaves 5 places. Ben, Cara and Dee
        //  join the queue in order.
        setBound(night, 100, 87);
        const ada = joinAt(night, "ada", -90);
        const ben = joinAt(night, "ben", -30);
        const cara = joinAt(night, "cara", 30);
        const dee = joinAt(night, "dee", 90);
        ring(night, ada);
        ring(night, ben);
        ring(night, cara);
        ring(night, dee);
        night.step(1 / 60);
        const ahead = (x: number) =>
            findBellWait(night.world, lanternAt(night, x))?.get(BellWaitTrait)
                ?.ahead;
        expect([ahead(-30), ahead(30), ahead(90)]).toEqual([0, 1, 2]);
        //  Cara's lantern passes to another group while Ben still blocks.
        const lantern = lanternAt(night, 30);
        setTestGroup(night.world, lantern, {
            leader: "eve",
            members: ["eve"],
        });
        setTraitForTest(lantern, LanternTrait, { planter: "eve" });
        night.step(1 / 60);
        expect(findBellWait(night.world, lantern)).toBeUndefined();
        expect([ahead(-30), ahead(90)]).toEqual([0, 1]);
    }, 60_000);

    it("drops a wait whose home passed to a group with no member in the room", async () => {
        const night = await openFull();
        const ada = joinAt(night, "ada", -30);
        const ben = joinAt(night, "ben", 30);
        ring(night, ada);
        ring(night, ben);
        expect(night.world.query(waits)).toHaveLength(1);
        //  Ben's lantern passes to another group before a place frees.
        const lantern = lanternAt(night, 30);
        setTestGroup(night.world, lantern, {
            leader: "dee",
            members: ["dee"],
        });
        setTraitForTest(lantern, LanternTrait, { planter: "dee" });
        endNight(night, -30);
        night.step(1 / 60);
        expect(night.world.query(waits)).toHaveLength(0);
        expect(siegeAt(night, 30)).toBeUndefined();
    }, 60_000);

    it("admits a ring at once where no home night runs, whatever the bound and the Pine's share", async () => {
        const night = await openNight({ second: nightStart + 1 });
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => setNightKnobs(step, { aliveBound: 100, pineCap: 52 }),
        );
        const ada = joinAt(night, "ada", 0);
        //  The Pine is idle, so its setting takes none of the room's 100 places.
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 0)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        expect(night.world.query(waits)).toHaveLength(0);
    }, 60_000);

    it("serves the waits in the order they were asked, so a small night never passes a large one", async () => {
        const night = await openNight({
            second: nightStart + 1,
            level: 5,
            lanterns: [
                [-60, 0],
                [0, 0],
                [60, 0],
            ],
        });
        //  The stand-in's 82 and Ada's 8 leave 10 places.
        setBound(night, 100, 82);
        setHome(night, 0, ["ben", "bo"]);
        const ada = joinAt(night, "ada", -60);
        const ben = joinAt(night, "ben", 0);
        joinAt(night, "bo", 1);
        const cara = joinAt(night, "cara", 60);
        ring(night, ada);
        //  Ben's list of two waits for 14; Cara's 8 would fit beside Ada's,
        //  yet waits behind it.
        ring(night, ben);
        ring(night, cara);
        night.step(1);
        expect(siegeAt(night, 0)).toBeUndefined();
        expect(siegeAt(night, 60)).toBeUndefined();
        expect(night.world.query(waits)).toHaveLength(2);
    }, 60_000);

    it("never cuts a night once admitted, however full the room becomes", async () => {
        //  A level-4 home, whose replay's first wave for four passes its
        //  cap of 17.
        const night = await openNight({ second: nightStart + 1, level: 4 });
        const ada = joinAt(night, "ada", 0);
        //  A night for four, whose cap of 17 passes a solo's floor of 8: the
        //  night opened and three on its card before Ada rings.
        writeCommand(requireAuthority(night.world), ada, {
            command: nightPlugin.commands.openNight,
            payload: { lantern: lanternAt(night, 0), isOpen: true },
        });
        night.step(1 / 60);
        for (const name of ["ben", "cal", "dee"]) {
            const helper = joinAt(night, name, 0);
            writeCommand(requireAuthority(night.world), helper, {
                command: nightPlugin.commands.enrol,
                payload: {},
            });
            night.step(1 / 60);
        }
        ring(night, ada);
        //  Then the room fills to its bound, as the Play tools' stand-in
        //  night fills it.
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) =>
                setNightKnobs(step, {
                    aliveBound: startingKnobs.aliveBound,
                    boundFill: startingKnobs.aliveBound,
                    stream: { cadenceSeconds: 0.5 },
                }),
        );
        stepPastReady(night);
        night.step(1);
        const cap = readNightAliveCap(4, 4);
        expect(cap).toBe(17);
        expect(siegeAt(night, 0)?.get(SiegeTrait)?.aliveCap).toBe(cap);
        //  And it releases to that cap, less the place kept for a flame
        //  threat still to come, while the room stays full.
        let most = 0;
        for (let second = 0; second < 60 && most < cap - 1; second += 0.5) {
            night.step(0.5);
            most = Math.max(
                most,
                siegeAt(night, 0)?.get(SiegeTrait)?.alive ?? 0,
            );
        }
        expect(most).toBe(cap - 1);
    }, 60_000);
});

describe("the Play tools' full bound", () => {
    it("holds every place, so a ring waits with the card saying so, and frees them, so the wait is offered a place for a ring", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinAt(night, "ada", 0);
        setCreatorClaim(night.world, ada, true);
        const fill = async (isFull: boolean) => {
            const sent = sendCommand(night.world, playtest.commands.fillBound, {
                isFull,
            });
            night.step(1 / 60);
            night.step(1 / 60);
            return (await sent).status;
        };
        expect(await fill(true)).toBe(CommandStatus.Accepted);
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 0)).toBeUndefined();
        expect(readBellWait(night.world, lanternAt(night, 0))).toEqual({
            ahead: 0,
            offeredSeconds: 0,
            isMissed: false,
            isPineHeld: false,
        });
        expect(await fill(false)).toBe(CommandStatus.Accepted);
        night.step(1 / 60);
        //  Offered the place, for a start.
        expect(siegeAt(night, 0)).toBeUndefined();
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        expect(siegeAt(night, 0)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        expect(night.world.query(waits)).toHaveLength(0);
    }, 60_000);
});

describe("the Play tools' solo places", () => {
    it("tries 10 alive at once on a solo's night, as the knob reads it, and puts 8 back", async () => {
        const night = await openNight({ second: nightStart + 1 });
        const ada = joinAt(night, "ada", 0);
        setCreatorClaim(night.world, ada, true);
        const places = async (count: number) => {
            const sent = sendCommand(night.world, playtest.commands.soloAlive, {
                places: count,
            });
            night.step(1 / 60);
            night.step(1 / 60);
            return (await sent).status;
        };
        expect(await places(10)).toBe(CommandStatus.Accepted);
        expect(ring(night, ada)).toBe(CommandStatus.Accepted);
        stepPastReady(night);
        night.step(1);
        //  The first night keeps its share of the knob's 10, as the
        //  action's name says.
        expect(readNightAliveCap(2, 1, { soloAlive: 10 })).toBe(4);
        expect(night.world.queryFirst(sieges)?.get(SiegeTrait)?.aliveCap).toBe(
            4,
        );
        expect(await places(8)).toBe(CommandStatus.Accepted);
        expect(readNightKnobs(night.world).soloAlive).toBe(8);
    }, 60_000);
});
