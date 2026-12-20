// @vitest-environment node
import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";
import type { ComponentType } from "react";
import { expect } from "vitest";
import { Vector3 } from "three";
import {
    applyImpulse,
    requireAuthority,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { matches, MatchState, MatchTrait } from "@spawnite/engine/matches";
import {
    addPlayer,
    it,
    joinPage,
    setWorldRole,
    testScenesInRoom,
    WorldRole,
} from "@spawnite/engine/testing";
import { RollMachine } from "../../src/behaviours/Roll";
import { RingTrait } from "../../src/entities/Ring";
import { Run } from "../../src/scenes/Run";
import { game } from "../../src/game";
const { plugins } = game;

//  A page in a room spawns no match of its own: its Run's <Match> reads the
//  one the room streams, and throws in development where the room runs a
//  scene with none. The example is played alone, and offers a room to a
//  game created from it with `--room`: the scene its package.json names,
//  under `spawnite.template.room` here and `spawnite.room` in a game created
//  with `--room`, is the one that holds the match.

//  Loaded with the file, so each case times the mount alone.
const sceneModules = import.meta.glob<Record<string, unknown>>(
    "../../src/scenes/*.tsx",
    { eager: true },
);

/** The file of the scene the game's room mounts, as package.json names it;
 *  undefined for a game created without `--room`, which plays alone. */
function readRoomSceneFile(): string | undefined {
    const manifest = new URL("../../package.json", import.meta.url);
    const { spawnite } = JSON.parse(readFileSync(manifest, "utf8")) as {
        spawnite?: {
            room?: { scene: string };
            template?: { room?: { scene: string } };
        };
    };
    return (spawnite?.room ?? spawnite?.template?.room)?.scene;
}

const roomSceneFile = readRoomSceneFile();

it.skipIf(roomSceneFile === undefined)(
    "holds the match in the room's scene until a page that opens Run starts it",
    async ({ createTestWorld, scene }) => {
        const file = (roomSceneFile ?? "").replace(/^\.\//, "../../");
        const module = sceneModules[file];
        if (!module) throw new Error(`No scene file at ${roomSceneFile}.`);
        const { world } = createTestWorld({ plugins });
        //  The room's own world, as the room mounts its scene on.
        setWorldRole(world, WorldRole.Room);

        await scene(
            module[basename(file, extname(file))] as ComponentType,
            world,
        );

        expect(
            world.query(MatchTrait).map((match) => match.get(MatchTrait)),
        ).toEqual([
            expect.objectContaining({
                state: MatchState.Waiting,
                scoreToWin: 3,
            }),
        ]);
    },
);

//  Every scene, mounted and stepped as a development room runs it: a drawn
//  element outside a view fails, naming its component. Only where the game
//  has a room, whose saves follow a room's rules.
if (roomSceneFile !== undefined) testScenesInRoom(sceneModules);

it.skipIf(roomSceneFile === undefined)(
    "shows the same cleared ring and shared score on a second page joining mid-round",
    async ({ createTestWorld, scene }) => {
        const { world } = createTestWorld({ plugins });
        setWorldRole(world, WorldRole.Room);
        const ada = addPlayer(world, { name: "Ada" });
        const run = await scene(Run, world);
        const match = world.queryFirst(MatchTrait);
        const ball = world.queryFirst(RollMachine.trait);
        if (!match || !ball) throw new Error("Run needs a match and a ball.");

        const join = (player: typeof ada) => {
            const page = createTestWorld({ plugins }).world;
            setWorldRole(page, WorldRole.Page);
            return joinPage(world, page, { player });
        };
        const first = join(ada);
        const authority = requireAuthority(world);
        writeCommand(authority, ada, {
            command: matches.commands.start,
            payload: { match, automatic: true },
        });
        stepSeconds(run, 0.5);
        applyImpulse(authority, ball, new Vector3(0, 0, -3));
        stepSeconds(run, 1);
        first.receive();
        const second = join(addPlayer(world, { name: "Bo" }));

        for (const page of [first, second]) {
            expect(page.findPageEntity(match)?.get(MatchTrait)).toMatchObject({
                state: MatchState.Playing,
                score: 1,
            });
            const rings = page.world.query(RingTrait);
            expect(rings).toHaveLength(3);
            expect(
                rings.filter((ring) => ring.get(RingTrait)?.scored),
            ).toHaveLength(1);
        }
    },
    30_000,
);
