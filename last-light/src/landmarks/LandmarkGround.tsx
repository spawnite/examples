import { useEffect, useMemo } from "react";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
} from "three";
import {
    CoverClearing,
    loadImageTexture,
    setFixedAnisotropy,
    Views,
} from "@spawnite/engine";
import { cosine, hashNumbers, sine } from "@spawnite/engine/core";
import { heartStumpAt } from "../content/heart-stump";
import {
    fortFire,
    fortHut,
    fortTower,
    placeInYard,
    SiteKind,
    type LandmarkSite,
    type GuardianSite,
    type SulfurWorkingSite,
    type YardPoint,
} from "./sites";

//  The ground a landmark's watch wore: the patches it trod bare, at the
//  tower's foot, the hut and the gate's threshold, and the narrow ways it
//  walked, the path from the road's end through the gate to the ladder
//  and the patrol's ring, as soft-edged meshes of pale packed earth laid
//  over the ground. They differ from the dark grass in value, not hue,
//  because the Deep's light keeps little hue. A 4 m paint cell cannot
//  draw a path a person wore 1 to 2 m wide. Decoration: no rule, collider
//  or navmesh reads them.
//  ponytail: the engine has no narrow ground trail, so these strips stand
//  in; a decal or trail piece in the engine's ground would replace them.

/** The painted dirt the strips draw, the trail's own picture. */
const dirtPicture = "/assets/floor/painted-path.webp";
/** Metres of ground one repeat of the picture covers, the trail's tile. */
const pictureTile = 6;
/** The tint over the trail's picture: pale dry dust, a value step over
 *  the Deep's dark grass. */
const dirtTint = new Color("#e2d4b0");
/** Metres the strips stand over the ground, so they never flicker in it
 *  and a face between two vertices clears the ground's ridges. */
const lift = 0.08;
/** Metres between two of a strip's sections along its way, under the
 *  ground's cells, so a face bends with the ground. */
const stepLength = 0.5;

/** A patch of bare ground: its middle in the yard's frame, its radius in
 *  metres, the share of the trail's tint each of its colours keeps where it
 *  is not worn earth, all of it where none is given, and whether it clears
 *  the ground's cover, as every patch does but one drawn over another. */
export interface BarePatch extends YardPoint {
    radius: number;
    shade?: readonly [number, number, number];
    clearsCover?: boolean;
}

/** The Heart's ash, the trail's pale warm dust drawn to a dark cold grey:
 *  pale, it read as snow round the stump in the Deep's light (est. from
 *  the look rounds' shots). */
const heartAsh = [0.16, 0.17, 0.24] as const;
/** The scorch round the stump's foot, near black, drawn over the ash. */
const heartScorch = [0.05, 0.05, 0.065] as const;

/** The bare patches, where feet gathered: the ladder's foot, the hut and
 *  the chest, the camp, and the gate's threshold; at the Heart, the ash
 *  under the stump's roots, the scorch at its foot and the hollow's mouth. The ways wear heaviest
 *  near them. */
function listBarePatches(site: GuardianSite): BarePatch[] {
    if (site.kind === SiteKind.Heart)
        return [
            { ...heartStumpAt, radius: 11, shade: heartAsh },
            {
                ...heartStumpAt,
                radius: 7.5,
                shade: heartScorch,
                clearsCover: false,
            },
            {
                right: 0,
                ahead: site.chest.ahead + 2,
                radius: 3,
                shade: heartAsh,
            },
            { right: 0, ahead: site.yardRadius, radius: 2.6, shade: heartAsh },
        ];
    return [
        { right: fortTower.right, ahead: fortTower.ahead + 4, radius: 3.4 },
        { ...fortHut, radius: 3 },
        { ...fortFire, radius: 2.8 },
        { right: 0, ahead: site.yardRadius, radius: 2.6 },
    ];
}

/** Metres from a bare patch's edge over which a way's wear rises to its
 *  heaviest. */
const wearReach = 5;

