import { setFixedAnisotropy } from "@spawnite/engine";
import {
    Color,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
    RGBAFormat,
    Vector3,
} from "three";
import {
    cameraPosition,
    clamp,
    dot,
    exp,
    exp2,
    float,
    Fn,
    If,
    length,
    max,
    mix,
    normalize,
    pow,
    smoothstep,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import hour from "./beachLighting.json";
import { seaSide } from "../../arena/coast";
import { matchView } from "../court/courtTuning";
import { fadeOut } from "../court/courtMaterials";
import { type GlowRecord, pickShoreLamps } from "./glowRule";
import { matchLight } from "./matchLight";
import { SceneWhere } from "../venue/sceneDetail";
import { lobbyLight } from "./lobbyLight";
import { VenueScreen } from "../venue/venueScreens";

//  The shared light outside the court, at golden hour or blue hour: the
//  sky's colour by direction, a low rose light from the sunset over the
//  sea, the court's fill spilling past its walls, and the violet
//  haze over the bay. The sky, the ground, the sea and the fair all read
//  it here, so they stay one place. None of it
//  reads the scene's lights: it is a few sums a vertex or a pixel.

/** A hex colour as a linear node. */
export function tone(hex: string) {
    const c = new Color(hex);
    return vec3(c.r, c.g, c.b);
}

type Vec3 = Node<"vec3">;

/** Sunlight on the venue and the separate floor treatment in the lobby. */
export const afternoon = uniform(matchLight.sunlit ? 1 : 0);
export const lobbyView = uniform(0);
/** The sun disk and the far sand as seen from the Home stage. */
export const beachView = uniform(0);
const hasShoreLamps = uniform(0);
const shoreLamps = Array.from({ length: 4 }, () => ({
    at: uniform(new Vector3()),
    light: uniform(new Vector3()),
}));
let fixtures: readonly GlowRecord<VenueScreen>[] = [];
let shown = VenueScreen.Match;
let place = SceneWhere.Match;

/** The venue can finish loading before or after the page changes. */
export function setShoreLamps(records: readonly GlowRecord<VenueScreen>[]) {
    fixtures = records;
    showShoreLight(shown, place);
}

/** A live court keeps the darker horizon behind the ball. Only the
 *  home and course draw long streaks. Setup looks over the boards.
 *  A player back at home sees the lit pier even as the match runs. */
export function showShoreLight(screen: VenueScreen, where: SceneWhere) {
    matchView.value = where === SceneWhere.Match ? 1 : 0;
    shown = screen;
    beachView.value = screen === VenueScreen.Home ? 1 : 0;
    place = where;
    lobbyView.value = where === SceneWhere.Lobby ? 1 : 0;
    afternoon.value = matchLight.sunlit ? 1 : lobbyView.value;
    const lamps =
        where === SceneWhere.Match ? [] : pickShoreLamps(fixtures, screen);
    hasShoreLamps.value = lamps.length > 0 ? 1 : 0;
    shoreLamps.forEach(({ at, light }, index) => {
        const lamp = lamps[index];
        if (!lamp) {
            light.value.setScalar(0);
            return;
        }
        at.value.set(lamp.x, lamp.y, lamp.z);
        light.value.fromArray(lamp.color);
    });
}

/** Each streak follows its lamp's bearing through its mirror point.
 *  The water breaks it up with its own ripples. */
export function readLampStreaks(position: Vec3): Vec3 {
    return Fn(() => {
        const light = vec3(0, 0, 0).toVar();
        If(hasShoreLamps.greaterThan(0.5), () => {
            light.assign(sumLampStreaks(position));
        });
        return light;
    })();
}

function sumLampStreaks(position: Vec3): Vec3 {
    const offset = position.xz.sub(cameraPosition.xz);
    const eye = max(length(offset), 0.01);
    const ray = offset.div(eye);
    const above = max(cameraPosition.y.sub(position.y), 0.5);
    let light: Vec3 = vec3(0, 0, 0);
    for (const lamp of shoreLamps) {
        const toward = lamp.at.xz.sub(cameraPosition.xz);
        const along = dot(toward, ray);
        const across = toward.x.mul(ray.y).sub(toward.y.mul(ray.x)).abs();
        // The lobby's short rollers spread the moving glints wider.
        const width = max(
            along.mul(mix(float(0.009), float(0.017), afternoon)),
            0.6,
        );
        const height = max(lamp.at.y.sub(position.y), 0.3);
        const mirror = along.mul(above).div(above.add(height));
        const path = fadeOut(0, width, across)
            .mul(smoothstep(0, 4, along.sub(eye)))
            .mul(
                fadeOut(
                    mix(float(12), float(3), afternoon),
                    mix(float(65), float(25), afternoon),
                    eye.sub(mirror).abs(),
                ),
            );
        light = light.add(lamp.light.mul(path));
    }
    // Keep bright glints amber through the display's tone curve.
    return light.mul(mix(vec3(1), vec3(0.78, 0.33, 0.085), afternoon));
}

/** Light from the near rail reaches the hut, the legs and the sand.
 *  Only add this to materials that do not already call readLight. */
export function readRailLight(normal: Vec3, position: Vec3): Vec3 {
    const { rail } = lobbyLight;
    if (!rail.enabled) return vec3(0, 0, 0);
    const toLamp = vec3(...rail.position).sub(position);
    const facing = max(dot(normal, normalize(toLamp)), 0);
    const near = fadeOut(0, 12, length(toLamp)).mul(3.5);
    const pool = fadeOut(30, 38, length(toLamp.xz)).mul(rail.pool);
    return tone(rail.color).mul(near.add(pool)).mul(facing).mul(afternoon);
}

/** Sun glitter along the bearing of the low sun. The vertical
 * spread comes from the range of small slopes on the wet surface.
 * Incoming points away from the eye. Sparkle is local noise in [0,1]. */
export function readSunPath(incoming: Vec3, sparkle: Node<"float">): Vec3 {
    const [x, , z] = lobbyLight.sun.direction;
    const forward = normalize(vec2(x, z));
    const along = dot(incoming.xz, forward);
    const across = incoming.x
        .mul(forward.y)
        .sub(incoming.z.mul(forward.x))
        .abs();
    const width = incoming.y.abs().mul(0.08).add(0.011);
    const gap = across.div(width);
    const glitter = smoothstep(0.38, 0.74, sparkle);
    // Spread the warm fringe over more slopes than the few small
    // facets facing the sun. Keep their peaks below the white foam.
    const center = fadeOut(0.0, 1.15, gap);
    const fringe = fadeOut(0.0, 3.2, gap);
    return vec3(1.05, 0.22, 0.015)
        .mul(fringe)
        .add(vec3(2.25, 0.58, 0.04).mul(center).mul(glitter))
        .mul(glitter.mul(0.99).add(0.12))
        .mul(smoothstep(0.85, 0.96, along));
}

/** The same sun lights the sand, the car and the water. The horizon
 *  takes its warm color over the sea, even where a wave hides the sun. */
export function readAfternoonSky(dir: Vec3): Vec3 {
    const toward = max(dot(dir, sunset), 0);
    // Keep the peach bank close to the sea. Above the stands
    // the ball meets the same quiet blue over both ends.
    const sea = smoothstep(-0.25, 0.85, dir.z.mul(seaSide));
    const horizon = mix(
        tone(lobbyLight.sky.air),
        tone(lobbyLight.horizon),
        sea,
    );
    const low = mix(
        horizon,
        tone(lobbyLight.sun.color),
        pow(toward, 12).mul(0.34),
    );
    const clear = mix(
        tone(lobbyLight.zenith),
        tone(hour.court.zenith),
        matchView,
    );
    const middle = mix(
        clear,
        tone(lobbyLight.sky.air),
        mix(float(0.22), float(0.15), matchView),
    );
    const bank = mix(
        low,
        tone(lobbyLight.horizon).mul(1.75),
        matchView.mul(sea).mul(0.68),
    );
    const sky = mix(bank, middle, smoothstep(0, 0.24, dir.y));
    // The low glow sits to the sea side of the stands, well off
    // the axis of a serve. Keep the centre soft behind an aerial.
    const glare = pow(toward, 125)
        .mul(0.32)
        .add(pow(toward, 670).mul(0.6))
        .add(pow(toward, 3100).mul(0.68));
    return mix(sky, clear, smoothstep(0.19, 0.69, dir.y)).add(
        vec3(1, 0.52, 0.19).mul(glare).mul(matchView),
    );
}

/** Air takes the color of the open sky, without the disc or its glare. */
export function readSky(dir: Vec3, isHaze = false): Vec3 {
    const evening = isHaze ? tone(lobbyLight.sky.air) : readAfternoonSky(dir);
    if (matchLight.sunlit) return evening;
    return Fn(() => {
        const color = vec3(0).toVar();
        If(afternoon.greaterThan(0.5), () => {
            color.assign(evening);
        }).Else(() => {
            color.assign(readNightSky(dir));
        });
        return color;
    })();
}

/** Blue hour over the court, with the last sunlight out to sea. */
function readNightSky(dir: Vec3): Vec3 {
    const up = max(dir.y, 0);
    const flat = normalize(vec2(dir.x, dir.z.mul(seaSide)).add(vec2(1e-5, 0)));
    const toSun = mix(dot(flat, vec2(0.12, 0.993)), flat.y, matchView);
    const band = smoothstep(0.58, 0.97, toSun);
    let color: Vec3 = mix(
        tone("#8487bd"),
        tone("#656fb0"),
        smoothstep(0, 0.13, up),
    );
    //  Over the hills the pale strip stands higher, so they end against it.
    const lifted = smoothstep(0.5, 0.9, toSun.negate()).mul(0.07);
    color = mix(color, tone("#343f82"), smoothstep(0.1, 0.36, up.sub(lifted)));
    color = mix(color, tone("#1a2152"), smoothstep(0.34, 0.85, up));
    //  Over the sea the low sky is violet, then rose, then peach.
    color = mix(
        color,
        tone("#6a4f8e"),
        fadeOut(0.1, 0.33, up).mul(band).mul(0.8),
    );
    color = mix(
        color,
        tone("#c0607f"),
        fadeOut(0.03, 0.17, up).mul(band).mul(0.8),
    );
    color = mix(
        color,
        tone("#f3a06a"),
        fadeOut(0, 0.075, up).mul(band).mul(band).mul(0.85),
    );
    // Only the low sky carries the afterglow. Keep a dark flight path
    // and the same horizon behind the two ends at either hour.
    return mix(
        color,
        mix(
            tone(matchLight.horizon),
            tone(matchLight.seaGlow),
            smoothstep(0.15, 0.9, flat.y),
        ),
        fadeOut(0.02, 0.26, up).mul(matchView).mul(0.72),
    );
}

/** White water takes the low sky's tint at the same bearing on both
 *  sides of the moving waterline. */
export function readFoamLight(position: Vec3): Vec3 {
    const away = position.sub(cameraPosition);
    const low = normalize(vec3(away.x, length(away.xz).mul(0.06), away.z));
    return readSky(low)
        .mul(0.65)
        .add(vec3(0.22, 0.24, 0.32));
}

/** Metres over which the haze takes most of a thing's own colour, past the
 *  near band, which stands clear of it. */
export const hazeReach = 215;
const hazeFrom = 32;

/** What the haze leaves of a thing's own light, lamps too: the court is the
 *  brightest place in the frame, and the value curve takes this further. */
const ownLight = 0.96;

/** `color` as a surface outside the court shows it behind play: a quarter
 *  of its pureness gone toward violet, and a little darker, so what stands past the walls reads
 *  as one quiet shape with its lamps on it. */
export function muted(color: Vec3): Vec3 {
    const bright = dot(color, vec3(0.2126, 0.7152, 0.0722));
    return mix(vec3(0.92, 0.94, 1.3).mul(bright), color, 0.75).mul(0.9);
}

/** How far `position` stands behind either end as the other end sees it, 0 to
 *  1: whole over the width seen behind the court and gone at twice that, so
 *  the world at the sides is let be. It rests on the place and not on the
 *  eye, so no view makes it swim. */
function measureBehindEnd(position: Vec3): Node<"float"> {
    const out = position.x.abs();
    return smoothstep(46, 62, out).mul(
        fadeOut(0.4, 0.75, position.z.abs().div(out.add(30))),
    );
}

/** How much of a light behind either end is left, its window or its lamp: a
 *  quarter at the heights a ball is seen before, and most of it over them,
 *  where the houses' tops stand lit. */
export function measureEndLights(position: Vec3): Node<"float"> {
    return float(1).sub(
        measureBehindEnd(position).mul(
            fadeOut(17, 26, position.y).mul(0.6).add(0.15),
        ),
    );
}

/** How much the night haze past the court's ends takes of what stands at
 *  `position`: more with distance, more near the ground, where a low ball is
 *  seen before it, and less of the houses' tops, which stand over most play. */
export function measureEndHaze(position: Vec3): Node<"float"> {
    return smoothstep(46, 120, position.x.abs())
        .mul(0.24)
        .add(0.18)
        .add(fadeOut(5, 24, position.y).mul(0.27))
        .mul(float(1).sub(smoothstep(20, 32, position.y).mul(0.4)))
        .mul(measureBehindEnd(position));
}

/** The hill town and the farther painted slopes share one band of air. */
export const hillHaze = 0.5;

/** The first clear metres keep the foreground's blacks. Across
 * the beach the lookout takes 5% of the horizon and the pier up to 15%. */
export function beachHaze(color: Vec3, position: Vec3): Vec3 {
    const distance = length(position.sub(cameraPosition));
    const amount = smoothstep(22, 43, distance)
        .mul(0.055)
        .add(smoothstep(43, 245, distance).mul(0.095));
    return mix(color, tone(lobbyLight.horizon).mul(0.56), amount);
}

/** `color` at `position` as the eye sees it through the haze: faded toward
 *  the sky's horizon behind it, darker the nearer it stands, at most `most` of it, and past the ends
 *  toward the shaded horizon, so a ball stands out before them. */
export function hazed(
    color: Vec3,
    position: Vec3,
    most: number | Node<"float"> = 0.94,
): Vec3 {
    const away = position.sub(cameraPosition);
    const distance = length(away);
    const share = float(1)
        .sub(exp(max(distance.sub(hazeFrom), 0).div(-hazeReach)))
        .mul(most);
    //  The sky the haze takes its colour from: the horizon's, and for a
    //  point far below the eye a little higher, so the sea seen from high
    //  above takes the deep sky's blue while a low eye keeps the sunset's
    //  band along the horizon.
    const horizon = readSky(
        vec3(away.x, max(away.y.mul(-0.3), distance.mul(0.02)), away.z).div(
            distance,
        ),
        true,
    );
    //  In steps: dark just past the boardwalk, paler and bluer over the town, and
    //  the sky's own far out, so the fair, the town and the headlands part into
    //  three quiet bands.
    const air = horizon.mul(
        smoothstep(80, 180, distance)
            .mul(0.26)
            .add(0.5)
            .add(smoothstep(330, 520, distance).mul(0.24)),
    );
    const court = mix(
        mix(color.mul(ownLight), air, share),
        horizon.mul(0.42),
        measureEndHaze(position).mul(fadeOut(4, 24, cameraPosition.y)),
    );
    // The town beyond the stands is the first layer of the hills.
    // Carry their sky color through the old groves and roof silhouettes.
    const hillside = mix(
        beachHaze(color, position),
        tone(lobbyLight.sky.air),
        smoothstep(84, 184, distance).mul(hillHaze),
    );
    const aerial = smoothstep(4, 20, cameraPosition.y);
    const clear = mix(court, beachHaze(color, position), aerial.mul(0.38));
    return mix(
        clear,
        hillside,
        lobbyView.add(matchView.mul(aerial.oneMinus()).div(3)),
    );
}

/** The middle of the night outside, and how far darks sink and lights rise
 *  from it. */
const gradePivot = 0.16;
const gradeStrength = 0.36;

/** `color` with its darks sunk and its lights raised, its hue kept. The
 *  same grade applies to the sky and everything outside the court. */
export function graded(color: Vec3): Vec3 {
    if (matchLight.sunlit) return color;
    const bright = max(dot(color, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
    return color.mul(
        clamp(pow(bright.div(gradePivot), gradeStrength), 0.3, 1.45),
    );
}

/** Where a broad surface outside the court stops getting brighter, set so that
 *  it measured under the court's sand at its default tone. */
const broadest = 0.55;

/** `color` graded, its brightest held back softly, so a pale wall, a roof or the
 *  beach does not outshine the floor. Lamps, the sea and the sky are past it. */
export function gradedGround(color: Vec3): Vec3 {
    const full = graded(color);
    const bright = max(dot(full, vec3(0.2126, 0.7152, 0.0722)), 1e-4).div(
        broadest,
    );
    return full.div(float(1).add(bright.mul(bright)).sqrt());
}

/** Ray to the beach sun, including its elevation above the sea. */
export const sunset = vec3(...lobbyLight.sun.direction);

/** The sunset's way as a house at `position` takes it: beside the court it
 *  comes from farther along the beach, so each has a lit side and a dark one
 *  from the court, and past the ends straight in from the sea, so both towns'
 *  fronts are lit alike. */
function readSunset(position: Vec3): Vec3 {
    const beside = fadeOut(45, 75, position.x.abs());
    return normalize(vec3(beside.mul(0.75), 0.34, 0.8 * seaSide));
}

/** Light a surface outside the court takes: the sky from above, a little
 *  warm bounce from below, the sunset's low light on what faces the sea,
 *  and the court's fill near the walls on what faces the court. */
export function readLight(
    normal: Vec3,
    position: Vec3,
    { length: long, width }: ArenaNumbers,
): Vec3 {
    const ambient = mix(
        vec3(0.17, 0.16, 0.27),
        mix(
            vec3(0.39, 0.44, 0.74),
            tone(matchLight.skyFill).mul(1.25),
            matchView,
        ),
        normal.y.mul(0.5).add(0.5),
    );
    const dusk = max(dot(normal, readSunset(position)), 0);
    //  The nearest point of the court, at the height of the fill.
    const toCourt = vec3(
        clamp(position.x, -long / 2, long / 2),
        16,
        clamp(position.z, -width / 2, width / 2),
    ).sub(position);
    const away = length(vec2(toCourt.x, toCourt.z));
    const facing = max(dot(normal, normalize(toCourt)).mul(0.75).add(0.25), 0);
    const spill = float(1).div(away.div(11).mul(away.div(11)).add(1));
    // Carry the soft edge of the fill over the boards. The extra
    // reflected light is gone by the back of the first stand.
    const skirt = fadeOut(0, 14, away).mul(0.48);
    const wash = spill.mul(facing).mul(skirt.mul(matchView).add(1));
    const light = ambient
        .add(
            vec3(1.2, 0.83, 0.64)
                .mul(dusk)
                .mul(mix(float(1), float(0.52), matchView)),
        )
        .add(vec3(1.35, 1.07, 0.78).mul(wash));
    const { sun, sky, sand } = lobbyLight;
    const direct = max(dot(normal, sunset), 0);
    const bounce = exp2(max(position.y, 0).div(-sand.halfHeight));
    const fill = mix(
        vec3(...sand.linear).mul(bounce),
        vec3(...sky.linear),
        normal.y.mul(0.5).add(0.5),
    );
    const evening = max(fill, vec3(0.085))
        .add(vec3(...sun.linear).mul(direct))
        .add(readRailLight(normal, position))
        .add(tone(matchLight.flood.color).mul(wash).mul(matchView).mul(0.52));
    return matchLight.sunlit ? evening : mix(light, evening, afternoon);
}

/** Texels along each side of the tile below. */
const tileSize = 256;
let tile: DataTexture | undefined;

function hashLattice(x: number, y: number, seed: number) {
    const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return h - Math.floor(h);
}

/** Four octaves of value noise over the whole tile, from `cells` lattice
 *  points a side at the first. Each lattice point is hashed once and each
 *  texel's cell and blend once an octave, in the same arithmetic as a lookup
 *  per texel, so the bytes match. */
function layerNoise(cells: number, seed: number) {
    const field = new Float64Array(tileSize * tileSize);
    const cell = new Int32Array(tileSize);
    const blend = new Float64Array(tileSize);
    let share = 0.5;
    for (let octave = 0; octave < 4; octave++) {
        const count = cells << octave;
        const lattice = new Float64Array(count * count);
        for (let b = 0; b < count; b++)
            for (let a = 0; a < count; a++)
                lattice[b * count + a] = hashLattice(a, b, seed + octave);
        for (let x = 0; x < tileSize; x++) {
            const p = (x / tileSize) * count;
            const i = Math.floor(p);
            const t = p - i;
            cell[x] = i;
            blend[x] = t * t * t * (t * (t * 6 - 15) + 10);
        }
        for (let y = 0; y < tileSize; y++) {
            const iy = cell[y] ?? 0;
            const fy = blend[y] ?? 0;
            const near = (iy % count) * count;
            const far = ((iy + 1) % count) * count;
            for (let x = 0; x < tileSize; x++) {
                const ix = cell[x] ?? 0;
                const fx = blend[x] ?? 0;
                const left = ix % count;
                const right = (ix + 1) % count;
                const a = lattice[near + left] ?? 0;
                const b = lattice[near + right] ?? 0;
                const c = lattice[far + left] ?? 0;
                const d = lattice[far + right] ?? 0;
                const top = a + (b - a) * fx;
                const bottom = c + (d - c) * fx;
                const at = y * tileSize + x;
                const value = top + (bottom - top) * fy;
                field[at] = (field[at] ?? 0) + value * share;
            }
        }
        share /= 2;
    }
    const whole = 1 - share * 2;
    for (let at = 0; at < field.length; at++)
        field[at] = (field[at] ?? 0) / whole;
    return field;
}

/** A tile of smooth noise that repeats: red and green two fields of
 *  different grain, blue and alpha the slope of a third along x and y,
 *  0.5 for none. The sand, the sea, the clouds and the foam all read it,
 *  so the whole world outside costs one small texture. */
export function readNoiseTile() {
    if (tile) return tile;
    const coarse = layerNoise(4, 0);
    const fine = layerNoise(16, 20);
    const slope = layerNoise(8, 40);
    const read = (x: number, y: number) =>
        slope[
            ((y + tileSize) % tileSize) * tileSize + ((x + tileSize) % tileSize)
        ] ?? 0;
    const data = new Uint8Array(tileSize * tileSize * 4);
    for (let y = 0; y < tileSize; y++)
        for (let x = 0; x < tileSize; x++) {
            const slopeX = read(x + 1, y) - read(x - 1, y);
            const slopeY = read(x, y + 1) - read(x, y - 1);
            const texel = y * tileSize + x;
            const at = texel * 4;
            data[at] = (coarse[texel] ?? 0) * 255;
            data[at + 1] = (fine[texel] ?? 0) * 255;
            data[at + 2] = Math.min(Math.max(0.5 + slopeX * 4, 0), 1) * 255;
            data[at + 3] = Math.min(Math.max(0.5 + slopeY * 4, 0), 1) * 255;
        }
    tile = new DataTexture(data, tileSize, tileSize, RGBAFormat);
    tile.wrapS = tile.wrapT = RepeatWrapping;
    tile.magFilter = LinearFilter;
    tile.minFilter = LinearMipmapLinearFilter;
    tile.generateMipmaps = true;
    // ponytail: the sky and streaks share this tile with land and sea.
    // Keep 0.2.5's rate until they can declare decoration.
    setFixedAnisotropy(tile, 4);
    tile.needsUpdate = true;
    return tile;
}
