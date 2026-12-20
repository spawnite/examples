import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
    GroundTrait,
    setExposureWeight,
    useQueryFirst,
    useTrait,
    Views,
    WarmCopies,
} from "@spawnite/engine";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    InstancedBufferAttribute,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Quaternion,
    Vector3,
} from "three";
import { createGlintGeometry } from "../deep/BurnEmbers";
import { markFilled } from "../deep/nearInstances";
import { createGroundGlow } from "../effects/groundGlow";
import { gameValley, readStopRadius } from "../lantern/valley";
import { nightScreenExposure } from "../scenes/forestLooks";
import { readShellRadius } from "./BorderSmoke";
import {
    emberCapacity,
    emberReach,
    glowVertices,
    isEmberLineNear,
    layEmbers,
    layGlow,
    listGlowIndices,
    type EmberLine,
} from "./emberLine";

//  The wall's sign as the page draws it: the embers along the stop and the
//  glow they lay on the ground, two draws, by day and by night alike, held
//  through the hour's exposure so the sign reads at noon as at midnight. It
//  lights nothing, so Low draws what High does. `emberLine.ts` places it.

/** The embers' orange, with its blue near 0. */
const emberColor = new Color("#ff6a10");

/** How strong the embers and their glow draw (estimates the play check
 *  tunes). */
const emberStrength = 3.3;
const glowStrength = 0.3;

/** Seconds the glow takes to breathe once, and the share it falls by. */
const breathSeconds = 9;
const breathDepth = 0.25;

/** Metres the camera moves before the line is laid again. */
export const refillAfter = 1;

/** How far from an eye `out` metres from the Pine the line may draw inside a
 *  circle's `edge`: clear of the smoke's shell until the line is laid again,
 *  the eye and the shell each moving as far, and by an ember's size. */
export const readLineReach = (edge: number, out: number) =>
    readShellRadius(edge, out) - 2 * refillAfter - 0.3;

/** The embers along the valley's stop; none on a square map. */
export function BorderEmbers() {
    const radius = readStopRadius(gameValley);
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    return radius === undefined || !surface ? null : (
        <Views>
            <EmberDraws radius={radius} surface={surface} />
        </Views>
    );
}

const matrix = new Matrix4();
const turn = new Quaternion();
const up = new Vector3(0, 1, 0);
const at = new Vector3();
const size = new Vector3();

/** `count` glints that carry a colour each, as the drawn ones do, so the
 *  copy that warms them builds the same program. */
function createGlints(
    geometry: BufferGeometry,
    material: MeshBasicMaterial,
    count: number,
) {
    const glints = new InstancedMesh(geometry, material, count);
    glints.instanceColor = new InstancedBufferAttribute(
        new Float32Array(count * 3),
        3,
    );
    return glints;
}

/** The line's draws. */
export type EmberLineDraws = ReturnType<typeof createDraws>;

/** The draws: the glints, the glow's strip, and the copies that build
 *  their programs at the load. */
export function createDraws() {
    const material = createGroundGlow("border-ember", emberColor);
    material.side = DoubleSide;
    material.color.multiplyScalar(nightScreenExposure * emberStrength);
    setExposureWeight(material, 0);
    const glints = createGlints(createGlintGeometry(), material, emberCapacity);
    glints.name = "border-embers";
    glints.count = 0;

    const strip = new BufferGeometry();
    for (const name of ["position", "color"])
        strip.setAttribute(
            name,
            new BufferAttribute(new Float32Array(glowVertices * 3), 3),
        );
    strip.setIndex(listGlowIndices());
    const glow = new Mesh(
        strip,
        new MeshBasicMaterial({
            name: "border-glow",
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            side: DoubleSide,
            //  Fog would light the strip's dark sides and draw its edge.
            fog: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        }),
    );
    glow.name = "border-glow";
    setExposureWeight(glow.material, 0);

    for (const mesh of [glints, glow]) {
        //  They stand round the camera, so the camera never culls them.
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;
        mesh.visible = false;
    }
    return { glints, glow, warm: createGlints(glints.geometry, material, 1) };
}

function EmberDraws({
    radius,
    surface,
}: {
    radius: number;
    surface: { readHeightAt: (at: { x: number; z: number }) => number };
}) {
    const camera = useThree((state) => state.camera);
    const draws = useMemo(() => createDraws(), []);
    const { glints, glow, warm } = draws;
    useEffect(
        () => () => {
            glints.geometry.dispose();
            glints.material.dispose();
            glints.dispose();
            warm.dispose();
            glow.geometry.dispose();
            glow.material.dispose();
        },
        [glints, glow, warm],
    );
    const line = useMemo<EmberLine>(
        () => ({
            radius,
            middle: gameValley.pine,
            eye: { x: Infinity, y: Infinity, z: Infinity },
            reach: emberReach,
            readHeight: (x, z) => surface.readHeightAt({ x, z }),
        }),
        [radius, surface],
    );
    useFrame(({ clock }) => {
        if (gameValley.radius === undefined) return;
        followEye(line, camera.position, gameValley.radius, draws);
        if (!glow.visible) return;
        const breath =
            1 -
            breathDepth *
                (0.5 -
                    0.5 *
                        Math.cos(
                            (clock.elapsedTime / breathSeconds) * Math.PI * 2,
                        ));
        glow.material.color
            .copy(emberColor)
            .multiplyScalar(nightScreenExposure * glowStrength * breath);
    });
    return (
        <>
            <primitive object={glints} />
            <primitive object={glow} />
            <WarmCopies>
                <primitive object={warm} />
                <mesh geometry={glow.geometry} material={glow.material} />
            </WarmCopies>
        </>
    );
}

/** Lays the line again in a circle of `edge` once the camera at `eye` has
 *  moved `refillAfter` from where it was laid last. */
export function followEye(
    line: EmberLine,
    { x, y, z }: { x: number; y: number; z: number },
    edge: number,
    draws: Pick<EmberLineDraws, "glints" | "glow">,
) {
    const moved = Math.hypot(x - line.eye.x, y - line.eye.y, z - line.eye.z);
    if (moved < refillAfter) return;
    line.eye.x = x;
    line.eye.y = y;
    line.eye.z = z;
    line.reach = readLineReach(
        edge,
        Math.hypot(x - line.middle.x, z - line.middle.z),
    );
    const isNear = isEmberLineNear(line);
    draws.glints.visible = draws.glow.visible = isNear;
    if (isNear) layLine(line, draws);
}

/** Lays the line's embers and its glow into the draws. */
function layLine(
    line: EmberLine,
    { glints, glow }: Pick<EmberLineDraws, "glints" | "glow">,
) {
    const { instanceMatrix, instanceColor } = glints;
    if (!instanceColor) return;
    glints.count = layEmbers(line, (index, ember) => {
        turn.setFromAxisAngle(up, ember.turn);
        size.setScalar(ember.size);
        matrix.compose(at.set(ember.x, ember.y, ember.z), turn, size);
        matrix.toArray(instanceMatrix.array, index * 16);
        instanceColor.array.fill(ember.brightness, index * 3, index * 3 + 3);
    });
    markFilled(instanceMatrix, glints.count * 16);
    markFilled(instanceColor, glints.count * 3);
    const { position, color } = glow.geometry.attributes as Record<
        string,
        BufferAttribute
    >;
    layGlow(line, position.array as Float32Array, color.array as Float32Array);
    position.needsUpdate = color.needsUpdate = true;
}
