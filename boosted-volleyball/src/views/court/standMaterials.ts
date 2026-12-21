import {
    abs,
    clamp,
    attribute,
    dot,
    float,
    fract,
    fwidth,
    length,
    max,
    mix,
    mx_noise_float,
    normalWorld,
    positionLocal,
    positionWorld,
    sign,
    smoothstep,
    step,
    uv,
    vec2,
    vec3,
} from "three/tsl";
import {
    MeshBasicNodeMaterial,
    MeshStandardNodeMaterial,
    type Node,
} from "three/webgpu";
import { fadeOut } from "./courtMaterials";
import { crowdDensity } from "./courtTuning";
import { afternoon, beachHaze, lobbyView, tone } from "../light/seasideLight";
import { lobbyLight } from "../light/lobbyLight";
import { matchLight } from "../light/matchLight";
import { placePavilion } from "../venue/FestivalRig";
import { measureEndStands } from "./standLayout";
import { shoulderWidth } from "./standGeometry";
import { surfaceMottle } from "./standBatch";

/** The floodlit sand's light on a face toward the court: how much it lifts
 *  it at the walkway, the metres up it fades over, and its warmth, the
 *  floods' on the sand. The stand takes a strong spill, so the court's
 *  light visibly reaches it, and the uprights' steel a faint one, so the
 *  posts beside a low ball's corner stay dark. */
interface Bounce {
    share: number;
    reach: number;
    tint: readonly [number, number, number];
}
export const standBounce: Bounce = {
    share: 0.8,
    reach: 9,
    tint: [1.3, 1, 0.7],
};
export const fittingBounce: Bounce = {
    share: 0.45,
    reach: 4.5,
    tint: [1.2, 1, 0.78],
};

/** Leave room for the glass and net in front of the sunlit wings.
 * Limit reflected light in play without bleaching the timber or shirts. */
function limitStandLight(color: Node<"vec3">, limit: number) {
    const brightness = dot(color, vec3(0.2126, 0.7152, 0.0722));
    const gain = float(limit).div(max(brightness, limit));
    return color.mul(mix(gain, float(1), lobbyView));
}

/** The stand: lit by the court's key where the mask lets it, with a faint
 *  glow of its own so the stand reads as a shape in the dark, and the tier
 *  lights' glow on top. */
