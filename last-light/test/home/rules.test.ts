// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    CommandStatus,
    definePrefab,
    destroy,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import { building, BuildRefusal } from "@spawnite/engine/building";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import {
    pieceShapes,
    readAnchorFor,
    readWallAnchor,
    storeyLevels,
} from "../../src/home/layout";
import { findHomePlaceRefusal, homePieces } from "../../src/home/kit";
import { Facing, HomePiece } from "../../src/home/pieces";
import {
    HomeRefusal,
    homeRefusalLines,
    isOverPostBlock,
    isSupportRefusalLine,
    postClearMetres,
} from "../../src/home/rules";
import { readLanternLights } from "../../src/night/lanterns";
import { readStartList } from "../../src/night/list";
import {
    callSiege,
    endSiege,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import {
    at,
    groundY,
    makeSite,
    mustPlace,
    mustStand,
    placeAs,
    post,
    readKeeper,
    site,
} from "./site";

//  The home's rules a player is told, judged on the room: the post's
//  clearance, two storeys, no building while the home's night
//  runs, and no roof through a tree.

/** The cell whose low corner stands `metres` east of the lantern's post,
 *  its north edge on the post's line. */
const eastOfPost = (metres: number, level = 0) =>
    at((post.x + metres) / 2, level, post.z / 2 - 1);

it("blocks a piece reaching down into the post's storey within 0.8 m of the post, and nothing past it or over its cap", () => {
    //  Cells are 2 m, levels 0.5 m: level 9 is the post's foot at 4.5 m,
    //  its cap's top at 6.9 m.
    const post = { x: 101.5, y: 4.5, z: 100 };
    const piece = (kind: HomePiece, x: number, level: number, z: number) => ({
        piece: kind,
        cell: [x, level, z] as [number, number, number],
        quarterTurns: 0,
    });
    const cases: [string, ReturnType<typeof piece>, number, boolean][] = [
        //  A floor's block over the post, x 100 to 104 m.
        [
            "a ground floor round the post",
            piece(HomePiece.Floor, 50, 9, 49),
            post.x,
            true,
        ],
        [
            "a chest over the post's foot",
            piece(HomePiece.Chest, 50, 9, 50),
            post.x,
            true,
        ],
        //  A chest whose cell starts at x 102 m, east of the post.
        ["a chest 0.75 m off", piece(HomePiece.Chest, 51, 9, 50), 101.25, true],
        ["a chest 0.8 m off", piece(HomePiece.Chest, 51, 9, 50), 101.2, false],
        ["a chest 2.5 m off", piece(HomePiece.Chest, 52, 9, 50), post.x, false],
        //  Level 15 tops a wall standing at the post's foot.
        [
            "an upper floor on the walls",
            piece(HomePiece.Floor, 50, 15, 49),
            post.x,
            false,
        ],
        [
            "a roof on the walls",
            piece(HomePiece.GableRoof, 50, 15, 49),
            post.x,
            false,
        ],
        //  A floor's board reaches a quarter metre under its plane.
        [
            "a floor whose plane clears the top but whose board does not",
            piece(HomePiece.Floor, 50, 14, 49),
            post.x,
            true,
        ],
        [
            "a floor whose board clears the top",
            piece(HomePiece.Floor, 50, 15, 49),
            post.x,
            false,
        ],
        [
            "a floor halfway up the post",
            piece(HomePiece.Floor, 50, 12, 49),
            post.x,
            true,
        ],
    ];
    expect(postClearMetres).toBe(0.8);
    for (const [name, placed, x, isBlocked] of cases)
        expect(isOverPostBlock(placed, { ...post, x }), name).toBe(isBlocked);
});

it("refuses a piece near the post on its storey with the post's line, and places one past it", async ({
    createTestWorld,
}) => {
    //  The post at x 149.7 m, 0.3 m west of the lattice's line at 150 m.
    const made = makeSite(createTestWorld, { lanternOffset: [-0.3, 0] });
    const refused = {
        status: CommandStatus.Refused,
        detail: homeRefusalLines[HomeRefusal.PostClear],
    };
    //  A chest whose cell starts on the line at 150 m, and one 2 m on.
    const near = await placeAs(made, HomePiece.Chest, at(75, 0, 74));
    expect(near.answer).toMatchObject(refused);
    await mustPlace(made, HomePiece.Chest, at(76, 0, 74));
    //  A wall along that line, past the post, and one a line on.
    const wallOn = (line: number) => readWallAnchor(2, false, line, 74, 0);
    const wall = await placeAs(
        made,
        HomePiece.Wall,
        at(wallOn(75).cell[0], 0, wallOn(75).cell[2]),
        { quarterTurns: wallOn(75).quarterTurns },
    );
    expect(wall.answer).toMatchObject(refused);
    await mustPlace(
        made,
        HomePiece.Wall,
        at(wallOn(78).cell[0], 0, wallOn(78).cell[2]),
        { quarterTurns: wallOn(78).quarterTurns },
    );
    //  A floor round the post meets the post itself, which the kit refuses
    //  as blocked before the home's rules run: the page names the post.
    const posted = makeSite(createTestWorld, { isPost: true });
    const round = await placeAs(posted, HomePiece.Floor, at(74, 0, 74));
    expect(round.answer).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Blocked,
    });
    expect(
        findHomePlaceRefusal(posted.world, {
            player: readKeeper(posted),
            piece: homePieces[HomePiece.Floor],
            cell: at(74, 0, 74),
            quarterTurns: 0,
            variant: Facing.Wood,
        }),
    ).toMatchObject({ detail: homeRefusalLines[HomeRefusal.PostClear] });
});

