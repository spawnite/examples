// @vitest-environment node
import { expect, it } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    findController,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    brand,
    BrandRefusal,
    nameSignatureModel,
    readLabelledBottleModels,
} from "../../src/brand/brand";
import { BrandTrait, findBrand, readBrand } from "../../src/brand/brandRecord";
import { BottleBookTrait, findBottleBook } from "../../src/juice/bottleBook";
import {
    citrusTwist,
    limeJuice,
    lookBlend,
    lookDressed,
    readBottleDress,
} from "../../src/juice/cargo";
import { dressBottle } from "../../src/juice/upgrades";
import {
    fairAnchorSeconds,
    fairWeekSeconds,
    FestivalTrait,
    findFestival,
    readFestival,
} from "../../src/dock/festival";
import { Palette } from "../../src/brand/palettes";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import models from "../../src/models.json";
import {
    checkpoint,
    join,
    openIsland,
    step,
    wait,
    type World,
} from "../island";

//  The island's brand with no room: a name through the word filter, a
//  label a fair earned, a signature juice the book has sold, the label on
//  each labelled bottle poured after, and one log line a minute of
//  renames.

type Command = (typeof brand.commands)[keyof typeof brand.commands];

function send(
    world: World,
    character: Entity,
    command: Command,
    payload: Record<string, unknown>,
) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command,
        payload,
    } as Parameters<typeof writeCommand>[2]);
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

const brandLines = (world: World) =>
    readIslandLog(world).filter(
        ({ action }) => action === IslandAction.Branded,
    );

//  ponytail: no test sends setBrandName, since @spawnite/engine/testing
//  gives a room game's headless world no check of a text's author, so
//  every player text there is refused as unavailable; the engine's
//  filterText is tested in the engine, and the pull request names the gap.

it("writes one log line for a run of one player's changes within the minute", async () => {
    const { world } = await openIsland(null, 1_000_000);
    const { character } = join(world);

    send(world, character, brand.commands.clearBrandName, {});
    send(world, character, brand.commands.setBrandLabel, {
        palette: Palette.Classic,
    });
    expect(brandLines(world)).toHaveLength(1);
    expect(brandLines(world)[0].thing).toBe("label:classic");

    wait(world, 61);
    send(world, character, brand.commands.clearBrandName, {});
    expect(brandLines(world)).toHaveLength(2);
});

it("clears the brand's name", async () => {
    const { world } = await openIsland(null, 1_000_000);
    const { character } = join(world);
    setTrait(requireAuthority(world), findBrand(world)!, BrandTrait, {
        name: "Lagoon Squeeze",
    });
    expect(send(world, character, brand.commands.clearBrandName, {})).toEqual({
        accepted: true,
    });
    expect(readBrand(world)!.name).toBe("");
});

it("takes a label only once a fair has earned it", async () => {
    const { world } = await openIsland(null, 1_000_000);
    const { character } = join(world);

    expect(
        send(world, character, brand.commands.setBrandLabel, {
            palette: Palette.Lagoon,
        }),
    ).toEqual({
        accepted: false,
        reason: BrandRefusal.LabelLocked,
    });
    setTrait(requireAuthority(world), findFestival(world)!, FestivalTrait, {
        labels: [Palette.Lagoon],
    });
    expect(
        send(world, character, brand.commands.setBrandLabel, {
            palette: Palette.Lagoon,
        }),
    ).toEqual({ accepted: true });
    expect(readBrand(world)!.palette).toBe(Palette.Lagoon);
    expect(
        send(world, character, brand.commands.setBrandLabel, {
            palette: Palette.Classic,
        }),
    ).toEqual({ accepted: true });
});

it("takes a signature juice only once the book holds its first sale", async () => {
    const { world } = await openIsland(null, 1_000_000);
    const { character } = join(world);

    expect(
        send(world, character, brand.commands.setBrandSignature, {
            juice: citrusTwist.name,
        }),
    ).toEqual({
        accepted: false,
        reason: BrandRefusal.Unsold,
    });
    setTrait(requireAuthority(world), findBottleBook(world)!, BottleBookTrait, {
        filled: [
            { slot: citrusTwist.name, playerId: "", name: "", atSeconds: 1 },
        ],
        awarded: [],
    });
    expect(
        send(world, character, brand.commands.setBrandSignature, {
            juice: citrusTwist.name,
        }),
    ).toEqual({ accepted: true });
    expect(readBrand(world)!.signature).toBe(citrusTwist.name);
});

