import { measureLength } from "@spawnite/engine/core";
import {
    BufferAttribute,
    BufferGeometry,
    PlaneGeometry,
    Euler,
    MathUtils,
    PerspectiveCamera,
    Quaternion,
    Vector3,
    Vector4,
    type Camera,
    type Material,
    type Object3D,
} from "three";
import {
    abs,
    dot,
    float,
    materialOpacity,
    min,
    mix,
    objectGroup,
    positionLocal,
    positionWorld,
    select,
    smoothstep,
    uniform,
    vec3,
    vertexColor,
} from "three/tsl";
import { MeshBasicNodeMaterial, type Node } from "three/webgpu";
import type { CarModelParts } from "./CarModel";
import { PlaneBit, type ArenaSurface } from "../../arena/surface";
import { ease } from "../../arena/coast";
import { makeCarShade, measureTrack, wheelPath } from "./wheelPath";
import { lobbyLight } from "../light/lobbyLight";
import { matchLight } from "../light/matchLight";
import { carSize } from "../../car/car";
import { tuningDefaults, type Tuning } from "../../tuning/defaults";

//  The tyre marks and the height cue stay straight below the car.
//  A second lobe within the same mesh points inland. The live key shades
//  the car itself on levels with a shadow map.
//  ponytail: a game-side blob shadow, since the engine's blob shadows read
//  only characters; an engine blob shadow for any body would replace it.

/** A contact patch's half sizes on the floor, metres: a tight dark mark
 *  where each tyre meets the sand, a little past the tread across and
 *  longer along, so the car sits on the floor rather than over a haze. */
export const carContactSize = { halfWidth: 0.1, halfLength: 0.22 };
/** How dark a patch is at its middle under a grounded car. */
const carContactDarkness = 0.95;
/** Metres over its ride height at which the patches have gone: they mark
 *  the tyres' touch, so they leave with it. */
const carContactFadeHeight = 0.15;
/** The patch's rings: the share of its half sizes and the darkness. */
const contactRings = [
    { at: 0, dark: 1 },
    { at: 0.5, dark: 0.75 },
    { at: 1, dark: 0 },
];

/** The ellipse's half sizes on the floor, metres: past the car's 0.9 by
 *  1.25 m footprint, so its soft rim shows round the tyres and a far car
 *  still sits on a dark patch seen edge on. */
export const carShadowSize = { halfWidth: 0.59, halfLength: 0.81 };
/** How dark the shadow is under the middle of a grounded car. */
export const carShadowDarkness = 0.95;
/** Metres over its ride height at which the contact shadow has faded. */
export const carShadowFadeHeight = 2.5;
/** Metres over the ride height at which the airborne cue fades away. */
export const carShadowAirHeight = 10;
/** The shadow's size at the fade height and above, as a share of its
 *  size on the floor: most of the car's footprint, so the mark reads as
 *  the car's and not a dot. */
const carShadowLeastScale = 0.85;

/** Rings out from the middle: the share of the half sizes each sits at,
 *  and its darkness as a share of `carShadowDarkness`. */
const rings = [
    { at: 0, dark: 1 },
    { at: 0.55, dark: 0.92 },
    { at: 0.8, dark: 0.55 },
    { at: 1, dark: 0 },
];
/** The ring still over half dark, which a far car keeps this many pixels
 *  past its nose and tail, so it sits on a dark patch at any distance. */
const carShadowCore = rings[2].at;
const carShadowRimPixels = 3;
const segmentsPerRing = 32;

/** A tyre's place on the floor under the car, metres from its middle: x
 *  across and z along. */
export interface WheelPlace {
    x: number;
    z: number;
}

/** Front then rear, left before right, in the model's frame. */
export function readHubs({ wheels }: CarModelParts) {
    return [
        wheels.frontLeft.position,
        wheels.frontRight.position,
        wheels.rearLeft.position,
        wheels.rearRight.position,
    ];
}

/** Where the tires meet the sand once the body sits on the car. */
export function readWheelPlaces(
    seat: readonly [number, number, number],
    hubs: readonly WheelPlace[],
) {
    return hubs.map((hub) => ({ x: hub.x + seat[0], z: hub.z + seat[2] }));
}

