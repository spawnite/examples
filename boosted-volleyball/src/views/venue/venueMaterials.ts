import { gameTime } from "@spawnite/engine/nodes";
import {
    AdditiveBlending,
    DataTexture,
    DoubleSide,
    FloatType,
    FrontSide,
    RepeatWrapping,
    RGBAFormat,
} from "three";
import {
    attribute,
    cameraPosition,
    cos,
    cross,
    dot,
    exp,
    float,
    floor,
    Fn,
    fract,
    If,
    length,
    max,
    min,
    mix,
    normalize,
    positionGeometry,
    select,
    sin,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
    vertexStage,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import { readSailOffset } from "./shoreSurf";
import { seaLevel, kitScale } from "../../arena/coast";
import { uplights, wheelHalosFrom } from "./venueLayout";
import { carShare, packTrain, roundSeconds, trainSteps } from "./coasterTrain";
import { fadeOut } from "../court/courtMaterials";
import {
    lobbyView,
    gradedGround,
    hazed,
    tone,
    hazeReach,
    readLight,
    readNoiseTile,
    measureEndHaze,
    measureEndLights,
    muted,
} from "../light/seasideLight";

//  The fair's materials. Each is unlit and works its colour out at the
//  corners, so a pixel costs an interpolated colour, and each moves its
//  corners from the game's clock.

type Float = Node<"float">;
type Vec3 = Node<"vec3">;

const readVec3 = (name: string) => attribute(name, "vec3") as unknown as Vec3;
const readVec4 = (name: string) =>
    attribute(name, "vec4") as unknown as Node<"vec4">;

/** What the screen shown sets: `uplit` is 1 where the ground lamps of
 *  `uplights` are on, and `quiet` is 1 where a ball is in play, which dims
 *  the lights behind either end so none stands behind a ball. */
export const screenLight = { uplit: uniform(0), quiet: uniform(1) };

/** How much of a light at `position` shows on the screen shown. */
function measureLitShare(position: Vec3) {
    return mix(
        float(1),
        measureEndLights(position).mul(0.76),
        screenLight.quiet,
    );
}

/** The lit trim's brightness against its own colour, so it blooms. */
const glowGain = 2.5;

/** The same two gusts reach the fair and the home palm. */
export function readWind(at: Vec3) {
    return sin(gameTime.mul(1.5).add(at.x.mul(0.21)).add(at.z.mul(0.17))).add(
        sin(gameTime.mul(3.7).add(at.x.mul(0.9)).sub(at.y.mul(0.7))).mul(0.4),
    );
}

/** Where a corner at `at` stands now by its piece's `drift`: swayed by the
 *  wind, bobbing and sailing. */
function moved(at: Vec3): Vec3 {
    const drift = readVec4("drift");
    const wind = readWind(at);
    const swell = sin(gameTime.mul(0.9).add(drift.w)).mul(drift.y);
    const sailed = readSailOffset(drift.w, drift.z);
    return at.add(
        vec3(
            wind.mul(drift.x).add(sailed),
            swell.add(wind.mul(drift.x).mul(0.35)),
            wind.mul(drift.x).mul(0.8),
        ),
    );
}

/** A matte surface's colour at a corner, with `extra` light added. */
function shade(
    position: Vec3,
    normal: Vec3,
    numbers: ArenaNumbers,
    extra: Vec3 = vec3(0, 0, 0),
) {
    const lit = muted(
        readVec3("color").mul(readLight(normal, position, numbers).add(extra)),
    );
    // At the wide edge, leave the first roofs warm and carry the
    // streets above them into the cooler haze behind the stands.
    const seen = Fn(() => {
        const color = hazed(lit, position).toVar();
        If(lobbyView.greaterThan(0.5), () => {
            const distance = length(position.sub(cameraPosition));
            const inland = smoothstep(28, 68, position.z).mul(
                smoothstep(128, 174, distance),
            );
            const roofs = mix(lit, tone("#e6a48a"), 0.32);
            const heights = mix(lit, tone("#d4b5cb"), 0.74);
            const town = mix(roofs, heights, smoothstep(205, 286, distance));
            color.assign(mix(color, town, inland));
        });
        return color;
    })();
    return vertexStage(gradedGround(seen));
}

/** How much of the haze the far lights take: on the screens with a ball in
 *  play, most of it, so the town stays quiet behind a rally, and on the
 *  others less, so the hills' and the far shore's windows show through. */
const lightsHaze = mix(float(0.6), float(0.86), screenLight.quiet);

/** How far a glow carries through the haze, by the same rule. */
const glowsReach = mix(
    float(hazeReach * 4),
    float(hazeReach * 2.4),
    screenLight.quiet,
);

/** A lit surface's colour at a corner: less of the haze takes it, at most
 *  `most`, so the far lights stay lights, and `share` of its light is on. */
function shine(
    position: Vec3,
    most: number | Float = lightsHaze,
    share: Float = float(1),
) {
    return vertexStage(
        hazed(
            readVec3("color").mul(
                measureLitShare(position).mul(glowGain).mul(share),
            ) as unknown as Vec3,
            position,
            most,
        ),
    );
}

function kitMaterial(
    name: string,
    position: Vec3,
    color: Vec3 | ReturnType<typeof shade>,
    side: typeof FrontSide | typeof DoubleSide = FrontSide,
) {
    const material = new MeshBasicNodeMaterial({ fog: false, side });
    material.positionNode = position;
    material.colorNode = color as unknown as Vec3;
    material.name = name;
    return material;
}

/** The light the ground lamps throw on a corner at `at` facing `normal`, each fading to
 *  nothing at its reach, times `share`.
 *  A screen whose share is 0 skips the lamps in a branch, so the match
 *  pays for none of them. */
function readUplight(at: Vec3, normal: Vec3) {
    const share = screenLight.uplit;
    return Fn(() => {
        const sum = vec3(0, 0, 0).toVar();
        If(share.greaterThan(0), () => {
            let lit = vec3(0, 0, 0) as unknown as Vec3;
            for (const { x, y, z, reach, color } of uplights.lights) {
                const toLamp = vec3(x, y, z).sub(at);
                const distance = length(toLamp);
                const near = fadeOut(0, reach, distance);
                //  Wrapped, so a frond's far side and a leg's edge take some too.
                const facing = dot(normal, toLamp.div(distance))
                    .mul(0.5)
                    .add(0.5);
                lit = lit.add(
                    vec3(...color).mul(near.mul(near).mul(facing.mul(facing))),
                );
            }
            sum.assign(lit.mul(share));
        });
        return sum;
    })() as unknown as Vec3;
}

interface KitOptions {
    reducedMotion: boolean;
}

/** The fair keeps its modeled folds when the player turns off motion. */
export function createKitMaterials(
    numbers: ArenaNumbers,
    options?: KitOptions,
) {
    const at = options?.reducedMotion
        ? positionGeometry
        : moved(positionGeometry);
    const normal = readVec3("normal");
    const matte = shade(at, normal, numbers, readUplight(at, normal));
    return {
        matte: kitMaterial("Venue matte", at, matte),
        glow: kitMaterial("Venue glow", at, shine(at)),
        //  The kit's leaves are open surfaces, drawn from both sides.
        leaf: kitMaterial("Venue leaves", at, matte, DoubleSide),
    };
}

/** The swing rotates about its pivot. Road cars travel along x instead.
 *  The four turn values are speed, starting phase, car flag and half run. */
export function createTurningMaterials(
    numbers: ArenaNumbers,
    options?: KitOptions,
) {
    const own = positionGeometry as unknown as Vec3;
    const turn = readVec4("turn");
    const angle = options?.reducedMotion ? float(0) : gameTime.mul(turn.x);
    const aboutY = (v: Vec3, by: Float) =>
        vec3(
            v.x.mul(cos(by)).add(v.z.mul(sin(by))),
            v.y,
            v.z.mul(cos(by)).sub(v.x.mul(sin(by))),
        ) as unknown as Vec3;
    const isCar = turn.z.greaterThan(0.5);
    const share = fract(angle.div(turn.w.mul(2)).add(turn.y));
    const shown = smoothstep(0, 0.03, share).mul(fadeOut(0.97, 1, share));
    const driven = own
        .mul(shown)
        .add(vec3(share.mul(2).sub(1).mul(turn.w), 0, 0));
    const at = readVec3("pivot").add(
        select(isCar, driven, aboutY(own, angle)),
    ) as unknown as Vec3;
    const normal = select(
        isCar,
        readVec3("normal"),
        aboutY(readVec3("normal"), angle),
    ) as unknown as Vec3;
    return {
        matte: kitMaterial("Venue rides", at, shade(at, normal, numbers)),
        glow: kitMaterial("Venue rides' lights", at, shine(at)),
    };
}

/** The coaster's track as a texture of whole floats: half ones are 6 cm apart
 *  a hundred metres out. Not every device blends those by itself, so the
 *  shader does. */
function buildTrack() {
    const track = new DataTexture(
        packTrain(),
        trainSteps,
        2,
        RGBAFormat,
        FloatType,
    );
    track.wrapS = RepeatWrapping;
    track.needsUpdate = true;
    return track;
}

/** The train's, each corner held by `car`, its place in the train, in the
 *  frame of a coaster placed at `x`, `z` and turned by `yaw`. */
export function createTrainMaterials(
    numbers: ArenaNumbers,
    { x, z, yaw }: { x: number; z: number; yaw: number },
    options?: KitOptions,
) {
    const track = buildTrack();
    const car = attribute("car", "float") as unknown as Float;
    const texel = (column: Float, row: number) =>
        texture(
            track,
            vec2(column.add(0.5).div(trainSteps), row === 0 ? 0.25 : 0.75),
        ).level(float(0));
    /** The track at a share of the round, between its two nearest steps. */
    const sample = (share: Float, row: number) => {
        const steps = share.mul(trainSteps);
        const from = floor(steps);
        return mix(texel(from, row), texel(from.add(1), row), steps.sub(from));
    };
    const time = options?.reducedMotion
        ? float(0)
        : fract(gameTime.div(roundSeconds));
    const share = time.add(sample(time, 0).w).sub(car.mul(carShare)).toVar();
    const read = (by: number, row: number) =>
        sample(share.add(by), row).xyz as unknown as Vec3;
    const middle = read(0, 0).mul(kitScale);
    const along = normalize(
        read(carShare / 3, 0).sub(read(-carShare / 3, 0)),
    ) as unknown as Vec3;
    const side = normalize(cross(along, read(0, 1))) as unknown as Vec3;
    const up = cross(side, along) as unknown as Vec3;
    const own = positionGeometry as unknown as Vec3;
    const inCar = (v: Vec3) =>
        along.mul(v.x).add(up.mul(v.y)).add(side.mul(v.z)) as unknown as Vec3;
    const inWorld = (v: Vec3) =>
        vec3(
            v.x.mul(Math.cos(yaw)).add(v.z.mul(Math.sin(yaw))),
            v.y,
            v.z.mul(Math.cos(yaw)).sub(v.x.mul(Math.sin(yaw))),
        ) as unknown as Vec3;
    const at = inWorld(middle.add(inCar(own))).add(
        vec3(x, 0, z),
    ) as unknown as Vec3;
    const normal = inWorld(inCar(readVec3("normal")));
    return {
        track,
        matte: kitMaterial("Coaster train", at, shade(at, normal, numbers)),
        glow: kitMaterial("Coaster train's lights", at, shine(at)),
    };
}

function additive(name: string) {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
        side: DoubleSide,
    });
    material.name = name;
    return material;
}