it("keeps the brand through a restart", async () => {
    const first = await openIsland(null, 1_000_000);
    setTrait(
        requireAuthority(first.world),
        findBrand(first.world)!,
        BrandTrait,
        {
            name: "Lagoon Squeeze",
            palette: Palette.Coral,
            signature: limeJuice.name,
        },
    );
    const second = await openIsland(checkpoint(first), 1_000_100);
    step(second.world);
    expect(readBrand(second.world)).toEqual({
        name: "Lagoon Squeeze",
        palette: Palette.Coral,
        signature: limeJuice.name,
    });
});

it("filters a saved name again as the island opens", async () => {
    const first = await openIsland(null, 1_000_000);
    setTrait(
        requireAuthority(first.world),
        findBrand(first.world)!,
        BrandTrait,
        {
            name: "crap juice",
        },
    );
    const second = await openIsland(checkpoint(first), 1_000_100);
    step(second.world);
    expect(readBrand(second.world)!.name).toBe("#### juice");
});

it("filters a fair's saved crew and plaque names again as the island opens", async () => {
    const duringFair = fairAnchorSeconds + 40 * fairWeekSeconds + 3600;
    const first = await openIsland(null, duringFair);
    const crew = [
        { playerId: "p1", name: "crap", isVisitor: false, bottles: 1 },
    ];
    setTrait(
        requireAuthority(first.world),
        findFestival(first.world)!,
        FestivalTrait,
        {
            fair: {
                number: 40,
                theme: "lime-fair",
                targets: [100, 200, 300],
                bottles: 1,
                landed: [],
                crew,
                otherBottles: 0,
            },
            plaques: [
                {
                    fair: 39,
                    theme: "lime-fair",
                    name: "Lime Fair",
                    atSeconds: duringFair - fairWeekSeconds,
                    names: ["crap"],
                    hasOthers: false,
                },
            ],
        },
    );
    const second = await openIsland(checkpoint(first), duringFair + 60);
    step(second.world);
    const record = readFestival(second.world)!;
    expect(record.fair!.crew[0].name).toBe("####");
    expect(record.plaques[0].names).toEqual(["####"]);
});

it("stands no bottle on the sign for a juice it does not know", () => {
    expect(nameSignatureModel(limeJuice.name, Palette.Coral)).toBe(
        "juice-bottle-lime-labelled-coral",
    );
    expect(nameSignatureModel("missing-juice", Palette.Coral)).toBeNull();
});

it("dresses a labelled bottle and a blend in the brand's label, a plain or golden bottle in none", () => {
    expect(
        readBottleDress(
            dressBottle({
                labelled: true,
                premium: false,
                isBlend: false,
                palette: Palette.Lagoon,
            }),
        ),
    ).toEqual({
        labelled: true,
        premium: false,
        palette: Palette.Lagoon,
    });
    expect(
        dressBottle({
            labelled: false,
            premium: true,
            isBlend: false,
            palette: Palette.Lagoon,
        }),
    ).toEqual({ premium: true });
    expect(
        dressBottle({
            labelled: false,
            premium: false,
            isBlend: true,
            palette: Palette.Coral,
        }),
    ).toEqual({ palette: Palette.Coral });
    expect(
        dressBottle({
            labelled: true,
            premium: false,
            isBlend: false,
            palette: Palette.Classic,
        }),
    ).toEqual({ labelled: true });

    expect(
        lookDressed("juice-bottle-lime")({
            cargo: limeJuice.name,
            data: { labelled: true, palette: Palette.Lagoon },
        }),
    ).toBe("juice-bottle-lime-labelled-lagoon");
    expect(
        lookBlend("juice-bottle-citrus-twist")({
            cargo: citrusTwist.name,
            data: { premium: true, palette: Palette.Coral },
        }),
    ).toBe("juice-bottle-citrus-twist-premium-coral");
    expect(
        lookDressed("juice-bottle-lime")({
            cargo: limeJuice.name,
            data: { golden: true, labelled: true, palette: Palette.Lagoon },
        }),
    ).toBe("juice-bottle-lime-golden");
});

it("has a model for every labelled bottle in every palette", () => {
    const names = new Set(Object.keys(models));
    for (const palette of Object.values(Palette))
        if (palette !== Palette.Classic)
            for (const model of readLabelledBottleModels(palette))
                expect(names, model).toContain(model);
});
