import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
    DataTexture,
    LinearFilter,
    MeshBasicMaterial,
    Object3D,
    PlaneGeometry,
    QuadraticBezierCurve3,
    ShapeGeometry,
    Shape,
    Vector3,
    type InstancedMesh,
    type Mesh,
} from "three";
import { readHalfSpan, type LobbySpot } from "./lobbyLayout";

/** The route's dashes and its arrowhead, in the island's metres, flat on
 *  the sea, a pale gold core unlit over a soft orange glow, so they read
 *  bold and glowing from the lobby's camera upright: about 4 pixels wide a dash at 393 by 852. */
const dashGeometry = new PlaneGeometry(5, 9).rotateX(-Math.PI / 2);
/** A notched arrowhead, its tip toward +z once laid flat and on the
 *  route's end, so the island's shore hides none of it. */
const arrowGeometry = new ShapeGeometry(
    new Shape()
        .moveTo(0, 0)
        .lineTo(8, 14)
        .lineTo(0, 10)
        .lineTo(-8, 14)
        .closePath(),
).rotateX(-Math.PI / 2);
const routeMaterial = new MeshBasicMaterial({
    color: "#fff07a",
    transparent: true,
    depthWrite: false,
    toneMapped: false,
});
/** Island metres a glow reaches past a dash's sides and the arrowhead's
 *  edges. A dash's glow keeps to its own length, so the gaps between the
 *  dashes stay sea. */
const glowReach = 6;
const dashGlowGeometry = new PlaneGeometry(5 + 2 * glowReach, 11).rotateX(
    -Math.PI / 2,
);
const arrowGlowGeometry = new PlaneGeometry(
    16 + 2 * glowReach,
    14 + 2 * glowReach,
)
    .translate(0, 7, 0)
    .rotateX(-Math.PI / 2);
/** Texels across the glow's falloff. */
const glowTexels = 32;

/** The glow's alpha: full in the middle, easing to clear at the quad's
 *  edge, round on a square quad and oval on a long one. */
function readGlow() {
    const data = new Uint8Array(glowTexels * glowTexels * 4);
    for (let row = 0; row < glowTexels; row++)
        for (let column = 0; column < glowTexels; column++) {
            const u = ((column + 0.5) / glowTexels) * 2 - 1;
            const v = ((row + 0.5) / glowTexels) * 2 - 1;
            const fade = Math.max(0, 1 - Math.hypot(u, v));
            //  An alpha map reads its green channel.
            data.fill(
                Math.round(fade * fade * 255),
                (row * glowTexels + column) * 4,
                (row * glowTexels + column + 1) * 4,
            );
        }
    const glow = new DataTexture(data, glowTexels, glowTexels);
    glow.magFilter = LinearFilter;
    glow.minFilter = LinearFilter;
    glow.needsUpdate = true;
    return glow;
}
const glowMaterial = new MeshBasicMaterial({
    color: "#ffa62b",
    alphaMap: readGlow(),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
});
/** Island metres from one dash's start to the next. */
const dashSpacing = 15;
/** Island metres a second the dashes flow toward the island. */
const flowSpeed = 6;
/** Height over the sea, in island metres, so no wave of the sea, which
 *  writes depth, hides a dash. */
const routeLift = 4;
/** Where the picked island's route runs, in halves of the island's slot
 *  from its middle, across then toward the camera: held upright, in from
 *  the right along the sea between the near shore and the banner of the
 *  row in front; held sideways, where the column's
 *  next island lies below, up the channel off the left shore. */
type SlotPoint = readonly [across: number, fore: number];
const sailPlaces: Record<
    "upright" | "sideways",
    Record<"start" | "bend" | "end", SlotPoint>
> = {
    upright: {
        start: [2.9, 1.3],
        bend: [0.4, 1.35],
        end: [0.1, 0.86],
    },
    sideways: {
        start: [-1.1, 2.4],
        bend: [-1.1, 0.9],
        end: [-0.85, 0.5],
    },
};
const mostDashes = 24;

