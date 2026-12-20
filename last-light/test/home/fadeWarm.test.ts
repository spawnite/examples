// @vitest-environment node
import { expect, it } from "vitest";
import {
    BoxGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
} from "three";
import type { Entity } from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    firstHomeModels,
    listWarmModel,
    listWarmParts,
    readWarmParts,
} from "../../src/home/HomeFadeDraw";
import { firstBuildPieces } from "../../src/hud/starterChain";

//  The warm-up's list of the meshes whose sweep twins compile before the
//  bell: a mesh that mounts after its piece's kind was listed, such as a
//  lit kiln's flame, joins it.

/** A stand-in for a piece entity of kind `piece`, its record alone. */
function readPiece(piece: string): Entity {
    const record = { piece, variant: "timber" };
    return {
        get: (trait: unknown) => (trait === PieceTrait ? record : undefined),
    } as unknown as Entity;
}

/** A mesh in a material named `name`. */
function makeMesh(name: string, isRound = false) {
    const material = new MeshStandardMaterial();
    material.name = name;
    return new Mesh(
        isRound ? new SphereGeometry() : new BoxGeometry(),
        material,
    );
}

it("lists a lit kiln's flame that mounts after its idle kind was listed", () => {
    const piece = readPiece("warmTestIdleFirst");
    const group = new Group();
    group.add(makeMesh("stone"));
    expect(listWarmParts(group, piece)).toBe(true);
    const idle = readWarmParts().length;
    //  The flame mounts once the kiln is lit, before the bell.
    group.add(makeMesh("flame", true));
    listWarmParts(group, piece);
    expect(readWarmParts().length).toBe(idle + 1);
});

it("lists a kiln burning when it first mounts with its flame", () => {
    const piece = readPiece("warmTestBurningFirst");
    const group = new Group();
    group.add(makeMesh("stone"), makeMesh("flame", true));
    const before = readWarmParts().length;
    listWarmParts(group, piece);
    expect(readWarmParts().length).toBe(before + 2);
    //  A second kiln of the kind, lit with its own flame material, adds
    //  nothing: the kind and its material names are listed.
    const again = new Group();
    again.add(makeMesh("stone"), makeMesh("flame", true));
    listWarmParts(again, piece);
    expect(readWarmParts().length).toBe(before + 2);
});

it("lists a warm copy's meshes with no piece behind it", () => {
    const group = new Group();
    //  A model still loading holds no mesh, so it lists again later.
    expect(listWarmModel(group)).toBe(false);
    group.add(makeMesh("warmTestCopyWood"), makeMesh("warmTestCopyIron", true));
    const before = readWarmParts().length;
    expect(listWarmModel(group)).toBe(true);
    expect(readWarmParts().length).toBe(before + 2);
    expect(readWarmParts().map((part) => part.kind)).toEqual(
        expect.arrayContaining(["warmTestCopyWood", "warmTestCopyIron"]),
    );
});

it("warms a model for the first piece of the first build", () => {
    expect(firstHomeModels.pieces[firstBuildPieces[0]]).toBeDefined();
});
