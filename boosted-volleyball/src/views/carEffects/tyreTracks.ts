import { BufferAttribute, BufferGeometry, MathUtils, Mesh } from "three";
import {
    abs,
    attribute,
    clamp,
    float,
    fract,
    fwidth,
    mix,
    sin,
    smoothstep,
    uniform,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";

//  The tracks a car's rear tyres press into the sand: one ribbon for each
//  tyre, a ring of cross cuts laid along its path, which darken the floor
//  under them and fade by their age on the GPU. A ribbon writes the cut
//  under the tyre as the car moves and nothing while it stands, and is one
//  draw that lives as long as its newest cut.

/** The cuts a ribbon holds, and the metres between two. */
const cutCount = 400;
export const cutSpacing = 0.25;
/** The metres of track a ribbon holds at the least, its spare cuts left out.
 *  A car at 23 m/s lays it in 4 s, under the seconds a track lasts, so a
 *  track fades by its distance from the tyre too, and no cut is dark when
 *  the ring takes it back. */
export const trackReach = (cutCount - 6) * cutSpacing;
/** Metres over the floor a track lies, under the blob's shadow. */
const trackLift = 0.006;
/** Half a track's width, and half of one a tyre drags sideways, metres: the
 *  trough it presses and the sand pushed up at each side. */
const halfWidth = 0.05;
const halfLength = 0.16;
/** How much of the floor a whole track's trough and its ridges cover. */
const trackDarkness = 0.45;
const ridgeCover = 0.3;
/** Metres from one bar of the tread to the next. */
const treadSpacing = 0.11;
/** A tyre that moves further than this in a frame was set down there,
 *  metres. */
const setDownDistance = 3;

/** The moment the page draws, in seconds of play, and how long a track
 *  lasts, shared by every ribbon. */
export const trackNow = uniform(0);
export const trackSeconds = uniform(6);

/** How far along its track the drawn ribbon's tyre is, metres. */
const headAlong = uniform(0).onObjectUpdate(
    ({ object }) => (object?.userData.along as number | undefined) ?? 0,
);

let material: MeshBasicNodeMaterial | undefined;

/** The one material every track draws with. */
export function readTrackMaterial() {
    if (material) return material;
    //  How hard the sand was pressed, when, how far along the track, and
    //  where across it, -1 to 1.
    const mark = attribute<"vec4">("mark", "vec4");
    const age = trackNow.sub(mark.y).div(trackSeconds);
    const behind = headAlong.sub(mark.z).div(trackReach);
    const fresh = float(1)
        .sub(smoothstep(0.35, 1, age))
        .mul(float(1).sub(smoothstep(0.6, 1, behind)));
    const across = abs(mark.w);
    //  The trough, dark, and the ridges beside it, which catch the light.
    const trough = float(1).sub(smoothstep(0.4, 0.72, across));
    const ridge = smoothstep(0.55, 0.78, across).mul(
        float(1).sub(smoothstep(0.82, 1, across)),
    );
    //  Bars that lean back from the middle, as a paddle tyre's, gone where
    //  they would shimmer.
    const bars = mark.z.div(treadSpacing).add(across.mul(0.6));
    const detail = clamp(float(1).sub(fwidth(bars).mul(1.6)), 0, 1);
    const tread = smoothstep(0.12, 0.42, abs(fract(bars).sub(0.5)));
    //  Loose sand takes no even print: the press comes and goes along it.
    const uneven = sin(mark.z.mul(2.3))
        .add(sin(mark.z.mul(5.9).add(1.7)))
        .mul(0.13)
        .add(0.82);
    material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
    });
    material.colorNode = mix(
        vec3(0.06, 0.036, 0.017),
        vec3(0.42, 0.28, 0.14),
        ridge.div(ridge.add(trough).add(0.001)),
    );
    material.opacityNode = mark.x
        .mul(fresh)
        .mul(uneven)
        .mul(
            trough
                .mul(float(1).sub(detail.mul(tread).mul(0.4)))
                .mul(trackDarkness)
                .add(ridge.mul(ridgeCover)),
        );
    material.name = "Tyre track";
    return material;
}

/** One tyre's track. */
export interface TrackRibbon {
    mesh: Mesh<BufferGeometry, MeshBasicNodeMaterial>;
    place: BufferAttribute;
    mark: BufferAttribute;
    /** The cut under the tyre. */
    head: number;
    /** Where the last fixed cut lies and how far along it is. */
    x: number;
    z: number;
    along: number;
    /** Whether the tyre is pressing the sand. */
    isLaying: boolean;
    /** When the newest cut was laid, seconds of play. */
    laidAt: number;
}

