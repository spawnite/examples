// @vitest-environment node
import { expect } from "vitest";
import {
    createChanged,
    createQuery,
    isEvery,
    readEach,
    readUnixSeconds,
    requireAuthority,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { groups } from "../../src/group/groups.plugin";
import { invitationSeconds } from "../../src/group/roster";
import { GroupViewTrait, readGroupViews } from "../../src/group/view";
import { LanternTrait } from "../../src/lantern/lantern";
import { setTestStamps, spawnTestLantern } from "./fixtures";

const start = 1_800_000_000;
const Changed = createChanged();

it("writes each player's group view on its tick exactly where the composed view's JSON changed", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const seated: Record<string, PlayerEntity> = {};
    for (const [name, x] of Object.entries({ ada: 0, ben: 3, cy: 6 }))
        seated[name] = addPlayer(made.world, {
            name,
            account: name,
            controlled: spawnBareCharacter(made.world, {
                position: { x, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    const home = spawnTestLantern(made.world, {});
    const group = home.get(LanternTrait)!.group!;
    const players = Object.values(seated);
    const send = (
        player: PlayerEntity,
        command: Parameters<typeof writeCommand>[2],
    ) => writeCommand(requireAuthority(made.world), player, command);
    const moves: (() => void)[] = [
        () =>
            send(seated.ada, {
                command: groups.commands.invite,
                payload: { player: seated.ben },
            }),
        () =>
            send(seated.ada, {
                command: groups.commands.invite,
                payload: { player: seated.cy },
            }),
        () =>
            send(seated.ben, {
                command: groups.commands.accept,
                payload: { group },
            }),
        //  Cy's invitation runs out.
        () =>
            setUnixSeconds(
                made.world,
                readUnixSeconds(made.world) + invitationSeconds + 1,
            ),
        () =>
            setTestStamps(made, group, { ada: [30, 11], ben: [20, 0] }, start),
        () => send(seated.ben, { command: groups.commands.leave, payload: {} }),
    ];
    const misses: string[] = [];
    let ticks = 0;
    const check = () =>
        runAuthoritativeSystemForTest(made, (step) => {
            ticks++;
            //  Right after the room's pass on its tick, each player's view
            //  is the one composed now.
            if (!isEvery(step, 0.25)) return;
            readGroupViews(
                step.world,
                readUnixSeconds(step),
                (player, view) => {
                    if (
                        JSON.stringify(player.get(GroupViewTrait)) !==
                        JSON.stringify(view)
                    )
                        misses.push(`stale at ${ticks}`);
                },
            );
        });
    const written = createQuery(Changed(GroupViewTrait));
    readEach(made.world, written, () => undefined);
    for (const move of moves) {
        move();
        //  A move that steps, as the stamps' does, wrote before the
        //  snapshot below.
        readEach(made.world, written, () => undefined);
        for (let tick = 0; tick < 30; tick++) {
            const before = new Map<Entity, string>(
                players.map((player) => [
                    player,
                    JSON.stringify(player.get(GroupViewTrait)),
                ]),
            );
            check();
            //  A write only where the view's JSON moved.
            readEach(made.world, written, (_, player) => {
                const was = before.get(player);
                if (
                    was !== undefined &&
                    was === JSON.stringify(player.get(GroupViewTrait))
                )
                    misses.push(`extra write at ${ticks}`);
            });
        }
    }
    expect(misses).toEqual([]);
});