/** An ellipse's half sizes on the floor, metres. */
interface EllipseSize {
    halfWidth: number;
    halfLength: number;
}

/** A ring of an ellipse: the share of its half sizes it sits at, and its
 *  darkness as a share of the ellipse's. */
interface EllipseRing {
    at: number;
    dark: number;
}

/** The lists a shadow's mesh is built from. */
interface ShadowLists {
    positions: number[];
    colours: number[];
    index: number[];
}

/** One ellipse of the shadow's mesh. */
interface Ellipse {
    centre: WheelPlace;
    size: EllipseSize;
    rings: readonly EllipseRing[];
    /** The vertices' red: 0 for the blob, 1 for a contact patch. */
    mark: number;
    cast?: boolean;
}

/** Adds an ellipse fan round its centre to the lists: its vertices black
 *  with an alpha that falls from the middle to the rim, and red set to its
 *  mark, which the material reads to fade and size the patches apart from
 *  the blob. */
function addEllipse(
    lists: ShadowLists,
    { centre, size, rings: ellipseRings, mark, cast }: Ellipse,
) {
    const { positions, colours, index } = lists;
    // Split only the body rings between the height cue and its cast
    // shadow. Keep the tyre contacts intact and the index budget fixed.
    const segments =
        matchLight.sunlit && !mark ? segmentsPerRing / 2 : segmentsPerRing;
    const green = cast ? 1 : 0;
    const first = positions.length / 3;
    positions.push(centre.x, 0, centre.z);
    colours.push(mark, green, 0, ellipseRings[0].dark);
    for (const ring of ellipseRings.slice(1))
        for (let segment = 0; segment < segments; segment++) {
            const angle = (segment / segments) * Math.PI * 2;
            positions.push(
                centre.x + Math.cos(angle) * size.halfWidth * ring.at,
                0,
                centre.z + Math.sin(angle) * size.halfLength * ring.at,
            );
            colours.push(mark, green, 0, ring.dark);
        }
    for (let segment = 0; segment < segments; segment++)
        index.push(
            first,
            first + 1 + ((segment + 1) % segments),
            first + 1 + segment,
        );
    for (let ring = 0; ring < ellipseRings.length - 2; ring++) {
        const inner = first + 1 + ring * segments;
        const outer = inner + segments;
        for (let segment = 0; segment < segments; segment++) {
            const next = (segment + 1) % segments;
            index.push(inner + segment, inner + next, outer + segment);
            index.push(inner + next, outer + next, outer + segment);
        }
    }
}

/** The shadow's mesh: an ellipse in the floor's plane, x across and z
 *  along, facing up, its vertex colours black with an alpha that falls
 *  from the middle to the rim, and a contact patch at each of `wheels`,
 *  drawn after it in the same mesh, its vertices' red set to 1. */
export function carShadowGeometry(
    wheels: readonly WheelPlace[] = [],
): BufferGeometry {
    const lists: ShadowLists = { positions: [], colours: [], index: [] };
    addEllipse(lists, {
        centre: { x: 0, z: 0 },
        size: carShadowSize,
        rings,
        mark: 0,
    });
    if (matchLight.sunlit)
        addEllipse(lists, {
            centre: { x: 0, z: 0 },
            size: carShadowSize,
            rings,
            mark: 0,
            cast: true,
        });
    for (const wheel of wheels)
        addEllipse(lists, {
            centre: wheel,
            size: carContactSize,
            rings: contactRings,
            mark: 1,
        });
    const { positions, colours, index } = lists;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(colours), 4),
    );
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
}

/** The shadow's opacity for a car whose centre stands `height` metres
 *  over its ride height. The longer fade keeps half the patch at net
 *  height and lets a rising car grow steadily lighter all the way up. */
export function carShadowOpacity(height: number, isAirCue: boolean): number {
    const fade = isAirCue ? carShadowAirHeight : carShadowFadeHeight;
    return carShadowDarkness * MathUtils.clamp(1 - height / fade, 0, 1);
}

/** The contact patches' opacity for a car whose centre stands `height`
 *  metres over its ride height: full on the floor and gone once the tyres
 *  have left it. */
