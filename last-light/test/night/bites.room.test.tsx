// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { Entity, Landscape } from "@spawnite/engine";
import {
    readControlled,
    readPlayerId,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import {
    createNightClockProps,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import { readLanternLights } from "../../src/night/lanterns";
import { nightPrefab } from "../../src/night/night.plugin";
import {
    BiteKind,
    callSiege,
    putOutFlame,
    SiegeLoss,
    SiegeStage,
    SiegeTrait,
    type KindBites,
} from "../../src/night/siege";
import { spawnTestLantern } from "../group/fixtures";

//  The bites by kind cross the wire: the room writes them on the night's
//  record, and a page reads them there, through the night and its loss.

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

/** One bite of every kind, so a kind the wire dropped fails the read. */
const everyKind: Record<BiteKind, KindBites> = {
    [BiteKind.Runner]: { count: 1, share: 0.25 },
    [BiteKind.Hunter]: { count: 2, share: 0.02 },
    [BiteKind.Heavy]: { count: 1, share: 0.08 },
    [BiteKind.FlameBiter]: { count: 3, share: 0.03 },
};

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("carries every kind's bites to a joined page and a later one", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const page = await opened.joinPage({ name: "Ada" });
    const siege = await opened.runAuthoritativeSystem((step) => {
        const [character] = readControlled(opened.world, page.player);
        const at = character?.get(TransformTrait)?.position;
        if (!at) throw new Error("The page has no character.");
        const feet = { x: at.x, y: at.y, z: at.z };
        spawnTestLantern(readWritableWorld(opened.world), {
            position: [feet.x, feet.y, feet.z],
            planter: readPlayerId(page.player),
        });
        const lantern = readLanternLights(step.world).find(
            ({ x, z }) =>
                Math.abs(x - feet.x) < 0.1 && Math.abs(z - feet.z) < 0.1,
        );
        if (!lantern) throw new Error("No lantern at the player's feet.");
        return callSiege(step, lantern, {
            night: 1,
            level: 2,
            stake: {},
            staker: page.player,
            isOpen: true,
            firstDusk: true,
        });
    });
    if (!siege) throw new Error("The bell called no night.");
    const readOnPage = () => page.world.queryFirst(SiegeTrait)?.get(SiegeTrait);
    await opened.play(0.5);
    expect(readOnPage()?.bites).toEqual({});

    await opened.runAuthoritativeSystem((step) => {
        const record = siege.get(SiegeTrait);
        if (!record) throw new Error("The night has no record.");
        setTrait(step, siege, SiegeTrait, {
            ...record,
            bites: { [BiteKind.Runner]: { count: 2, share: 0.5 } },
        });
    });
    await opened.play(0.5);
    expect(readOnPage()?.bites).toEqual({
        [BiteKind.Runner]: { count: 2, share: 0.5 },
    });

    await opened.runAuthoritativeSystem((step) => {
        putOutFlame(step, siege, { bites: everyKind, isBurst: true });
    });
    await opened.play(0.5);
    const lost = {
        ...everyKind,
        [BiteKind.Runner]: { count: 3, share: 0.75 },
    };
    expect(readOnPage()).toMatchObject({
        stage: SiegeStage.Lost,
        lostTo: SiegeLoss.Runner,
    });
    expect(readOnPage()?.bites).toEqual(lost);

    //  A page that joins after the loss takes them in its first snapshot.
    const late = await opened.joinPage({ name: "Ben" });
    await opened.play(0.5);
    expect(late.world.queryFirst(SiegeTrait)?.get(SiegeTrait)?.bites).toEqual(
        lost,
    );
}, 120_000);