/** An empty ribbon, hidden until a tyre lays it. */
export function createTrackRibbon(): TrackRibbon {
    const place = new BufferAttribute(new Float32Array(cutCount * 2 * 3), 3);
    const mark = new BufferAttribute(new Float32Array(cutCount * 2 * 4), 4);
    const index = new Uint16Array(cutCount * 6);
    for (let cut = 0; cut < cutCount; cut++) {
        const left = cut * 2;
        const next = ((cut + 1) % cutCount) * 2;
        index.set([left, left + 1, next, next, left + 1, next + 1], cut * 6);
        place.setY(left, trackLift);
        place.setY(left + 1, trackLift);
        mark.setW(left, -1);
        mark.setW(left + 1, 1);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", place);
    geometry.setAttribute("mark", mark);
    geometry.setIndex(new BufferAttribute(index, 1));
    const mesh = new Mesh(geometry, readTrackMaterial());
    mesh.name = "tyre track";
    mesh.renderOrder = -2;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return {
        mesh,
        place,
        mark,
        head: 0,
        x: 0,
        z: 0,
        along: 0,
        isLaying: false,
        laidAt: -Infinity,
    };
}

/** A tyre on the sand this frame. */
export interface TyrePress {
    /** Where it stands. */
    x: number;
    z: number;
    /** The way it moves over the sand, 1 long, and the way it rolls. */
    moveX: number;
    moveZ: number;
    rollX: number;
    rollZ: number;
    /** How hard it presses, 0 to 1. */
    strength: number;
    /** Seconds of play. */
    seconds: number;
}

/** Writes one cut of `ribbon`, `half` metres either side of its middle. */
function writeCut(
    ribbon: TrackRibbon,
    cut: number,
    { x, z, moveX, moveZ, seconds }: TyrePress,
    half: number,
    strength: number,
    along: number,
) {
    const { place, mark } = ribbon;
    const left = cut * 2;
    //  Across the way it moves: its left is the move turned a quarter.
    place.setX(left, x + moveZ * half);
    place.setZ(left, z - moveX * half);
    place.setX(left + 1, x - moveZ * half);
    place.setZ(left + 1, z + moveX * half);
    for (const vertex of [left, left + 1]) {
        mark.setX(vertex, strength);
        mark.setY(vertex, seconds);
        mark.setZ(vertex, along);
    }
    touch(place, left * 3, 6);
    touch(mark, left * 4, 8);
}

/** Ranges past this many send the whole attribute once instead: a page that
 *  draws nothing takes none of them up. */
const mostRanges = 32;

/** Marks `count` numbers of `attribute` from `start` for the GPU. */
function touch(attribute: BufferAttribute, start: number, count: number) {
    if (attribute.updateRanges.length >= mostRanges) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, attribute.array.length);
    } else attribute.addUpdateRange(start, count);
    attribute.needsUpdate = true;
}

/** Clears the press of one cut where it lies. */
function clearCut({ mark }: TrackRibbon, cut: number) {
    mark.setX(cut * 2, 0);
    mark.setX(cut * 2 + 1, 0);
    touch(mark, cut * 8, 8);
}

/** Starts the next cut at the tyre. The one after it is brought to the tyre
 *  and the one after that cleared where it lies, so the piece between them,
 *  from the newest cut to the oldest, has no press at either end. */
function advance(
    ribbon: TrackRibbon,
    press: TyrePress,
    half: number,
    strength: number,
) {
    ribbon.head = (ribbon.head + 1) % cutCount;
    writeCut(ribbon, ribbon.head, press, half, strength, ribbon.along);
    const spare = (ribbon.head + 1) % cutCount;
    writeCut(ribbon, spare, press, 0, 0, ribbon.along);
    clearCut(ribbon, (spare + 1) % cutCount);
}

/** Presses the tyre's track on to where it stands this frame. */
export function pressTrack(ribbon: TrackRibbon, press: TyrePress) {
    //  The tyre's outline across the way it moves.
    const rolling = Math.min(
        1,
        Math.abs(press.moveX * press.rollX + press.moveZ * press.rollZ),
    );
    const half = MathUtils.lerp(halfLength, halfWidth, rolling);
    if (Math.hypot(press.x - ribbon.x, press.z - ribbon.z) > setDownDistance)
        liftTrack(ribbon);
    if (!ribbon.isLaying) {
        ribbon.isLaying = true;
        //  The two cuts a start spends count as track, so the distance
        //  behind the tyre is never less than its cuts.
        ribbon.along += 2 * cutSpacing;
        ribbon.x = press.x;
        ribbon.z = press.z;
        //  A cut of no strength, then the one that follows the tyre.
        advance(ribbon, press, half, 0);
        advance(ribbon, press, half, press.strength);
    }
    const moved = Math.hypot(press.x - ribbon.x, press.z - ribbon.z);
    ribbon.mesh.userData.along = ribbon.along + moved;
    if (moved < 1e-3) return;
    ribbon.laidAt = press.seconds;
    writeCut(
        ribbon,
        ribbon.head,
        press,
        half,
        press.strength,
        ribbon.along + moved,
    );
    if (moved < cutSpacing) return;
    ribbon.along += moved;
    ribbon.x = press.x;
    ribbon.z = press.z;
    advance(ribbon, press, half, press.strength);
}

/** Ends the track where it is: the tyre left the sand. */
export function liftTrack(ribbon: TrackRibbon) {
    if (!ribbon.isLaying) return;
    ribbon.isLaying = false;
    clearCut(ribbon, ribbon.head);
}