export function readCarContactOpacity(height: number): number {
    return (
        carContactDarkness *
        MathUtils.clamp(1 - height / carContactFadeHeight, 0, 1)
    );
}

/** The shadow's size for a car whose centre stands `height` metres over
 *  its ride height, as a share of its size on the floor. */
export function carShadowScale(height: number): number {
    const rise = MathUtils.clamp(height / carShadowFadeHeight, 0, 1);
    return 1 - (1 - carShadowLeastScale) * rise;
}

/** The pixels one metre spans across the view one metre from the camera,
 *  for a perspective camera on a view `viewHeight` pixels tall, else 0.
 *  Read from the projection the camera draws with, so its zoom counts. */
export function readPixelsAtOneMetre(
    camera: Camera,
    viewHeight: number,
): number {
    if (!(camera instanceof PerspectiveCamera)) return 0;
    return (camera.projectionMatrix.elements[5] * viewHeight) / 2;
}

/** The half extent across the screen of an ellipse on the floor with
 *  these half sizes, for a screen axis whose share along its length is
 *  `along`. */
function readAcross(halfWidth: number, halfLength: number, along: number) {
    const side = Math.sqrt(Math.max(0, 1 - along * along));
    return Math.hypot(halfLength * along, halfWidth * side);
}

/** The blob's growth for a car whose floor spans `pixelsPerMetre` on the
 *  screen, its length at `along`, from 0 to 1, of the screen's horizontal:
 *  1 near the eye, and far off enough that its darker part stands
 *  `carShadowRimPixels` past the car's footprint across the screen. The
 *  footprint is taken as the ellipse through its half sizes, the shape the
 *  blob follows, so a near car keeps the blob's size at any heading. 1
 *  where the span is not known. */
export function carShadowFarScale(
    pixelsPerMetre: number,
    along: number,
): number {
    if (!(pixelsPerMetre > 0)) return 1;
    const foot = readAcross(carSize[0] / 2, carSize[2] / 2, along);
    const ring = readAcross(
        carShadowSize.halfWidth * carShadowCore,
        carShadowSize.halfLength * carShadowCore,
        along,
    );
    return Math.max(1, (foot + carShadowRimPixels / pixelsPerMetre) / ring);
}

/** Where and how the blob lies this frame. */
export interface CarShadowPlace {
    /** The car's drawn attitude in the world. */
    attitude: Quaternion;
    /** Metres the car's centre stands over its ride height. */
    height: number;
    /** Whether the airborne cue is on: the Look switch's value. */
    isAirCue: boolean;
    /** The world height the blob lies at, just over the floor. */
    floorY: number;
}

const floorPlace = new Vector3();
const turns = new Euler();
const upAxis = new Vector3(0, 1, 0);
const heading = new Quaternion();
const parentTurn = new Quaternion();

/** The blob's parts a car's view holds: its mesh, a child of `parent`,
 *  which stands at the car's place and may carry its whole attitude, the
 *  material whose opacity fades the blob, and uniforms for tyre contact,
 *  blob size and the cast direction. The mesh itself stays at scale 1,
 *  so the patches keep the tyres' places in the car's metres while the
 *  blob grows on its own. */
export interface CarShadowParts {
    shadow: Object3D;
    parent: Object3D;
    material: Pick<Material, "opacity">;
    contact: ScalarUniform;
    blobScale: ScalarUniform;
    castAxis: VectorUniform;
}

/** A uniform the blob's material reads one number from. */
export interface ScalarUniform {
    value: number;
}

/** A uniform the blob's material reads one direction from. */
export interface VectorUniform {
    value: Vector3;
}

/** The scale a vertex of the shadow's mesh is drawn at, as its material's
 *  position node reads it: the blob's size for the blob, whose mark is 0,
 *  and 1 for a contact patch, whose mark is 1. */
export function readShadowVertexScale(mark: number, blobScale: number) {
    return MathUtils.lerp(blobScale, 1, mark);
}

/** The flat floor ends at the core's end, side and diagonal planes.
 *  With no cut, the diagonal meets the two walls at their intersection.
 *  Zero limits leave open ground and the parked stage unrestricted. */
