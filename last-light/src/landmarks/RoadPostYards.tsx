import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Color, type Group } from "three";
import {
    Entity,
    GameplayLight,
    GlowSprite,
    InstancedModel,
    PointLight,
    Relevance,
    useHeadless,
    Views,
    type InstancePlacement,
    type PointLightObject,
} from "@spawnite/engine";
//  The road post's model, registered with its painted material.
import "../models";
import { createRoadPostMaterial } from "../forest/propMaterials";
import { StashChest } from "../gathering/StashChest";
import { lampAt } from "../lantern/LanternView";
import { LanternCore } from "../lantern/LanternCore";
import { PaintedFlame } from "../lantern/PaintedFlame";
import { useFrameSieges } from "../night/frameSieges";
import { createClaimLight } from "../night/light";
import { placeInYard, type RoadPostSite } from "./sites";
import { faceAlong } from "./yardFit";
import { readYardReach } from "./yardReach";

//  Each road post where a road crosses the line: a tall waymark post with
//  a red cloth, its lantern above head height burning at every hour, its
//  pool a claim's light on the ground, and the player's stash chest at its
//  foot. The rules read the post's light from its row, `readPostLights`;
//  this draws it.

/** Where the post's glass hangs from its foot, in metres, as
 *  `models/camp_kit.py` builds the post: the home lantern's height, 1.12 m
 *  higher, and 0.85 m out along the file's +x, which the copy keeps. */
export const postLampAt = [0.85, lampAt[1] + 1.12, lampAt[2]] as const;
/** The flame's foot on the fount inside the glass, and the flame, as a
 *  home lantern's. */
const postFlameAt: [number, number, number] = [
    postLampAt[0],
    postLampAt[1] - 0.1,
    postLampAt[2],
];
const postFlame = { height: 0.15, intensity: 2.6, flicker: 0.04 } as const;

/** The lamp's warm light, as a lantern's, and its reach over the pool's
 *  radius, so it lights the post's own top, the chest's lid and what
 *  stands round the post from its height. A `cue`, as a lantern's is. */
const lampColor = "#ffcc96";
const lampIntensity = 20;
const lampReach = 0.75;
/** The drawn halo round the glass, held through the frame's exposure as a
 *  carried lantern's core is: wider than the glass, so the lamp reads as a
 *  beacon from the road at 35 m at every level, and no bloom carries it. */
const postCore = {
    size: 1.8,
    intensity: 4.5,
    lightFlicker: 0.04,
    tint: new Color("#ff9a40"),
};
/** The night's share from which the halo shows: through the dusk on. */
const haloFromNight = 0.15;
/** The glint the road sees from far off: an amber the night's exposure
 *  keeps amber rather than burning white, at least 4 pixels across. */
const glintColor = "#ff8a30";
/** The glass's own size, which the glint stands for: it draws whole once
 *  the glass is under 4 pixels, from about 70 m out. */
const glintSize = 0.3;
const glintIntensity = 2.5;

/** Where each post's lantern and chest stand on the ground `readHeight`
 *  reads. */
export function layPosts(
    sites: readonly RoadPostSite[],
    readHeight: (x: number, z: number) => number,
) {
    const lanterns: InstancePlacement[] = [];
    const chests: [number, number, number][] = [];
    for (const site of sites) {
        const { x, z } = site.middle;
        lanterns.push({
            position: [x, readHeight(x, z), z],
            yawRadians: faceAlong(site.gateBearing),
        });
        const chest = placeInYard(site, site.stash);
        chests.push([chest.x, readHeight(chest.x, chest.z), chest.z]);
    }
    return { lanterns, chests };
}

/** One post's lamp: dark by day as the sun outshines it, whole at night,
 *  as a lantern's lamp is. */
function PostLamp({ site, y }: { site: RoadPostSite; y: number }) {
    const sieges = useFrameSieges();
    const light = useRef<PointLightObject>(null);
    const yaw = faceAlong(site.gateBearing);
    //  The strength last written, so the light's uniforms are written only
    //  as the hour moves it.
    const written = useRef<number | null>(null);
    //  The halo, shown from the dusk on: by day it read as an orange disc
    //  behind the glass (pass 3's reads), and the lit glass carries the day.
    const halo = useRef<Group>(null);
    useFrame(() => {
        if (!light.current) return;
        const night = sieges.readLampShareAt(site.middle.x, site.middle.z);
        if (halo.current) halo.current.visible = night > haloFromNight;
        const intensity = lampIntensity * night;
        if (intensity === written.current) return;
        written.current = intensity;
        light.current.intensity = intensity;
    });
    return (
        <group position={[site.middle.x, y, site.middle.z]} rotation-y={yaw}>
            <PointLight
                ref={light}
                position={[...postLampAt]}
                color={lampColor}
                intensity={lampIntensity}
                distance={site.lightRadius * lampReach}
                decay={1}
                priority={2}
                cue
            />
            <PaintedFlame position={postFlameAt} {...postFlame} />
            <group ref={halo}>
                <LanternCore
                    position={[...postLampAt]}
                    {...postCore}
                    light={light}
                />
            </group>
            <GlowSprite
                position={[...postLampAt]}
                color={glintColor}
                intensity={glintIntensity}
                size={glintSize}
                minPixels={4}
            />
        </group>
    );
}

/** What `RoadPostYards` takes. */
export interface RoadPostYardsProps {
    sites: readonly RoadPostSite[];
    readHeight: (x: number, z: number) => number;
}

/** Every road post: its lantern, its light's pool and its stash chest. */
export function RoadPostYards({ sites, readHeight }: RoadPostYardsProps) {
    const posts = useMemo(
        () => layPosts(sites, readHeight),
        [sites, readHeight],
    );
    //  Its lit glass is the page's: a room draws nothing and makes none.
    const isHeadless = useHeadless();
    const material = useMemo(
        () => (isHeadless ? undefined : createRoadPostMaterial()),
        [isHeadless],
    );
    return (
        <>
            <InstancedModel
                model="road-post"
                instances={posts.lanterns}
                material={material}
                cullDistance={readYardReach("road-post")}
            />
            {sites.map((site, index) => (
                <Entity
                    key={site.id}
                    position={posts.lanterns[index].position}
                    relevance={Relevance.Always}
                >
                    {/*  The pool the night's mask draws round the post. */}
                    <GameplayLight {...createClaimLight(site.lightRadius)} />
                </Entity>
            ))}
            {posts.chests.map((at) => (
                <StashChest
                    key={at.join(",")}
                    place="road-post"
                    position={at}
                />
            ))}
            <Views>
                {sites.map((site, index) => (
                    <PostLamp
                        key={site.id}
                        site={site}
                        y={posts.lanterns[index].position[1]}
                    />
                ))}
            </Views>
        </>
    );
}
