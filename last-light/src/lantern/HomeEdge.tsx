import { useFrame } from "@react-three/fiber";
import {
    GroundTrait,
    Line,
    useQueryFirst,
    useTrait,
    useWorldRead,
    type LineObject,
} from "@spawnite/engine";
import {
    readGameplayLight,
    readLocalPlayer,
    readPlayerId,
    type Entity,
} from "@spawnite/engine/core";
import { useMemo, useRef } from "react";
import { GroupTrait } from "../group/group";
import { HomeRefusal, homeRefusalLines } from "../home/rules";
import { useHammer } from "../home/toolStore";
import { useFrameSieges } from "../night/frameSieges";
import {
    layHomeEdge,
    readHomeEdge,
    readHomeEdgeFrameOpacity,
} from "./homeEdgeRead";
import { LanternTrait } from "./lantern";

/** The line on the ground where the light of `lantern`, standing at
 *  `at`, ends, for its home's members on this page. Drawn in the parent's
 *  space, the lantern's foot at its origin. */
export function HomeEdge({
    lantern,
    at,
}: {
    lantern: Entity;
    at: { x: number; y: number; z: number };
}) {
    const record = useTrait(lantern, LanternTrait);
    const group = useTrait(record?.group, GroupTrait);
    const readHeightAt = useTrait(useQueryFirst(GroundTrait), GroundTrait)
        ?.surface?.readHeightAt;
    const playerId = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        return player ? readPlayerId(player) : "";
    });
    const isBuilding = useHammer((state) => state.isHolding);
    const isRingRefusing = useHammer(
        (state) =>
            state.refusalLine === homeRefusalLines[HomeRefusal.PostClear],
    );
    const edge = group
        ? readHomeEdge({
              members: group.members,
              level: group.level,
              playerId,
              isBuilding,
              isRingRefusing,
          })
        : null;
    const radius = edge?.radius ?? 0;
    const { x, y, z } = at;
    //  Laid once on the terrain's surface for its spot and reach; none
    //  until the surface stands.
    const points = useMemo(
        () =>
            readHeightAt && radius > 0
                ? layHomeEdge({ x, y, z }, radius, readHeightAt)
                : null,
        [readHeightAt, radius, x, y, z],
    );
    const ringRadius = edge?.postRing?.radius ?? 0;
    const ringPoints = useMemo(
        () =>
            readHeightAt && ringRadius > 0
                ? layHomeEdge({ x, y, z }, ringRadius, readHeightAt)
                : null,
        [readHeightAt, ringRadius, x, y, z],
    );
    const sieges = useFrameSieges();
    const lineRef = useRef<LineObject>(null);
    useFrame(() => {
        const line = lineRef.current;
        if (!line || !edge) return;
        const opacity = readHomeEdgeFrameOpacity(
            edge,
            sieges.readLampShareAt(x, z),
            (readGameplayLight(lantern)?.radius ?? 0) > 0,
        );
        line.material.opacity = opacity;
        line.visible = opacity > 0;
    });
    if (!edge || !points) return null;
    const ring = edge.postRing;
    return (
        <>
            <Line
                ref={lineRef}
                name="home-edge"
                points={points}
                color={edge.color}
                lineWidth={edge.lineWidth}
                transparent
                opacity={0}
                depthWrite={false}
                renderOrder={2}
            />
            {ring && ringPoints && (
                <Line
                    name="home-post-ring"
                    points={ringPoints}
                    color={ring.color}
                    lineWidth={ring.lineWidth}
                    transparent
                    opacity={ring.opacity}
                    depthWrite={false}
                    renderOrder={2}
                />
            )}
        </>
    );
}
