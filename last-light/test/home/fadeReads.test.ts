// @vitest-environment node
import { expect, vi } from "vitest";
import {
    requireAuthority,
    spawn,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import {
    HomeFadeTrait,
    homeFadeAfterSeconds,
    homeFadeSeconds,
} from "../../src/home/fade";
import { homePieces } from "../../src/home/kit";
import { Facing, HomePiece } from "../../src/home/pieces";
import { HomeGoneTrait } from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readLanternLights } from "../../src/night/lanterns";
import { readStartList } from "../../src/night/list";
import { callSiege } from "../../src/night/siege";
import { baseLevel, groundY, makeSite, site, start } from "./site";

type SweepPass = "leaving" | "returning";
let observeSweep: ((pass: SweepPass, run: () => void) => void) | undefined;

const observation = vi.hoisted(() => ({
    visit: undefined as ((entity: unknown) => void) | undefined,
}));

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    type Call = (...args: unknown[]) => unknown;
    // Forward both readEach overloads and observe the entity passed to each callback.
    const readEach = ((...args: unknown[]) => {
        if (observation.visit) {
            const callback = args[2] as Call;
            args[2] = (...given: unknown[]) => {
                observation.visit?.(given[1]);
                return callback(...given);
            };
        }
        return (core.readEach as Call)(...args);
    }) as typeof core.readEach;
    return { ...core, readEach };
});

vi.mock("../../src/home/fade", async (importOriginal) => {
    const fade = await importOriginal<typeof import("../../src/home/fade")>();
    return {
        ...fade,
        sweepHomes(step: AuthoritativeStep) {
            if (observeSweep)
                observeSweep("leaving", () => fade.sweepHomes(step));
            else fade.sweepHomes(step);
        },
        returnHomes(step: AuthoritativeStep) {
            if (observeSweep)
                observeSweep("returning", () => fade.returnHomes(step));
            else fade.returnHomes(step);
        },
    };
});

it("visits no gone piece in a step with a steady sweep", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const pieces = Array.from({ length: 8 }, (_, index) => {
        const x = site.x + index + 4;
        return spawn(requireAuthority(made.world), homePieces[HomePiece.Wall], {
            position: [x, groundY, site.z],
            traits: [
                LanternPieceTrait({ lantern: made.lantern }),
                PieceTrait({
                    piece: HomePiece.Wall,
                    x: Math.round(x / 2),
                    y: baseLevel,
                    z: Math.round(site.z / 2),
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        });
    });
    runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            list: readStartList(step.world, lantern, ""),
            isOpen: true,
            firstDusk: false,
        });
    });
    // Let the sweep pass every piece and the tracking queries consume the takes.
    const now = start + homeFadeAfterSeconds + homeFadeSeconds;
    setUnixSeconds(made.world, now + 0.2);
    made.step();
    setUnixSeconds(made.world, now + 0.3);
    made.step();
    expect(made.world.query(HomeFadeTrait)).toHaveLength(1);
    expect(pieces.every((piece) => piece.has(HomeGoneTrait))).toBe(true);

    // Entity handles are numbers, with their methods on the prototype.
    const methods = Number.prototype as unknown as {
        get: (this: number, trait: unknown) => unknown;
        has: (this: number, ...traits: unknown[]) => boolean;
        isAlive: (this: number) => boolean;
    };
    const { get, has, isAlive } = methods;
    const members = new Set<number>(pieces);
    // Count distinct visits so a callback and its trait reads count the same piece once.
    const visited = {
        leaving: new Set<number>(),
        returning: new Set<number>(),
    };
    const passes = { leaving: 0, returning: 0 };
    observeSweep = (pass, run) => {
        passes[pass]++;
        const visit = (entity: unknown) => {
            const number = Number(entity);
            if (members.has(number)) visited[pass].add(number);
        };
        observation.visit = visit;
        const read = vi.spyOn(methods, "get").mockImplementation(function (
            this: number,
            trait: unknown,
        ) {
            visit(this);
            return get.call(this, trait);
        });
        const check = vi.spyOn(methods, "has").mockImplementation(function (
            this: number,
            ...traits: unknown[]
        ) {
            visit(this);
            return has.apply(this, traits);
        });
        const alive = vi.spyOn(methods, "isAlive").mockImplementation(function (
            this: number,
        ) {
            visit(this);
            return isAlive.call(this);
        });
        try {
            run();
        } finally {
            observation.visit = undefined;
            read.mockRestore();
            check.mockRestore();
            alive.mockRestore();
        }
    };
    try {
        setUnixSeconds(made.world, now + 0.4);
        made.step();
    } finally {
        observeSweep = undefined;
    }
    expect(passes).toEqual({ leaving: 1, returning: 1 });
    expect(made.world.query(HomeFadeTrait)).toHaveLength(1);
    expect(pieces.every((piece) => piece.has(HomeGoneTrait))).toBe(true);
    expect({
        leaving: visited.leaving.size,
        returning: visited.returning.size,
    }).toEqual({ leaving: 0, returning: 0 });
});
