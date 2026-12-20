import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Mesh,
    Quaternion,
    Vector3,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { TrailProps } from "./goalWay";
import { Cards, draw, paint, smooth, useDisposal } from "./trailCards";

const at = new Vector3();
const size = new Vector3();
const turn = new Quaternion();
const spin = new Quaternion();
const zAxis = new Vector3(0, 0, 1);

//  Ghost of Tsushima's guiding wind, kept sparse: two thin, faint strokes
//  that run the way, one more trailing the first along its curve a beat
//  later, so they read as one gust passing, and a few leaves after it.
const wind = {
    reach: 12,
    speed: 9,
    everySeconds: 1.8,
    strokes: 2,
    /** Strokes that trail a leading one along its curve, and how far. */
    followUps: 1,
    followMetres: 2.5,
    strokeMetres: 3.5,
    /** The streak's middle, its strongest point. */
    strokeOpacity: 0.26,
    strokeHalfWidth: 0.03,
    links: 30,
    leaves: 7,
    leafMetres: 0.2,
    leafOpacity: 0.9,
    /** Metres along the way the leaves spread behind the gust's head. */
    leafSpread: 8,
    /** The leaves' pace as a share of the gust's, the slowest and the
     *  fastest, so they drift apart along the way. */
    leafPace: [0.55, 0.8],
    /** Metres either side of the way the leaves' soft curve swings, its
     *  turns a metre along the way, and each leaf's own step off it. */
    leafSwing: 0.7,
    leafCurve: 0.45,
    leafScatter: 0.5,
    /** Metres above the ground the leaves ride, the lowest and highest,
     *  and how far and how often they bob. */
    leafHeight: [0.35, 0.85],
    leafBob: 0.12,
    leafBobRadiansPerSecond: 1.6,
    /** Radians a second a leaf tumbles. */
    leafTumble: 2.4,
};
//  The farm's own leaves, lighter or warmer than its grass so they read on
//  it and on the soil: the wheat's gold, a dry oak leaf, straw and a young
//  leaf.
/** Every stroke a gust draws, the leading ones first. */
const allStrokes = wind.strokes + wind.followUps;
const leafColours = ["#d4ad52", "#b8743a", "#e0cf8f", "#a9c35c"].map(
    (colour) => new Color(colour),
);

/** One gust: the second it set out and its place from the goal then. */
interface Gust {
    number: number;
    startedAt: number;
    left: number;
}

