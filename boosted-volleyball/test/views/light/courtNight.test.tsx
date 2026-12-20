// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider, type MoonPath } from "@spawnite/engine";
import { addOrSetTrait, readTrait, type World } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CarTrait, readLocalCar } from "../../../src/car/car";
import { game } from "../../../src/game";
import { Side, SideTrait } from "../../../src/rules/sides";
import { Court } from "../../../src/scenes/Court";
import {
    readCourtKeyDirection,
    readCourtMoonPath,
    useCourtMoonPath,
} from "../../../src/views/light/CourtNight";
import { lobbyLight } from "../../../src/views/light/lobbyLight";
import { timeout } from "../../ball/hitRoom";
import { startPracticeRoom } from "../../practice/practiceRoom";

describe("readCourtMoonPath", () => {
    it("points the court and both drivers at the beach sun", () => {
        expect(readCourtMoonPath(Side.Orange)).toEqual(
            readCourtMoonPath(Side.Blue),
        );
        for (const side of [Side.Orange, Side.Blue]) {
            const { x, y, z } = readCourtKeyDirection(side);
            expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9);
            const [sx, sy, sz] = lobbyLight.sun.direction;
            expect(x).toBeCloseTo(sx, 5);
            expect(y).toBeCloseTo(sy, 5);
            expect(z).toBeCloseTo(sz, 5);
        }
    });
});

let room: TestRoom | undefined;
let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    await room?.close();
    room = undefined;
    vi.unstubAllGlobals();
});

/** The moon path the court's scene reads on `world`'s page. */
async function readPagePath(world: World): Promise<MoonPath | undefined> {
    let path: MoonPath | undefined;
    function Probe() {
        path = useCourtMoonPath();
        return null;
    }
    renderer = await create(
        <WorldProvider world={world}>
            <Probe />
        </WorldProvider>,
    );
    await act(() => renderer?.advanceFrames(1, 1 / 60));
    await renderer.unmount();
    renderer = undefined;
    return path;
}

describe("useCourtMoonPath", () => {
    it(
        "holds the same evening key for both players and the room",
        async () => {
            vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
            room = await startPracticeRoom({ game, scene: Court, seed: 1 });
            const pages = await room.joinPages([
                { name: "Ada", seed: 1 },
                { name: "Ben", seed: 2 },
            ]);
            //  Seated as a match seats them, one a side.
            await act(async () => {
                await room?.runAuthoritativeSystem((step) => {
                    [...step.world.query(CarTrait)].forEach((car, seat) =>
                        addOrSetTrait(step, car, SideTrait, {
                            side: seat === 0 ? Side.Orange : Side.Blue,
                            seat: 0,
                            isFiller: false,
                        }),
                    );
                });
                await room?.playUntil(() =>
                    pages.every((page) => {
                        const car = readLocalCar(page.world);
                        return car !== undefined && readTrait(car, SideTrait);
                    }),
                );
            });
            const sides = new Set<Side>();
            for (const page of pages) {
                const car = readLocalCar(page.world);
                const side = car && readTrait(car, SideTrait)?.side;
                if (side === undefined) throw new Error("A page has no car.");
                sides.add(side);
                expect(await readPagePath(page.world)).toEqual(
                    readCourtMoonPath(side),
                );
            }
            // Exercise both team assignments and the page without a local car.
            expect(sides).toEqual(new Set([Side.Orange, Side.Blue]));
            expect(await readPagePath(room.world)).toEqual(
                readCourtMoonPath(Side.Orange),
            );
        },
        timeout,
    );
});
