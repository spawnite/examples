// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createQuery,
    readControlled,
    setTrait,
    type World,
    readUnixSeconds,
    teleport,
    writeCommand,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { defineGame } from "@spawnite/engine";
import { game } from "../../src/game";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import { burntCamps, type BurntCampSite } from "../../src/landmarks/sites";
import { readGroundHeight } from "../../src/night/ground";
import {
    readLiveSignals,
    readSignalWait,
    SignalWaitsTrait,
    SignalWaitTrait,
    signals,
    SiteSignalsTrait,
} from "../../src/map/signals.plugin";

const ledgers = createQuery(SiteSignalsTrait);

/** Every mark the ledger `world` holds, ended or not. */
function readHeld(world: World) {
    return world.queryFirst(ledgers)?.get(SiteSignalsTrait)?.signals ?? [];
}

/** A camp beside the test room's spawn, inside its small map. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    id: "test-camp",
    middle: { x: 20, z: 20 },
};

/** The game with the camp as its one site. */
const campGame = defineGame({
    name: game.name,
    start: game.start,
    plugins: game.plugins.map((plugin) => {
        if (plugin.name === "landmarks") return landmarks({ sites: [camp] });
        if (plugin.name === "signals") return signals({ sites: [camp] });
        return plugin;
    }),
});

//  A signal on real pages: a page that joins while a mark stands shows it,
//  and an ended mark leaves every page's ledger.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("shows a live mark to a page that joins after it, and takes an ended one off every page", async () => {
    room = await startTestRoom({ game: campGame });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    const x = camp.middle.x + 5;
    const z = camp.middle.z;
    await opened.runAuthoritativeSystem((step) => {
        teleport(step, keeper, {
            position: { x, y: readGroundHeight(step.world, x, z) + 1, z },
        });
    });
    await opened.play(0.5);
    await opened.runAuthoritativeSystem((step) => {
        writeCommand(step, ada.player, {
            command: signals.commands.signal,
            payload: { site: camp.id },
        });
    });
    await opened.playUntil(() => readLiveSignals(opened.world).length === 1);
    const bea = await opened.joinPage({ name: "Bea" });
    await opened.playUntil(() => readHeld(bea.world).length === 1);
    expect(readHeld(bea.world).map((mark) => mark.site)).toEqual([camp.id]);
    //  Nothing of the sender reaches another page: no wait on Ada's
    //  seat and no room's list of waits, while Ada's own page holds
    //  her wait.
    await opened.playUntil(() => readSignalWait(ada.player) > 0);
    expect(bea.findPageEntity(ada.player)?.has(SignalWaitTrait) ?? false).toBe(
        false,
    );
    expect(bea.world.queryFirst(createQuery(SignalWaitsTrait))).toBeFalsy();
    expect(opened.world.queryFirst(createQuery(SignalWaitsTrait))).toBeTruthy();
    await opened.playUntil(
        () => ada.findPageEntity(ada.player)?.has(SignalWaitTrait) === true,
    );
    //  Its end brought to the next second, so the room takes it off.
    await opened.runAuthoritativeSystem((step) => {
        const ledger = step.world.queryFirst(ledgers);
        if (!ledger) throw new Error("The room holds no ledger.");
        setTrait(step, ledger, SiteSignalsTrait, {
            signals: [
                { site: camp.id, endsAtSeconds: readUnixSeconds(step) + 1 },
            ],
        });
    });
    await opened.playUntil(
        () =>
            readHeld(bea.world).length === 0 &&
            readHeld(ada.world).length === 0,
    );
}, 60_000);
