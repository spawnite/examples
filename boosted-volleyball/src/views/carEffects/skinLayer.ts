import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { AdditiveBlending, NormalBlending, type Camera } from "three";
import { CarSkin } from "./carSkins";
import { createSceneLayers } from "./sceneLayers";
import { createEffectMaterial, EffectBatch } from "../effects/effectBatch";
import {
    type SkinFrame,
    type SkinCar,
    createSkinCar,
    clearPaths,
    stepSkinCar,
} from "./skinTrails";
import { drawTide, drawApex, drawSills } from "./skinDrawing";

//  A sold skin's own effects, in two meshes every car in a scene shares,
//  one draw each for them all: the water painted over what lies under it,
//  and the light added to it. Both read one atlas (`skinAtlas.ts`).
//
//  The signature sits where the buyer's chase camera looks: beside and
//  just behind the rear wheels and on the car's tail, below its roof.
//  Night Tide throws a curl of water off each rear wheel, darkens the sand
//  wet under it, lights the sand under its sills and mists its jet.
//  Predator's exhaust tips glow hot, a lime pool lights the sand by each rear
//  tyre, and its ignition throws sparks sideways. What stays in the world,
//  for the other players, is laid along the car's path: Night Tide's wet
//  sand and foam edges, Predator's two thin trails, each tapered to
//  nothing at both ends.

/** Predator's tips, pools and sparks dim where bloom spreads their
 *  light. Its thin trails keep their full light. */
export const skinBloomedGlow = 0.7;

/** Every car's skin effects in a scene: the painted mesh and the added
 *  one, and the call that writes them all facing a camera. */
export function createSkinLayer() {
    const cars = new Set<SkinCar>();
    const paint = new EffectBatch(
        "skin water",
        createEffectMaterial("Skin water", NormalBlending),
    );
    const glow = new EffectBatch(
        "skin heat",
        createEffectMaterial("Skin heat", AdditiveBlending),
    );
    //  The added light goes on after the paint, so the ink under a
    //  trail never covers its glow.
    glow.mesh.renderOrder = 2;

    let pendingCamera: Camera | null = null;
    let pendingLow = false;
    const draw = (camera: Camera, isLow = false) => {
        pendingCamera = null;
        paint.begin();
        glow.begin();
        for (const car of cars) {
            const { frame } = car;
            if (!frame) continue;
            if (frame.skin === CarSkin.NightTide) {
                drawTide(paint, camera, car, frame, isLow);
                if (!isLow) drawSills(glow, frame);
            }
            if (frame.skin === CarSkin.ApexGt)
                drawApex(glow, paint, camera, car, frame, isLow);
        }
        paint.finish();
        glow.finish();
        return paint.indices + glow.indices;
    };
    // All cars have stepped by the first mesh's draw. Either mesh can
    // draw first, and later passes reuse the same buffers.
    const drawPending = () => {
        if (pendingCamera) draw(pendingCamera, pendingLow);
    };
    paint.mesh.onBeforeRender = drawPending;
    glow.mesh.onBeforeRender = drawPending;

    /** Empties both batches once no car has a skin frame left, so a car
     *  that leaves or goes back to the stock body leaves nothing drawn. */
    const emptyWhenIdle = () => {
        for (const car of cars) if (car.frame) return;
        pendingCamera = null;
        paint.begin();
        glow.begin();
        paint.finish();
        glow.finish();
    };

    return {
        mesh: paint.mesh,
        others: [glow.mesh] as const,
        draw,
        requestDraw(camera: Camera, skin: CarSkin, isLow: boolean) {
            pendingLow = isLow;
            pendingCamera = camera;
            // Three skips a hidden mesh before it calls onBeforeRender.
            paint.mesh.visible = true;
            if (!isLow || skin === CarSkin.ApexGt) glow.mesh.visible = true;
        },
        addCar() {
            const car = createSkinCar();
            cars.add(car);
            return {
                update(frame: SkinFrame) {
                    stepSkinCar(car, frame);
                },
                clear() {
                    clearPaths(car);
                },
                /** Forgets the car's frame, water, heat and paths, as when
                 *  its drawn body changes. */
                reset() {
                    car.frame = null;
                    car.water = 0;
                    car.heat = 0;
                    clearPaths(car);
                    emptyWhenIdle();
                },
                remove() {
                    cars.delete(car);
                    emptyWhenIdle();
                },
            };
        },
    };
}

/** The skin layer, as `createSkinLayer` makes it. */
export type SkinLayer = ReturnType<typeof createSkinLayer>;

/** Hidden copies of the layer's meshes for the loading screen to build
 *  their shaders with. */
export function createSkinLayerCopies() {
    const layer = createSkinLayer();
    return [layer.mesh, ...layer.others].map((mesh) => {
        mesh.geometry.setDrawRange(0, Infinity);
        return mesh;
    });
}

/** Each scene's one skin layer. */
const skinLayers = createSceneLayers(createSkinLayer);

/** One car's skin effects in its scene's shared layer, held from the car's
 *  effect setup to its cleanup. */
export function useSkinLayer() {
    const scene = useThree((state) => state.scene);
    const held = useMemo(() => {
        let layer: SkinLayer | null = null;
        let car: ReturnType<SkinLayer["addCar"]> | null = null;
        //  The skin the car last drew, so a change of body starts afresh.
        let lastSkin: CarSkin = CarSkin.Stock;
        return {
            hold() {
                const hold = skinLayers.acquire(scene);
                layer = hold.layer;
                car = layer.addCar();
                return () => {
                    car?.remove();
                    hold.release();
                    car = null;
                    layer = null;
                };
            },
            update(frame: SkinFrame, camera: Camera, isLow: boolean) {
                if (!car || !layer) return;
                if (frame.skin !== lastSkin) car.reset();
                lastSkin = frame.skin;
                car.update(frame);
                layer.requestDraw(camera, frame.skin, isLow);
            },
            /** The car draws the stock body: it forgets its skin's state
             *  once, so nothing of it stays drawn. */
            rest() {
                if (lastSkin === CarSkin.Stock) return;
                lastSkin = CarSkin.Stock;
                car?.reset();
            },
            clear() {
                car?.clear();
            },
        };
    }, [scene]);
    useEffect(() => held.hold(), [held]);
    return held;
}