/** Gusts that blow one after another from the player along the way. */
export function WindTrail({ near, way: wayRef, strength }: TrailProps) {
    const gust = useRef<Gust>({ number: 0, startedAt: -Infinity, left: 0 });
    const leaves = useMemo(
        () =>
            new Cards({
                capacity: wind.leaves,
                map: paint(["..XX", ".XXX", "XXX.", "Xo.."], {
                    X: [255, 255, 255, 255],
                    o: [150, 150, 150, 255],
                }),
            }),
        [],
    );
    const strokes = useMemo(() => {
        const points = allStrokes * (wind.links + 1) * 2;
        const geometry = new BufferGeometry();
        for (const [name, width] of [
            ["position", 3],
            ["color", 4],
        ] as const)
            geometry.setAttribute(
                name,
                new BufferAttribute(new Float32Array(points * width), width),
            );
        const index: number[] = [];
        for (let stroke = 0; stroke < allStrokes; stroke += 1)
            for (let link = 0; link < wind.links; link += 1) {
                const from = (stroke * (wind.links + 1) + link) * 2;
                index.push(from, from + 1, from + 2);
                index.push(from + 1, from + 3, from + 2);
            }
        geometry.setIndex(index);
        const mesh = new Mesh(
            geometry,
            new MeshBasicNodeMaterial({
                vertexColors: true,
                transparent: true,
                depthWrite: false,
                side: DoubleSide,
            }),
        );
        mesh.frustumCulled = false;
        mesh.renderOrder = 10;
        return mesh;
    }, []);
    useDisposal(leaves, strokes.geometry, strokes.material);
    const toCamera = useMemo(() => new Vector3(), []);
    const across = useMemo(() => new Vector3(), []);
    const along = useMemo(() => new Vector3(), []);
    useFrame(({ camera }) => {
        const way = wayRef.current;
        leaves.begin();
        strokes.visible = false;
        const shown =
            (way ? smooth(near, near + 3, way.length) : 0) * strength.current;
        if (way && shown > 0) {
            if (way.seconds - gust.current.startedAt >= wind.everySeconds)
                gust.current = {
                    number: gust.current.number + 1,
                    startedAt: way.seconds,
                    left: way.length - 0.5,
                };
            const { number, startedAt, left } = gust.current;
            const run = way.seconds - startedAt;
            const head = way.length - left + run * wind.speed;
            const fade =
                smooth(0, 0.25, run) *
                (1 - smooth(wind.reach - 2, wind.reach + 3, run * wind.speed)) *
                shown;
            const positions = strokes.geometry.attributes.position;
            const colours = strokes.geometry.attributes.color;
            let vertex = 0;
            for (let stroke = 0; stroke < allStrokes; stroke += 1) {
                //  A follow-up takes its leader's seed, so its lane, wave
                //  and height, and rides the same curve further back.
                const leader = stroke % wind.strokes;
                const seed = leader + number * 7;
                const lane =
                    wind.strokes > 1
                        ? (leader / (wind.strokes - 1) - 0.5) * 1.1
                        : 0;
                const lag =
                    draw(seed, 1) * 1.6 +
                    Math.floor(stroke / wind.strokes) * wind.followMetres;
                for (let link = 0; link <= wind.links; link += 1) {
                    const share = link / wind.links;
                    const place = head - lag - share * wind.strokeMetres;
                    const turned = way.readAt(Math.max(place, 0), at);
                    //  On the route itself, so a stroke off its middle
                    //  never reads a bridge's rail or the water past it.
                    const ground = way.readGround(at.x, at.z);
                    const wave =
                        Math.sin(place * 1.1 + draw(seed, 2) * 6) * 0.2;
                    at.x += Math.cos(turned) * (lane + wave);
                    at.z -= Math.sin(turned) * (lane + wave);
                    at.y =
                        ground +
                        0.55 +
                        draw(seed, 3) * 0.45 +
                        Math.sin(place * 1.1 + leader) * 0.14;
                    along.set(Math.sin(turned), 0, Math.cos(turned));
                    toCamera.copy(camera.position).sub(at).normalize();
                    across
                        .crossVectors(along, toCamera)
                        .normalize()
                        .multiplyScalar(
                            wind.strokeHalfWidth *
                                Math.sin(Math.PI * Math.sqrt(share)) +
                                0.004,
                        );
                    const alpha =
                        wind.strokeOpacity *
                        smooth(0.6, 2, place) *
                        Math.sin(Math.PI * share) *
                        fade;
                    for (const side of [1, -1]) {
                        positions.setXYZ(
                            vertex,
                            at.x + across.x * side,
                            at.y + across.y * side,
                            at.z + across.z * side,
                        );
                        colours.setXYZW(vertex, 1, 0.98, 0.88, alpha);
                        vertex += 1;
                    }
                }
            }
            positions.needsUpdate = true;
            colours.needsUpdate = true;
            strokes.visible = true;
            for (let index = 0; index < wind.leaves; index += 1) {
                const seed = index + number * 19;
                const [slowest, fastest] = wind.leafPace;
                const pace = slowest + (fastest - slowest) * draw(seed, 6);
                const place =
                    head -
                    run * wind.speed * (1 - pace) -
                    draw(seed, 1) * wind.leafSpread;
                if (place < 0.9) continue;
                const turned = way.readAt(place, at);
                const ground = way.readGround(at.x, at.z);
                //  One soft curve each gust, which every leaf rides at its
                //  place, so they string out along it rather than bunch.
                const side =
                    Math.sin(place * wind.leafCurve + draw(number, 7) * 6) *
                        wind.leafSwing +
                    (draw(seed, 2) - 0.5) * wind.leafScatter;
                at.x += Math.cos(turned) * side;
                at.z -= Math.sin(turned) * side;
                const [lowest, highest] = wind.leafHeight;
                at.y =
                    ground +
                    lowest +
                    draw(seed, 3) * (highest - lowest) +
                    Math.sin(
                        way.seconds * wind.leafBobRadiansPerSecond + index * 2,
                    ) *
                        wind.leafBob;
                const tumble = way.seconds * wind.leafTumble + index;
                size.set(
                    wind.leafMetres,
                    wind.leafMetres *
                        (0.35 + 0.65 * Math.abs(Math.sin(tumble))),
                    1,
                );
                turn.copy(camera.quaternion).multiply(
                    spin.setFromAxisAngle(zAxis, tumble * 0.8),
                );
                leaves.add(
                    at,
                    turn,
                    size,
                    leafColours[index % leafColours.length],
                    fade * wind.leafOpacity * smooth(0.9, 2, place),
                );
            }
        }
        leaves.end();
    });
    return (
        <>
            <primitive object={strokes} />
            <primitive object={leaves.mesh} />
        </>
    );
}
