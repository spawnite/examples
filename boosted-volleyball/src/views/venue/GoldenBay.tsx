import {
    setFixedAnisotropy,
    useImageTexture,
    WarmCopies,
} from "@spawnite/engine";
import { gameTime } from "@spawnite/engine/nodes";
import { useLiveReducedMotion } from "@spawnite/ui";
import { useEffect, useLayoutEffect, useMemo } from "react";
import {
    BufferGeometry,
    Float32BufferAttribute,
    PlaneGeometry,
    SRGBColorSpace,
    type Texture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
    cameraPosition,
    dot,
    float,
    length,
    max,
    min,
    mix,
    normalize,
    positionGeometry,
    positionLocal,
    positionWorld,
    pow,
    sin,
    smoothstep,
    texture,
    uv,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { SceneWhere } from "./sceneDetail";
import { useSceneWhere } from "./useSceneWhere";
import { VenueScreen } from "./venueScreens";
import { matchLight } from "../light/matchLight";
import { lobbyLight } from "../light/lobbyLight";
import {
    beachView,
    hillHaze,
    readNoiseTile,
    readSunPath,
    tone,
} from "../light/seasideLight";
import { bayPlane, seaLevel } from "../../arena/coast";
import { showParkedReflections } from "../car/carReflection";

// The headland stands beyond the pier and boats. Its foot reaches below
// the water so the real waves obscure it. The home and Training cameras
// see the same island behind the pier, including during the reveal.
// At 2.4:1 the extreme rays of the Home and Practice shots reach
// z = -321 and +246, including the reveal.
const bayCenter = -38;
// Blend the painting into the dome before wider shots reach its edges.
const bay = new PlaneGeometry(800, 680)
    .rotateY(-Math.PI / 2)
    .translate(bayPlane.x, seaLevel + 340, bayCenter);

// Only the painted clouds below the flight path show from the court.
const cloudBank = new PlaneGeometry(600, 90)
    .rotateY(-Math.PI / 2)
    .translate(bayPlane.x, seaLevel + 45, bayCenter);

// Looking up under a gliding gull. Each pair runs from trailing to
// leading edge, from the tucked feet out to the dark wing tips.
// The sky's UVs are nonnegative. On the bird, -u is the light on a
// feather and v is its distance from the shoulder in the wing stroke.
function gull() {
    const shape = new BufferGeometry();
    const vertices: number[] = [];
    const feathers: number[] = [];
    const faces: number[] = [];
    for (const side of [-1, 1]) {
        const start = vertices.length / 3;
        for (const [span, back, rise, chord, light, flex] of [
            [0, 0.72, -0.26, 1.45, 0.9, 0],
            [0.22, 0.35, -0.14, 0.86, 0.94, 0.03],
            [1.08, 0.07, 0.52, 0.76, 1, 0.32],
            [1.52, 0.21, 0.61, 0.64, 0.96, 0.55],
            [2.42, 0.92, 0.16, 0.05, 0.08, 1],
        ]) {
            const i = vertices.length / 3;
            vertices.push(
                back,
                rise,
                side * span,
                back - chord,
                rise + chord * 0.3,
                side * span,
            );
            feathers.push(-light * 0.75, flex, -light, flex);
            if (i === start) continue;
            if (side > 0) faces.push(i - 2, i, i + 1, i - 2, i + 1, i - 1);
            else faces.push(i - 2, i + 1, i, i - 2, i - 1, i + 1);
        }
    }
    shape.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    shape.setAttribute("uv", new Float32BufferAttribute(feathers, 2));
    shape.setIndex(faces);
    shape.computeVertexNormals();
    return shape;
}
const bayWithGull = mergeGeometries([bay, gull()]);

// One crossing between the wheel and the tower. Two wing beats
// interrupt the glide. At 98 m the wings clear the pink cloud.
function crossBay(sky: MeshBasicNodeMaterial) {
    const t = gameTime.mod(94);
    const crossing = smoothstep(8, 12, t).mul(smoothstep(24, 29, t).oneMinus());
    const beat = sin(t.mul(5)).mul(
        smoothstep(0, 1.7, t.sub(17).abs()).oneMinus(),
    );
    const bank = sin(t.mul(0.35)).mul(positionGeometry.z).mul(0.19);
    const rise = sin(t.mul(0.23)).mul(4).add(bank).add(beat.mul(uv().y));
    const path = vec3(bayPlane.x - 6, rise.add(98), t.mul(3.2).sub(134));
    const bird = uv().x.lessThan(0);
    sky.positionNode = bird.select(
        crossing
            .greaterThan(0)
            .select(positionGeometry.add(path), vec3(bayPlane.x, 0, 0)),
        positionGeometry,
    );
    return bird.select(crossing, 0).toVarying();
}

// Keep the ridges beyond the sloop at x=158. At these depths the
// pier has already turned out to sea. The different slopes and distances
// keep the silhouettes apart as the camera moves into Practice.
export const bayMapPaths = [
    "assets/venue/golden-bay.webp",
    "assets/venue/wooded-ridge.webp",
] as const;

function woodedSlope(x: number, shore: number, width: number, height: number) {
    // Fold the texture back down the inland side. A rectangle ending
    // at the summit shows a vertical cut in the gap below the lookout.
    const slope = new PlaneGeometry(width * 2, height, 2);
    const textureUV = slope.attributes.uv;
    for (let i = 0; i < textureUV.count; i++) {
        textureUV.setX(i, 1 - Math.abs(2 * textureUV.getX(i) - 1));
    }
    return slope
        .rotateY(-Math.PI / 2)
        .translate(x, seaLevel + height / 2, shore + width);
}
const ridge = mergeGeometries([
    // Draw from back to front as the nearer shoulders fade out.
    woodedSlope(276, -215, 182, 43.5),
    woodedSlope(218, -151, 173, 32),
    woodedSlope(164, -82, 103, 15),
]);

// Downsample once, when the painting has loaded. The bitmap loader
// flips the decoded rows. The image element loader leaves that to Three.
function captureBay(map: Texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 64;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) throw new Error("The parked car needs a 2D canvas for the sky.");
    if (map.flipY) {
        pen.translate(0, canvas.height);
        pen.scale(1, -1);
    }
    // Texture erases the two source types returned by useImageTexture.
    const image = map.image as ImageBitmap | HTMLImageElement;
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return pen.getImageData(0, 0, canvas.width, canvas.height);
}

