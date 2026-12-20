// @vitest-environment node
import { expect } from "vitest";
import { PieceTrait } from "@spawnite/engine/building";
import {
    CommandStatus,
    readPlayerId,
    sendCommand,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { findPlayerGroup, GroupTrait } from "../../src/group/group";
import { HomePiece } from "../../src/home/pieces";
import { storeyLevels, levelMetres } from "../../src/home/layout";
import { readLightRadius } from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import { bigHomeCounts, standBigHome } from "../../src/devtools/furnish";
import { playtest } from "../../src/devtools/playtest.plugin";
import { makeSite } from "../home/site";

//  The play check's big home: a home of a given count of pieces round the
//  sender's lantern, for what a night's sweep does to a big base.

/** Stands a big home of `count` pieces on a fresh site, and reads what
 *  stands. */
function standOn(createTestWorld: CreateTestWorld, count: number) {
    const made = makeSite(createTestWorld, { level: 1 });
    const answer = runAuthoritativeSystemForTest(made, (step) =>
        standBigHome(step, made.player, count),
    );
    made.step();
    const pieces = made.world.query(PieceTrait, TransformTrait).map((piece) => {
        const at = piece.get(TransformTrait)!.position;
        return {
            piece: piece.get(PieceTrait)!.piece,
            x: at.x,
            y: at.y,
            z: at.z,
            lantern: piece.get(LanternPieceTrait)?.lantern,
        };
    });
    return { made, answer, pieces };
}

it("stands each count of pieces whole round the sender's lantern, every one on its land, at the light's widest", ({
    createTestWorld,
}) => {
    for (const count of bigHomeCounts) {
        const { made, answer, pieces } = standOn(createTestWorld, count);
        expect({ count, answer }).toEqual({
            count,
            answer: { holds: count, asked: count },
        });
        expect(pieces).toHaveLength(count);
        expect(
            pieces.filter(({ lantern }) => lantern !== made.lantern),
        ).toEqual([]);
        const level = findPlayerGroup(
            made.world,
            readPlayerId(made.player),
        )?.get(GroupTrait)?.level;
        if (!level) throw new Error("The sender's group has no level.");
        const foot = made.lantern.get(TransformTrait)!.position;
        const reach = Math.max(
            ...pieces.map(({ x, z }) => Math.hypot(x - foot.x, z - foot.z)),
        );
        expect(reach).toBeLessThan(readLightRadius(level));
        //  It surrounds the lantern, on every side of it.
        expect(pieces.some(({ x }) => x < foot.x - 4)).toBe(true);
        expect(pieces.some(({ x }) => x > foot.x + 4)).toBe(true);
        expect(pieces.some(({ z }) => z < foot.z - 4)).toBe(true);
        expect(pieces.some(({ z }) => z > foot.z + 4)).toBe(true);
    }
});

it("stands a chest and a kiln on its ground floor and a storey with its floor over it, more storeys as the count grows", ({
    createTestWorld,
}) => {
    const storey = storeyLevels * levelMetres;
    const storeys = bigHomeCounts.map((count) => {
        const { pieces } = standOn(createTestWorld, count);
        const names = pieces.map(({ piece }) => piece);
        expect(names).toContain(HomePiece.Chest);
        expect(names).toContain(HomePiece.Kiln);
        const floors = pieces
            .filter(({ piece }) => piece === HomePiece.Floor)
            .map(({ y }) => y);
        return Math.round((Math.max(...floors) - Math.min(...floors)) / storey);
    });
    //  Even the smallest stands a second storey to stand on.
    expect(storeys[0]).toBeGreaterThanOrEqual(1);
    expect(storeys[2]).toBeGreaterThan(storeys[0]);
});

it("puts a deck over every block's top storey at each count", ({
    createTestWorld,
}) => {
    const storey = storeyLevels * levelMetres;
    for (const count of bigHomeCounts) {
        const floors = standOn(createTestWorld, count).pieces.filter(
            ({ piece }) => piece === HomePiece.Floor,
        );
        //  Each block's floors, from its ground floor up to its deck.
        const blocks = new Map<string, number[]>();
        for (const { x, z, y } of floors) {
            const key = `${x.toFixed(1)} ${z.toFixed(1)}`;
            blocks.set(key, [...(blocks.get(key) ?? []), y]);
        }
        const heights = [...blocks.values()].map((ys) =>
            Math.round((Math.max(...ys) - Math.min(...ys)) / storey),
        );
        const tallest = Math.max(...heights);
        expect({ count, short: heights.filter((h) => h < tallest) }).toEqual({
            count,
            short: [],
        });
        //  A floor on each storey and the deck, in every block.
        for (const ys of blocks.values()) expect(ys).toHaveLength(tallest + 1);
    }
});

it("counts the pieces its home holds already, larger before smaller, and stands no more on a second press", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const stand = (count: number) => {
        const answer = runAuthoritativeSystemForTest(made, (step) =>
            standBigHome(step, made.player, count),
        );
        made.step();
        return answer;
    };
    const [few, more] = bigHomeCounts;
    expect(stand(1)).toEqual({ holds: 1, asked: 1 });
    expect(stand(few)).toEqual({ holds: few, asked: few });
    expect(stand(few)).toEqual({ holds: few, asked: few });
    expect(stand(more)).toEqual({ holds: more, asked: more });
    expect(stand(few)).toEqual({ holds: more, asked: few });
    expect(made.world.query(PieceTrait)).toHaveLength(more);
});

it("counts what an earlier request in the same step stood", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const answers = runAuthoritativeSystemForTest(made, (step) => [
        standBigHome(step, made.player, 1),
        standBigHome(step, made.player, 1),
        standBigHome(step, made.player, 5),
    ]);
    made.step();
    expect(answers).toEqual([
        { holds: 1, asked: 1 },
        { holds: 1, asked: 1 },
        { holds: 5, asked: 5 },
    ]);
    expect(made.world.query(PieceTrait)).toHaveLength(5);
});

it("answers a home larger than it asked through the room's command", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    setCreatorClaim(made.world, made.player, true);
    const send = async (count: number) => {
        const sent = sendCommand(made.world, playtest.commands.standBigHome, {
            count,
        });
        made.step();
        return sent;
    };
    expect(await send(bigHomeCounts[1])).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(await send(bigHomeCounts[0])).toMatchObject({
        status: CommandStatus.Accepted,
        value: { holds: bigHomeCounts[1], asked: bigHomeCounts[0] },
    });
});

it("stands the same home every time, piece for piece", ({
    createTestWorld,
}) => {
    const read = () =>
        standOn(createTestWorld, bigHomeCounts[1])
            .pieces.map(
                ({ piece, x, y, z }) =>
                    `${piece} ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`,
            )
            .sort();
    expect(read()).toEqual(read());
});
