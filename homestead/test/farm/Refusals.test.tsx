// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { readRefusalNotice, WorldProvider } from "@spawnite/engine";
import {
    emitEvent,
    PlayersTeleportedEvent,
    readPlayerId,
    readTickRate,
    requireAuthority,
    stepSeconds,
    TeleportRefusal,
} from "@spawnite/engine/core";
import { drainEvents } from "@spawnite/engine/testing";
import { RefusalNotices } from "../../src/farm/Refusals";
import { it, loadFarmWorld, openFarm } from "./farmyard";

it(
    "says why the platform refused each trip to the town, by its reason",
    { timeout: 30_000 },
    async ({ scene }) => {
        //  The game's own world, played alone, as the page makes it.
        const yard = await openFarm(scene, undefined, {
            world: loadFarmWorld(null).world,
        });
        const { world } = yard.farm;
        const view = render(
            <WorldProvider world={world}>
                <RefusalNotices />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        /** Refuses the player's trip for `reason`, as the platform answers
         *  it, then reads the notice the page shows. */
        const refuse = async (reason: TeleportRefusal) => {
            emitEvent(requireAuthority(world), PlayersTeleportedEvent, {
                request: 1,
                playerIds: [readPlayerId(yard.player)],
                reason,
                refused: [],
                retryAfterSeconds: null,
                roomId: null,
            });
            await act(async () => {
                stepSeconds(yard.farm, 1 / readTickRate(world));
                //  As a page's frame hands its views the events of its steps.
                drainEvents(world);
            });
            return readRefusalNotice(world)?.text;
        };

        //  The page's clock held, so each line's time is read by moving it.
        const startedAt = performance.now();
        const now = vi.spyOn(performance, "now").mockReturnValue(startedAt);
        onTestFinished(() => now.mockRestore());
        const readAfter = (seconds: number) => {
            now.mockReturnValue(startedAt + seconds * 1000);
            return readRefusalNotice(world)?.text;
        };

        expect(await refuse(TeleportRefusal.Full)).toBe(
            "The town is full. Try again soon.",
        );
        expect(readAfter(2.4)).toBe("The town is full. Try again soon.");
        expect(readAfter(2.6)).toBeUndefined();

        //  A failed save asks the player to act, so its line shows 6 s.
        now.mockReturnValue(startedAt);
        expect(await refuse(TeleportRefusal.SaveFailed)).toBe(
            "Your farm didn't save. Try again.",
        );
        expect(readAfter(5.9)).toBe("Your farm didn't save. Try again.");
        expect(readAfter(6.1)).toBeUndefined();
    },
);