// Setup cuts to a second fixed camera facing out to sea along -z.
// Turn the sky to face it and center the wider span on the net. The
// afterglow still follows the world sun, not the turn of the canvas.
const beach = { yaw: 0, width: 1, x: 0 };
const setup = { yaw: Math.PI / 2, width: 2, x: -2 * bayCenter };
// A few clusters of lit windows follow the hillside. The slope sets
// the extent of the village. Keep each window upright in world space.
function readVillage() {
    const slope = uv().x;
    const contour = slope
        .mul(0.82)
        .sub(0.088)
        .add(sin(slope.mul(21)).mul(0.046));
    const gap = uv().y.sub(contour).abs();
    const rise = sin(positionWorld.z.mul(0.29)).mul(0.53);
    const street = positionWorld.zy.mul(vec2(0.41, 0.44)).add(vec2(0, rise));
    const plot = texture(
        readNoiseTile(),
        street.floor().add(positionWorld.x).mul(0.064),
    ).level(float(0));
    const offset = plot.gb.mul(7.8).fract().sub(0.5).mul(0.51);
    const center = street.fract().sub(0.5).sub(offset);
    const pane = vec2(
        center.x.abs().sub(smoothstep(0.5, 0.61, plot.a).mul(0.105)),
        center.y,
    );
    const glow = smoothstep(0, 0.165, length(pane)).oneMinus();
    const windows = smoothstep(0.51, 0.68, plot.r)
        .mul(smoothstep(0.32, 0.53, plot.g))
        .mul(smoothstep(0.16, 0.27, slope))
        .mul(smoothstep(0.77, 0.94, slope).oneMinus())
        .mul(smoothstep(0.065, 0.22, gap).oneMinus())
        .mul(glow);
    return mix(vec3(1.4, 0.49, 0.14), vec3(2.3, 1.45, 0.6), plot.b).mul(
        windows,
    );
}

/** A live match has the same screen as setup but its own sky. */
export function pickBayView(place: SceneWhere, screen: VenueScreen) {
    if (place !== SceneWhere.Lobby) return undefined;
    return screen === VenueScreen.Home ? beach : setup;
}

