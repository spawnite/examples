// @vitest-environment node
import { DataTexture, Group, Mesh, MeshStandardMaterial } from "three";
import { vec3 } from "three/tsl";
import {
    MeshStandardNodeMaterial,
    type Node,
    NodeFrame,
    UniformNode,
} from "three/webgpu";
import { expect, it, vi } from "vitest";
import { createCarDither } from "../../../src/views/car/carDither";
import { keepOwnColour } from "../../../src/views/car/carPaint";
import { readDrawnUniforms, readNodeSlots } from "../programKeys";

it("masks only the passing shell and restores its shared finish", () => {
    const paint = new MeshStandardMaterial({ color: "#ffaa22" });
    const shell = new Group();
    const body = new Mesh(undefined, paint);
    const wheel = new Mesh(undefined, paint);
    shell.add(body, wheel);
    const other = new Mesh(undefined, paint);
    const fade = createCarDither();
    const plate = new Mesh(undefined, new MeshStandardNodeMaterial());
    shell.add(plate);
    const clone = vi.spyOn(paint, "clone");
    fade.prepare(shell, true);
    expect(clone).toHaveBeenCalledTimes(1);
    expect(body.material).toBe(paint);
    expect(fade.warm.children).toHaveLength(3);
    const prepared = (fade.warm.children[0] as Mesh).material;
    expect(prepared).toHaveProperty("maskNode");
    paint.emissiveIntensity = 2;
    fade.draw(0.5);
    expect(body.material).toBe(prepared);
    expect(body.material.emissiveIntensity).toBe(2);
    expect(plate.material.maskNode).toBeTruthy();
    const masked = body.material;
    expect(masked).not.toBe(paint);
    expect(masked).toHaveProperty("maskNode");
    expect(masked.color).toEqual(paint.color);
    expect(wheel.material).toBe(masked);
    expect(other.material).toBe(paint);
    expect(paint).not.toHaveProperty("maskNode");
    fade.restore();
    expect(body.material).toBe(paint);
    expect(wheel.material).toBe(paint);
    fade.draw(0.25);
    expect(clone).toHaveBeenCalledTimes(1);
    expect(body.material).toBe(masked);
    fade.dispose();
    expect(fade.warm.children).toHaveLength(0);
    expect(body.material).toBe(paint);
});

it("lets a second car fade without preparing another hidden shell", () => {
    const paint = new MeshStandardMaterial();
    const body = new Mesh(undefined, paint);
    const fade = createCarDither();
    fade.prepare(body, false);
    expect(fade.warm.children).toHaveLength(0);
    fade.draw(0.5);
    expect(body.material).toHaveProperty("maskNode");
    fade.dispose();
    expect(body.material).toBe(paint);
});

/** A coat's node slots, which three's types leave off a standard
 *  material. */
function readSlots(mesh: Mesh) {
    return mesh.material as { colorNode?: Node; maskNode?: Node };
}

it("shares the warm program while two crossing cars fade independently, each in its own live coat", () => {
    //  Each car's own copy of the file's coat, as CarModel gives it.
    const file = new MeshStandardMaterial({
        name: "paint",
        map: new DataTexture(new Uint8Array(4), 1, 1),
    });
    const coat = (color: string) => {
        const material = keepOwnColour(file.clone());
        material.color.set(color);
        return material;
    };
    const paint = coat("#ffffff");
    const donor = new Mesh(undefined, paint);
    const left = new Mesh(undefined, coat("#ec5a00"));
    const right = new Mesh(undefined, coat("#2a6cff"));
    const home = createCarDither();
    const first = createCarDither();
    const second = createCarDither();
    home.prepare(donor, true);
    first.prepare(left, false);
    second.prepare(right, false);
    //  The players repaint after the masked copies exist.
    const [leftCoat, rightCoat] = [left.material, right.material];
    leftCoat.color.set("#ffaa22");
    rightCoat.color.set("#22aaff");
    first.draw(0.25);
    second.draw(0.75);

    const warm = home.warm.children[0] as typeof donor;
    const key = readNodeSlots(warm.material);
    expect(left.material).not.toBe(leftCoat);
    expect(readNodeSlots(left.material)).toEqual(key);
    expect(readNodeSlots(right.material)).toEqual(key);
    expect(key).not.toEqual(readNodeSlots(paint));

    const frame = new NodeFrame();
    const readCoverage = (mesh: typeof left) => {
        frame.object = mesh;
        const values: number[] = [];
        readSlots(mesh).maskNode?.traverse((node) => {
            if (node instanceof UniformNode) {
                frame.updateNode(node);
                values.push(node.value);
            }
        });
        return values;
    };
    expect(readCoverage(left)).toEqual([0.25]);
    expect(readCoverage(right)).toEqual([0.75]);
    expect(readCoverage(warm)).toEqual([1]);
    expect(readCoverage(left)).toEqual([0.25]);
    const readCoat = (mesh: typeof left) =>
        readDrawnUniforms(readSlots(mesh).colorNode, mesh);
    expect(readCoat(left)).toEqual([0xffaa22]);
    expect(readCoat(right)).toEqual([0x22aaff]);
    first.dispose();
    second.dispose();
    home.dispose();
});

it("warms nothing on the next car, since every finish keys the sample's programs", () => {
    const shell = new Group();
    for (const name of ["paint", "livery", "gear", "trim", "tyre"]) {
        const material = new MeshStandardMaterial({ name });
        const part = new Mesh(undefined, material);
        part.name = name;
        shell.add(part);
    }
    const heated = new MeshStandardNodeMaterial({ name: "trim" });
    heated.emissiveNode = vec3(1);
    const trim = new Mesh(undefined, heated);
    trim.name = "heated trim";
    shell.add(trim);
    const fade = createCarDither();
    fade.prepare(shell, false);
    expect(fade.warm.children).toEqual([]);
    fade.dispose();
});