export function writeShadowLimits(limits: Vector3, surface?: ArenaSurface) {
    limits.set(0, 0, 0);
    if (!surface || surface.open) return;
    for (const plane of surface.core) {
        if (plane.bit === PlaneBit.endBlue) limits.x = plane.offset;
        if (plane.bit === PlaneBit.sideFar) limits.y = plane.offset;
        if (plane.bit === PlaneBit.cornerBlueFar)
            limits.z = plane.offset * Math.SQRT2;
    }
    if (!limits.z) limits.z = limits.x + limits.y;
}

/** The blob's material: black from its vertex colours, faded by its
 *  opacity for the blob and by `contact` for the patches, and the blob
 *  alone sized by `blobScale`, as `readShadowVertexScale` reads it. */
export function createCarShadowMaterial() {
    const material = new MeshBasicNodeMaterial({
        color: "#000000",
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
    });
    blobNodes ??= makeBlobNodes();
    material.positionNode = blobNodes.position;
    material.opacityNode = blobNodes.opacity;
    const blob: BlobValues = {
        contact: { value: 0 },
        blobScale: { value: 1 },
        castAxis: { value: new Vector3() },
        limits: new Vector3(),
    };
    blobs.set(material, blob);
    let current: ArenaSurface | undefined;
    function setSurface(surface?: ArenaSurface) {
        if (surface === current) return;
        current = surface;
        writeShadowLimits(blob.limits, surface);
    }
    const { contact, blobScale, castAxis } = blob;
    return { material, contact, blobScale, castAxis, setSurface };
}

/** One car's blob: the tyres' contact, the blob's size, the cast's
 *  direction and the sand's limits, which its material's draws read. */
interface BlobValues {
    contact: ScalarUniform;
    blobScale: ScalarUniform;
    castAxis: VectorUniform;
    limits: Vector3;
}

//  One set of nodes serves every blob, and each draw reads its own car's
//  values, as carPaint.ts explains.
const blobs = new WeakMap<object, BlobValues>();
const restingBlob: BlobValues = {
    contact: { value: 0 },
    blobScale: { value: 1 },
    castAxis: { value: new Vector3() },
    limits: new Vector3(),
};
function readBlob(material: object | null | undefined): BlobValues {
    return (material ? blobs.get(material) : undefined) ?? restingBlob;
}
let blobNodes: ReturnType<typeof makeBlobNodes> | undefined;

function makeBlobNodes() {
    const contact = uniform(0)
        .setGroup(objectGroup)
        .onObjectUpdate(({ material }) => readBlob(material).contact.value);
    const blobScale = uniform(1)
        .setGroup(objectGroup)
        .onObjectUpdate(({ material }) => readBlob(material).blobScale.value);
    const castAxis = uniform(new Vector3())
        .setGroup(objectGroup)
        .onObjectUpdate(({ material }) => readBlob(material).castAxis.value);
    const mark = vertexColor().r;
    const scale = mix(blobScale, float(1), mark);
    const patch = positionLocal.mul(vec3(scale, 1, scale));
    const cast = vertexColor().g;
    let position: Node<"vec3"> = patch;
    if (matchLight.sunlit) {
        // A roof projects about 2.4 m along the ground at sunset.
        const halfRun = (0.25 * Math.hypot(sunX, sunZ)) / sunY;
        const run = dot(positionLocal, castAxis)
            .mul(1 / carShadowSize.halfLength)
            .add(1)
            .mul(halfRun);
        position = mix(patch, positionLocal.add(castAxis.mul(run)), cast);
    }
    // Clip the enlarged footprint per fragment too, including at cut corners.
    const limits = uniform(new Vector3())
        .setGroup(objectGroup)
        .onObjectUpdate(({ material }) => readBlob(material).limits);
    const p = abs(positionWorld.xz);
    const inset = min(
        min(limits.x.sub(p.x), limits.y.sub(p.y)),
        limits.z.sub(p.x).sub(p.y).mul(Math.SQRT1_2),
    );
    const sand = select(limits.x.equal(0), float(1), smoothstep(0, 0.3, inset));
    const opacity = mix(materialOpacity, contact, mark);
    return {
        position,
        opacity: (matchLight.sunlit
            ? mix(
                  opacity,
                  select(limits.x.equal(0), float(0), contact.mul(0.52)),
                  cast,
              )
            : opacity
        ).mul(sand),
    };
}

