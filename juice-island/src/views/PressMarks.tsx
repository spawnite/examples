import { useLayoutEffect, useRef } from "react";
import {
    BufferGeometry,
    CircleGeometry,
    Color,
    Float32BufferAttribute,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    RingGeometry,
    TorusGeometry,
    type InstancedMesh,
} from "three";
import { usePlayer, useWorldRead } from "@spawnite/engine";
import { createQuery, readEach, type World } from "@spawnite/engine/core";
import { isSocketOpen } from "../juice/chain";
import { readJuicery, SocketTrait } from "../juice/stations";
import { readIslandLevel } from "../juice/upgrades";
import { isSiteOnSale, saleSites, type SaleSite } from "../land/forSale";
import { findSeated } from "../hud/crew";
import { useHud } from "../hud/hudStore";
import { plateau, sockets } from "../land/layout";
import { isOnLevelLand } from "../land/shores";
import {
    isRingShownTo,
    socketRingLift,
    socketRingRadius,
    socketRingWidth,
    TapKind,
    type TapTarget,
} from "../controls/tap";

//  The ground says where a tap plants or buys, as Hay Day and Township
//  draw an empty field on the ground itself: each empty tree spot the
//  island may plant is a dug pit of dark soil in its plot, and a white
//  dashed ring round it and round each standing For sale sign marks the
//  ground a tap there takes, as mobile builders ring the spot to build.
//  A sale's ring is smaller and lies inside the sale's ground.
//  A visitor, whom the treasury does not serve, sees none.

/** Metres across the pit's soil and to the middle of its raised rim. */
const pitRadius = 0.75;
const rimTube = 0.14;
/** The ring a tap takes, the spot it selects, `tap.ts` sets. */
const ringRadius = socketRingRadius;
const ringWidth = socketRingWidth;
const ringDashes = 12;
/** The share of each dash's arc that is drawn. */
const dashShare = 0.6;
const ringLift = socketRingLift;
/** A sale's ring, smaller than a pit's, so it fits inside the sale's
 *  ground, which a tap there takes, round the sign near its corner. */
const saleRingRadius = 1;
const saleRingScale = saleRingRadius / ringRadius;
/** Metres from a sale's ring's centre to its outer edge, which its chosen
 *  ring shares. */
export const saleRingReach = (ringRadius + ringWidth / 2) * saleRingScale;
/** The most marks of each kind the island shows at once. */
const mostPits = sockets.length;
const mostRings = sockets.length + saleSites.length;

const pitSoil = new Color("#4a3020");
const rimSoil = new Color("#7a5236");

/** A flat ring of `dashes` dashes, lying on the ground. */
function buildDashedRing(radius: number, width: number, dashes: number) {
    const positions: number[] = [];
    const inner = radius - width / 2;
    const outer = radius + width / 2;
    const segments = 4;
    const dashArc = ((Math.PI * 2) / dashes) * dashShare;
    for (let dash = 0; dash < dashes; dash++) {
        const start = (dash / dashes) * Math.PI * 2;
        for (let segment = 0; segment < segments; segment++) {
            const from = start + (dashArc * segment) / segments;
            const to = start + (dashArc * (segment + 1)) / segments;
            const corners = [
                [Math.cos(from) * inner, Math.sin(from) * inner],
                [Math.cos(from) * outer, Math.sin(from) * outer],
                [Math.cos(to) * outer, Math.sin(to) * outer],
                [Math.cos(to) * inner, Math.sin(to) * inner],
            ];
            for (const index of [0, 2, 1, 0, 3, 2])
                positions.push(corners[index][0], 0, corners[index][1]);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    return geometry;
}

const pitGeometry = new CircleGeometry(pitRadius, 12).rotateX(-Math.PI / 2);
const rimGeometry = new TorusGeometry(pitRadius, rimTube, 4, 14)
    .rotateX(-Math.PI / 2)
    .scale(1, 0.45, 1);
const ringGeometry = buildDashedRing(ringRadius, ringWidth, ringDashes);
/** The ring of the spot whose bubble is open: whole and wider, so the
 *  bubble's tail ends in it, widened inward so its outer edge is the
 *  dashes', where a tap stops taking it. */
const chosenRingGeometry = new RingGeometry(
    ringRadius - ringWidth * 1.5,
    ringRadius + ringWidth / 2,
    28,
).rotateX(-Math.PI / 2);

const pitMaterial = new MeshStandardMaterial({
    color: pitSoil,
    roughness: 1,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
});
const rimMaterial = new MeshStandardMaterial({
    color: rimSoil,
    roughness: 1,
    flatShading: true,
});
//  Unlit, so the mark reads the same in shade, at dusk and in the rain.
const ringMaterial = new MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
});

const chosenRingMaterial = new MeshBasicMaterial({
    color: "#ffd84a",
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
});

const socketQuery = createQuery(SocketTrait);

/** Where the marks stand: the empty sockets the island may plant, then
 *  the signs of the sites on sale, as `pits;signs`, so a read that finds
 *  the same marks renders nothing. Empty for a player the treasury does
 *  not serve. */