/** One way the watch walked: its points in the yard's frame, in order,
 *  its width in metres, and its wear away from the bare patches, from
 *  its faintest stretch to its heaviest, as a share of opaque. */
interface WornWay {
    points: readonly YardPoint[];
    width: number;
    wear: [number, number];
}

/** A smooth value from 0 to 1 along a way, `index` steps in, changing
 *  over about `span` steps, so wear and width drift rather than jump. */
function drift(index: number, span: number, seed: number) {
    const at = index / span;
    const step = Math.floor(at);
    const share = at - step;
    const eased = share * share * (3 - 2 * share);
    return (
        hashNumbers(step, seed) +
        (hashNumbers(step + 1, seed) - hashNumbers(step, seed)) * eased
    );
}

/** The worn way from the gate's threshold to the strongbox, or at the
 *  Heart to the chest in the hollow's mouth. */
export function listStrongboxWay(site: GuardianSite): readonly YardPoint[] {
    if (site.kind === SiteKind.Heart)
        return [
            { right: 0, ahead: site.yardRadius - 1 },
            { right: 1.6, ahead: site.yardRadius * 0.45 },
            { right: 0, ahead: site.chest.ahead + 1.2 },
        ];
    return [
        { right: 0, ahead: site.yardRadius - 1 },
        { right: 3.4, ahead: 7 },
        { right: 7.8, ahead: 2.2 },
        { right: site.chest.right, ahead: site.chest.ahead + 0.8 },
    ];
}

/** The ways: the path from the road's end down the cut track, through the
 *  gate to the ladder's foot; the way from the gate to the chest; and the
 *  patrol's ring round the palisade. */
function listWays(site: GuardianSite): WornWay[] {
    const reach = site.clearing.track;
    const gate = site.yardRadius;
    const run = reach - gate;
    // Keep the bends in order on short tracks and reduce their sideways
    // sway so the strip's inner edge has room to turn.
    const sway = Math.min(1, run / 40);
    const path = [
        ...(run > 0
            ? [
                  { right: 0, ahead: reach },
                  { right: 2.4 * sway, ahead: gate + run * 0.75 },
                  { right: -1.8 * sway, ahead: gate + run * 0.45 },
                  { right: 0.6 * sway, ahead: gate + Math.min(8, run * 0.2) },
              ]
            : []),
        { right: 0, ahead: gate },
        ...(site.kind === SiteKind.WatchFort
            ? [{ right: fortTower.right, ahead: fortTower.ahead + 4 }]
            : []),
    ];
    //  The ring wanders a little off the patrol's circle, as feet do.
    const ring: YardPoint[] = [];
    const count = 64;
    for (let index = 0; index <= count; index++) {
        const angle = (index / count) * Math.PI * 2;
        const radius =
            site.patrol.radius +
            0.6 * sine(3 * angle + 1.3) +
            0.3 * sine(7 * angle + 0.4);
        ring.push({
            right: radius * sine(angle),
            ahead: radius * cosine(angle),
        });
    }
    //  The guards' round, fainter than the keepers' path and broken
    //  where their feet strayed.
    const round: WornWay = { points: ring, width: 1.5, wear: [0, 0.6] };
    //  The Heart has no wall to breach: its track runs on to the hollow.
    if (site.kind === SiteKind.Heart)
        return [
            { points: path, width: 2.4, wear: [0.35, 0.85] },
            { points: listStrongboxWay(site), width: 1.9, wear: [0.45, 0.85] },
            round,
        ];
    return [
        { points: path, width: 2.4, wear: [0.35, 0.85] },
        //  Out through the breach into the stand behind, where the keepers
        //  fled: trodden out past the fallen stakes.
        {
            points: [
                { right: 0, ahead: -site.yardRadius + 2.5 },
                { right: 0.2, ahead: -site.yardRadius - 3 },
                { right: 1.2, ahead: -site.yardRadius - 9 },
            ],
            width: 1.6,
            wear: [0.4, 0.8],
        },
        { points: listStrongboxWay(site), width: 1.9, wear: [0.45, 0.85] },
        round,
    ];
}