const [sunX, sunY, sunZ] = lobbyLight.sun.direction;
const inland = new Vector3(-sunX, 0, -sunZ).normalize();

/** Places the patch on the flat floor, fading it for tilt at contact.
 *  The heading turns it. Height sizes and fades the blob and fades the
 *  contact patches. Returns the blob's size, which `growCarShadowForEye`
 *  grows for a far eye where it draws. */
export function placeCarShadow(
    { shadow, parent, material, contact, blobScale, castAxis }: CarShadowParts,
    place: CarShadowPlace,
): number {
    parent.getWorldPosition(floorPlace);
    floorPlace.y = place.floorY;
    shadow.position.copy(parent.worldToLocal(floorPlace));
    //  The heading is the attitude's turn about the world's up, taken
    //  first, as the yaw, pitch and roll of a car split it.
    const yaw = turns.setFromQuaternion(place.attitude, "YXZ").y;
    heading.setFromAxisAngle(upAxis, yaw);
    parent.getWorldQuaternion(parentTurn);
    shadow.quaternion.copy(parentTurn.invert().multiply(heading));
    // Express the fixed world direction in the patch’s local axes.
    castAxis.value.copy(inland).applyQuaternion(heading.invert());
    shadow.scale.setScalar(1);
    const size = carShadowScale(place.height);
    blobScale.value = size;
    // The world Y component of the car's rotated up axis.
    const { x, z } = place.attitude;
    const upright = MathUtils.smoothstep(1 - 2 * (x * x + z * z), 0.55, 0.85);
    // Release the tilt fade over the same 15 cm as tyre contact. In a
    // flip the mark still tells the driver how high the car is.
    const airborne = MathUtils.smoothstep(
        place.height,
        0,
        carContactFadeHeight,
    );
    material.opacity =
        carShadowOpacity(place.height, place.isAirCue) *
        MathUtils.lerp(upright, 1, airborne);
    contact.value = readCarContactOpacity(place.height) * upright;
    shadow.visible = material.opacity > 0;
    return size;
}

/** The eye the blob draws for: its size as laid, and the camera that
 *  draws it on a view `viewHeight` pixels tall. */
export interface CarShadowEye {
    size: number;
    camera: Camera;
    viewHeight: number;
}

/** Grows the blob, laid at its size by `placeCarShadow` with its mesh's
 *  world matrix current, for the camera that draws it: run as the blob
 *  draws, so it sizes for that camera's place and turn this frame,
 *  whichever camera it is. The patches keep their size. */
export function growCarShadowForEye(
    { shadow, blobScale }: Pick<CarShadowParts, "shadow" | "blobScale">,
    { size, camera, viewHeight }: CarShadowEye,
): void {
    const place = shadow.matrixWorld.elements;
    const eye = camera.matrixWorld.elements;
    const distance = Math.max(
        Math.hypot(
            place[12] - eye[12],
            place[13] - eye[13],
            place[14] - eye[14],
        ),
        1e-3,
    );
    //  The share of the screen's horizontal, the camera's right, that lies
    //  along the car's length, the blob's z, on the floor. A right with no
    //  part on the floor takes 0, end on, the heading that grows it most.
    const rightLength = Math.hypot(eye[0], eye[2]);
    const lengthLength = Math.hypot(place[8], place[10]);
    const along =
        rightLength > 1e-6 && lengthLength > 1e-6
            ? Math.min(
                  1,
                  Math.abs(eye[0] * place[8] + eye[2] * place[10]) /
                      (rightLength * lengthLength),
              )
            : 0;
    const pixelsPerMetre = readPixelsAtOneMetre(camera, viewHeight) / distance;
    blobScale.value = size * carShadowFarScale(pixelsPerMetre, along);
}

/** What a renderer tells of the view it draws into. */
export interface DrawingView {
    getRenderTarget(): { viewport: { readonly w: number } } | null;
    getOutputRenderTarget?(): { viewport: { readonly w: number } } | null;
    getViewport(into: Vector4): { readonly w: number };
    getPixelRatio(): number;
    getActiveMipmapLevel(): number;
}

