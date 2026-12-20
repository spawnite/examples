// @vitest-environment node
import { BufferGeometry, Mesh, Scene } from "three";
import { describe, expect, it } from "vitest";
import { createSceneLayers } from "../../../src/views/carEffects/sceneLayers";

//  A layer every car in a scene draws in: made and mounted by the first car
//  to take it, kept while any car holds it, and taken down by the last car
//  to let it go, whatever order the cars come and go in.

/** A registry of layers that each hold one mesh, and every mesh it made. */
function createProbeLayers() {
    const made: Mesh[] = [];
    const layers = createSceneLayers(() => {
        const mesh = new Mesh(new BufferGeometry());
        made.push(mesh);
        return { mesh };
    });
    return { layers, made };
}

/** The layer meshes `scene` holds. */
function readMounted(scene: Scene) {
    return scene.children.filter((child) => child instanceof Mesh);
}

describe("createSceneLayers", () => {
    it("mounts one layer for every car in a scene", () => {
        const { layers, made } = createProbeLayers();
        const scene = new Scene();
        const first = layers.acquire(scene);
        const second = layers.acquire(scene);
        expect(second.layer).toBe(first.layer);
        expect(made).toHaveLength(1);
        expect(readMounted(scene)).toEqual([first.layer.mesh]);
    });

    it("keeps the layer while a car holds it and takes it down after the last", () => {
        const { layers } = createProbeLayers();
        const scene = new Scene();
        const first = layers.acquire(scene);
        const second = layers.acquire(scene);
        first.release();
        expect(readMounted(scene)).toEqual([second.layer.mesh]);
        second.release();
        expect(readMounted(scene)).toEqual([]);
    });

    it("keeps one layer when a car replaces the last one", () => {
        const { layers, made } = createProbeLayers();
        const scene = new Scene();
        const old = layers.acquire(scene);
        //  The new car takes the layer in the same commit the old one lets go.
        const replacement = layers.acquire(scene);
        old.release();
        const later = layers.acquire(scene);
        expect(later.layer).toBe(replacement.layer);
        expect(made).toHaveLength(1);
        expect(readMounted(scene)).toEqual([replacement.layer.mesh]);
    });

    it("mounts a fresh layer when a car's effect runs again after it let go", () => {
        const { layers, made } = createProbeLayers();
        const scene = new Scene();
        //  The setup, cleanup and setup again a replayed effect makes.
        layers.acquire(scene).release();
        const again = layers.acquire(scene);
        const later = layers.acquire(scene);
        expect(later.layer).toBe(again.layer);
        expect(made).toHaveLength(2);
        expect(readMounted(scene)).toEqual([again.layer.mesh]);
    });

    it("lets go of a held layer once, however often its holder lets go", () => {
        const { layers } = createProbeLayers();
        const scene = new Scene();
        const first = layers.acquire(scene);
        const second = layers.acquire(scene);
        first.release();
        first.release();
        expect(readMounted(scene)).toEqual([second.layer.mesh]);
    });

    it("mounts a layer's other meshes beside its own and takes them down with it", () => {
        const layers = createSceneLayers(() => ({
            mesh: new Mesh(new BufferGeometry()),
            others: [new Mesh(new BufferGeometry())],
        }));
        const scene = new Scene();
        const held = layers.acquire(scene);
        expect(readMounted(scene)).toEqual([
            held.layer.mesh,
            ...held.layer.others,
        ]);
        held.release();
        expect(readMounted(scene)).toEqual([]);
    });

    it("keeps each scene's layer apart", () => {
        const { layers } = createProbeLayers();
        const one = new Scene();
        const other = new Scene();
        expect(layers.acquire(one).layer).not.toBe(layers.acquire(other).layer);
    });
});