/** A soft glow round each lamp, so a string of lamps glows where the frame
 *  has no bloom: a quad turned to the eye. In play a minimum width keeps
 *  the hill town lit. At home the wheel's bulbs keep their own sizes. `size` is its half
 *  width, metres, and `gain` how bright. The wheel's go round by `orbit`. */
export function createHaloMaterial(
    gain: number,
    options?: KitOptions & { home?: boolean },
) {
    const home = options?.home;
    const material = additive("Venue halos");
    const corner = positionGeometry.xy;
    const size = attribute("size", "float") as unknown as Float;
    const orbit = readVec4("orbit");
    const angle = options?.reducedMotion
        ? orbit.y
        : orbit.y.add(gameTime.mul(orbit.w));
    const round = cos(angle).mul(orbit.x);
    const anchor = readVec3("at");
    const at = (options?.reducedMotion ? anchor : moved(anchor)).add(
        vec3(
            round.mul(cos(orbit.z)),
            sin(angle).mul(orbit.x),
            round.mul(sin(orbit.z)).negate(),
        ),
    ) as unknown as Vec3;
    const away = cameraPosition.sub(at);
    const distance = length(away);
    const toEye = away.div(distance) as unknown as Vec3;
    const right = normalize(cross(vec3(0, 1, 0), toEye)) as unknown as Vec3;
    const up = cross(toEye, right) as unknown as Vec3;
    // Keep the designed spacing around the rim. Only distant
    // fixed lights need a minimum width on the court.
    const half = home
        ? size
        : select(orbit.x.greaterThan(0), size, max(size, distance.mul(0.003)));
    material.positionNode = at
        .add(right.mul(corner.x.mul(half)))
        .add(up.mul(corner.y.mul(half)))
        .add(toEye.mul(min(size, 0.4))) as unknown as Vec3;
    //  Spread over the larger quad, a far lamp keeps its light.
    const kept = vertexStage(
        size.div(half).mul(size.div(half)).mul(0.8).add(0.2),
    );
    const inside = fadeOut(0, 1, length(corner));
    material.colorNode = readVec3("color")
        .mul(inside.mul(inside).mul(inside.mul(0.6).add(0.4)))
        .mul(kept)
        .mul(
            vertexStage(
                exp(distance.div(glowsReach).negate())
                    .mul(float(1).sub(measureEndHaze(at)))
                    .mul(measureLitShare(at))
                    .mul(
                        home
                            ? float(1)
                            : select(
                                  orbit.x.greaterThan(0),
                                  smoothstep(...wheelHalosFrom, at.y),
                                  float(1),
                              ),
                    ),
            ),
        )
        .mul(gain) as unknown as Vec3;
    return material;
}