it("refuses a third storey with the two storeys line, and places the second", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  A block 6 m east of the post and toward the keeper, in the hammer's
    //  reach at every storey.
    const x = site.x / 2 + 3;
    const z = site.z / 2 - 3;
    const wallAt = (level: number) => {
        const { cell, quarterTurns } = readWallAnchor(2, false, x, z, 0);
        return { cell: at(cell[0], level, cell[2]), quarterTurns };
    };
    await mustPlace(made, HomePiece.Floor, at(x, 0, z));
    for (const level of [0, 6]) {
        const { cell, quarterTurns } = wallAt(level);
        await mustPlace(made, HomePiece.Wall, cell, { quarterTurns });
    }
    await mustPlace(made, HomePiece.Floor, at(x, 6, z));
    const third = await placeAs(made, HomePiece.Floor, at(x, 12, z));
    expect(third.answer).toMatchObject({
        status: CommandStatus.Refused,
        detail: homeRefusalLines[HomeRefusal.TooHigh],
    });
});

it("refuses placing and taking down from the bell's admission to the night's settlement", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const chest = await mustPlace(made, HomePiece.Chest, eastOfPost(3));
    //  The bell admits the night, its members on the list.
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        return callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            list: readStartList(step.world, lantern, ""),
            isOpen: true,
            firstDusk: false,
        });
    });
    if (!siege) throw new Error("No siege.");
    made.step();
    const placed = await placeAs(made, HomePiece.Chest, eastOfPost(5));
    expect(placed.answer).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: homeRefusalLines[HomeRefusal.NightUnderWay],
    });
    const removed = sendCommand(made.world, building.commands.remove, {
        piece: chest,
        store: false,
    });
    made.step();
    expect(await removed).toMatchObject({
        status: CommandStatus.Refused,
        detail: homeRefusalLines[HomeRefusal.NightUnderWay],
    });
    //  Held: until its settlement the lock stands.
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    made.step();
    expect(
        (await placeAs(made, HomePiece.Chest, eastOfPost(5))).answer,
    ).toMatchObject({
        detail: homeRefusalLines[HomeRefusal.NightUnderWay],
    });
    //  Settled, as the night's settlement writes it (the site runs no
    //  night clock to settle it), the home builds again.
    runAuthoritativeSystemForTest(made, (step) =>
        setTrait(step, siege, SiegeTrait, {
            ...siege.get(SiegeTrait)!,
            isSettled: true,
        }),
    );
    made.step();
    await mustPlace(made, HomePiece.Chest, eastOfPost(5));
});

/** A tree's trunk as the map's scatter stands one: a fixed solid. */
const trunk = definePrefab("homeRulesTestTrunk", {
    collider: { shape: box({ size: [0.3, 10, 0.3] }) },
});

it("refuses a roof whose eave meets a tree's trunk outside the walls, and roofs the block once the tree is felled", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  One block 6 m east of the post, its four walls up.
    const x = site.x / 2 + 3;
    const z = site.z / 2 - 3;
    await mustPlace(made, HomePiece.Floor, at(x, 0, z));
    for (const [isAlongX, line, from] of [
        [true, z, x],
        [true, z + 2, x],
        [false, x, z],
        [false, x + 2, z],
    ] as const) {
        const { cell, quarterTurns } = readWallAnchor(
            2,
            isAlongX,
            line,
            from,
            0,
        );
        await mustPlace(made, HomePiece.Wall, at(cell[0], 0, cell[2]), {
            quarterTurns,
        });
    }
    //  A trunk 0.3 m south of the south wall's face, under the eave and
    //  outside the block the building kit's clearance measures.
    const tree = spawn(requireAuthority(made.world), trunk, {
        position: [x * 2 + 1, groundY + 5, z * 2 - 0.3],
    });
    made.step();
    const [anchorX, anchorZ] = readAnchorFor(
        pieceShapes[HomePiece.GableRoof].footprint,
        x,
        z,
        0,
    );
    const roof = at(anchorX, storeyLevels, anchorZ);
    expect(
        (await placeAs(made, HomePiece.GableRoof, roof)).answer,
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.RoofBlocked],
    });
    destroy(requireAuthority(made.world), tree);
    made.step();
    await mustPlace(made, HomePiece.GableRoof, roof);
});

it("refuses a player's low wall and slope roof, off the menu, and stands a system's", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const x = site.x / 2 + 3;
    const z = site.z / 2 - 3;
    await mustPlace(made, HomePiece.Floor, at(x, 0, z));
    const { cell, quarterTurns } = readWallAnchor(2, false, x, z, 0);
    const low = at(cell[0], 0, cell[2]);
    expect(
        (await placeAs(made, HomePiece.LowWall, low, { quarterTurns })).answer,
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: homeRefusalLines[HomeRefusal.Retired],
    });
    expect(
        (await placeAs(made, HomePiece.Roof, at(x, storeyLevels, z))).answer,
    ).toMatchObject({ detail: homeRefusalLines[HomeRefusal.Retired] });
    //  A save's restore and the play tools still stand one.
    mustStand(made, HomePiece.LowWall, low, { quarterTurns });
});

it("tells a missing support from every other refusal by its line, each line its own", () => {
    const lines = Object.values(homeRefusalLines);
    expect(new Set(lines).size).toBe(lines.length);
    for (const refusal of Object.values(HomeRefusal))
        expect(isSupportRefusalLine(homeRefusalLines[refusal])).toBe(
            refusal === HomeRefusal.Unsupported ||
                refusal === HomeRefusal.RoofUnheld ||
                refusal === HomeRefusal.TooSteep,
        );
    expect(isSupportRefusalLine(undefined)).toBe(false);
});
