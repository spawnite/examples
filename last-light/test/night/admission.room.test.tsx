// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    readControlled,
    readPlayerId,
    readUnixSeconds,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { readWritableWorld, setUnixSeconds } from "@spawnite/engine/testing";
import { Entity, Landscape } from "@spawnite/engine";
import { game } from "../../src/game";
import { readAwayStrip } from "../../src/hud/AwayStrip";
import { readWindowFacts } from "../../src/lantern/windowState";
import { readBellLine } from "../../src/map/valleyCard";
import { findPlayerGroup } from "../../src/group/group";
import { readBellOffer } from "../../src/night/bellOffer";
import {
    BellTurnTrait,
    BellWaitTrait,
    findBellWait,
} from "../../src/night/admission";
import {
    createNightClockProps,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import { readGroundHeight } from "../../src/night/ground";
import { setNightKnobs } from "../../src/night/knobs";
import { nightPrefab } from "../../src/night/night.plugin";
import { aliveBound } from "../../src/night/table";
import { spawnTestLantern } from "../group/fixtures";
import { writeStart } from "./startNight";

//  A waiting ring on a real room and page: the room counts its place in
//  the whole queue, and a page holds that place and never who rang.

/** The engine's meadow a second into the night, with the night's entity. */
function NightLane() {
    return (
        <Landscape
            map="meadow"
            {...createNightClockProps(cycleSeconds - nightSeconds + 1)}
        >
            <Entity prefab={nightPrefab} />
        </Landscape>
    );
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("shows both members their home's queue line past an older wait, even away from their lantern", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const ben = await opened.joinPage({ name: "Ben" });
    const cy = await opened.joinPage({ name: "Cy" });
    const [keeper] = readControlled(opened.world, ada.player);
    const at = keeper?.get(TransformTrait)?.position;
    if (!keeper || !at) throw new Error("Ada has no character.");
    const middle = { x: at.x, z: at.z };
    // Ben rings the second home, 80 m from the first. Cy waits at the far end.
    await opened.runAuthoritativeSystem((step) => {
        for (const [page, offset] of [
            [ada, -40],
            [ben, 40],
            [cy, -38],
        ] as const) {
            const [character] = readControlled(step.world, page.player);
            if (!character) throw new Error("The page has no character.");
            const x = middle.x + offset;
            teleport(step, character, {
                position: new Vector3(
                    x,
                    readGroundHeight(step.world, x, middle.z),
                    middle.z,
                ),
            });
        }
    });
    await opened.play(1);
    const { far, near } = await opened.runAuthoritativeSystem((step) => {
        //  The bound stays full, so neither ring starts its night.
        setNightKnobs(step, { boundFill: aliveBound.max });
        const world = readWritableWorld(step.world);
        const stand = (x: number, members: string[]) => {
            const y = readGroundHeight(step.world, x, middle.z);
            return spawnTestLantern(world, {
                position: [x, y, middle.z],
                level: 2,
                leader: members[0],
                members,
                isPrefab: true,
            });
        };
        return {
            far: stand(middle.x - 40, [readPlayerId(ada.player)]),
            near: stand(middle.x + 42, [
                readPlayerId(ben.player),
                readPlayerId(cy.player),
            ]),
        };
    });
    await opened.play(1);
    const ring = async (page: typeof ada, lantern: typeof near) => {
        await opened.runAuthoritativeSystem(() => {
            writeStart(readWritableWorld(opened.world), page.player, {
                lantern,
            });
        });
        await opened.play(1);
        const wait = findBellWait(opened.world, lantern);
        if (!wait) throw new Error("The home did not join the queue.");
        return wait;
    };
    const farWait = await ring(ada, far);
    const nearWait = await ring(ben, near);
    expect(nearWait.get(BellWaitTrait)?.ahead).toBe(1);
    expect(ben.findPageEntity(farWait)).toBeNull();
    expect(cy.findPageEntity(nearWait)).toBeNull();
    const seen = ben.findPageEntity(nearWait);
    expect(seen?.get(BellWaitTrait)?.ahead).toBe(1);
    expect(nearWait.has(BellTurnTrait)).toBe(true);
    expect(seen?.has(BellTurnTrait)).toBe(false);
    for (const page of [cy, ben]) {
        const home = page.findPageEntity(near);
        const facts = home && readWindowFacts(page.world, home);
        expect(facts && readAwayStrip(facts)).toEqual({
            kind: "waiting",
            line: "2nd in line. Then 60 s to start.",
        });
    }

    const mapBell = (page: typeof cy) =>
        readBellLine(page.world, readPlayerId(page.player), false);
    expect(mapBell(cy)).toEqual({ words: "2nd in line", isReady: false });
    const setFill = async (boundFill: number) => {
        await opened.runAuthoritativeSystem((step) => {
            setNightKnobs(step, { boundFill });
        });
        await opened.play(1);
    };
    const passOffer = async () => {
        await opened.runAuthoritativeSystem((step) => {
            setUnixSeconds(
                readWritableWorld(step.world),
                readUnixSeconds(step) + 61,
            );
        });
        await opened.play(1);
    };
    await setFill(0);
    expect(farWait.get(BellWaitTrait)?.offeredUntilSeconds).toBeGreaterThan(0);
    await passOffer();
    expect(cy.findPageEntity(nearWait)).toBeNull();
    const offerFor = (page: typeof cy) =>
        readBellOffer(
            page.world,
            findPlayerGroup(page.world, readPlayerId(page.player)),
        );
    const away = offerFor(cy);
    const inside = offerFor(ben);
    expect(away?.seconds).toBeGreaterThan(50);
    expect(away?.isInCircle).toBe(false);
    expect(inside?.seconds).toBeGreaterThan(50);
    expect(inside?.isInCircle).toBe(true);
    expect(mapBell(cy)?.words).toMatch(/^Your turn/);

    await setFill(aliveBound.max);
    await passOffer();
    for (const page of [cy, ben]) {
        const home = page.findPageEntity(near);
        const facts = home && readWindowFacts(page.world, home);
        expect(facts?.wait).toMatchObject({
            ahead: 1,
            isMissed: true,
            offeredSeconds: 0,
        });
        expect(facts?.isFought).toBe(false);
        expect(facts && readAwayStrip(facts)).toEqual({
            kind: "waiting",
            line: "Your turn passed. 2nd in line. Then 60 s to start.",
        });
        expect(offerFor(page)).toBeNull();
        expect(mapBell(page)).toEqual({ words: "2nd in line", isReady: false });
    }
}, 120_000);