/** A lamp's beams, each corner turning about its `pivot` at the speed in
 *  `turn`'s x and drawn `stretch` times its size in the file. Its colour is added light that thins where the cone's side
 *  is seen edge on, so the beam's edge is soft. */
export function createBeamMaterial(
    gain: number,
    stretch: number,
    options?: KitOptions,
) {
    const material = additive("Venue beams");
    const angle = options?.reducedMotion
        ? float(0)
        : gameTime.mul(readVec4("turn").x);
    const aboutY = (v: Vec3) =>
        vec3(
            v.x.mul(cos(angle)).add(v.z.mul(sin(angle))),
            v.y,
            v.z.mul(cos(angle)).sub(v.x.mul(sin(angle))),
        ) as unknown as Vec3;
    const at = readVec3("pivot").add(
        aboutY(positionGeometry.mul(stretch)),
    ) as unknown as Vec3;
    material.positionNode = at;
    const away = cameraPosition.sub(at);
    const distance = length(away);
    const facing = dot(aboutY(readVec3("normal")), away.div(distance)).abs();
    //  A beam that sweeps over the eye fades first, rather than wash the
    //  frame, and its facing is cubed, so a cone's sides thin out softly
    //  before its outline.
    material.colorNode = vertexStage(
        readVec3("color")
            .mul(exp(distance.div(-hazeReach * 2.4)))
            .mul(smoothstep(25, 90, distance))
            .mul(gain),
    ).mul(facing.mul(facing).mul(facing)) as unknown as Vec3;
    return material;
}

