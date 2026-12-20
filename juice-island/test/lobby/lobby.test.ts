import { expect, it } from "vitest";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    CommandStatus,
    findCommandResult,
    readTrait,
    requireAuthority,
    requireWorldId,
    spawn,
    writeCommand,
} from "@spawnite/engine/core";
import { setHeldWorld } from "@spawnite/engine/testing";
import { palm } from "../../src/land/building";
import { plots, PlotCrop } from "../../src/land/layout";
import { fullIslandLevel } from "../../src/land/shores";
import {
    freshIslandPreview,
    mostPreviewPalms,
    readIslandPreview,
    readPreviewLevel,
    previewSchema,
} from "../../src/lobby/islandPreview";
import { lobby, LobbyPreviewsTrait } from "../../src/lobby/lobby";
import {
    join,
    openBareIsland,
    openIsland,
    openingSockets,
    step,
} from "../island";

//  The lobby's side in the room: an island's preview, read from its own
//  records, and the previews a player's lobby asks for.

it("reads a fresh island's preview as its first plot, no press and no tree", async () => {
    const { world } = await openBareIsland();
    step(world);

    expect(readIslandPreview(world)).toEqual(freshIslandPreview);
    expect(freshIslandPreview.plots.map((index) => plots[index].crop)).toEqual([
        PlotCrop.Lime,
    ]);
    expect(freshIslandPreview.presses).toBe(0);
    //  The keyed save keeps it, so its schema takes an island with no
    //  press.
    expect(previewSchema.safeParse(freshIslandPreview).success).toBe(true);
});

it("reads a preview's level, and the full island for a record saved without it", () => {
    const { level, ...saved } = freshIslandPreview;
    expect(level).toBe(1);
    //  A version 1 record from before the level still loads, and draws as
    //  every lobby drew it then, whatever it holds.
    expect(previewSchema.safeParse(saved).success).toBe(true);
    expect(readPreviewLevel(saved)).toBe(fullIslandLevel);
    expect(
        readPreviewLevel({ ...saved, palms: [{ x: 20, z: -12 }], presses: 1 }),
    ).toBe(fullIslandLevel);
    expect(readPreviewLevel({ ...saved, level: 3 })).toBe(3);
    expect(readPreviewLevel(freshIslandPreview)).toBe(1);
});

it("reads the plots and presses that stand, and each planted tree with its fruit", async () => {
    const { world } = await openIsland();

    const preview = readIslandPreview(world);

    expect(preview.plots).toHaveLength(5);
    expect(preview.presses).toBe(2);
    expect(preview.trees.map(({ socket }) => socket)).toEqual(openingSockets);
    expect(new Set(preview.trees.map(({ fruit }) => fruit))).toEqual(
        new Set([PlotCrop.Lime, PlotCrop.Orange]),
    );
});

it("reads each palm a player placed by its cell, and none in storage", async () => {
    const { world } = await openBareIsland();
    const authority = requireAuthority(world);
    for (const [x, z, isStored] of [
        [4, -6, false],
        [-3, 2, false],
        [9, 9, true],
    ] as const)
        addTrait(authority, spawn(authority, {}), PieceTrait, {
            piece: palm.name,
            x,
            z,
            isStored,
        });

    expect(readIslandPreview(world).palms).toEqual([
        { x: -3, z: 2 },
        { x: 4, z: -6 },
    ]);
});

it("keeps palms from across the island where more stand than a preview holds", async () => {
    const { world } = await openBareIsland();
    const authority = requireAuthority(world);
    //  Twice the most a preview keeps, in two columns west and east.
    const placed = Array.from({ length: mostPreviewPalms * 2 }, (_, index) => ({
        x: index < mostPreviewPalms ? -20 : 20,
        z: index % mostPreviewPalms,
    }));
    for (const { x, z } of placed)
        addTrait(authority, spawn(authority, {}), PieceTrait, {
            piece: palm.name,
            x,
            z,
            isStored: false,
        });

    const { palms } = readIslandPreview(world);

    expect(palms).toHaveLength(mostPreviewPalms);
    expect(palms.filter(({ x }) => x < 0)).toHaveLength(mostPreviewPalms / 2);
    expect(new Set(palms.map(({ z }) => z)).size).toBe(mostPreviewPalms / 2);
});

it("answers a lobby's ask for the island the room holds from its records, and keeps the islands it asked for last alone", async () => {
    const { world } = await openIsland();
    setHeldWorld(world, { id: requireWorldId("home") });
    const { player } = join(world, { name: "Sam" });
    const ask = (worlds: string[]) => {
        const sent = writeCommand(requireAuthority(world), player, {
            command: lobby.commands.fetchPreviews,
            payload: { worlds: worlds.map(requireWorldId) },
        });
        step(world);
        return findCommandResult(world, player, sent)?.status;
    };

    expect(ask(["home", "friends"])).toBe(CommandStatus.Accepted);
    expect(readTrait(player, LobbyPreviewsTrait)).toEqual({
        asked: ["home", "friends"],
        previews: [{ worldId: "home", preview: readIslandPreview(world) }],
    });
    ask(["friends"]);
    expect(readTrait(player, LobbyPreviewsTrait)).toEqual({
        asked: ["friends"],
        previews: [],
    });
});