/** The Sail route round `spot`, the picked island, `lift` metres over the
 *  sea: the way the dashes run and the lobby's sailing boat comes in. */
export function readSailCurve(
    spot: Pick<LobbySpot, "x" | "z" | "scale">,
    isUpright: boolean,
    lift = 0,
) {
    const half = readHalfSpan(spot);
    const places = sailPlaces[isUpright ? "upright" : "sideways"];
    const readRoutePoint = ([across, fore]: SlotPoint) =>
        new Vector3(spot.x + across * half, lift, spot.z + fore * half);
    return new QuadraticBezierCurve3(
        readRoutePoint(places.start),
        readRoutePoint(places.bend),
        readRoutePoint(places.end),
    );
}

const holder = new Object3D();
const point = new Vector3();
const ahead = new Vector3();

interface SailRouteProps {
    spot: LobbySpot;
    isUpright: boolean;
}

/** A glowing dashed route from the bottom of the screen to the picked
 *  island's shore: the way a Sail goes. */
export function SailRoute({ spot, isUpright }: SailRouteProps) {
    const dashesRef = useRef<InstancedMesh>(null);
    const glowsRef = useRef<InstancedMesh>(null);
    const arrowRef = useRef<Mesh>(null);
    const arrowGlowRef = useRef<Mesh>(null);
    const curve = useMemo(
        () => readSailCurve(spot, isUpright, routeLift * spot.scale),
        [spot, isUpright],
    );
    const length = curve.getLength();
    //  Laid once before the first frame too, so a paused page draws it.
    const writeRoute = (seconds: number) => {
        const dashes = dashesRef.current;
        const glows = glowsRef.current;
        if (dashes === null || glows === null) return;
        const spacing = dashSpacing * spot.scale;
        const flow = (seconds * flowSpeed * spot.scale) % spacing;
        //  Stop a dash's end short of the arrowhead's back.
        const reach = length - 19 * spot.scale;
        let count = 0;
        for (
            let along = flow;
            along < reach && count < mostDashes;
            along += spacing
        ) {
            const progress = along / length;
            curve.getPointAt(progress, point);
            curve.getPointAt(Math.min(1, progress + 0.01), ahead);
            holder.position.copy(point);
            holder.rotation.set(
                0,
                Math.atan2(ahead.x - point.x, ahead.z - point.z),
                0,
            );
            holder.scale.setScalar(spot.scale);
            holder.updateMatrix();
            dashes.setMatrixAt(count, holder.matrix);
            glows.setMatrixAt(count++, holder.matrix);
        }
        dashes.count = count;
        glows.count = count;
        dashes.instanceMatrix.needsUpdate = true;
        glows.instanceMatrix.needsUpdate = true;
        const arrow = arrowRef.current;
        const arrowGlow = arrowGlowRef.current;
        if (arrow === null || arrowGlow === null) return;
        curve.getPointAt(1, point);
        curve.getPointAt(0.97, ahead);
        arrow.position.copy(point);
        arrow.rotation.set(
            0,
            Math.atan2(point.x - ahead.x, point.z - ahead.z),
            0,
        );
        arrow.scale.setScalar(spot.scale);
        arrowGlow.position.copy(arrow.position);
        arrowGlow.rotation.copy(arrow.rotation);
        arrowGlow.scale.copy(arrow.scale);
    };
    useLayoutEffect(() => writeRoute(0));
    useFrame(({ clock }) => writeRoute(clock.elapsedTime));
    return (
        <>
            <instancedMesh
                ref={glowsRef}
                args={[dashGlowGeometry, glowMaterial, mostDashes]}
                frustumCulled={false}
            />
            <mesh
                ref={arrowGlowRef}
                geometry={arrowGlowGeometry}
                material={glowMaterial}
            />
            <instancedMesh
                ref={dashesRef}
                args={[dashGeometry, routeMaterial, mostDashes]}
                frustumCulled={false}
                renderOrder={1}
            />
            <mesh
                ref={arrowRef}
                renderOrder={1}
                geometry={arrowGeometry}
                material={routeMaterial}
            />
        </>
    );
}
