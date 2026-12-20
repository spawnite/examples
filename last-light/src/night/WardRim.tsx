import { useFrame } from "@react-three/fiber";
import {
    CharacterTrait,
    GroundTrait,
    setExposureWeight,
    useQuery,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import {
    createQuery,
    readGameSeconds,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DataTexture,
    DoubleSide,
    InstancedMesh,
    LinearFilter,
    Matrix4,
    MeshBasicMaterial,
    Quaternion,
    Vector3,
} from "three";
import { GroupTrait } from "../group/group";
import { LanternTrait, readLightRadius } from "../lantern/lantern";
import { lampAt } from "../lantern/LanternView";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "./siege";
import { PineEventTrait } from "../pine/eventTrait";
import { pineWard } from "../pine/rules";
import {
    bodyClearReach,
    layRimPieces,
    measureBodyClear,
    mostRimPieces,
    type RimPiece,
    type RimPoint,
} from "./wardRead";

//  A ward night's read, from the bell to the night's end: where the light
//  ends. A line of the lantern's warm light on the ground at the rim,
//  spilling inward, with a low haze of light over it that fades upward, so
//  the grass never buries it. It breathes slowly, and dims where a body
//  stands on it, so the body wins. It is drawn, never lit and never left
//  to bloom, so every quality level shows the same, and it holds its
//  colour through the hour's exposure. One instanced draw for every ward
//  in view, and no light slot or ray.

/** Ward sieges drawn at once at the most. */
const mostWards = 8;
/** Metres over the ground the rim's pieces and the pools lie. */
const lift = 0.05;
/** Metres the haze stands over the line, fading to nothing at its top:
 *  enough to clear the grass tips, and no wall. */
const wallHeight = 0.25;
/** Metres past the rim the line's bright edge runs, a share of the
 *  inward spill, so the line's outer side is crisp. */
const outerLip = 0.12;
/** The edge's colour at its brightest, as the screen shows it at an
 *  exposure of 1: the lantern's amber. */
const edgeColor = new Color("#ffa85a").multiplyScalar(2.1);
/** The edge's slow breath: seconds a breath, and the share it swells. */
const edgeBreath = { seconds: 5, share: 0.12 };

const sieges = createQuery(SiegeTrait, TransformTrait);
const creatures = createQuery(SiegeShadeTrait, TransformTrait);
const bodies = createQuery(CharacterTrait, TransformTrait);
const grounds = createQuery(GroundTrait);
/** Seconds a ward keeps looking for the ground before it lies at the
 *  post's height, as while the terrain still loads on a slow page. */
const groundWaitSeconds = 30;
/** Seconds between its looks meanwhile. */
const groundRetrySeconds = 1;

const up = new Vector3(0, 1, 0);
const along = new Vector3();
const inward = new Vector3();
const basis = new Matrix4();
const tint = new Color();

/** The terrain's height under `x`, `z`, or null before the ground loads.
 *  The terrain alone, so the rim never climbs a trunk or a fallen log. */
function readGround(world: World, x: number, z: number) {
    const surface = world.queryFirst(grounds)?.get(GroundTrait)?.surface;
    return surface ? surface.readHeightAt({ x, z }) : null;
}

/** A texture of two parts, white where it adds most: below its middle,
 *  the edge's profile across the rim, from its crisp outer lip through
 *  its bright line to the spill's end inside; above, the haze's fade from
 *  its foot to its top. */
function createEdgeProfile() {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    const peak = outerLip / (1 + outerLip);
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const u = (column + 0.5) / size;
            const v = (row + 0.5) / size;
            let value: number;
            if (v < 0.5)
                value =
                    u < peak
                        ? (u / peak) ** 2
                        : 0.17 * (1 - (u - peak) / (1 - peak)) ** 1.6 +
                          0.78 * Math.max(0, 1 - (u - peak) / 0.12) ** 2;
            else value = 0.53 * (1 - (v - 0.5) / 0.5) ** 2.4;
            setTexel(data, size, row, column, value);
        }
    return createTexture(data, size);
}

function setTexel(
    data: Uint8Array,
    size: number,
    row: number,
    column: number,
    value: number,
) {
    const byte = Math.round(255 * Math.min(1, Math.max(0, value)));
    data.set([byte, byte, byte, 255], (row * size + column) * 4);
}

