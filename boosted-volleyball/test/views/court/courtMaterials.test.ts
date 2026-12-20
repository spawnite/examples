import { Texture } from "three";
import { float } from "three/tsl";
import type { Node } from "three/webgpu";
import { expect, it, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { readCurveRadius } from "../../../src/arena/surface";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { createFloorMaterial } from "../../../src/views/court/courtMaterials";
import * as sandMacro from "../../../src/views/court/sandMacro";

it("keeps the sand patches without shading static wind ridges in a match", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    const maps = { shade: new Texture(), normal: new Texture() };
    const read = vi.spyOn(sandMacro, "readSandMacro");
    const { material } = createFloorMaterial(
        numbers,
        maps,
        readCurveRadius(numbers),
        { detail: false },
        float(0),
    );
    const macro = read.mock.results[0].value;
    read.mockRestore();
    const inputs = new Set<Node>();
    function visit(node: Node) {
        if (inputs.has(node)) return;
        inputs.add(node);
        for (const child of node.getChildren()) visit(child);
    }
    if (material.colorNode) visit(material.colorNode);
    material.dispose();
    maps.shade.dispose();
    maps.normal.dispose();
    expect(inputs.has(macro.patches)).toBe(true);
    expect(inputs.has(macro.relief)).toBe(false);
});
