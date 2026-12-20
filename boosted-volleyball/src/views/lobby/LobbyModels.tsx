import { cosine, sine } from "@spawnite/engine/core";
import { gameTime } from "@spawnite/engine/nodes";
import { useLiveReducedMotion } from "@spawnite/ui";
import {
    attribute,
    cos,
    float,
    floor,
    length,
    abs,
    cameraPosition,
    fwidth,
    max,
    Fn,
    If,
    mix,
    mod,
    output,
    screenSize,
    min,
    step,
    positionGeometry,
    positionWorld,
    select,
    sin,
    smoothstep,
    vec3,
    vec4,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import {
    BufferAttribute,
    MeshBasicMaterial,
    BufferGeometry,
    type Object3D,
} from "three";
import { wheelTurnSeconds, wheelLitFrom } from "../venue/venueLayout";
import hour from "../light/beachLighting.json";
import { lobbyLight } from "../light/lobbyLight";
import { matchLight } from "../light/matchLight";
import { beachHaze, hazed } from "../light/seasideLight";
import { VenueScreen } from "../venue/venueScreens";
import { readWind } from "../venue/venueMaterials";
import { readBulbs, readPierLamps, type LobbyPiece } from "./lobbyVenue";
import type { HaloSpot } from "../light/glowRule";
import { readFeet, readMeshes } from "../venue/venueGeometry";

// The moving lights and their halos stay below the ball's white panels.
// Small lamps lose their centres to antialiasing at lower resolutions.
// Ease that compensation out as the discs resolve behind the glass.
const courtRimGain = smoothstep(1080, 1440, screenSize.y)
    .mul(matchLight.sunlit ? -0.012 : -0.065)
    .add(matchLight.sunlit ? hour.court.rim : 0.835);
const courtPierGain = matchLight.sunlit ? hour.court.pier : 0.19;
const pierCore = matchLight.sunlit ? hour.court.pierCore : courtPierGain;
// Power of the rim globes in models/venue/sunset_pier.py.
const rimGlobePower = 6.9;
const rimHalo = matchLight.sunlit ? hour.court.halo : 0.105;

export interface LobbyPlacement extends LobbyPiece {
    y: number;
}

export interface BeachMesh {
    path: string;
    geometry: BufferGeometry;
    still: MeshBasicNodeMaterial;
    moving: MeshBasicNodeMaterial;
}

// Sunlit spray gathers below the pier deck. Higher up the wheel
// catches less of it, and the lookout sits in cooler air on land.
function readBeachAir(light: Node<"vec3">) {
    const distance = length(positionWorld.sub(cameraPosition));
    const overWater = smoothstep(66, 205, distance);
    const spray = smoothstep(0, 17, positionWorld.y).oneMinus();
    const mist = mix(vec3(0.32, 0.34, 0.48), vec3(1.1, 0.55, 0.28), overWater);
    const density = smoothstep(18, 44, distance)
        .mul(0.078)
        .add(overWater.mul(spray.mul(0.105).add(0.036)));
    return mix(light, mist, density);
}

/** Place the textured models in world space so the ground reads the same
 *  feet the player sees. The model cache owns the textures. The venue
 *  keeps each surface until its merged geometry goes away. */
export function* placeLobbyModels(
    placements: readonly LobbyPlacement[],
    scenes: ReadonlyMap<string, Object3D | undefined>,
    screen: VenueScreen,
    shared?: readonly BeachMesh[],
) {
    const home = screen === VenueScreen.Home;
    const course = screen === VenueScreen.Course;
    const meshes: BeachMesh[] = [];
    const feet: number[] = [];
    const bulbs: HaloSpot[] = [];
    let shoreLamps: ReturnType<typeof readPierLamps> | undefined;
    for (const { path, x, y, z, motion } of placements) {
        yield;
        const scene = scenes.get(path);
        if (!scene)
            throw new Error(`Load ${path} before placing it on the beach`);
        if ((home || course) && motion === "wheel")
            shoreLamps = readPierLamps(scene, { x, y, z });
        for (const { mesh, matrix } of readMeshes(scene)) {
            // The glTF loader picks the material from the file at load time.
            if (
                !(mesh.material instanceof MeshBasicMaterial) ||
                !mesh.material.map
            )
                throw new Error(`Export ${path} with an unlit color texture`);
            const { bakeGain, bulbs: marks } = mesh.userData;
            if (typeof bakeGain !== "number")
                throw new Error(`Export ${path} with its baked light gain`);
            // The court loads first. Its placed positions and the model's
            // UVs serve both hours, with separate colors and draw indices.
            const placed = shared?.find((part) => part.path === path)?.geometry;
            const geometry = new BufferGeometry();
            const original: BufferGeometry = mesh.geometry;
            if (course) {
                if (!placed)
                    throw new Error(
                        `Place ${path} on the court before building the course`,
                    );
                // The course shows every face, with exactly the court's
                // placed vertices, baked colors and motion weights.
                for (const [name, attribute] of Object.entries(
                    placed.attributes,
                ))
                    geometry.setAttribute(name, attribute);
                geometry.setIndex(original.getIndex());
            } else {
                geometry.setAttribute("uv", original.getAttribute("uv"));
                geometry.setAttribute(
                    "color",
                    original.getAttribute("color").clone(),
                );
                geometry.setAttribute(
                    "position",
                    placed?.getAttribute("position") ??
                        original
                            .getAttribute("position")
                            .clone()
                            .applyMatrix4(matrix),
                );
                applyBeachLight(geometry, original, {
                    home,
                    pier: motion === "wheel",
                });
            }
            const yaw =
                motion === "wheel"
                    ? setWheelOrbits(geometry, scene, placed)
                    : 0;
            if (marks) {
                for (const spot of readBulbs(marks, x, y, z, yaw)) {
                    // Give the rim a warm fringe on the beach, just
                    // short of halfway to the next bulb on the arc.
                    if (home && spot.orbit && spot.orbit[0] > 26.5)
                        spot.size = spot.faceHalf * 2.8;
                    // Keep the shore halos. Only the wheel loses its far rim lights in play.
                    if (home || course || motion !== "wheel") bulbs.push(spot);
                    else if (!spot.orbit || spot.faceHalf > 0.4)
                        bulbs.push({
                            ...spot,
                            // Keep the rim lights distinct through the roof mesh
                            // without driving the cores past the ball's white.
                            size:
                                matchLight.sunlit && spot.orbit
                                    ? spot.size * 2.3
                                    : spot.size,
                            color: spot.color.map(
                                (channel) =>
                                    channel * (spot.orbit ? rimHalo : pierCore),
                            ),
                        });
                }
            }
            if (!placed) geometry.translate(x, y, z);
            if (motion !== "waves") readFeet(geometry, y, feet);

            const material = mesh.material;
            const surface = () => {
                const made = new MeshBasicNodeMaterial({
                    map: material.map,
                    vertexColors: true,
                    side: material.side,
                    fog: false,
                });
                made.color.setScalar(bakeGain);
                // Let the lower arc stay visible through the net. The fixed
                // deck lights sit nearer the eye and need less light still.
                let light = output.rgb;
                if (!home && !course && marks && motion === "wheel") {
                    // Lift the timber and stalls without whitening the bulbs.
                    // The brightest globes already resolve at the far serve.
                    const shade = min(
                        light,
                        light.mul(courtPierGain).add(0.07),
                    );
                    const deck = matchLight.sunlit
                        ? min(shade, light.mul(pierCore).add(0.13))
                        : shade;
                    const fixed = step(0.999, attribute("color", "vec4").w);
                    const high = smoothstep(...wheelLitFrom, positionWorld.y);
                    const rim = min(light, light.mul(courtRimGain).add(0.05));
                    // Home draws the individual spoke lenses. On the
                    // court keep their 2 m pitch on the spoke itself.
                    const radius = length(attribute("orbit", "vec2"));
                    const gap = abs(mod(radius.add(1), 2).sub(1));
                    const width = max(fwidth(radius), 0.32);
                    const lens = smoothstep(3.5, 4, radius)
                        .mul(smoothstep(24, 24.5, radius).oneMinus())
                        .mul(
                            smoothstep(
                                0,
                                1,
                                float(0.5).add(float(0.22).sub(gap).div(width)),
                            ),
                        );
                    // At this distance a lens fills the spoke.
                    // Give it the rim bulb's gain rather than the
                    // hotter centre of the close model's lens.
                    const spoke = vec3(...lobbyLight.lamp.linear).mul(
                        lens
                            .mul(min(courtRimGain, hour.court.rim))
                            .mul(rimGlobePower / hour.bake.lamp.gain),
                    );
                    light = mix(
                        rim.add(spoke).mul(high.mul(0.45).add(0.55)),
                        deck,
                        fixed,
                    );
                }
                made.outputNode = vec4(
                    home
                        ? readBeachAir(light)
                        : matchLight.sunlit
                          ? beachHaze(light, positionWorld)
                          : hazed(light, positionWorld, 0.64),
                    output.a,
                );
                return made;
            };
            const still = surface();
            const moving = motion ? surface() : still;
            if (motion === "wheel") moving.positionNode = movePier(yaw);
            if (motion === "wind") moving.positionNode = sway();
            if (motion === "waves") moving.positionNode = floatHull(x, y, z);
            meshes.push({ path, geometry, still, moving });
        }
    }
    return { meshes, feet, shoreLamps, bulbs };
}

interface BeachLightOptions {
    home: boolean;
    pier: boolean;
}

/** Combine the streams once on the placement. The cached mesh keeps
 *  its unlit color, motion weights and crease visibility for other skies.
 *  The lobby bake already shades the indirect light in creases. */
function applyBeachLight(
    geometry: BufferGeometry,
    source: BufferGeometry,
    { home, pier }: BeachLightOptions,
) {
    const color = geometry.getAttribute("color");
    const stream = home || matchLight.sunlit ? "_light" : "_night";
    const light = source.getAttribute(stream);
    if (!light || light.itemSize !== 4 || light.count !== color.count)
        throw new Error(`Export the beach with its ${stream} stream`);
    const index = source.getIndex();
    if (!index) throw new Error("Export the beach as indexed triangles");
    if (home) geometry.setIndex(index);
    else {
        // The fourth night channel stores the detail mask at both hours.
        const mask = source.getAttribute("_night");
        if (!mask || mask.itemSize !== 4 || mask.count !== color.count)
            throw new Error("Export the beach with its _NIGHT face mask");
        const far: number[] = [];
        for (let corner = 0; corner < index.count; corner += 3) {
            const first = index.getX(corner);
            if (
                mask.getW(first) ||
                (pier && isWalkerCode(Math.round(color.getW(first) * 255)))
            )
                far.push(first, index.getX(corner + 1), index.getX(corner + 2));
        }
        geometry.setIndex(far);
    }
    // _LIGHT is already normalized. The night bake uses integer steps
    // of 1/1024 so meshopt can pack the same samples into half the space.
    const scale = stream === "_light" ? 1 : 1 / 1024;
    for (let i = 0; i < color.count; i++)
        color.setXYZ(
            i,
            color.getX(i) * light.getX(i) * scale,
            color.getY(i) * light.getY(i) * scale,
            color.getZ(i) * light.getZ(i) * scale,
        );
}

interface LobbyModelsProps {
    meshes: readonly BeachMesh[];
}

/** The same breeze as the venue kit. Alpha stores how far the wind pulls
 *  a vertex, leaving the roots fixed and the leaf tips free. */
function sway() {
    const at = positionGeometry;
    const reach = attribute("color", "vec4").w.oneMinus();
    const wind = readWind(at);
    return at.add(vec3(1, 0.35, 0.8).mul(wind.mul(reach)));
}

/** Vertex alpha is one for the deck,
 *  zero for the rim, and a fraction of the range for a hanging car.
 *  The rim turns about the axle. Every vertex in a car follows the same
 *  hanger, so the car stays upright. See sunset_pier.py. */
function setWheelOrbits(
    geometry: BufferGeometry,
    pier: Object3D,
    placed?: BufferGeometry,
) {
    const hub = pier.getObjectByName("wheel-hub");
    const { cabins, hangerRadius, yaw } = hub?.userData ?? {};
    if (
        !hub ||
        typeof cabins !== "number" ||
        typeof hangerRadius !== "number" ||
        typeof yaw !== "number"
    )
        throw new Error(
            "Export the wheel hub with its cabin count, hanger radius and yaw",
        );
    if (placed) {
        geometry.setAttribute("orbit", placed.getAttribute("orbit"));
        return yaw;
    }
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const orbit = new Float32Array(position.count * 2);
    // The GLB stands 12 m into the walk. Move the resting pair uphill
    // on the lobby copy so reduced motion also clears the chair and sail.
    const uphill = 12 - rampPause;
    for (let i = 0; i < position.count; i++) {
        const alpha = color.getW(i);
        // Cabin codes are multiples of 15/255. The two gaps below
        // 30/255 hold the ramp pair's joints (sunset_pier.walker).
        const code = Math.round(alpha * 255);
        if (isWalkerCode(code)) {
            const visitor = Math.floor(code / 15);
            position.setXYZ(
                i,
                position.getX(i) + uphill * cosine(rampBearing),
                position.getY(i) + uphill * rampSlope,
                position.getZ(i) - uphill * sine(rampBearing),
            );
            orbit[i * 2] = firstWalker + visitor;
            orbit[i * 2 + 1] = (code % 15) - 5;
            continue;
        }
        const part = Math.round(alpha * (cabins + 1));
        if (part === cabins + 1) continue;
        const angle = ((part - 1) * Math.PI * 2) / cabins;
        orbit[i * 2] =
            part === 0
                ? position.getY(i) - hub.position.y
                : hangerRadius * sine(angle);
        orbit[i * 2 + 1] =
            part === 0
                ? (position.getZ(i) - hub.position.z) * cosine(yaw) +
                  (position.getX(i) - hub.position.x) * sine(yaw)
                : -hangerRadius * cosine(angle);
    }
    geometry.setAttribute("orbit", new BufferAttribute(orbit, 2));
    return yaw;
}

// The wheel's offsets never exceed its radius of 27 m. Reuse the
// same attribute for the pair walking on the approach.
const firstWalker = 100;

function isWalkerCode(code: number) {
    return code < 30 && code % 15 !== 0;
}
const rampBearing = (64 * Math.PI) / 180;
const rampSlope = 5.6 / 26;
const rampPause = 5;

function movePier(yaw: number) {
    const orbit = attribute("orbit", "vec2");
    return Fn(() => {
        const at = positionGeometry.toVar();
        If(orbit.x.greaterThanEqual(firstWalker), () => {
            at.addAssign(walkRamp(orbit.x.sub(firstWalker), orbit.y));
        }).Else(() => {
            at.addAssign(turnWheel(yaw, orbit));
        });
        return at;
    })();
}

/** Walk a meter per second and stop for four seconds between posts.
 *  The second visitor arrives 0.42 seconds earlier on the way down. */
function walkRamp(visitor: Node<"float">, joint: Node<"float">) {
    const clock = mod(gameTime.add(visitor.mul(0.42)), 50);
    const t = float(25).sub(clock.sub(25).abs());
    const upper = t.sub(0.5).clamp(0, rampPause);
    const lower = t.sub(4.5 + rampPause).clamp(0, 19.5 - rampPause);
    const distance = upper.add(lower);
    const down = float(rampPause).sub(distance);
    const moving = smoothstep(
        0,
        0.45,
        distance
            .min(distance.sub(rampPause).abs())
            .min(float(19.5).sub(distance)),
    );
    // On the first half of a stride the planted foot stays on its
    // plank. On the other it swings past the body to take the weight.
    const length = mix(float(0.5), float(0.625), visitor);
    const phase = mod(
        distance.div(length).add(select(joint.lessThan(0), 1.5, 0.5)),
        2,
    );
    const swing = phase.sub(1).max(0);
    const transfer = smoothstep(0, 1, swing);
    const forward = phase.sub(0.5).sub(transfer.mul(2)).mul(length).mul(moving);
    const lift = sin(swing.mul(Math.PI)).mul(moving);
    const bend = select(clock.lessThan(25), -1, 1);
    const along = float(0).toVar();
    const rise = sin(phase.mul(Math.PI)).pow2().mul(0.034).mul(moving).toVar();
    const limb = joint.abs();
    If(limb.equal(1), () => {
        along.assign(forward.mul(0.48).add(lift.mul(bend).mul(0.17)));
        rise.addAssign(lift.mul(0.055));
    })
        .ElseIf(limb.equal(2), () => {
            along.assign(forward);
            // The deck consists of level half-meter planks. Round a
            // planted sole to its plank and interpolate while airborne.
            const from = down.add(phase.sub(0.5).mul(length));
            const to = from.sub(length.mul(2));
            const plank = (d: Node<"float">) =>
                floor(d.mul(2).add(0.5001)).mul(0.5);
            const level = mix(plank(from), plank(to), transfer);
            rise.assign(
                level.sub(down).mul(rampSlope).mul(moving).add(lift.mul(0.15)),
            );
        })
        .ElseIf(limb.greaterThan(2), () => {
            // Opposite arms follow the stepping legs.
            along.assign(forward.mul(select(limb.equal(3), -0.32, -0.66)));
        });
    const offset = down.add(along);
    return vec3(
        offset.mul(cosine(rampBearing)),
        down.mul(rampSlope).add(rise),
        offset.mul(-sine(rampBearing)),
    );
}

/** Rotate both boats around their own waterline. A smaller cross
 *  swell varies the pitch from one 13.3-second roller to the next. */
function floatHull(x: number, y: number, z: number) {
    const phase = gameTime.mul(0.075 * Math.PI * 2).add((z * Math.PI * 2) / 15);
    const chop = gameTime.mul(0.73).add(x);
    const bob = sin(phase).mul(0.105).add(sin(chop).mul(0.032));
    const pitch = cos(phase).mul(0.027).add(cos(chop).mul(0.008));
    const c = cos(pitch);
    const s = sin(pitch);
    const vertical = positionGeometry.y.sub(y);
    const along = positionGeometry.z.sub(z);
    return vec3(
        positionGeometry.x,
        vertical.mul(c).add(along.mul(s)).add(y).add(bob),
        along.mul(c).sub(vertical.mul(s)).add(z),
    );
}

function turnWheel(yaw: number, orbit: Node<"vec2">) {
    const angle = gameTime.mul((2 * Math.PI) / wheelTurnSeconds);
    const c = cos(angle).sub(1);
    const s = sin(angle);
    const along = orbit.y.mul(c).add(orbit.x.mul(s));
    return vec3(
        along.mul(sine(yaw)),
        orbit.x.mul(c).sub(orbit.y.mul(s)),
        along.mul(cosine(yaw)),
    );
}

export function LobbyModels({ meshes }: LobbyModelsProps) {
    const isStill = useLiveReducedMotion();
    return meshes.map(({ geometry, still, moving }) => (
        <mesh
            key={geometry.uuid}
            geometry={geometry}
            material={isStill ? still : moving}
        />
    ));
}