function createTexture(data: Uint8Array, size: number) {
    const texture = new DataTexture(data, size, size);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** A glow added over what lies behind it, held through the exposure, with
 *  no fog, which would light its black. */
function createGlow(name: string, map: DataTexture, color: Color) {
    const material = new MeshBasicMaterial({
        name,
        color,
        map,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        fog: false,
    });
    setExposureWeight(material, 0);
    return material;
}

/** One rim piece's shape in its own axes: x along the rim from 0 to 1, z
 *  inward from the rim at 0 to the spill's end at 1, y up in metres. The
 *  ground strip runs from the outer lip to the spill's end; the haze
 *  stands on the rim. */
function createPieceGeometry() {
    const geometry = new BufferGeometry();
    const strip = [-outerLip, 0, 1];
    const peak = outerLip / (1 + outerLip);
    const stripU = [0, peak, 1];
    const positions: number[] = [];
    const uvs: number[] = [];
    for (let row = 0; row < 3; row++)
        for (const x of [0, 1]) {
            positions.push(x, 0, strip[row]);
            uvs.push(stripU[row], 0.25);
        }
    for (const [y, v] of [
        [0, 0.52],
        [wallHeight, 0.98],
    ])
        for (const x of [0, 1]) {
            positions.push(x, y, 0);
            uvs.push(0.5, v);
        }
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 6, 7, 8, 8, 7, 9]);
    return geometry;
}

function createInstanced(
    geometry: BufferGeometry,
    material: MeshBasicMaterial,
    count: number,
    renderOrder: number,
) {
    const made = new InstancedMesh(geometry, material, count);
    made.count = 0;
    made.frustumCulled = false;
    made.renderOrder = renderOrder;
    made.raycast = () => undefined;
    made.name = material.name;
    //  Each instance's own colour, so each draws its own strength.
    made.setColorAt(0, tint.setRGB(1, 1, 1));
    return made;
}

/** Sends `mesh`'s first `count` instances' matrices and colours to the
 *  GPU, rather than its whole buffers sized for the most it holds. */
function markWritten(mesh: InstancedMesh, count: number) {
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    const colors = mesh.instanceColor;
    if (!colors) return;
    colors.clearUpdateRanges();
    colors.addUpdateRange(0, count * 3);
    colors.needsUpdate = true;
}

/** A ward siege's place and rim as the page last laid it. */
interface LaidWard {
    key: string;
    /** Its first piece's index among the edge's instances. */
    start: number;
    radius: number;
    pieces: RimPiece[];
    center: RimPoint;
    /** Game seconds it first looked for the ground at this place, and
     *  last looked. */
    sinceSeconds: number;
    triedAtSeconds: number;
    isMissingGround: boolean;
}

/** Whether `siege`'s night is a ward night being fought now. */
function isWardFought(siege: Entity) {
    const record = siege.get(SiegeTrait);
    return (
        record?.stage === SiegeStage.Ready ||
        record?.stage === SiegeStage.Wave ||
        record?.stage === SiegeStage.Gap
    );
}

/** The radius of `siege`'s light: its lantern's, or the Pine's ward's
 *  while its event runs, whose post keeps no lantern. */
export function readSiegeRadius(siege: Entity) {
    if (siege.has(PineEventTrait)) return pineWard.radius.start;
    const group = siege.get(SiegeTrait)?.lantern?.get(LanternTrait)?.group;
    return readLightRadius(group?.get(GroupTrait)?.level ?? 1);
}

/** Every ward night's read on this page. */
export function WardReads() {
    const world = useWorld();
    //  Re-rendered as sieges come and go; the frame reads their records.
    useQuery(SiegeTrait);
    const parts = useMemo(() => {
        return {
            edge: createInstanced(
                createPieceGeometry(),
                createGlow("ward-edge", createEdgeProfile(), edgeColor.clone()),
                mostRimPieces * mostWards,
                3,
            ),
            laid: new Map<Entity, LaidWard>(),
            dimmed: new Map<number, number>(),
        };
    }, []);
    useEffect(
        () => () => {
            const mesh = parts.edge;
            mesh.geometry.dispose();
            mesh.material.map?.dispose();
            mesh.material.dispose();
            mesh.dispose();
        },
        [parts],
    );
    useFrame(() => {
        const now = readGameSeconds(world);
        layEdges(world, parts.edge, parts.laid);
        clearEdgeUnderBodies(world, parts.edge, parts.laid, parts.dimmed);
        const breath =
            1 +
            edgeBreath.share *
                Math.sin((now * Math.PI * 2) / edgeBreath.seconds);
        parts.edge.material.color.copy(edgeColor).multiplyScalar(breath);
    });
    return <primitive object={parts.edge} />;
}

const seenWards = new Set<Entity>();
const dimShares = new Map<number, number>();

/** Lays every fought ward's rim into `edge` on the terrain, again only
 *  where a ward came, went, moved or found no ground yet. */