export function createStandMaterial(
    { share, reach, tint }: Bounce,
    stand?: ReturnType<typeof measureEndStands>,
) {
    const mottled = stand !== undefined;
    const rail = stand?.quietTop ?? 0;
    const material = new MeshStandardNodeMaterial();
    material.roughnessNode = attribute("roughness", "float");
    const baked = attribute("color", "vec3") as unknown as Node<"vec3">;
    const glow = attribute("glow", "float") as unknown as Node<"float">;
    const phase = attribute("step", "float") as unknown as Node<"float">;
    //  The floodlit sand's light on the faces toward the court, from
    //  the walkway up.
    const towardCourt = smoothstep(
        0.5,
        0.9,
        normalWorld.x.mul(sign(positionWorld.x)).negate(),
    );
    const bounce = vec3(...tint).mul(
        fadeOut(0, reach, positionWorld.y).mul(towardCourt).mul(share),
    );
    //  Each step's inner corner in shade, lighter up its face, and a
    //  little variation across the boards and plaster.
    const grain = attribute<"vec4">("grain", "vec4");
    const mottle = grain.w;
    // The walkway is the only mottled top at sand level. Fade out
    // the joints between 40 cm boards before they crowd into a pixel.
    const plank = abs(positionWorld.x).mul(2.5);
    const seam = fadeOut(0.008, 0.045, abs(fract(plank).sub(0.5)));
    const joint = mottled
        ? seam
              .mul(fadeOut(0.04, 0.3, fwidth(plank)))
              .mul(fadeOut(0.04, 0.1, positionWorld.y))
              .mul(step(0.9, normalWorld.y))
              .mul(step(0.01, mottle))
        : float(0);
    const shaded = baked
        .mul(joint.mul(0.33).oneMinus())
        .mul(mix(float(0.32), float(1), smoothstep(0, 0.55, phase)))
        .mul(
            mottled
                ? float(1).add(mx_noise_float(grain.xyz).mul(mottle))
                : float(1),
        );
    // The frame catches the bounce. Shade the arcade below the
    // seats without touching the uprights or the daylight stream.
    const underRail = mottled
        ? mix(
              float(0.81),
              float(1),
              smoothstep(rail - 0.4, rail + 0.6, positionWorld.y),
          )
        : float(1);
    const color = shaded.mul(vec3(1).add(bounce)).mul(underRail);
    // The court lights still shade the match. In the lobby the
    // prelit stream already carries the key and bounce.
    const light = attribute<"vec3">("beachLight", "vec3");
    material.colorNode = color.mul(afternoon.oneMinus());
    // Under the canopy a player looks into shade at either end. Keep
    // a trace of the low sun on the steps and let the sky fill both
    // stands equally. Home looks in from the open side of the stand.
    const covered = vec3(...lobbyLight.sky.linear)
        .mul(0.72)
        .add(tone(matchLight.flood.color).mul(0.18));
    // The deck and back wall span the whole stand. Both corners
    // lie in sun, so mask the baked light at the pixel being drawn.
    let canopyShade: Node<"float"> = float(1);
    let exposure: Node<"float"> = float(0.04);
    if (stand) {
        const { lip, wall } = placePavilion(stand);
        // The central sail shades the ball lane, including the rail in
        // front of the first row. Let the sun back in towards the stairs.
        canopyShade = mix(
            float(0.68),
            float(1),
            smoothstep(
                stand.middle.half * 0.8,
                stand.middle.half * 1.6,
                abs(positionWorld.z),
            ),
        );
        const shoulder = clamp(
            abs(positionWorld.z)
                .sub(stand.total / 2 - shoulderWidth)
                .div(shoulderWidth),
            0,
            1,
        );
        const open = clamp(
            float(wall)
                .sub(abs(positionWorld.x))
                .div(wall - lip),
            0,
            1,
        );
        const gain = mix(
            float(0.14),
            float(0.44),
            smoothstep(rail - 0.65, rail, positionWorld.y),
        );
        exposure = exposure.add(max(shoulder, open).mul(gain));
    }
    const seen = mix(covered, light, mix(exposure, float(1), lobbyView));
    // The walkway and the plaster share the shade at ground
    // level. The deck shades the plaster directly beneath it.
    const recess = mottled ? smoothstep(0.01, surfaceMottle, mottle) : float(0);
    const shelter = smoothstep(rail - 4.5, rail - 0.48, positionWorld.y);
    const shadow = recess.mul(shelter.mul(0.81).add(0.09)).oneMinus();
    const day = beachHaze(
        shaded
            .mul(seen.add(glow))
            .mul(shadow)
            .mul(mix(canopyShade, float(1), lobbyView)),
        positionWorld,
    );
    material.emissiveNode = mix(
        shaded
            .mul(glow)
            .mul(mottled ? 0.02 : 1)
            .add(color.mul(0.2)),
        limitStandLight(day, stand ? 0.24 : 0.15),
        afternoon,
    );
    material.name = "End stand";
    return material;
}

/** One spectator's card: a head and cap above a pair of
 *  shoulders, drawn in the card's square and cut out, in its seat's shirt
 *  and skin. A seat above the crowd's density draws nothing. */