/** The distant coast holds its place while the high clouds cross it. */
export function GoldenBay({
    lowBank,
    view = beach,
    shown,
}: {
    lowBank: boolean;
    view?: typeof beach;
    shown: boolean;
}) {
    const place = useSceneWhere();
    const map = useImageTexture(bayMapPaths[0], {
        colorSpace: SRGBColorSpace,
    });
    const island = useImageTexture(bayMapPaths[1], {
        colorSpace: SRGBColorSpace,
    });
    // ponytail: keep the painted sea and headland at 0.2.5's rate
    // until these planes can declare decoration.
    setFixedAnisotropy(map, 1);
    setFixedAnisotropy(island, 1);
    useLayoutEffect(() => {
        if (lowBank || !shown) return;
        showParkedReflections(() => captureBay(map));
        return () => showParkedReflections(null);
    }, [map, lowBank, shown]);
    const headland = useMemo(() => {
        const trees = new MeshBasicNodeMaterial({
            fog: false,
            toneMapped: false,
        });
        const coast = texture(island, uv()).rgb;
        // Follow the hill just below its skyline, then level off below
        // the summit. Keep the peach houses and sand below that line.
        const hill = min(uv().x.mul(1.35).sub(0.15), 0.72);
        trees.maskNode = uv()
            .y.lessThan(hill)
            .or(length(coast.sub(tone("#ffe5c0"))).greaterThan(0.17));
        // Lose saturation faster than detail. The far shoulder catches
        // more of the pink sky, the nearer one retains its cool greens.
        const far = smoothstep(165, 210, positionWorld.x.abs());
        const grey = dot(coast, vec3(0.2126, 0.7152, 0.0722));
        const wooded = mix(vec3(grey), coast, float(0.32).sub(far.mul(0.14)));
        const air = mix(
            tone(lobbyLight.zenith),
            tone(lobbyLight.sky.air),
            far.mul(0.42),
        );
        const mist = smoothstep(220, 276, positionWorld.x);
        const day = mix(
            mix(wooded, air, hillHaze),
            tone(lobbyLight.sky.cloud),
            mist.mul(0.18),
        );
        const valley = smoothstep(0.06, 0.78, uv().y).oneMinus();
        const evening = mix(
            day,
            tone("#ffa077"),
            far.mul(0.09).add(valley.mul(0.12)),
        );
        trees.colorNode =
            lowBank && !matchLight.sunlit
                ? mix(
                      tone("#272846"),
                      tone("#58537f"),
                      grey.mul(0.55).add(far.mul(0.28)),
                  )
                : lowBank
                  ? day
                  : evening.add(readVillage());
        // From the sloop and the course the nearest painted shoulder
        // would cut through open sea. Let the next ridge show through.
        trees.transparent = true;
        trees.depthWrite = false;
        const distanceFade = smoothstep(
            35,
            95,
            positionWorld.x.sub(cameraPosition.x).abs(),
        );
        if (lowBank) {
            // From the air the town occupies the inland half of the
            // painted hill. Blend the trees into the actual slope there.
            const inland = smoothstep(-74, 18, positionWorld.z);
            const altitude = smoothstep(4, 29, cameraPosition.y);
            trees.opacityNode = distanceFade
                .mul(inland.oneMinus())
                .mul(altitude.mul(-0.78).add(0.86));
        } else trees.opacityNode = distanceFade;
        trees.name = "Wooded headland";
        return trees;
    }, [island, lowBank]);
    useEffect(() => () => headland.dispose(), [headland]);
    const still = useLiveReducedMotion();
    const material = useMemo(() => {
        const sky = new MeshBasicNodeMaterial({
            fog: false,
            toneMapped: false,
        });
        // The waterline in the painting is 21 pixels up from its foot.
        // Carry the blue above the painted area on narrow screens.
        // A portrait Practice view can look over the original strip.
        // Keep the lower clouds fixed, stretching only the high blue.
        const altitude = positionLocal.y.sub(seaLevel).div(bayPlane.height);
        const high = max(altitude.sub(0.64), 0);
        const height = altitude.sub(high).add(high.div(high.mul(2.7).add(1)));
        const wind = still ? float(0) : sin(gameTime.mul(0.018)).mul(0.024);
        const cloud = smoothstep(0.16, 0.33, height);
        // Bring the steep part of the wooded ridge behind the ramp.
        // Above it only the clouds drift, so the waterline stays pinned.
        // Anchor the painting to the canvas as the plane grows out
        // to the sides. Stretch its last tenth beyond the 16:9 frame.
        const coast = positionLocal.z
            .sub(bayPlane.origin)
            .mul(bayPlane.scale)
            .add(bayPlane.offset);
        const across = min(coast, coast.mul(0.6).add(0.36));
        if (lowBank) {
            // Pick out the peach undersides from the blue in the same
            // painting. Fade the edges back into the dome on both sides.
            const h = uv().y.mul(90 / (374 / 2.06));
            const skySample = texture(map, vec2(across.sub(0.034), h)).rgb;
            const edges = smoothstep(0, 0.13, uv().x).mul(
                smoothstep(0.8, 1, uv().x).oneMinus(),
            );
            sky.transparent = true;
            sky.depthWrite = false;
            sky.colorNode = matchLight.sunlit
                ? mix(
                      tone(lobbyLight.sky.air),
                      tone(lobbyLight.sky.cloud),
                      skySample.r,
                  )
                : mix(tone("#504e81"), tone("#b183ad"), skySample.r);
            sky.opacityNode = smoothstep(
                -0.28,
                0.27,
                skySample.r.sub(skySample.b),
            )
                .mul(smoothstep(0.13, 0.25, h))
                .mul(smoothstep(0.33, 0.49, h).oneMinus())
                .mul(edges)
                .mul(matchLight.sunlit ? 0.32 : 0.36)
                // Fade by the tangent of the angle off the court axis at centre.
                .mul(
                    smoothstep(
                        0.04,
                        0.34,
                        positionWorld.z.abs().div(bayPlane.x),
                    ),
                );
            sky.name = "Court clouds";
            return sky;
        }
        const sample = vec2(across.add(cloud.mul(wind.sub(0.034))), height);
        const painting = texture(map, sample).rgb;
        // The far water in the painting sits behind the sailboat.
        // Break its flat strip with short horizontal reflections.
        const drift = still ? 0 : gameTime.mul(0.04);
        const chop = texture(
            readNoiseTile(),
            vec2(across.mul(6), height.mul(21).add(drift)),
        ).bias(float(-0.6));
        const sea = smoothstep(0.024, 0.03, height).oneMinus();
        const ripple = chop.g.add(chop.b.sub(0.5)).sub(0.5);
        // Lift the sunlit edges of the clouds independently of the
        // blue above them. The sea keeps its own horizontal highlights.
        const warm = smoothstep(0.18, 0.82, painting.r);
        const light = mix(vec3(0.84, 0.65, 0.92), vec3(1.8, 1.04, 1.16), warm);
        const bayColor = painting
            .mul(mix(light, vec3(ripple.mul(1.45).add(1)), sea))
            .add(vec3(0.043, 0, 0.018).mul(sea.oneMinus()));
        const direction = normalize(positionWorld.sub(cameraPosition));
        // Keep the painted afterglow low on the sun's bearing.
        const ray = max(dot(direction, vec3(...lobbyLight.sun.direction)), 0);
        const nearSun = pow(ray, 24);
        const horizon = smoothstep(0.055, 0.42, height).oneMinus();
        const amber = horizon.mul(nearSun.mul(0.46).add(0.2));
        const blue = mix(
            bayColor,
            tone(lobbyLight.zenith),
            smoothstep(0.23, 0.54, height).mul(0.24),
        );
        const rose = mix(blue, tone(lobbyLight.sky.cloud), horizon.mul(0.28));
        // Tint the painted clouds up to the wheel hub. The blue
        // above it and the air over the court keep their color.
        const low = smoothstep(0.078, 0.29, height).oneMinus();
        const gold = low.mul(pow(ray, 5));
        const peach = mix(rose, tone(lobbyLight.horizon).mul(1.65), amber);
        const air = peach
            .mul(mix(vec3(1), vec3(1.15, 1.13, 0.82), gold))
            .add(tone(lobbyLight.horizon).mul(gold).mul(0.46));
        // The low bank catches the broad glow below the sun.
        const glow = tone(lobbyLight.sun.color)
            .mul(pow(ray, 64))
            .mul(horizon)
            .mul(0.66);
        // Limit only the broad halo. A hard bloom threshold across a
        // long gradient draws a ring around the sun at High.
        const skyLight = air.add(glow);
        const energy = dot(skyLight, vec3(0.2126, 0.7152, 0.0722));
        const excess = max(energy.sub(0.8), 0);
        const compressed = skyLight.mul(
            float(1).sub(
                excess
                    .mul(excess)
                    .div(excess.add(0.26))
                    .div(max(energy, 0.001)),
            ),
        );
        // Stretch the high clouds into a thinner second bank. The red
        // channel separates their warm edges from the clear blue above.
        const bank = texture(
            map,
            vec2(
                across.mul(0.72).sub(0.12).add(wind.mul(0.5)),
                height.mul(1.45).add(0.14),
            ),
        ).rgb;
        const clouds = smoothstep(0.035, 0.9, bank.r.sub(bank.b.mul(0.15)))
            .mul(smoothstep(0.09, 0.22, height))
            .mul(smoothstep(0.4, 0.51, height).oneMinus());
        const band = smoothstep(0.025, 0.31, height).oneMinus();
        const amberLight = nearSun.mul(0.66).add(0.18).mul(band);
        const sunset = mix(
            compressed,
            bank.mul(vec3(1.28, 0.78, 0.95)),
            clouds.mul(0.59),
        )
            .add(vec3(0.33, 0.072, 0.003).mul(nearSun))
            .add(vec3(0.98, 0.33, 0.064).mul(amberLight));

        // Use the same direction as the rim on the cars. The angular
        // radius stays fixed when the lens changes, and the spokes
        // occlude the disk as the wheel turns.
        const gap = length(direction.sub(vec3(...lobbyLight.sun.direction)));
        const disk = smoothstep(0.0068, 0.0083, gap).oneMinus();
        const corona = float(1).div(gap.mul(gap).mul(1050).add(1));
        const lit = mix(sunset, tone("#cf9fb7"), nearSun.oneMinus().mul(0.145))
            .add(vec3(4.1, 1.46, 0.12).mul(corona))
            .add(vec3(4, 3.3, 1.16).mul(disk));
        const seaLight = mix(
            tone("#476775").mul(ripple.mul(0.64).add(1)),
            compressed,
            smoothstep(0.002, 0.03, height).mul(0.46),
        ).add(readSunPath(direction, ripple.add(0.5)));
        const skyColor = mix(
            mix(mix(compressed, lit, beachView), seaLight, sea),
            tone(lobbyLight.zenith),
            smoothstep(0.8, 0.95, height),
        );
        sky.colorNode = still
            ? skyColor
            : mix(
                  skyColor,
                  // Sunlit feathers stay below the beach's bloom threshold.
                  mix(tone("#65617a"), vec3(2.3, 2.17, 1.93), uv().x.negate()),
                  crossBay(sky),
              );
        sky.transparent = true;
        sky.depthWrite = false;
        // From the moorings the ends of the painting are nearly edge on.
        // Blend across the outer thirds, keeping the drifting clouds at
        // full strength over the centre and the gull opaque everywhere.
        const margin = min(uv().x, uv().x.oneMinus());
        sky.opacityNode = uv()
            .x.lessThan(0)
            .select(1, smoothstep(0, 0.36, margin));
        sky.name = "Golden bay";
        return sky;
    }, [map, still, lowBank]);
    useEffect(() => () => material.dispose(), [material]);
    // The setup camera leaves out the headland and gull. Keep the full
    // coast in the loading set through setup and the first count-in.
    const renderCoast = (bayView: typeof beach, withRidge = true) => (
        <>
            <mesh
                name="bay"
                geometry={
                    lowBank
                        ? cloudBank
                        : bayView === beach && !still
                          ? bayWithGull
                          : bay
                }
                renderOrder={-0.2}
                material={material}
                position-x={bayView.x}
                rotation-y={bayView.yaw}
                scale-z={bayView.width}
            />
            {bayView === beach && withRidge && (
                <mesh
                    name="headland"
                    renderOrder={-0.1}
                    geometry={ridge}
                    material={headland}
                />
            )}
        </>
    );
    // The flight route passes through the painted hills. Keep the real
    // slopes in view and the painted ones warm for the return to court.
    const renderBanks = (withRidge: boolean) => (
        <>
            {renderCoast(beach, withRidge)}
            <group scale-x={-1}>{renderCoast(beach, withRidge)}</group>
        </>
    );
    return (
        <>
            {shown &&
                (lowBank
                    ? renderBanks(place !== SceneWhere.Course)
                    : renderCoast(view))}
            <WarmCopies characterFade={false}>
                {lowBank ? renderBanks(true) : renderCoast(beach)}
            </WarmCopies>
        </>
    );
}
