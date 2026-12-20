// @vitest-environment node
import { expect, it } from "vitest";
import { findTrailIndex } from "../../src/workers/trailStops";
import { TapKind } from "../../src/controls/tap";
import { HidingPlace } from "../../src/trail/trail";
import { listFindMarks } from "../../src/views/FindMarks";

//  The trail marks what a crew has left: a question mark over each place
//  still to search, and the find's picture over each find waiting to be
//  taken, and nothing once the tide is walked.

const allPlaces = Object.values(HidingPlace);
const page = {
    at: [-27.3, 0.35, 30.9] as [number, number, number],
    picture: "recipe-page",
    target: { kind: TapKind.Trail, index: findTrailIndex(HidingPlace.Crate) },
};

it("marks every hiding place while a fresh tide waits", () => {
    const marks = listFindMarks({ isWaiting: true, finds: [], searched: [] });
    expect(marks).toHaveLength(allPlaces.length);
    expect(marks.every(({ picture }) => picture === undefined)).toBe(true);
});

it("swaps a searched place's mark for its find's picture", () => {
    const marks = listFindMarks({
        isWaiting: true,
        finds: [page],
        searched: [HidingPlace.Crate, HidingPlace.Bottle],
    });
    expect(marks).toHaveLength(allPlaces.length - 2 + 1);
    expect(
        marks.filter(({ picture }) => picture === "recipe-page"),
    ).toHaveLength(1);
});

it("marks a cutting on its tree while its tide waits", () => {
    const cutting = { ...page, picture: "lime-cutting" };
    const marks = listFindMarks({
        isWaiting: true,
        finds: [cutting],
        searched: allPlaces,
    });
    expect(marks.map(({ picture }) => picture)).toEqual(["lime-cutting"]);
});

it("marks nothing once the tide is walked", () => {
    expect(
        listFindMarks({ isWaiting: false, finds: [], searched: [] }),
    ).toEqual([]);
});

it("names the trail place under each mark, whose open bubble it yields to", () => {
    const marks = listFindMarks({
        isWaiting: true,
        finds: [page],
        searched: [HidingPlace.Crate],
    });
    expect(new Set(marks.map(({ target }) => target.index))).toEqual(
        new Set(allPlaces.map((place) => findTrailIndex(place))),
    );
});
