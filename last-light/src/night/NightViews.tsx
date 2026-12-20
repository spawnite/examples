import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";
import {
    defineTraitView,
    setLightingHour,
    useWorld,
    type EntityViewProps,
    type GameplayLightMaskOptions,
} from "@spawnite/engine";
import { readCycleHour } from "./clock";
import { homeRings, nightRingIntensity } from "./rings";
import { readCameraColumnHold, readViewClocksAt } from "./firstDusk";
import { mapHalfSize } from "../lantern/claims";
import { topLightRadius } from "../lantern/lantern";
import { ShadeTrait } from "./shades";
import { shadeAnchors, useAnchor } from "../creatures/anchors";
import { WardReads } from "./WardRim";

//  What a page draws of the night: the sky's hour through the cycle, the
//  dark on the ground as the engine's light mask, which the engine draws
//  from the night's gameplay lights, a hard edge at every claim and a
//  soft one round each carried lamp (`carriedPoolEdgeWidth` in
//  `light.ts`), the creatures' anchors for their herds, and the stand-in
//  lanterns.

/** Metres red spans from 0 to 1 across each rim. */
const rampWidth = 4;
/** Metres the mask spans along each side, centred on the map's middle:
 *  the whole map, where a carried lamp in the Deep lights too,
 *  and a widest light and a dark border past it, so the edge's value the
 *  mask holds beyond its border is the dark. */
const maskSize = 2 * (mapHalfSize + topLightRadius + 2 * rampWidth);
/** Texels along each side: about 2.4 m a texel on the valley's 2.4 km map
 *  and 0.64 m on the forest edge's 600 m, by the map's half size in
 *  `src/lantern/valley.ts`, so the valley's 3 m carried pool spans about
 *  two and a half texels. */
const maskTexels = 1024;

/** The light mask a scene hands its Landscape as `lightMask`, which the
 *  engine draws from the night's gameplay lights, `src/night/light.ts`:
 *  the sun stops at every rim, a band of dark presses on it and a curtain
 *  of dark air stands on it. */
export function createNightMask(): GameplayLightMaskOptions {
    return {
        gameplayLights: { texels: maskTexels },
        size: [maskSize, maskSize],
        center: [0, 0],
        sky: 0.15,
        fog: { tint: "#2a3550", density: 3 },
        boundary: {
            rampWidth,
            band: { width: 1.5, darkness: 0.6, fogDensity: 2, height: 2 },
            //  No rim: the carried lamp's soft edge would wear one over its
            //  whole fade, and the forest's own mask draws none.
            curtain: { height: 2.5, color: "#232833", opacity: 0.95 },
            rings: { ...homeRings, intensity: nightRingIntensity },
        },
        //  The pool's own light carries it on the ground, so the lamp's
        //  point light can stay low and light only what stands in it; the
        //  mask puts that out past the line at every height. A lamp's amber
        //  at about a third of the noon sun's light on the screen: the pale
        //  `#fff0d8` at 8 laid 2.4 times the noon's light on a grass field,
        //  so the claim read as noon at night. 2 under the forest's night
        //  exposure of 1.2 on the screen lays what 2.4 laid under 1. Gone
        //  at 9 m and whole up to 6 m, a home's two 3 m storeys, so a pool
        //  lights what stands in it and not the crowns over it.
        irradiance: { color: "#ffbc78", intensity: 2, height: 9 },
    };
}

/** Lights this page at the clock's hour, with a first bell's own dusk
 *  mixed in where its camera stands near the column, by the weight that
 *  eases it in at the column's edge and as its bell falls: the two hours'
 *  lights evaluated whole and mixed, as a local volume blends by the
 *  camera's place, never one hour switched for the other. The sky stands
 *  at the clock's hour. Hands the lighting back to the clock as it
 *  unmounts. */
export function NightSky() {
    const world = useWorld();
    useEffect(() => () => setLightingHour(world, null), [world]);
    useFrame(({ camera }) => {
        const clocks = readViewClocksAt(
            world,
            camera.position.x,
            camera.position.z,
            readCameraColumnHold(world),
        );
        setLightingHour(
            world,
            null,
            clocks?.column && clocks.weight > 0
                ? {
                      mix: {
                          hour: readCycleHour(clocks.column.cycleSecond),
                          weight: clocks.weight,
                          //  The sky stands at the clock's hour, so a noon
                          //  sun would stay whole over the column's night.
                          sunDiscShare: clocks.sunDiscShare,
                      },
                  }
                : undefined,
        );
    });
    return null;
}

/** The anchor its herd reads, placed and turned by the engine. */
function ShadeView({ entity }: EntityViewProps) {
    return <group ref={useAnchor(shadeAnchors, entity)} />;
}

//  The engine's character view places this creature's anchor as the room
//  streams it, in place of its placeholder capsule. Its herd draws the
//  creature from that anchor.
defineTraitView(ShadeTrait, ShadeView);

/** Every ward night's read. */
export function SiegeViews() {
    return <WardReads />;
}
