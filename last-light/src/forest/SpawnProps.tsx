import { useMemo } from "react";
import {
    GroundTrait,
    type GroundPosition,
    InstancedModel,
    readModelBounds,
    requireHeightfieldSurface,
    useQueryFirst,
    useTrait,
    type InstancePlacement,
} from "@spawnite/engine";
//  The fence's models, registered with their bounds.
import "../models";
import { forestEdge } from "../maps/forestEdgeBiome";
import { ClaimRing } from "../lantern/ClaimRing";
import { homeProp } from "./propMaterials";

//  The spawn's set pieces from set D's spawn frame: a split-rail fence along
//  the track's downhill side, the ring of lit stones on the line where the
//  light of the claim's lantern ends, and the lantern-marked stone beside
//  the track. The fence and the stone stand in the spawn view's own metres,
//  right of the spot and ahead of it, as the biome's hand trees do.

/** The fence's runs, end to end: each from one point of the spawn view to
 *  the next, in metres right and ahead, laid as split-rail bays of about
 *  `fenceBay.length` with a post at each bay's ends. */
const fenceRuns: [right: number, ahead: number][] = [
    [-0.9, -1.4],
    [-3.4, 0.6],
    [-6.8, 3.2],
];
/** A bay's rails run along its own z, post to post. */
const fenceBay = { length: 3.6 };
/** The bays' and the posts' draws, each its own rails or lean and cap,
 *  taken in turn so no two bays side by side are one model. Sea of
 *  Thieves varies the wear and shape of its props inside one material. */
const fenceBays = [
    "fence-split-rail",
    "fence-split-rail-b",
    "fence-split-rail-c",
] as const;
const fencePosts = ["fence-post", "fence-post-b"] as const;

/** The lantern stone, right of the track ahead, its marked face turned to
 *  the track and the spawn. */
const runeStone = { model: "rune-stone", right: 4.6, ahead: 3.4, scale: 1 };

export interface SpawnPropsProps {
    /** Where the claim's lantern stands in the map: the ring of stones
     *  stands where the light of the lantern there ends. */
    claim: GroundPosition;
}

/** The fence, the claim's ring and the lantern stone at the spawn. */
export function SpawnProps({ claim }: SpawnPropsProps) {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    const placements = useMemo(() => {
        if (!surface) return undefined;
        const at = (
            x: number,
            z: number,
            yawRadians: number,
            scale: InstancePlacement["scale"],
            sink = 0.05,
        ): InstancePlacement => ({
            position: [x, surface.readHeightAt({ x, z }) - sink, z],
            yawRadians,
            scale,
        });
        //  The engine stands a model on its lowest point, and the lower
        //  rail's foot stands about 0.31 m over the bay's, so each bay goes
        //  up by it to keep its rails at their height on the posts, as
        //  `PackLantern` hangs its lantern by its height.
        const railFeet = fenceBays.map((model) => {
            const foot = readModelBounds(model)?.min[1];
            if (foot === undefined)
                throw new Error(
                    `SpawnProps: "${model}" has no measured bounds; run the game's models target.`,
                );
            return foot;
        });
        const fence: InstancePlacement[][] = fenceBays.map(() => []);
        const posts: InstancePlacement[][] = fencePosts.map(() => []);
        let bayCount = 0;
        const points = fenceRuns.map(([right, ahead]) =>
            forestEdge.fromView(right, ahead),
        );
        for (let leg = 1; leg < points.length; leg++) {
            const [ax, az] = points[leg - 1];
            const [bx, bz] = points[leg];
            const length = Math.hypot(bx - ax, bz - az);
            const bays = Math.max(1, Math.round(length / fenceBay.length));
            //  The bay's length lies along its z.
            const yaw = Math.atan2(bx - ax, bz - az);
            for (let index = 0; index < bays; index++) {
                const share = (index + 0.5) / bays;
                const start = index / bays;
                const bay = bayCount % fenceBays.length;
                posts[bayCount % fencePosts.length].push(
                    at(
                        ax + (bx - ax) * start,
                        az + (bz - az) * start,
                        yaw + index * 1.9 + leg,
                        [1, 1 + 0.05 * Math.sin(leg * 3 + index), 1],
                        0.15,
                    ),
                );
                fence[bay].push(
                    at(
                        ax + (bx - ax) * share,
                        az + (bz - az) * share,
                        yaw,
                        [1, 1, length / bays / fenceBay.length],
                        0.12 - railFeet[bay],
                    ),
                );
                bayCount++;
            }
        }
        const [endX, endZ] = points[points.length - 1];
        posts[bayCount % fencePosts.length].push(at(endX, endZ, 0.3, 1, 0.15));
        const [runeX, runeZ] = forestEdge.fromView(
            runeStone.right,
            runeStone.ahead,
        );
        //  Its face, the file's +z, turned toward the spot.
        const [spotX, spotZ] = forestEdge.fromView(0, 0);
        const faceYaw = Math.atan2(spotX - runeX, spotZ - runeZ);
        const rune = [at(runeX, runeZ, faceYaw, runeStone.scale, 0.1)];
        return { fence, posts, rune };
    }, [surface]);
    if (!placements || !surface) return null;
    return (
        <>
            {fenceBays.map((model, index) => (
                <InstancedModel
                    key={model}
                    model={model}
                    instances={placements.fence[index]}
                    material={homeProp}
                />
            ))}
            {fencePosts.map((model, index) => (
                <InstancedModel
                    key={model}
                    model={model}
                    instances={placements.posts[index]}
                    material={homeProp}
                />
            ))}
            <ClaimRing
                at={claim}
                surface={surface}
                readTrackDistance={forestEdge.readTrackDistance}
            />
            <InstancedModel
                model={runeStone.model}
                instances={placements.rune}
            />
        </>
    );
}