const viewport = new Vector4();

/** Pixels tall the view the blob draws into, as the renderer sizes the
 *  draw: a bound render target's viewport, else the output target's, else
 *  the canvas's viewport in drawn pixels, halved for each mip level below
 *  the top. So a smaller view grows the far floor for its own size rather
 *  than the canvas's. */
export function readDrawnHeight(renderer: DrawingView): number {
    const target =
        renderer.getRenderTarget() ??
        renderer.getOutputRenderTarget?.() ??
        null;
    const height = target
        ? target.viewport.w
        : renderer.getViewport(viewport).w * renderer.getPixelRatio();
    return Math.max(Math.floor(height) >> renderer.getActiveMipmapLevel(), 1);
}

/** Whether the airborne cue is on: a record with no such key, such as one
 *  kept from before the switch, takes the default. */
export function readAirCue(tuning: Partial<Pick<Tuning, "courtAirShadow">>) {
    return (tuning.courtAirShadow ?? tuningDefaults.courtAirShadow) === 1;
}

/** The shadow and wheel tracks continue onto the sand beyond the deck.
 * In play the car uses `carShadowGeometry`. */
export function buildCarGround(wheels: readonly WheelPlace[], ownSlot = true) {
    // The parked car shades a wider area than the vertical cue in play.
    const parkedShade = { halfWidth: 0.62, halfLength: 0.85 };
    const sand = new PlaneGeometry(1.48, 1.94, 54, 68).rotateX(-Math.PI / 2);
    const vertices = sand.getAttribute("position");
    const contact = new Float32Array(vertices.count);
    const sunlight = new Float32Array(vertices.count * 3);
    // Other cars cast into the beach map at their own slot angles.
    const shadow = ownSlot ? makeCarShade() : null;
    const tracks = new Float32Array(vertices.count * 2);
    const detail = new Float32Array(vertices.count * 2);
    for (let index = 0; index < vertices.count; index++) {
        const x = vertices.getX(index);
        const z = vertices.getZ(index);

        const path = wheelPath(x, -z);
        tracks[index * 2] = path.side;
        tracks[index * 2 + 1] = path.run;
        const under = measureLength(
            x / parkedShade.halfWidth,
            z / parkedShade.halfLength,
        );
        // The low chassis blocks the sky even where the tires do not
        // touch. Its underside opens to the sky toward the sill.
        let sky = 1 - 0.4 * ease(0.96, 0.3, under);
        let shade = 0.46 * ease(0.98, 0.29, under);
        for (const hub of wheels) {
            const across = x - hub.x;
            const along = z - hub.z;
            const reach = measureLength(across / 0.083, along / 0.115);
            if (reach > 2.6) continue;
            sky = Math.min(sky, 1 - 0.86 * ease(2.2, 0.38, reach));
            shade = Math.max(shade, 0.5 * ease(2.04, 0.48, reach));
        }
        // A shallow rut joins the approach without breaking through the deck.
        // Only the player's wheel marks continue on the foreground.
        const fade = ownSlot ? 1 : ease(0.97, 0.69, -z);
        const height = Math.min(
            0.014,
            0.008 + measureTrack(path.side, path.run) * fade,
        );
        detail[index * 2] = fade;
        vertices.setY(index, height);
        const sun = shadow ? 1 - shadow(x, z, height) : 1;
        sunlight[index * 3] = sun;
        sunlight[index * 3 + 1] = sun;
        sunlight[index * 3 + 2] = sky;
        contact[index] = shade;
    }
    sand.computeVertexNormals();
    for (let index = 0; index < vertices.count; index++) {
        const edge = Math.min(
            0.74 - Math.abs(vertices.getX(index)),
            0.97 - Math.abs(vertices.getZ(index)),
        );
        vertices.setY(index, vertices.getY(index) - 0.04 * ease(0.14, 0, edge));
    }
    sand.setAttribute("sandDetail", new BufferAttribute(detail, 2));
    sand.setAttribute("shade", new BufferAttribute(contact, 1));
    sand.setAttribute("sunlight", new BufferAttribute(sunlight, 3));
    sand.setAttribute("track", new BufferAttribute(tracks, 2));
    return sand;
}
