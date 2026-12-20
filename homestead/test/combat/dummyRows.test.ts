import { expect, it } from "vitest";
import { ClipLoopMode } from "@spawnite/engine/2d";
import { trainingDummySheet } from "../../src/combat/components/DummySprite";
import {
    DummyRow,
    readDummyRow,
    type DummyMoment,
} from "../../src/combat/dummyRows";
import { HayknotAct } from "../../src/combat/hayknots";

const moment = (changes: Partial<DummyMoment> = {}): DummyMoment => ({
    act: HayknotAct.Idle,
    seconds: 1,
    isResting: false,
    isStruck: true,
    hurtSeconds: 0,
    wakeSeconds: 0,
    ...changes,
});

it.each([
    ["bowed while it rests", { isResting: true }, DummyRow.Rest],
    ["waking as its lesson opens", { wakeSeconds: 0.3 }, DummyRow.Wake],
    ["idle", {}, DummyRow.Idle],
    ["a cut on it idle", { hurtSeconds: 0.2 }, DummyRow.Hurt],
    [
        "its warning through a cut",
        { act: HayknotAct.Tell, hurtSeconds: 0.2 },
        DummyRow.Tell,
    ],
    [
        "its arm held out just after the swipe",
        { act: HayknotAct.Recover, seconds: 0.05 },
        DummyRow.Swipe,
    ],
    [
        "dizzy from a swipe that met nobody",
        { act: HayknotAct.Recover, isStruck: false },
        DummyRow.Dizzy,
    ],
    ["slumped in its opening", { act: HayknotAct.Recover }, DummyRow.Recover],
    [
        "the cut that lands the dodge, however early",
        {
            act: HayknotAct.Recover,
            seconds: 0.05,
            isResting: true,
            hurtSeconds: 0.2,
        },
        DummyRow.Hurt,
    ],
    [
        "bowed once that cut has shown",
        { act: HayknotAct.Recover, isResting: true },
        DummyRow.Rest,
    ],
])("shows %s", (_name, changes, row) => {
    expect(readDummyRow(moment(changes))).toBe(row);
});

//  Drawn in order: upright, over to one side, over to the other, slumped.
//  Every way but down slumps to the first side, so its wobble leaves that
//  lean out.
it.each([
    ["down", [0, 1, 2, 3]],
    ["left", [0, 2, 3]],
    ["right", [0, 2, 3]],
    ["up", [0, 2, 3]],
])("wobbles once facing %s, then holds its slump", (way, drawn) => {
    const { loop, frames } = trainingDummySheet.clips[`dizzy-${way}`];
    expect(frames.map(({ frame }) => frame - frames[0].frame)).toEqual(drawn);
    expect(loop).toBe(ClipLoopMode.Once);
});