/** Each vertex across a strip: its place from one edge to the other, and
 *  its opacity, clear at the edges so the strip feathers into the ground. */
const acrossProfile = [
    [-1, 0],
    [-0.45, 0.62],
    [0, 0.78],
    [0.45, 0.62],
    [1, 0],
] as const;

/** A strip laid over the ground along `way`, `acrossProfile`'s vertices
 *  across it, worn heavier in some stretches than others; its picture's
 *  coordinates in metres over the tile, so it matches the trail. */
function buildStrip(
    site: GuardianSite,
    way: WornWay,
    readHeight: (x: number, z: number) => number,
) {
    const patches = listBarePatches(site);
    //  The Heart's ways are trodden ash, as its patches are, so no pale
    //  trail crosses the ash to its chest.
    const [red, green, blue] =
        site.kind === SiteKind.Heart ? heartAsh : [1, 1, 1];
    const points: { x: number; z: number }[] = [];
    for (let index = 0; index + 1 < way.points.length; index++) {
        const from = placeInYard(site, way.points[index]);
        const to = placeInYard(site, way.points[index + 1]);
        const length = Math.hypot(to.x - from.x, to.z - from.z);
        const steps = Math.max(1, Math.ceil(length / stepLength));
        for (let step = 0; step < steps; step++) {
            const share = step / steps;
            points.push({
                x: from.x + (to.x - from.x) * share,
                z: from.z + (to.z - from.z) * share,
            });
        }
    }
    points.push(placeInYard(site, way.points.at(-1) ?? { right: 0, ahead: 0 }));
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    points.forEach((point, index) => {
        const before = points[Math.max(0, index - 1)];
        const after = points[Math.min(points.length - 1, index + 1)];
        const dx = after.x - before.x;
        const dz = after.z - before.z;
        const length = Math.hypot(dx, dz) || 1;
        //  Across the way, its width breathing along it, and its wear
        //  heavier in some stretches, fading near away in others.
        const across = { x: -dz / length, z: dx / length };
        const half = (way.width / 2) * (0.6 + 0.8 * drift(index, 3, 17));
        const near = Math.min(
            ...patches.map((patch) => {
                const at = placeInYard(site, patch);
                return (
                    Math.hypot(point.x - at.x, point.z - at.z) - patch.radius
                );
            }),
        );
        const crowd = 1 - Math.min(1, Math.max(0, near) / wearReach);
        const [faint, heavy] = way.wear;
        const wear = Math.max(
            faint + (heavy - faint) * drift(index, 5, 29),
            crowd,
        );
        for (const [side, alpha] of acrossProfile) {
            const x = point.x + across.x * half * side;
            const z = point.z + across.z * half * side;
            positions.push(x, readHeight(x, z) + lift, z);
            colors.push(red, green, blue, alpha * wear);
            uvs.push(x / pictureTile, z / pictureTile);
        }
        if (index === 0) return;
        //  Wound counter-clockwise seen from above, so the faces look up
        //  and the default culling keeps them.
        const width = acrossProfile.length;
        const row = index * width;
        const last = row - width;
        for (let lane = 0; lane + 1 < width; lane++)
            indices.push(
                last + lane,
                last + lane + 1,
                row + lane,
                last + lane + 1,
                row + lane + 1,
                row + lane,
            );
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(colors), 4),
    );
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** A bare patch's opacity at its middle. */
const patchMiddle = 0.82;
/** Each ring of a bare patch out from its middle: its share of the
 *  radius and its opacity, clear at the rim so it feathers out. */
const patchProfile = [
    [0.25, 0.8],
    [0.5, 0.74],
    [0.65, 0.62],
    [0.8, 0.42],
    [1, 0],
] as const;
/** Sections round a bare patch. */
const patchSections = 40;

/** A bare patch laid over the ground round `site`'s yard, its rim
 *  wandering in and out. */
export function buildPatch(
    site: Pick<LandmarkSite, "middle" | "gateBearing">,
    patch: BarePatch,
    readHeight: (x: number, z: number) => number,
) {
    const middle = placeInYard(site, patch);
    const [red, green, blue] = patch.shade ?? [1, 1, 1];
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    positions.push(middle.x, readHeight(middle.x, middle.z) + lift, middle.z);
    colors.push(red, green, blue, patchMiddle);
    uvs.push(middle.x / pictureTile, middle.z / pictureTile);
    for (const [share, alpha] of patchProfile)
        for (let section = 0; section < patchSections; section++) {
            const angle = (section / patchSections) * Math.PI * 2;
            const wander = 0.8 + 0.4 * hashNumbers(section, patch.radius * 7);
            const reach = patch.radius * share * wander;
            const x = middle.x + reach * cosine(angle);
            const z = middle.z + reach * sine(angle);
            positions.push(x, readHeight(x, z) + lift, z);
            colors.push(red, green, blue, alpha);
            uvs.push(x / pictureTile, z / pictureTile);
        }
    //  Wound counter-clockwise seen from above, as the strips are: a fan
    //  from the middle to the first ring, then a band between each ring
    //  and the next.
    const ring = (index: number, section: number) =>
        1 + index * patchSections + (section % patchSections);
    for (let section = 0; section < patchSections; section++)
        indices.push(0, ring(0, section + 1), ring(0, section));
    for (let index = 0; index + 1 < patchProfile.length; index++)
        for (let section = 0; section < patchSections; section++)
            indices.push(
                ring(index, section),
                ring(index, section + 1),
                ring(index + 1, section),
                ring(index, section + 1),
                ring(index + 1, section + 1),
                ring(index + 1, section),
            );
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(positions), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(colors), 4),
    );
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