/** The lights' streaks on the sea: for each light near the water, a long
 *  quad on the surface from under the light toward the eye, broken by the
 *  waves. */
export function createStreakMaterial(options?: KitOptions) {
    const material = additive("Venue streaks");
    const corner = positionGeometry.xy;
    const size = attribute("size", "float") as unknown as Float;
    const anchor = readVec3("at");
    const at = options?.reducedMotion ? anchor : moved(anchor);
    const toEye = vec2(cameraPosition.x.sub(at.x), cameraPosition.z.sub(at.z));
    const distance = max(length(toEye), 1);
    const dir = toEye.div(distance);
    const above = max(cameraPosition.y.sub(seaLevel), 0.5);
    const height = max(at.y.sub(seaLevel), 0.3);
    //  Where a flat sea would mirror the light, from its foot: the waves
    //  draw that out toward the eye and back.
    const mirror = distance.mul(height).div(height.add(above));
    const from = mirror.mul(0.35);
    //  Capped by its fixture's reach, so a high lamp far out throws no
    //  column up the sea.
    const reach = attribute("reach", "float") as unknown as Float;
    const to = min(
        min(mirror.mul(1.9).add(6), distance.mul(0.94)),
        from.add(reach),
    );
    const t = corner.y.mul(0.5).add(0.5);
    const along = mix(from, to, t);
    //  Never wider than its glow, which keeps a pixel's width far off.
    const half = max(size.mul(0.8), distance.mul(0.003));
    material.positionNode = vec3(
        at.x.add(dir.x.mul(along)).sub(dir.y.mul(corner.x.mul(half))),
        seaLevel + 0.05,
        at.z.add(dir.y.mul(along)).add(dir.x.mul(corner.x.mul(half))),
    ) as unknown as Vec3;
    const spot = vertexStage(
        vec2(
            dot(vec2(at.x, at.z), vec2(0.13, 0.19)).add(
                corner.x.mul(half).mul(0.05),
            ),
            along.mul(0.11),
        ),
    );
    const waves = texture(
        readNoiseTile(),
        options?.reducedMotion
            ? spot
            : spot.add(vec2(gameTime.mul(0.012), gameTime.mul(-0.05))),
    );
    const broken = smoothstep(
        0.36,
        0.68,
        waves.g.mul(0.7).add(waves.r.mul(0.3)),
    );
    const across = fadeOut(0.15, 1, corner.x.abs());
    const ends = smoothstep(0, 0.3, t).mul(fadeOut(0.45, 1, t));
    //  Never brighter than its lamp, which the end's dimming may hold back.
    const faded = vertexStage(
        fadeOut(300, 800, distance).mul(measureLitShare(at)),
    );
    material.colorNode = readVec3("color")
        .mul(across.mul(ends).mul(broken.mul(0.85).add(0.15)))
        .mul(faded)
        .mul(0.58) as unknown as Vec3;
    return material;
}
