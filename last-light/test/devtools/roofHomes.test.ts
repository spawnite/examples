// @vitest-environment node
import { expect } from "vitest";
import { PieceTrait } from "@spawnite/engine/building";
import { TransformTrait } from "@spawnite/engine/core";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { HomePiece } from "../../src/home/pieces";
import { RoofHome, standRoofHome } from "../../src/devtools/roofHomes";
import { dropGroundEast, makeSite } from "../home/site";

//  The play check's roof homes: every piece of each stands east of the
//  sender's lantern, held up by the building rule.

it.for(Object.values(RoofHome))(
    "stands the whole %s home east of the sender's lantern",
    (home, { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 1 });
        const answer = runAuthoritativeSystemForTest(made, (step) =>
            standRoofHome(step, made.player, home),
        );
        expect(answer).toMatchObject({ placed: expect.any(Number) });
        if (typeof answer === "string") return;
        expect(answer.placed).toBe(answer.asked);
        const lanternX = made.lantern.get(TransformTrait)!.position.x;
        for (const piece of made.world.query(PieceTrait, TransformTrait))
            expect(
                piece.get(TransformTrait)!.position.x,
            ).toBeGreaterThanOrEqual(lanternX + 3);
    },
);

it("roofs the slopes home with single slopes and no gable roof", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    runAuthoritativeSystemForTest(made, (step) =>
        standRoofHome(step, made.player, RoofHome.Slopes),
    );
    const kinds = made.world
        .query(PieceTrait)
        .map((piece) => piece.get(PieceTrait)?.piece);
    expect(kinds.filter((kind) => kind === HomePiece.Roof)).toHaveLength(4);
    expect(kinds).not.toContain(HomePiece.GableRoof);
});

it("stands a 3 by 3 box whole, its centre block's roof held by the roofs beside it along its ridge", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const answer = runAuthoritativeSystemForTest(made, (step) =>
        standRoofHome(step, made.player, RoofHome.Box3x3),
    );
    expect(answer).toEqual({ placed: 36, asked: 36 });
    const roofs = made.world
        .query(PieceTrait)
        .filter(
            (piece) => piece.get(PieceTrait)?.piece === HomePiece.GableRoof,
        );
    expect(roofs).toHaveLength(9);
});

it("finds a box's ground level under its own floors, whatever lies beside it", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    //  A gully 5 m deep from 1 m east of the 1 by 1 box, which covers x
    //  152 to 156.
    dropGroundEast(made, 5, 157);
    const answer = runAuthoritativeSystemForTest(made, (step) =>
        standRoofHome(step, made.player, RoofHome.Box1x1),
    );
    expect(answer).toEqual({ placed: 8, asked: 8 });
});