export interface LandmarkGroundProps {
    sites: readonly GuardianSite[];
    /** The ground's height at `x`, `z`, which the strips lie on. */
    readHeight: (x: number, z: number) => number;
}

/** Metres between two clearings along a way, and each one's radius: the
 *  grass parted along the way, thinning out over most of the radius, so
 *  its edge is soft. */
const clearingStep = 1.5;
const clearingRadius = 1.3;
const clearingFalloff = 0.7;

/** Points every `clearingStep` metres along `way`, on the map. */
function listWayPoints(site: GuardianSite, way: WornWay) {
    const found: { x: number; z: number }[] = [];
    for (let index = 0; index + 1 < way.points.length; index++) {
        const from = placeInYard(site, way.points[index]);
        const to = placeInYard(site, way.points[index + 1]);
        const length = Math.hypot(to.x - from.x, to.z - from.z);
        const steps = Math.max(1, Math.ceil(length / clearingStep));
        for (let step = 0; step < steps; step++)
            found.push({
                x: from.x + ((to.x - from.x) * step) / steps,
                z: from.z + ((to.z - from.z) * step) / steps,
            });
    }
    return found;
}

/** Every landmark's ways as strips over the ground `readHeight` reads. */
export function buildWornWays(
    sites: readonly GuardianSite[],
    readHeight: (x: number, z: number) => number,
) {
    return sites.flatMap((site) => [
        ...listBarePatches(site).map((patch) =>
            buildPatch(site, patch, readHeight),
        ),
        ...listWays(site).map((way) => buildStrip(site, way, readHeight)),
    ]);
}

/** `pieces` of ground in one geometry, each disposed, or null where there
 *  are none: one draw for every yard's ground, where a mesh each cost the
 *  camera pass an object for every patch and way in view. */
export function joinGround(pieces: readonly BufferGeometry[]) {
    if (pieces.length === 0) return null;
    const joined = mergeGeometries([...pieces]);
    for (const piece of pieces) piece.dispose();
    if (!joined)
        throw new Error(
            "The ground's patches and ways carry different attributes, so they cannot draw as one.",
        );
    return joined;
}

/** Every landmark's patches and ways as one geometry over the ground
 *  `readHeight` reads, or null where no landmark stands. */
export function buildWornGround(
    sites: readonly GuardianSite[],
    readHeight: (x: number, z: number) => number,
) {
    return joinGround(buildWornWays(sites, readHeight));
}

