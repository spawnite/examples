import { useFrame } from "@react-three/fiber";
import { WarmCopies } from "@spawnite/engine";
import { gameTime } from "@spawnite/engine/nodes";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BackSide, type DataTexture, type Mesh, SphereGeometry } from "three";
import {
    atan,
    dot,
    float,
    floor,
    Fn,
    fract,
    If,
    length,
    max,
    mix,
    normalize,
    pmremTexture,
    positionLocal,
    screenCoordinate,
    sin,
    smoothstep,
    sqrt,
    step,
    texture,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { cloudTop, paintClouds } from "./cloudMap";
import { seaSide } from "../../arena/coast";
import { fadeOut } from "../court/courtMaterials";
import { SceneWhere } from "./sceneDetail";
import { GoldenBay, pickBayView } from "./GoldenBay";
import { readCourtGloss } from "../car/carReflection";
import { useBeachScreen, useSceneWhere } from "./useSceneWhere";
import { lobbyLight } from "../light/lobbyLight";
import { matchLight } from "../light/matchLight";
import { moon } from "./venueLayout";
import { VenueScreen } from "./venueScreens";
import {
    afternoon,
    graded,
    readNoiseTile,
    readSky,
    showShoreLight,
    tone,
} from "../light/seasideLight";
import { matchView } from "../court/courtTuning";

//  One dome, colored by direction. There are low cloud streaks over
//  the sea and stars overhead in the night comparison. It reaches
//  below the horizon in the horizon's own color. In the lobby the sky
//  stands brighter than the haze in front of it. Unlit, riding
//  with the camera past everything the world draws, in the transparent
//  pass as `courtSkyOrder` places it.
// ponytail: a game-side sky. The engine's painted skies are ramps up the
// dome with no band by bearing; take an engine sky with one once it has it.

/** The dome's place in the transparent pass: after the engine's own sky
 *  layers, which order below it, and before the see-through things at the
 *  default order of 0, such as a flame or the course's rings, which write
 *  no depth and would be covered where open sky stands behind them. */
export const courtSkyOrder = -0.3;

/** Metres from the eye to the dome: past the world's edge, inside the
 *  camera's far plane. */
const radius = 960;

/** Where the moon stands, low over the bay past the pier, as the grand
 *  lap's legs past the pier see it, and its half
 *  width in radians: larger than the real moon's, as games draw it. */
const moonDirection = vec3(0.85, 0.33, -0.42).normalize();
const moonSize = 0.02;

function createSkyMaterial(clouds: DataTexture) {
    const moonShown = uniform(0);
    //  The dome rides on the eye, so a point's own place on it is the
    //  direction it is seen in.
    const dir = normalize(positionLocal);
    const up = dir.y;
    const sky = readSky(dir);
    let color = sky;
    const toSea = smoothstep(0.1, 0.85, dir.z.mul(seaSide));
    const bearing = atan(dir.z, dir.x).div(Math.PI * 2);
    const cloud = texture(
        clouds,
        vec2(bearing.add(gameTime.mul(0.00012)), up.div(cloudTop)),
    ).level(float(0));
    //  Broken up finer than the map holds.
    const grain = texture(
        readNoiseTile(),
        vec2(bearing.mul(20), up.mul(3.6)),
    ).level(float(0));
    const broken = grain.g.sub(0.5);
    //  The last of the sun comes in low from the sea: peach and rose on what
    //  it still reaches out there, a paler mauve over the land. The sky above
    //  lights the tops, and the rest sinks into its own shade.
    const low = fadeOut(0.03, 0.2, up);
    const shaded = mix(
        mix(tone("#2b3268"), tone("#362a5c"), toSea),
        mix(tone("#7b83bb"), tone("#8a68a4"), toSea),
        smoothstep(0.1, 0.95, cloud.g.add(broken.mul(0.12))),
    );
    const struck = mix(
        mix(tone("#878abb"), tone("#a795c8"), low),
        mix(tone("#b0708f"), tone("#f59c74"), low),
        toSea,
    );
    const lit = smoothstep(0.18, 0.92, cloud.r.add(broken.mul(0.1)));
    const shown = smoothstep(0.06, 0.78, cloud.a.add(broken.mul(0.12)))
        .mul(smoothstep(0, 0.03, up))
        .mul(fadeOut(cloudTop - 0.16, cloudTop - 0.02, up));
    //  Thin high streaks cross the gaps.
    const wisps = texture(
        readNoiseTile(),
        vec2(bearing.mul(7).add(up.mul(1.6)), up.mul(6.5).sub(bearing.mul(3))),
    ).level(float(0));
    color = mix(
        color,
        mix(tone("#6c77b2"), tone("#b06aa6"), toSea),
        smoothstep(0.5, 0.78, wisps.r.mul(0.7).add(wisps.g.mul(0.3)))
            .mul(smoothstep(0.08, 0.24, up))
            .mul(fadeOut(0.5, 0.8, up))
            .mul(0.2),
    );
    color = mix(
        color,
        mix(
            shaded,
            struck,
            lit
                .mul(mix(0.22, 0.6, toSea))
                .mul(fadeOut(0.22, 0.44, up).mul(0.65).add(0.35)),
        ),
        shown.mul(mix(0.46, 0.66, toSea)),
    );
    //  Stars, sparse, only well up the sky.
    const grid = vec2(dir.x, dir.z).div(max(up, 0.05)).mul(60);
    const seed = fract(
        sin(dot(floor(grid), vec2(12.9898, 78.233))).mul(43758.5453),
    );
    const star = smoothstep(0.982, 1, seed)
        .mul(fadeOut(0.06, 0.16, length(fract(grid).sub(0.5))))
        .mul(smoothstep(0.22, 0.55, up));
    color = color.add(vec3(0.9, 0.92, 1).mul(star).mul(0.8));
    //  The moon: a pale disc with darker seas, a soft halo round it, under
    //  the clouds that cross it. A screen that hides it skips its texture
    //  read and its sums in a branch.
    const veil = float(1).sub(shown.mul(0.7));
    const moon = Fn(() => {
        const light = vec3(0, 0, 0).toVar();
        If(moonShown.greaterThan(0), () => {
            const toMoon = dot(dir, moonDirection);
            const fromMiddle = sqrt(
                max(float(1).sub(toMoon.mul(toMoon)), 0),
            ).div(moonSize);
            const seas = texture(
                readNoiseTile(),
                vec2(dir.x.mul(9), dir.y.mul(9)),
            ).level(float(0)).g;
            //  A soft edge, as a moon seen through a hazy evening.
            const disc = fadeOut(0.7, 1, fromMiddle).mul(step(0, toMoon));
            const glow = fadeOut(1, 4.5, fromMiddle);
            const halo = glow.mul(glow).mul(step(0, toMoon)).mul(0.1);
            light.assign(
                mix(
                    vec3(0.47, 0.48, 0.53),
                    vec3(0.68, 0.66, 0.62),
                    smoothstep(0.35, 0.65, seas),
                )
                    .mul(disc)
                    .add(vec3(0.4, 0.42, 0.56).mul(halo))
                    .mul(veil)
                    .mul(moonShown),
            );
        });
        return light;
    })();
    const night = color.add(moon);
    const warm = mix(tone(lobbyLight.sky.air), tone(lobbyLight.sky.cloud), lit);
    // Catch the low sun along the sides of the court. Keep the middle
    // of each serve clear behind a rising ball.
    const wing = smoothstep(0.16, 0.58, dir.z.abs());
    const sideLight = wing.mul(matchView).mul(fadeOut(0.17, 0.48, up));
    const lowCloud = fadeOut(0.05, 0.32, up)
        .mul(toSea.mul(0.24).add(0.12))
        .add(sideLight.mul(0.44));
    // Keep the open sky as bright as the bay through the court's
    // separate exposure. Only the low bank carries a warm highlight.
    // Break the wide banks into windblown streaks. Use the same
    // noise samples across the sky seam. At each serve keep the
    // central corridor clear, including behind a rising ball.
    const fibre = wisps.g.mul(0.55).add(grain.r.mul(0.45));
    const streak = smoothstep(0.37, 0.7, fibre.add(broken.mul(0.3)));
    const edge = smoothstep(0.12, 0.57, cloud.a.add(broken.mul(0.3)));
    const wispy = mix(shown.mul(0.24), edge, streak)
        .mul(wing.mul(0.78).add(0.22))
        .mul(fadeOut(0.25, 0.48, up));
    const bank = mix(shown, wispy, matchView);
    // Keep the gradient going to the zenith on a wall climb. Sample a
    // stationary layer in the sky plane so no bearings meet at the pole.
    // The low bank still owns the horizon and the serve lane stays clear.
    const high = smoothstep(0.32, 1, up).mul(matchView);
    const blue = sky.mul(mix(vec3(1), vec3(0.46, 0.56, 0.82), high));
    const overhead = texture(
        readNoiseTile(),
        dir.xz.mul(vec2(0.56, 0.82)).div(max(up, 0.25).add(0.42)),
    ).level(float(2));
    const haze = smoothstep(
        0.34,
        0.78,
        overhead.r.mul(0.86).add(overhead.g.mul(0.14)),
    )
        .mul(wing)
        .mul(smoothstep(0.26, 0.46, up))
        .mul(fadeOut(0.46, 0.68, up))
        .mul(matchView)
        .mul(0.085);
    // Above the side clouds leave just the gradient. A static dither
    // breaks up 8-bit steps in the long blue ramp on a climb.
    const grainAtPixel = fract(
        fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(
            52.982,
        ),
    );
    const skySide = mix(blue, tone(lobbyLight.sky.cloud), haze).mul(
        grainAtPixel.sub(0.5).mul(high).mul(0.018).add(1),
    );
    const evening = mix(skySide, warm, bank.mul(lowCloud)).mul(
        mix(float(1), lobbyLight.exposure / matchLight.exposure, matchView),
    );
    const litSky = matchLight.sunlit ? evening : mix(night, evening, afternoon);
    const material = new MeshBasicNodeMaterial({
        side: BackSide,
        transparent: true,
        depthWrite: false,
        fog: false,
    });
    material.colorNode = graded(litSky);
    material.name = "Beach sky";
    return { material, moonShown };
}

const dome = new SphereGeometry(radius, 32, 16);

// Three filters an environment the first time a material reads it.
// Compile that read under the loading screen so entering play can
// switch the parked buggy to the court map without filtering then.
function WarmCourtReflection() {
    const material = useMemo(() => {
        const sample = new MeshBasicNodeMaterial();
        sample.colorNode = pmremTexture(
            readCourtGloss(),
            vec3(0, 1, 0),
            float(0),
        );
        return sample;
    }, []);
    useEffect(() => () => material.dispose(), [material]);
    return (
        <WarmCopies characterFade={false}>
            <mesh geometry={dome} material={material} />
        </WarmCopies>
    );
}

/** The sky with the moon on the screens that show it. */
export function ScreenSky() {
    const screen = useBeachScreen();
    const place = useSceneWhere();
    const view = pickBayView(place, screen);
    useLayoutEffect(() => {
        showShoreLight(screen, place);
        return () => showShoreLight(VenueScreen.Match, SceneWhere.Match);
    }, [screen, place]);
    return (
        <>
            <CourtSky isMoonShown={moon.shownOn.includes(screen)} />
            {view && <WarmCourtReflection />}
            <Suspense fallback={null}>
                <GoldenBay lowBank={false} shown={!!view} view={view} />
                <GoldenBay lowBank shown={!view} />
            </Suspense>
        </>
    );
}

export function CourtSky({ isMoonShown = false }: { isMoonShown?: boolean }) {
    const clouds = useMemo(() => paintClouds(), []);
    useEffect(() => () => clouds.dispose(), [clouds]);
    const { material, moonShown } = useMemo(
        () => createSkyMaterial(clouds),
        [clouds],
    );
    useEffect(() => () => material.dispose(), [material]);
    moonShown.value = isMoonShown ? 1 : 0;
    const meshRef = useRef<Mesh>(null);
    useFrame(({ camera }) => meshRef.current?.position.copy(camera.position));
    return (
        <mesh
            name="court-sky"
            ref={meshRef}
            geometry={dome}
            material={material}
            renderOrder={courtSkyOrder}
            frustumCulled={false}
        />
    );
}
