import { gameTime } from "@spawnite/engine/nodes";
import {
    abs,
    attribute,
    cameraPosition,
    clamp,
    cos,
    dot,
    float,
    fract,
    length,
    max,
    mix,
    min,
    normalize,
    positionLocal,
    positionWorld,
    pow,
    reflect,
    sin,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import models from "../../models.json";
import {
    dinghyHull,
    dinghyTravel,
    moorings,
    dinghies,
    pierDeck,
    seaLevel,
    seaSide,
} from "../../arena/coast";
import { fadeOut } from "../court/courtMaterials";
import {
    graded,
    gradedGround,
    hazed,
    readNoiseTile,
    readSky,
    readAfternoonSky,
    readFoamLight,
    readLampStreaks,
    readSunPath,
    sunset,
    tone,
} from "../light/seasideLight";
import { matchView } from "../court/courtTuning";
import { readSandRay } from "./sandRay";
import {
    garageView,
    readBeachPhase,
    readRagged,
    readSailOffset,
    readShallows,
    readRollerPhase,
    readWashHeight,
} from "./shoreSurf";

//  The sea reads the light the rest of the world
//  outside the court reads.

/** Keep both water programs warm through a change of arena or motion.
 * Only the distance offshore and the motion of the water and boats vary. */
export function createWaterMotion() {
    const motion = uniform(1);
    const boats = dinghies.map(({ x, size, readZ }) => ({
        x,
        size,
        readZ,
        z: uniform(0),
    }));
    return {
        motion,
        boats,
        update(numbers: ArenaNumbers, still: boolean) {
            motion.value = still ? 0 : 1;
            for (const boat of boats) boat.z.value = boat.readZ(numbers);
        },
    };
}

type WaterMotion = ReturnType<typeof createWaterMotion>;

/** Metres outside the hull at sea level. The two dinghies point
 * along +x, the two moored boats at Home along +z. The sloop and
 * launch taper follows the sections in sunset_boats.py. */
function readHullEdge(at: Node<"vec2">, water: WaterMotion, home: boolean) {
    const dinghy = ({ x, z, size }: WaterMotion["boats"][number]) => {
        const sailed = readSailOffset(float(x), float(dinghyTravel)).mul(
            water.motion,
        );
        const along = at.x
            .sub(x)
            .sub(sailed)
            .div(dinghyHull.halfLength * size);
        const u = clamp(along, -1, 1);
        const beam = u
            .mul(u.mul(1 - dinghyHull.taper).add(dinghyHull.taper))
            .oneMinus()
            .mul(dinghyHull.halfWidth * size);
        const end = abs(along)
            .sub(1)
            .mul(dinghyHull.halfLength * size);
        return max(end, abs(at.y.sub(z)).sub(beam));
    };
    let edge: Node<"float"> = float(100);
    for (const boat of water.boats) edge = min(edge, dinghy(boat));
    if (home) {
        edge = mix(edge, float(100), garageView);
        // The sides flare toward the deck. At sea level each hull is
        // about three quarters as wide as its full beam.
        const waterlineShare = 0.75;
        const moored = (name: keyof typeof moorings) => {
            const { x, z } = moorings[name];
            const { min: low, max: high } = models[`sunset-${name}`].bounds;
            const hullLength = high[2] - low[2];
            const beam = (high[0] - low[0]) * 0.5 * waterlineShare;
            const along = at.y.sub(z).div(hullLength).add(0.5);
            const side = pow(clamp(along, 0, 1), 3)
                .oneMinus()
                .mul(beam);
            return max(
                abs(along.sub(0.5)).sub(0.5).mul(hullLength),
                abs(at.x.sub(x)).sub(side),
            );
        };
        edge = min(edge, min(moored("sloop"), moored("launch")));
    }
    return edge;
}

/** Narrow contact under the rubbing strip and broken white water
 * just outside it. Reuse the surface chop so no two boats have the
 * same fringe, and let it disappear below pixel size in a long view. */
function readHullWater(
    at: Node<"vec2">,
    ripple: Node<"float">,
    water: WaterMotion,
    home: boolean,
) {
    const edge = readHullEdge(at, water, home);
    const shift = clamp(ripple, -1, 1);
    const shade = fadeOut(0.02, 0.73, edge.add(shift.mul(0.13))).mul(0.57);
    const rim = edge.sub(0.18).add(shift.mul(0.22));
    const foam = fadeOut(0.025, 0.16, abs(rim)).mul(
        smoothstep(-0.64, 0.34, shift),
    );
    return { shade, foam };
}

/** The bay from play. The court sees the breakers
 * from height, so only their crests need to survive on the coarse grid. */
export function createSeaMaterial(water: WaterMotion) {
    const at = positionWorld;
    const xz = vec2(at.x, at.z);
    const tile = readNoiseTile();
    const eye = length(at.sub(cameraPosition));
    const slope = (metres: number) =>
        texture(tile, xz.div(metres))
            //  A blurrier level of the tile: swells and no chop.
            .bias(float(2.5))
            .ba.sub(0.5)
            .mul(2);
    const small = slope(88);
    const large = slope(190);
    // Break the long rollers with the same short crossing chop as
    // Home. Use the existing foam sample for the small facets.
    const waves = small
        .mul(fadeOut(50, 190, eye).mul(0.04).add(0.004))
        .add(large.mul(fadeOut(120, 420, eye).mul(0.1).add(0.026)));
    //  Rollers: lines that come in, steepen and break near the beach, on
    //  the phase the beach's wash reads at the waterline.
    const offshore = attribute("offshore", "float") as unknown as Node<"float">;
    const seconds = gameTime.mul(water.motion);
    const ragged = readRagged(xz, seconds);
    const breaking = fadeOut(12, 30, offshore);
    const swelling = fadeOut(26, 62, offshore);
    const {
        crest,
        slope: tilt,
        shoreNoise,
    } = readBreaker({ at: xz, offshore, seconds });
    const chop = ragged.ba.sub(0.5).mul(fadeOut(80, 260, eye).mul(0.09));
    const normal = normalize(
        vec3(waves.x.add(chop.x), 1, waves.y.add(chop.y).add(tilt.mul(0.28))),
    );
    const toEye = normalize(cameraPosition.sub(at));
    const facing = clamp(dot(normal, toEye), 0, 1);
    const fresnel = pow(float(1).sub(facing), 4).mul(0.92).add(0.05);
    const bounced = reflect(toEye.negate(), normal);
    const mirrored = normalize(
        vec3(bounced.x, abs(bounced.y).add(0.015), bounced.z),
    );
    const depth = smoothstep(2, 60, offshore);
    const body = mix(tone("#25838a"), tone("#245875"), depth).mul(
        float(0.72).add(waves.y.add(waves.x).mul(0.8)),
    );
    let color: Node<"vec3"> = mix(body, readSky(mirrored), fresnel.mul(0.45));
    color = color.mul(
        float(1).sub(crest.mul(swelling).mul(ragged.g).mul(0.19)),
    );
    const froth = smoothstep(
        0.44,
        0.71,
        ragged.g.add(small.y.mul(0.44)).add(large.x.mul(0.24)),
    );
    //  Lace left behind the breakers, close to the beach.
    const lace = smoothstep(
        0.44,
        0.76,
        ragged.g.add(fadeOut(2, 12, offshore).mul(0.1)),
    ).mul(fadeOut(6, 18, offshore));
    const foam = clamp(
        pow(crest, 6).mul(froth).mul(breaking).add(lace.mul(0.24)),
        0,
        1,
    ).mul(0.43);
    color = mix(color, vec3(0.62, 0.7, 0.92), foam.mul(fadeOut(150, 420, eye)));
    // The shore rolls off bright reflections on the sand. Give the
    // water at the contact the same response or a straight seam shows
    // through each tongue of foam as it crosses between the meshes.
    color = mix(
        color,
        gradedGround(readShallows(shoreNoise)),
        fadeOut(0.08, 1.8, offshore).mul(fadeOut(60, 110, eye)),
    );
    const material = new MeshBasicNodeMaterial({ fog: false });
    // Reuse the bay's broken reflection and the shade around each
    // pile. Keep the court's sea mesh flat even as the foam moves.
    const path = readSunPath(toEye.negate(), ragged.g.add(small.x.mul(0.5)));
    const ripple = waves.x.mul(18).add(ragged.g.sub(0.5));
    const hull = readHullWater(
        xz,
        chop.x.mul(18).add(chop.y.mul(10)),
        water,
        false,
    );
    const shade = max(readPierShade(xz, ripple), hull.shade);
    color = mix(
        color,
        vec3(0.96, 1.07, 1.22),
        hull.foam.mul(fadeOut(70, 160, eye)),
    );
    material.colorNode = graded(
        // Keep the broken reflection visible through the distant
        // air. Without it, haze fills in the feet of the piles.
        hazed(color.add(path.mul(matchView).mul(0.65)), at, 0.32).mul(
            shade.oneMinus(),
        ),
    );
    material.name = "Sea";
    return material;
}

/** Six metres on average between crests. The phase at the foot is the one the
 * wash uses on land. Sample the same height field in both shaders. */
function readBreaker({
    at,
    offshore,
    seconds,
}: {
    at: Node<"vec2">;
    offshore: Node<"float">;
    seconds: Node<"float">;
}) {
    const shore = vec2(at.x, at.y.sub(offshore.mul(seaSide)));
    const ragged = readRagged(shore, seconds).level(float(0));
    // Break a long crest into smaller sections as it turns onto the
    // shallows. At zero depth its phase still matches the wash on land.
    const beachPhase = readBeachPhase(shore, ragged, seconds);
    // Stagger the long crests along the shore. Each group turns more
    // slowly than the tongues of water at its foot.
    const swell = readRollerPhase(shore, ragged, seconds).add(
        ragged.r.sub(0.5).mul(0.32),
    );
    // Shorten the distance between fronts in the shallows. Keep the
    // phase continuous at the sand and use its gradient for the normal.
    const shoal = offshore.mul(Math.PI / 8);
    const phase = mix(beachPhase, swell, smoothstep(0, 3.2, offshore))
        .add(offshore.div(6))
        .add(sin(shoal).mul(0.12));
    const turn = phase.sub(0.1).mul(2 * Math.PI);
    const crest = cos(turn).mul(0.5).add(0.5);
    const amplitude = smoothstep(0, 1.7, offshore)
        .mul(fadeOut(9, 20, offshore))
        .mul(smoothstep(0.25, 0.72, ragged.g).mul(0.22).add(0.06));
    return {
        // A low tongue of water crosses the last row as the swell
        // arrives. At the beach's 1:5 slope 3 cm moves the edge 15 cm.
        height: crest
            .mul(crest)
            .sub(0.375)
            .mul(amplitude)
            .add(
                readWashHeight(beachPhase, ragged.g).mul(
                    fadeOut(0, 1.7, abs(offshore)),
                ),
            ),
        slope: sin(turn)
            .mul(crest)
            .mul(amplitude)
            .mul(
                cos(shoal)
                    .mul(0.03 * Math.PI ** 2)
                    .add(Math.PI / 3),
            ),
        crest,
        shoreNoise: ragged,
    };
}

/** The pier hides the sky under its deck. The trestles in sunset_pier.py
 * are ten metres apart, with piles on either side. In the last 26 m the
 * ramp narrows and the spacing drops to 6.5 m. */
function readPierShade(at: Node<"vec2">, ripple?: Node<"float">) {
    const bearing = (pierDeck.turn * Math.PI) / 180;
    const axis = vec2(Math.cos(bearing), -Math.sin(bearing));
    const offset = at.sub(vec2(pierDeck.x, pierDeck.z));
    const along = dot(offset, axis).add(75);
    const cross = vec2(axis.y.negate(), axis.x);
    const side = dot(offset, cross);
    const across = abs(side);
    const ramp = smoothstep(-1, 0, along).oneMinus();
    const halfWidth = mix(5.13, 2.75, ramp);
    const pitch = mix(10, 6.5, ramp);
    const row = fract(along.div(pitch).add(0.5)).sub(0.5).mul(pitch);
    const foot = vec2(row, across.sub(halfWidth).sub(0.35));
    const pillar = fadeOut(0.24, 6, dot(foot, foot));
    const deck = fadeOut(-1, 5, across.sub(halfWidth));
    const span = smoothstep(-28, -25, along).mul(fadeOut(150, 154, along));
    const shade = span.mul(deck.mul(0.42).add(pillar.mul(0.39)));
    if (!ripple) return shade;

    // From a low eye the whole contact patch can fit in one pixel.
    // Reflect the court-facing piles in the next two metres of water.
    // Follow the ray to the row, then break the image up with the waves.
    const ray = at.sub(cameraPosition.xz);
    const run = max(dot(ray, cross), 1);
    const gap = side.negate().sub(halfWidth).sub(0.35);
    const ratio = gap.div(run);
    const depth = ratio.mul(cameraPosition.y.sub(seaLevel));
    const hit = along.add(dot(ray, axis).mul(ratio));
    const phase = hit.add(ripple.mul(smoothstep(0, 1, depth)));
    const distance = fract(phase.div(pitch).add(0.5)).sub(0.5).mul(pitch);
    const reflection = fadeOut(0.38, 1.25, abs(distance))
        .mul(smoothstep(-0.04, 0, depth))
        .mul(fadeOut(0.1, 2.6, depth))
        .mul(smoothstep(-26, -24, hit))
        .mul(fadeOut(150, 152, hit))
        .mul(smoothstep(1, 12, dot(ray, cross)));
    return max(shade, reflection.mul(0.78));
}

/** Afternoon breakers with a short sun path. The surface tips into the
 * blue sky on one side of a crest and shows the teal water on the other. */
export function createBayWater(water: WaterMotion) {
    const seconds = gameTime.mul(water.motion);
    const offshore = attribute("offshore", "float") as unknown as Node<"float">;
    const material = new MeshBasicNodeMaterial({ fog: false });
    const wave = readBreaker({ at: positionLocal.xz, offshore, seconds });
    material.positionNode = positionLocal.add(
        vec3(
            0,
            wave.height.mul(
                garageView
                    .mul(smoothstep(1, 5, offshore))
                    .mul(0.73)
                    .oneMinus(),
            ),
            0,
        ),
    );
    const at = positionWorld;
    const xz = at.xz;
    const { slope, crest } = readBreaker({ at: xz, offshore, seconds });
    const eye = cameraPosition.sub(at);
    const distance = length(eye);
    const incoming = normalize(eye.negate());
    const tile = readNoiseTile();
    const swell = texture(
        tile,
        xz.div(vec2(46, 23)).add(vec2(seconds.mul(0.009), seconds.mul(0.017))),
    );
    const chop = texture(
        tile,
        xz
            .div(vec2(9.5, 5.8))
            .add(vec2(seconds.mul(-0.027), seconds.mul(0.049))),
    );
    const close = fadeOut(25, 110, distance);
    // Cross the swell with shorter wind ripples. The long axis lies
    // across the view so the waves stay legible at a grazing angle.
    const wind = texture(
        tile,
        vec2(xz.x.mul(0.032).add(xz.y.mul(0.085)), xz.y.mul(0.21)).add(
            vec2(seconds.mul(0.022), seconds.mul(0.11)),
        ),
    );
    const ripples = swell.ba
        .sub(0.5)
        .mul(0.18)
        .add(wind.ba.sub(0.5).mul(0.09))
        .add(chop.ba.sub(0.5).mul(close.mul(0.075)));
    // The far swell flattens beyond the last breaking crest. Fade
    // the light on it at the same depth as the geometry, especially
    // when looking straight out to sea from the showroom.
    const shallows = fadeOut(9, 20, offshore);
    const normal = normalize(vec3(ripples.x, 1, ripples.y.sub(slope)));
    const reflected = reflect(incoming, normal);
    const sky = readAfternoonSky(reflected);
    const facing = clamp(dot(normal, incoming.negate()), 0, 1);
    const fresnel = pow(float(1).sub(facing), 5);
    const depth = smoothstep(0.5, 26, offshore);
    const body = mix(tone("#31828a"), tone("#3a6576"), depth).mul(
        swell.r.mul(0.6).add(0.52),
    );
    const reflectedShare = fresnel
        .mul(0.16)
        .add(0.034)
        .mul(smoothstep(-0.04, 0.12, reflected.y));
    // Only facets tilted at the sun catch its disc. The broad warm
    // horizon reflected by the other facets stays blue-green beneath.
    const glint = smoothstep(0.45, 0.74, wind.g.add(chop.a.sub(0.5)));
    const glitter = smoothstep(0.996, 0.9999, dot(reflected, sunset))
        .mul(glint)
        .mul(0.52);
    const path = readLampStreaks(at.add(vec3(0, 0, ripples.y.mul(3))))
        .mul(smoothstep(0.38, 0.69, wind.g.add(chop.a.sub(0.5).mul(0.6))))
        .mul(close)
        .mul(0.84);
    // Light passes through the thin lip and falls away on the steep face.
    const face = body.mul(slope.mul(1.18).add(wind.r.mul(0.32)).add(0.76)).add(
        tone("#56e7cb")
            .mul(smoothstep(0.72, 1, crest).mul(shallows))
            .mul(close)
            .mul(0.18),
    );
    // Short crests scatter the sun into a broken path. Keep it on
    // the sun's bearing even when the camera turns along the shore.
    const across = abs(incoming.x.mul(sunset.z).sub(incoming.z.mul(sunset.x)));
    const glints = fadeOut(0, 0.16, across)
        .mul(smoothstep(0.8, 0.96, dot(incoming.xz, sunset.xz)))
        .mul(smoothstep(0.51, 0.76, wind.g.add(chop.b.sub(0.5).mul(0.71))));
    const blue = mix(face, sky, reflectedShare)
        .mul(wind.a.sub(0.5).mul(0.43).add(1))
        .add(tone("#ffde96").mul(glitter))
        .add(vec3(2.4, 0.86, 0.22).mul(glints))
        .add(readSunPath(incoming, wind.g.add(chop.a.sub(0.5).mul(0.6))))
        .add(path);
    // Leave gaps between spilling patches. Thin the lace away from
    // the beach before the ripples shrink below a pixel.
    // At Home, blend in the wet sand's fixed rays to limit stretching.
    // Keep most of the world coordinates so the foam follows the wave.
    // The crest and its wind still carry the foam toward the beach.
    const { ray, parked } = readSandRay();
    const bubbles = texture(
        tile,
        mix(
            xz.div(vec2(2.7, 1.6)).add(chop.ba.mul(0.13)),
            ray
                .mul(vec2(9.5, 19))
                .add(vec2(seconds.mul(0.024), seconds.mul(0.1))),
            parked.mul(0.38),
        ),
    ).bias(float(-1));
    const spray = bubbles.b.sub(0.5).mul(parked);
    const froth = bubbles.g
        .add(spray.mul(0.27))
        .add(wind.g.sub(0.5).mul(0.46))
        .add(chop.a.sub(0.5).mul(0.33));
    const lip = crest
        .add(wind.g.sub(0.5).mul(0.13))
        .add(chop.g.sub(0.5).mul(0.08));
    // At the 1:5 shore the land mesh lies 2 cm below its nominal
    // height. Measure from the moving intersection, not the fixed row
    // at sea level. A raised wave can cover another 78 cm of sand.
    const depthAtFoot = offshore.add(at.y.sub(seaLevel - 0.02).mul(5));
    const lace = depthAtFoot
        .add(spray.mul(0.22))
        .add(chop.r.sub(0.5).mul(0.46))
        .add(wind.g.sub(0.5).mul(0.24));
    // Leave the long green face intact. Wind tears the white cap into
    // groups long enough to see across the bay at the lowest eye.
    const spilling = froth
        .add(swell.g.sub(0.5).mul(0.46))
        .add(bubbles.r.sub(0.5).mul(parked).mul(0.34));
    const curl = smoothstep(0.86, 1.03, lip)
        .mul(smoothstep(0.38, 0.64, spilling.add(swell.b.sub(0.5).mul(0.58))))
        .mul(smoothstep(0.48, 1, offshore))
        .mul(fadeOut(8, 19, offshore));
    // Pale bubbles pile up on the shoreward lip, thinning into
    // isolated flecks over the shadow on its seaward side.
    const edge = fadeOut(0.07, 0.29, lace).mul(
        smoothstep(0.18, 0.52, froth.add(fadeOut(0.03, 0.28, lace).mul(0.21))),
    );
    // An older broken line trails the advancing lip. Leave a strip
    // of open water between the two even at a low grazing angle.
    const trail = fadeOut(
        0.025,
        0.21,
        abs(lace.sub(0.87).add(swell.g.sub(0.5).mul(0.94))),
    ).mul(smoothstep(0.36, 0.66, froth));
    const foam = max(
        curl,
        max(edge, trail).mul(smoothstep(0.25, 0.61, spilling)),
    ).mul(fadeOut(28, 95, distance));
    const wash = mix(
        tone("#b87c57").mul(froth.mul(0.6).add(0.64)),
        blue,
        smoothstep(0.01, 0.68, lace.add(froth.mul(0.2))),
    );
    const white = readFoamLight(at)
        .mul(froth.mul(1.8).add(0.8))
        .add(vec3(1.12, 1.07, 1.14).mul(smoothstep(0.39, 0.64, froth)));
    // Far water takes the same warm horizon as the sky painting.
    const sea = mix(
        wash,
        tone("#ffad76"),
        smoothstep(28, 192, distance).mul(0.43),
    );
    // The low lens puts whole rows of offshore chop into one pixel.
    // Let them merge into the reflected sky. Break the nearest foam
    // along the shore, where the eye can still resolve individual caps.
    const rakes = wind.g.add(swell.b.sub(0.5).mul(0.7));
    const openWater = mix(
        tone("#238e94"),
        tone("#d89d8d"),
        smoothstep(12, 125, distance).mul(0.78),
    ).add(
        tone("#ffcf9a")
            .mul(smoothstep(0.54, 0.86, rakes))
            .mul(0.21)
            .mul(close),
    );
    const bay = mix(
        sea,
        openWater,
        garageView.mul(smoothstep(8, 45, distance).mul(0.49).add(0.45)),
    );
    const patches = smoothstep(0.39, 0.77, spilling.add(chop.b.sub(0.5)))
        .mul(fadeOut(9, 26, distance))
        .mul(0.36);
    const hull = readHullWater(
        xz,
        ripples.y.mul(9).add(chop.b.sub(0.5)),
        water,
        true,
    );
    material.colorNode = mix(
        bay.mul(max(readPierShade(xz), hull.shade).oneMinus()),
        white,
        max(
            foam.mul(mix(float(1), patches, garageView)),
            hull.foam.mul(fadeOut(70, 160, distance)).mul(0.79),
        ),
    );
    material.name = "Golden bay breakers";
    return material;
}
