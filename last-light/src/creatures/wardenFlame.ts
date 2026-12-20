import { gameTime, inverseExposure } from "@spawnite/engine/nodes";
import { AdditiveBlending, type DataTexture, Vector3, Vector4 } from "three";
import {
    abs,
    attribute,
    cameraPosition,
    float,
    mix,
    positionGeometry,
    positionWorld,
    positionViewDirection,
    smoothstep,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import { lineRadius, pinePosition } from "../lantern/land";
import { readSmokeFractal } from "../register/noise";
import { nightScreenExposure } from "../scenes/forestLooks";
import { ashenGlowColours, readCoalFire, readHuedFire } from "./ashenGlow";
import type { CreatureFile } from "./kinds";
import { createSkinning, record, shadeRecords } from "./shadeMaterials";

/** The warden's flames: its own body drawn once more, pushed out along
 *  its skin and up, where a fire's noise rising through it burns as
 *  short flames over its shoulders, upper arms, chest and antler roots.
 *  Bind-space metres, the body's own, which the draw scales. */
export const wardenFlame = {
    /** How far the flames stand off the skin, `x`, and lift, `y`, in the
     *  body's metres; the noise's tongues a world metre, `z`, and how
     *  fast they rise, `w`, in metres a second. */
    shell: uniform(new Vector4(0.05, 0.03, 3, 1.6)),
    /** Where a flame burns: the noise over `x`, whole by `x + y`; the
     *  light per unit of the fire's colour, `z`; and the share the faces
     *  turned to the eye keep, `w`, so the flames stand at the outline. */
    burn: uniform(new Vector4(0.48, 0.35, 1.5, 0.4)),
    /** The tongues' shape: `x` their width over their height, `y` how
     *  hard the light falls off the outline, `z` the heat at which a
     *  tongue's red tip turns to the core's orange, past which its middle
     *  goes to the centre's yellow. */
    form: uniform(new Vector3(0.35, 1.5, 0.4)),
    /** The neck's gap, so the eyes stay the brightest thing on the head:
     *  none within `x` of the middle, whole from `y`, between `z` and `w`
     *  high. */
    gap: uniform(new Vector4(0.2, 0.28, 1.38, 1.74)),
    /** Up close the flames thin, since a bark plate's flat edge shows
     *  through them: `z` of their light within `x` metres of the eye,
     *  whole from `y`. */
    near: uniform(new Vector3(2.5, 5, 0.35)),
    /** The band they burn in: from `x` up, whole by `y`, gone by `w` from
     *  `z`, and on the arms out to 0.55 m from the middle, gone by 0.8. */
    band: uniform(new Vector4(1.22, 1.32, 1.7, 1.76)),
};

/** The warden's flames' material, over the draw's own skinning. Only the
 *  warden's herd builds it, so no other kind compiles it. */
export function createWardenFlameMaterial(
    bones: DataTexture,
    spec: CreatureFile,
) {
    const { shell, burn, form, band, gap, near } = wardenFlame;
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
    });
    //  Added light takes no fog blend: three's blend toward the fog's
    //  colour lays fog over every unlit fragment of the shell, the kneel's
    //  whole body included, on top of the body's own fog.
    //  ponytail: no fog at all on the flames, since the engine's fog share
    //  (`readSceneFogFactor`) is not exported to games; exporting it lets
    //  the flames dim in fog as the engine's glow sprites do.
    material.fog = false;
    material.name = `${spec.kind} flame`;
    const { skin, normal } = createSkinning(bones, {
        drawScale: spec.drawScale,
        inflate: vec2(shell.x, shell.y),
    });
    material.positionNode = skin();
    const state = record(shadeRecords.state);
    const spark = record(shadeRecords.spark);
    const paint = attribute("color", "vec4") as unknown as Node<"vec4">;
    const bind = positionGeometry;
    //  The skull's face and the chest's hollow keep their own fire: off
    //  the head below its antlers' roots, and off the hollow's walls.
    const head = smoothstep(0.3, 0.7, paint.z);
    const offFace = float(1).sub(
        head.mul(float(1).sub(smoothstep(1.66, 1.7, bind.y))),
    );
    const offHollow = float(1).sub(smoothstep(0.3, 0.7, paint.y));
    const inBand = smoothstep(band.x, band.y, bind.y)
        .mul(float(1).sub(smoothstep(band.z, band.w, bind.y)))
        .mul(float(1).sub(smoothstep(0.55, 0.8, abs(bind.x))));
    const offNeck = float(1).sub(
        float(1)
            .sub(smoothstep(gap.x, gap.y, abs(bind.x)))
            .mul(smoothstep(gap.z, gap.z.add(0.05), bind.y))
            .mul(float(1).sub(smoothstep(gap.w, gap.w.add(0.05), bind.y))),
    );
    const close = mix(
        near.z,
        float(1),
        smoothstep(near.x, near.y, positionWorld.sub(cameraPosition).length()),
    );
    //  A fire's noise rising through the world, stretched up, so its
    //  tongues stand upright whichever way a bark plate faces, never
    //  looping.
    const world = positionWorld.mul(shell.z);
    const rising = readSmokeFractal(
        vec3(
            world.x,
            world.y
                .mul(form.x)
                .sub(gameTime.mul(shell.w).mul(shell.z).mul(form.x)),
            world.z.add(gameTime.mul(0.17)),
        ),
    ).toVar();
    const tongue = smoothstep(burn.x, burn.x.add(burn.y), rising);
    //  How hot inside a tongue: red at its tips, orange through it, yellow
    //  at its middle.
    const heat = smoothstep(burn.x, float(1), rising);
    //  Most at the outline, where the flames stand clear of the body.
    const facing = normal.dot(positionViewDirection).abs();
    const outline = mix(burn.w, float(1), float(1).sub(facing).pow(form.y));
    //  Out once the kneel settles, as the seams are, and with a death.
    const burning = spec.coal
        ? smoothstep(spec.coal.light, spec.coal.full, spark.w)
        : float(1);
    const alive = float(1).sub(smoothstep(0, 0.05, state.z));
    //  Only on the near side of the line: in the Deep's graded air added
    //  light reads as grey patches, not fire, so the Heart's guardian
    //  keeps its seams alone. The line as a circle round the Pine, gone by
    //  the line itself.
    const feet = record(shadeRecords.place);
    const fromPine = vec2(feet.x, feet.z)
        .sub(vec2(pinePosition.x, pinePosition.z))
        .length();
    const inWoods = float(1).sub(
        smoothstep(lineRadius - 10, lineRadius, fromPine),
    );
    //  By day they fade as the skull's cracks do.
    const byNight = smoothstep(
        0.6,
        0.95,
        inverseExposure.mul(nightScreenExposure),
    );
    const lip = readHuedFire(ashenGlowColours.lip, spec.glowHue);
    const core = readHuedFire(ashenGlowColours.core, spec.glowHue);
    const centre = readHuedFire(ashenGlowColours.centre, spec.glowHue);
    const hot = mix(
        mix(lip, core, smoothstep(0, form.z, heat)),
        centre,
        smoothstep(form.z, float(1), heat),
    );
    const fire = spec.coal ? readCoalFire(hot, spec.coal.tint, burning) : hot;
    material.colorNode = fire
        .mul(burn.z)
        .mul(tongue)
        .mul(outline)
        .mul(inBand)
        .mul(offFace)
        .mul(offHollow)
        .mul(offNeck)
        .mul(close)
        .mul(burning)
        .mul(alive)
        .mul(inWoods)
        .mul(byNight)
        .mul(inverseExposure.mul(nightScreenExposure));
    return material;
}