export function createCrowdMaterial(middle: number) {
    const shirt = attribute("crowdShirt", "vec3") as unknown as Node<"vec3">;
    const skin = attribute("crowdSkin", "vec3") as unknown as Node<"vec3">;
    const rank = attribute("crowdRank", "float") as unknown as Node<"float">;
    const shown = step(rank, crowdDensity);
    const p = uv();
    // A seated figure, from the waist to the cap. Overlap the neck
    // and shoulders so even a distant head stays on its shirt.
    const pose = fract(rank.mul(271));
    // A fan leans from the waist. Keep the hand and cap in the same
    // frame as the head, and leave room at the card edge for the wave.
    const lean = fract(pose.mul(13)).sub(0.5).mul(0.16);
    const side = mix(p.x, p.x.oneMinus(), step(0.5, pose)).add(lean.mul(p.y));
    const head = length(vec2(side.sub(0.48), p.y.sub(0.69).mul(1.24)));
    const isHead = fadeOut(0.202, 0.225, head);
    const neck = fadeOut(0.082, 0.11, abs(side.sub(0.48))).mul(
        fadeOut(0.56, 0.62, p.y),
    );
    const build = fract(pose.mul(17)).mul(0.23).add(0.91);
    const body = length(
        vec2(side.sub(0.5).mul(build), p.y.sub(0.12).mul(1.12)),
    );
    const isBody = fadeOut(0.398, 0.428, body);
    const material = new MeshBasicNodeMaterial({ alphaTest: 0.5 });
    // One in five raises a hand. The sleeve joins the arm behind
    // the shoulder. Turn down small details as faces fall below 5 px.
    const detail = fadeOut(0.07, 0.15, fwidth(p.x));
    const waving = step(0.8, fract(pose.mul(2)));
    const reach = side.sub(p.y.mul(0.4).add(0.54));
    const arm = fadeOut(0.043, 0.069, abs(reach))
        .mul(smoothstep(0.25, 0.32, p.y))
        .mul(fadeOut(0.81, 0.89, p.y))
        .mul(waving);
    const hand = fadeOut(
        0.074,
        0.095,
        length(vec2(side.sub(0.88), p.y.sub(0.855).mul(0.84))),
    ).mul(waving);
    const hasCap = step(0.75, fract(pose.mul(9)));
    const cap = fadeOut(0.218, 0.234, head)
        .mul(smoothstep(0.713, 0.75, p.y))
        .mul(hasCap);
    const brim = fadeOut(
        0.016,
        0.036,
        abs(p.y.sub(0.75).add(side.sub(0.48).mul(0.085))),
    )
        .mul(fadeOut(0.246, 0.276, abs(side.sub(0.428))))
        .mul(hasCap);
    const lens = vec2(abs(side.sub(0.48)).sub(0.062), p.y.sub(0.676).mul(1.65));
    const glasses = fadeOut(0.044, 0.063, length(lens))
        .mul(step(0.9, fract(pose.mul(11))))
        .mul(detail);
    const hairline = fract(pose.mul(7)).mul(0.11).add(0.714);
    const hair = smoothstep(
        0,
        0.036,
        p.y.sub(hairline).add(side.sub(0.48).abs().mul(0.28)),
    );
    const face = mix(skin, vec3(0.035, 0.024, 0.04), max(hair, glasses));
    const hat = max(cap, brim);
    const outline = max(max(isHead, hat), max(neck, isBody));
    const jersey = mix(
        shirt,
        skin.mul(0.54),
        neck.mul(smoothstep(0.395, 0.47, p.y)),
    );
    const person = mix(
        mix(jersey, face, isHead),
        mix(shirt.mul(1.42), vec3(0.72, 0.6, 0.44), step(0.65, pose)),
        hat,
    );
    const wave = max(arm, hand);
    const fabric = mix(person, skin, wave.mul(smoothstep(0.38, 0.44, p.y)));
    // Roll off the cheeks and shoulders toward the sides. The rim
    // always faces the sea, including behind the opposite end.
    const edge = mix(
        smoothstep(0.12, 0.4, body),
        smoothstep(0.055, 0.21, head),
        isHead,
    );
    const sea = mix(p.x, p.x.oneMinus(), step(0, positionWorld.x));
    const sun = edge.mul(smoothstep(0.32, 0.78, sea));
    const sky = vec3(...lobbyLight.sky.linear).mul(
        smoothstep(0.08, 0.78, p.y).mul(0.48).add(0.4),
    );
    const light = sky
        .mul(edge.mul(-0.3).add(1))
        .add(vec3(...lobbyLight.sun.linear).mul(sun.mul(0.62)));
    // The outer blocks catch a little more spill. Compress bright
    // shirts and let the same cool fill run across adjoining seats.
    const outer = step(middle, abs(positionWorld.z));
    const night = fabric
        .div(fabric.add(0.62))
        .mul(vec3(0.125, 0.142, 0.17))
        .mul(smoothstep(0.06, 0.83, p.y).mul(0.46).add(0.54))
        .add(vec3(0.026, 0.032, 0.051))
        .mul(outer.mul(0.89).add(1.05));
    // Keep individual shirts below the white panels of a passing ball.
    const daylight = fabric.mul(light);
    const shaded = daylight
        .div(daylight.add(0.62))
        .mul(outer.mul(0.21).add(0.28))
        .add(vec3(0.022, 0.026, 0.037));
    const crowd = mix(shaded, daylight, lobbyView);
    material.colorNode = mix(
        night,
        limitStandLight(beachHaze(crowd, positionWorld), 0.24),
        afternoon,
    );
    material.opacityNode = max(outline, wave);
    //  Folded to nothing above the density, so the draw skips its pixels.
    material.positionNode = positionLocal.mul(shown);
    material.name = "Crowd";
    return material;
}