function layEdges(
    world: World,
    edge: InstancedMesh,
    laid: Map<Entity, LaidWard>,
) {
    let isChanged = false;
    const seen = seenWards;
    seen.clear();
    for (const siege of world.query(sieges)) {
        if (seen.size >= mostWards || !isWardFought(siege)) continue;
        const center = siege.get(TransformTrait)?.position;
        if (!center) continue;
        seen.add(siege);
        const radius = readSiegeRadius(siege);
        const key = `${center.x},${center.y},${center.z},${radius}`;
        const ward = laid.get(siege);
        const now = readGameSeconds(world);
        if (
            ward &&
            ward.key === key &&
            (!ward.isMissingGround ||
                now - ward.sinceSeconds >= groundWaitSeconds ||
                now - ward.triedAtSeconds < groundRetrySeconds)
        )
            continue;
        let isMissingGround = false;
        const pieces = layRimPieces(radius, (x, z) => {
            const y = readGround(world, center.x + x, center.z + z);
            if (y === null) isMissingGround = true;
            return y === null ? null : y - center.y;
        });
        laid.set(siege, {
            key,
            start: 0,
            radius,
            pieces,
            center: { x: center.x, y: center.y, z: center.z },
            sinceSeconds: ward && ward.key === key ? ward.sinceSeconds : now,
            triedAtSeconds: now,
            isMissingGround,
        });
        isChanged = true;
    }
    for (const siege of laid.keys())
        if (!seen.has(siege)) {
            laid.delete(siege);
            isChanged = true;
        }
    if (!isChanged) return;
    let count = 0;
    for (const ward of laid.values()) {
        const { pieces, center } = ward;
        ward.start = count;
        for (const { rim, next, inner } of pieces) {
            along.set(next.x - rim.x, next.y - rim.y, next.z - rim.z);
            inward.set(inner.x - rim.x, inner.y - rim.y, inner.z - rim.z);
            basis.makeBasis(along, up, inward);
            basis.setPosition(
                center.x + rim.x,
                center.y + rim.y + lift,
                center.z + rim.z,
            );
            edge.setColorAt(count, tint.setRGB(1, 1, 1));
            edge.setMatrixAt(count++, basis);
        }
    }
    edge.count = count;
    markWritten(edge, count);
}

/** Dims the edge's pieces round every body standing at a rim, and lights
 *  again the ones `dimmed` held last frame that no body stands by now. */
function clearEdgeUnderBodies(
    world: World,
    edge: InstancedMesh,
    laid: Map<Entity, LaidWard>,
    dimmed: Map<number, number>,
) {
    const colors = edge.instanceColor;
    if (!colors) return;
    const shares = dimShares;
    shares.clear();
    const dimBy = (feet: { x: number; z: number }) => {
        for (const ward of laid.values()) {
            const x = feet.x - ward.center.x;
            const z = feet.z - ward.center.z;
            if (Math.abs(Math.hypot(x, z) - ward.radius) > bodyClearReach + 0.8)
                continue;
            const count = ward.pieces.length;
            const step = (2 * Math.PI * ward.radius) / count;
            const reach = Math.ceil(bodyClearReach / step) + 1;
            const middle = Math.round(
                ((Math.atan2(z, x) / (2 * Math.PI)) * count + count) % count,
            );
            for (let offset = -reach; offset <= reach; offset++) {
                const index = (middle + offset + count) % count;
                const { rim, next } = ward.pieces[index];
                const away = Math.hypot(
                    (rim.x + next.x) / 2 - x,
                    (rim.z + next.z) / 2 - z,
                );
                const share = measureBodyClear(away);
                const key = ward.start + index;
                shares.set(key, Math.min(shares.get(key) ?? 1, share));
            }
        }
    };
    for (const body of world.query(bodies)) {
        const feet = body.get(TransformTrait)?.position;
        if (feet) dimBy(feet);
    }
    for (const creature of world.query(creatures)) {
        const feet = creature.get(TransformTrait)?.position;
        if (feet) dimBy(feet);
    }
    let isChanged = false;
    for (const index of dimmed.keys())
        if (!shares.has(index) && index < edge.count) {
            colors.setXYZ(index, 1, 1, 1);
            isChanged = true;
        }
    dimmed.clear();
    for (const [index, share] of shares) {
        if (index >= edge.count) continue;
        colors.setXYZ(index, share, share, share);
        dimmed.set(index, share);
        isChanged = true;
    }
    if (isChanged) {
        colors.clearUpdateRanges();
        colors.addUpdateRange(0, edge.count * 3);
        colors.needsUpdate = true;
    }
}

const lampOffset = new Vector3();
const lampTurn = new Quaternion();
const lampScale = new Vector3();

/** The world point of `siege`'s lamp flame into `into`: its lantern's
 *  lamp, turned as its post stands, or over the post where the page holds
 *  no lantern. */
export function readFlamePoint(
    siege: Entity,
    center: { x: number; y: number; z: number },
    into: Vector3,
) {
    const lantern = siege.get(SiegeTrait)?.lantern;
    const transform = lantern?.get(TransformTrait);
    const post = transform?.position ?? center;
    lampOffset.set(lampAt[0], lampAt[1], lampAt[2]);
    if (transform?.scale)
        lampOffset.multiply(
            lampScale.set(
                transform.scale.x,
                transform.scale.y,
                transform.scale.z,
            ),
        );
    if (transform?.rotation) {
        const { x, y, z, w } = transform.rotation;
        lampOffset.applyQuaternion(lampTurn.set(x, y, z, w));
    }
    into.set(
        post.x + lampOffset.x,
        post.y + lampOffset.y,
        post.z + lampOffset.z,
    );
}