function readMarks(world: World, player: ReturnType<typeof findSeated>) {
    if (!player || !isRingShownTo(world, player)) return ";";
    const juicery = readJuicery(world);
    const planted = new Set<number>();
    readEach(world, socketQuery, ([socket]) => {
        if (socket.planted) planted.add(socket.socket);
    });
    const pits = sockets
        .map((_, index) => index)
        .filter((index) => isSocketOpen(juicery, index) && !planted.has(index));
    const signs = saleSites
        .map((site, index) =>
            juicery &&
            isSiteOnSale(juicery, site) &&
            isOnLevelLand(readIslandLevel(juicery), ...site.zone.centre)
                ? index
                : -1,
        )
        .filter((index) => index >= 0);
    return `${pits.join(",")};${signs.join(",")}`;
}

/** Where a sale's ring stands: round its sign, moved in from the zone's
 *  edges as far as the ring needs to lie whole inside the sale's ground. */
export function readSaleRingSpot({
    zone,
    sign,
}: SaleSite): [x: number, z: number] {
    //  A little inside the edge, clear of the rope a plot's sale stands in.
    const inset = saleRingReach + 0.05;
    const fit = (axis: 0 | 1) => {
        const half = zone.size[axis] / 2 - inset;
        return Math.min(
            Math.max(sign[axis], zone.centre[axis] - half),
            zone.centre[axis] + half,
        );
    };
    return [fit(0), fit(1)];
}

/** One ring on the ground: where, at what scale, and for which target. */
interface Ring {
    spot: readonly [x: number, z: number];
    scale: number;
    target: TapTarget;
}

/** The rings `marks` lists: the pits', then the sales'. */
function readRings(marks: string): Ring[] {
    const [pitList = "", signList = ""] = marks.split(";");
    return [
        ...readIndices(pitList).map((index) => ({
            spot: sockets[index].spot,
            scale: 1,
            target: { kind: TapKind.Socket, index },
        })),
        ...readIndices(signList).map((index) => ({
            spot: readSaleRingSpot(saleSites[index]),
            scale: saleRingScale,
            target: { kind: TapKind.Sale, index },
        })),
    ];
}

const isChosen = (ring: Ring, selection: TapTarget | null) =>
    selection?.kind === ring.target.kind &&
    selection.index === ring.target.index;

function readIndices(list: string) {
    return list === "" ? [] : list.split(",").map(Number);
}

const placement = new Object3D();

/** Sets `mesh`'s instances to stand at `spots` on the plateau, each at
 *  its scale on the ground. */
function placeInstances(
    mesh: InstancedMesh | null,
    spots: readonly Pick<Ring, "spot" | "scale">[],
    lift: number,
) {
    if (!mesh) return;
    spots.forEach(({ spot: [x, z], scale }, index) => {
        placement.position.set(x, plateau + lift, z);
        placement.scale.set(scale, 1, scale);
        placement.updateMatrix();
        mesh.setMatrixAt(index, placement.matrix);
    });
    mesh.count = spots.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
}

/** The marks on the ground where a tap plants a tree or buys land. */
export function PressMarks() {
    const self = usePlayer();
    const marks = useWorldRead((world) =>
        readMarks(world, findSeated(world, self)),
    );
    const selection = useHud((state) => state.selection);
    const pits = useRef<InstancedMesh>(null);
    const rims = useRef<InstancedMesh>(null);
    const rings = useRef<InstancedMesh>(null);
    const chosen = readRings(marks).find((ring) => isChosen(ring, selection));
    const chosenKey = chosen
        ? `${chosen.target.kind}:${chosen.target.index}`
        : "";
    useLayoutEffect(() => {
        const all = readRings(marks);
        const pitRings = all.filter(
            (ring) => ring.target.kind === TapKind.Socket,
        );
        placeInstances(pits.current, pitRings, 0.02);
        placeInstances(rims.current, pitRings, 0.02);
        //  The chosen spot's yellow ring stands in for its dashes.
        placeInstances(
            rings.current,
            all.filter(
                (ring) =>
                    `${ring.target.kind}:${ring.target.index}` !== chosenKey,
            ),
            ringLift,
        );
    }, [marks, chosenKey]);
    return (
        <>
            <instancedMesh
                ref={pits}
                args={[pitGeometry, pitMaterial, mostPits]}
                receiveShadow
            />
            <instancedMesh
                ref={rims}
                args={[rimGeometry, rimMaterial, mostPits]}
                castShadow
                receiveShadow
            />
            <instancedMesh
                ref={rings}
                args={[ringGeometry, ringMaterial, mostRings]}
                renderOrder={1}
            />
            {chosen && (
                <mesh
                    geometry={chosenRingGeometry}
                    material={chosenRingMaterial}
                    position={[
                        chosen.spot[0],
                        plateau + ringLift + 0.01,
                        chosen.spot[1],
                    ]}
                    scale={[chosen.scale, 1, chosen.scale]}
                    renderOrder={2}
                />
            )}
        </>
    );
}
