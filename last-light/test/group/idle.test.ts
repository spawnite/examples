// @vitest-environment node
import { expect, it } from "vitest";
import { isInputActive } from "../../src/group/idle";

//  Whether a look at a character's input reads it as active: a held key or
//  stick counts every look, as a turned camera does, so a player running
//  with one key down is never idle.

const rest = { buttons: 0, axes: [0], vectors: [0, 0], angles: [1.5, 0.2] };

it("reads a character at rest with the camera still as inactive", () => {
    expect(isInputActive(rest, [1.5, 0.2])).toBe(false);
});

it("reads a held button, a held axis and a held stick as active at every look", () => {
    expect(isInputActive({ ...rest, buttons: 4 }, [1.5, 0.2])).toBe(true);
    expect(isInputActive({ ...rest, axes: [1] }, [1.5, 0.2])).toBe(true);
    expect(isInputActive({ ...rest, vectors: [0, 1] }, [1.5, 0.2])).toBe(true);
});

it("reads a turned camera as active", () => {
    expect(isInputActive(rest, [1.4, 0.2])).toBe(true);
});