/** Every landmark's worn ground. */
export function LandmarkGround({ sites, readHeight }: LandmarkGroundProps) {
    const clearings = useMemo(
        () =>
            sites.flatMap((site) =>
                listWays(site).flatMap((way) =>
                    listWayPoints(site, way).map((point) => ({
                        key: `${site.id}-${point.x.toFixed(1)}-${point.z.toFixed(1)}`,
                        center: [point.x, point.z] as const,
                        radius: clearingRadius * (way.width / 1.6),
                    })),
                ),
            ),
        [sites],
    );
    return (
        <>
            {clearings.map((clearing) => (
                <CoverClearing
                    key={clearing.key}
                    center={clearing.center}
                    radius={clearing.radius}
                    falloff={clearingFalloff}
                />
            ))}
            {sites.flatMap((site) =>
                listBarePatches(site)
                    .filter((patch) => patch.clearsCover !== false)
                    .map((patch) => {
                        const at = placeInYard(site, patch);
                        return (
                            <CoverClearing
                                key={`${site.id}-${patch.right}-${patch.ahead}`}
                                center={[at.x, at.z]}
                                radius={patch.radius}
                                falloff={clearingFalloff}
                            />
                        );
                    }),
            )}
            <Views>
                <WornWays sites={sites} readHeight={readHeight} />
            </Views>
        </>
    );
}

/** The material a site's bare ground draws in: the trail's painted dirt
 *  under `tint`, each corner's alpha its feather. */
export function createGroundPatchMaterial(name: string, tint: Color) {
    const picture = loadImageTexture(dirtPicture);
    // ponytail: keep the shared dirt at 0.2.5's cost until plain meshes
    // can mark the patches as decoration.
    setFixedAnisotropy(picture, 1);
    picture.wrapS = RepeatWrapping;
    picture.wrapT = RepeatWrapping;
    picture.colorSpace = SRGBColorSpace;
    return new MeshStandardMaterial({
        name,
        map: picture,
        color: tint,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        roughness: 1,
        polygonOffset: true,
        polygonOffsetFactor: -2,
    });
}

/** The ways the watch walked, as strips over the ground. */
function WornWays({ sites, readHeight }: LandmarkGroundProps) {
    const material = useMemo(
        () => createGroundPatchMaterial("landmark-worn-way", dirtTint),
        [],
    );
    const ground = useMemo(
        () => buildWornGround(sites, readHeight),
        [sites, readHeight],
    );
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => () => ground?.dispose(), [ground]);
    if (!ground) return null;
    return (
        <mesh
            geometry={ground}
            material={material}
            receiveShadow
            renderOrder={1}
        />
    );
}

const workingPatch: BarePatch = { right: 0, ahead: 0, radius: 16 };
const workingTint = new Color("#988a76");

interface WorkingGroundProps {
    sites: readonly SulfurWorkingSite[];
    readHeight: LandmarkGroundProps["readHeight"];
}

/** The miners' open yard, with loose dust between the rocks. */
export function WorkingGround({ sites, readHeight }: WorkingGroundProps) {
    return (
        <>
            {sites.map(({ id, middle }) => (
                <CoverClearing
                    key={id}
                    center={[middle.x, middle.z]}
                    radius={workingPatch.radius}
                    falloff={clearingFalloff}
                />
            ))}
            <Views>
                <WorkingDust sites={sites} readHeight={readHeight} />
            </Views>
        </>
    );
}

function WorkingDust({ sites, readHeight }: WorkingGroundProps) {
    const material = useMemo(
        () => createGroundPatchMaterial("working-dust", workingTint),
        [],
    );
    const ground = useMemo(
        () =>
            joinGround(
                sites.map((site) => buildPatch(site, workingPatch, readHeight)),
            ),
        [sites, readHeight],
    );
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => () => ground?.dispose(), [ground]);
    if (!ground) return null;
    return (
        <mesh
            geometry={ground}
            material={material}
            receiveShadow
            renderOrder={1}
        />
    );
}
