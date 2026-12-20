// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readColorAfterSetup,
    readSetupPaint,
} from "../../src/lobby/setupPaint";
import { Side } from "../../src/rules/sides";

describe("the setup's paint on a car", () => {
    it.for([
        {
            name: "paints a car with no colour and keeps none to give back",
            shown: undefined,
            mark: undefined,
            mine: { painted: Side.Blue, previous: null },
        },
        {
            name: "writes nothing on a car that already shows its side",
            shown: Side.Blue,
            mark: undefined,
            mine: null,
        },
        {
            name: "keeps the colour it paints over",
            shown: Side.Orange,
            mark: undefined,
            mine: { painted: Side.Blue, previous: Side.Orange },
        },
        {
            name: "keeps the first colour across a second switch",
            shown: Side.Orange,
            mark: { painted: Side.Orange, previous: null },
            mine: { painted: Side.Blue, previous: null },
        },
        {
            name: "gives back a later write it paints over",
            shown: Side.Orange,
            mark: { painted: Side.Blue, previous: null },
            mine: { painted: Side.Blue, previous: Side.Orange },
        },
        {
            name: "gives back none where a later write took its colour off",
            shown: undefined,
            mark: { painted: Side.Blue, previous: Side.Orange },
            mine: { painted: Side.Blue, previous: null },
        },
    ])("$name", ({ shown, mark, mine }) => {
        expect(readSetupPaint(shown, Side.Blue, mark)).toEqual(mine);
    });
});

describe("a car's colour once the setup closes", () => {
    it.for([
        {
            name: "goes back to none where the setup painted a bare car",
            shown: Side.Blue,
            mark: { painted: Side.Blue, previous: null },
            after: null,
        },
        {
            name: "goes back to the colour the setup painted over",
            shown: Side.Blue,
            mark: { painted: Side.Blue, previous: Side.Orange },
            after: Side.Orange,
        },
        {
            name: "keeps a later write over the setup's",
            shown: Side.Orange,
            mark: { painted: Side.Blue, previous: null },
            after: Side.Orange,
        },
        {
            name: "stays bare where a later write took the colour off",
            shown: undefined,
            mark: { painted: Side.Blue, previous: Side.Orange },
            after: null,
        },
    ])("$name", ({ shown, mark, after }) => {
        expect(readColorAfterSetup(shown, mark)).toBe(after);
    });
});
