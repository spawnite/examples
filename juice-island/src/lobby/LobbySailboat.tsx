import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import hullFoam from "@spawnite/assets/particles/hull-foam.json";
import {
    CatmullRomCurve3,
    Color,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    MeshLambertMaterial,
    RepeatWrapping,
    Vector3,
    type Group,
    type Material,
} from "three";
import {
    defineIdleMotion,
    Emitter,
    IdleMotion,
    IdleMotionKind,
    ModelView,
    Wake,
    type ModelMaterial,
    type WakeProps,
} from "@spawnite/engine";
import { readHalfSpan } from "./lobbyLayout";
import { sailboatScale, type MiniatureSpot } from "./Miniatures";
import { readIslandCell, readIslandLand } from "./miniatureGround";
import { placeIslets, type IsletRock } from "./isletPlaces";
import { readSailCurve } from "./SailRoute";
import { hashPoint } from "../views/scatter";
import { glowWhiteFaces } from "../views/selfGlow";

//  The one boat that sails the lobby's open sea: in
//  along the Sail route toward the picked island from past the route's
//  start, round well short of its shore, and back out along a lane beside
//  the route, on a loop that keeps it moving mid-channel, so its wake
//  always trails it on open water. The route is the one the dashes draw,
//  so the boat rides them.

/** Halves of the island's slot the loop reaches past the route's start,
 *  longest first, so the boat sails a long straight leg before it turns;
 *  the last two start inside the route, past an islet or a crowded row's
 *  shore at its start. */
const outerReaches = [1.6, 1, 0.4, 0, -0.5, -1];
/** The Sail route's shares where the loop turns back, furthest in first:
 *  the turn stands short of the arrowhead, so its wake curls on open
 *  water. */
const turnShares = [0.75, 0.6, 0.45, 0.3];
/** Halves of the island's slot between the route and the lane the boat
 *  sails back out along, widest first: a packed row leaves a narrow
 *  channel. */
const laneOffsets = [0.45, 0.3, 0.18, 0.08];
/** Its wake, from its stern, at the view's +z, in the lobby's metres
 *  for a boat at scale 1, the friends row's, and scaled with the boat:
 *  narrower than the hull's beam where it leaves, so its streaks start
 *  thin, spreading into a V about 20° across and lasting long enough to
 *  trail the boat by four times its length. */
export const sternSpot = [0, 0, 2.1] as const;
/** Where the foam round the hull starts, in the same metres: toward the
 *  bow, and 0.2 m up so the swell does not cover it. The library's hull
 *  foam throws it out from either side, and the boat sails on past it, so
 *  it lines the hull's sides to the stern, wider than its beam, as frame
 *  C's white water does. */
const bowSpot = [0, 0.2, -1.4] as const;
/** Over white, so the lit foam reads as bright as the shore's foam by
 *  day; it still dims with the light at night. */
const foamTint = new Color(1.5, 1.5, 1.5);
/** The sailing boat's wake, which any of the game's sailboats wears with
 *  `createLobbyWakeMaterial`, its width, spread and repeat times the
 *  boat's scale. */
export const lobbyWake = {
    width: 1.3,
    spreadSpeed: 0.4,
    color: foamTint,
    lifetimeSeconds: 10,
    opacity: 1,
    //  Held near whole for half its life, so the streaks stay white well
    //  behind the boat, then gone by its end.
    opacityCurve: [
        { share: 0, value: 1 },
        { share: 0.5, value: 0.85 },
        { share: 1, value: 0 },
    ],
    //  Long streaks rather than the engine's churn.
    textureLength: 8,
} satisfies WakeProps;
/** The white water at the stern, a second wake under the streaks, which
 *  any of the game's sailboats wears with `createLobbyWhiteWaterMaterial`,
 *  scaled as `lobbyWake` is: a froth across the wake's width that fades
 *  over a quarter of the streaks' life, so the burst at the hull thins
 *  to its streaks within a few boat lengths. A wake of its own
 *  rather than a shader over the streaks' material, so the streaks' map
 *  keeps the wake's fine coordinate on a long voyage. */
export const lobbyWhiteWater = {
    width: lobbyWake.width,
    spreadSpeed: lobbyWake.spreadSpeed,
    color: foamTint,
    lifetimeSeconds: lobbyWake.lifetimeSeconds / 4,
    opacity: 1,
    //  Twice the streaks' width as it leaves the stern, where it joins
    //  the churn along the hull, narrowing to theirs within a quarter of
    //  its life.
    widthCurve: [
        { share: 0, value: 2 },
        { share: 0.25, value: 1 },
    ],
    //  A finer froth than the streaks' repeat.
    textureLength: lobbyWake.textureLength / 3,
} satisfies WakeProps;

/** Texels across and along the lobby's foam: across fine enough that an
 *  arm a fifth of the wake's width has hard edges. */
const foamAcross = 128;
const foamAlong = 64;
/** The share of the wake's width each streak runs along, from its edge
 *  in, its alpha, and how often a run of it breaks. */
const foamStreaks = [
    { from: 0, to: 0.2, alpha: 1, breaks: 0.08 },
    { from: 0.27, to: 0.33, alpha: 0.9, breaks: 0.3 },
    { from: 0.39, to: 0.43, alpha: 0.75, breaks: 0.45 },
];

let lobbyFoam: DataTexture | undefined;

/** The lobby's wake foam, white with its alpha the pattern: a
 *  crisp V, an opaque arm at each edge and two finer broken streaks inside
 *  it, with clear water down the middle, where the engine's foam is soft
 *  arms and a churn, which at the friends row's 6 pixels a metre blur to
 *  a faint trail. Across is its u, along the water its v. */
function readLobbyFoam() {
    if (lobbyFoam) return lobbyFoam;
    const data = new Uint8Array(foamAcross * foamAlong * 4);
    //  1 inside `from` to `to`, a texel's ramp at each side.
    const band = (at: number, from: number, to: number) =>
        Math.min(1, Math.max(0, (at - from) * foamAcross)) *
        Math.min(1, Math.max(0, (to - at) * foamAcross));
    for (let row = 0; row < foamAlong; row++)
        for (let column = 0; column < foamAcross; column++) {
            const u = (column + 0.5) / foamAcross;
            const edge = Math.min(u, 1 - u);
            const side = u < 0.5 ? 0 : 91;
            let alpha = 0;
            foamStreaks.forEach(({ from, to, alpha: most, breaks }, index) => {
                const isBroken =
                    hashPoint(Math.floor(row / 3) + side, 0, index) < breaks;
                if (!isBroken)
                    alpha = Math.max(alpha, most * band(edge, from, to));
            });
            data.set(
                [255, 255, 255, Math.round(alpha * 255)],
                (row * foamAcross + column) * 4,
            );
        }
    lobbyFoam = new DataTexture(data, foamAcross, foamAlong);
    lobbyFoam.wrapS = RepeatWrapping;
    lobbyFoam.wrapT = RepeatWrapping;
    lobbyFoam.magFilter = LinearFilter;
    lobbyFoam.minFilter = LinearMipmapLinearFilter;
    lobbyFoam.generateMipmaps = true;
    lobbyFoam.needsUpdate = true;
    return lobbyFoam;
}

/** Texels across and along the white water at the stern. */
const churnTexels = 32;

let lobbyChurn: DataTexture | undefined;

/** The white water at the stern, its alpha a froth smoothed over two
 *  texels, from clear patches to solid, across the whole wake. */
function readLobbyChurn() {
    if (lobbyChurn) return lobbyChurn;
    const data = new Uint8Array(churnTexels * churnTexels * 4);
    for (let row = 0; row < churnTexels; row++)
        for (let column = 0; column < churnTexels; column++) {
            let froth = 0;
            for (const [across, along] of [
                [0, 0],
                [1, 0],
                [0, 1],
                [1, 1],
            ])
                froth +=
                    hashPoint(
                        (column + across) % churnTexels,
                        (row + along) % churnTexels,
                        7,
                    ) / 4;
            data.set(
                [255, 255, 255, Math.round(Math.min(1, froth * 2) * 255)],
                (row * churnTexels + column) * 4,
            );
        }
    lobbyChurn = new DataTexture(data, churnTexels, churnTexels);
    lobbyChurn.wrapS = RepeatWrapping;
    lobbyChurn.wrapT = RepeatWrapping;
    lobbyChurn.magFilter = LinearFilter;
    lobbyChurn.minFilter = LinearMipmapLinearFilter;
    lobbyChurn.generateMipmaps = true;
    lobbyChurn.needsUpdate = true;
    return lobbyChurn;
}

/** The engine's lit foam, so it takes the lobby's light and night, with
 *  the lobby's map in place of its own. */
export const createLobbyWakeMaterial: ModelMaterial = (original) => {
    if (!(original instanceof MeshLambertMaterial))
        throw new Error(
            "The lobby's wake expects the engine's MeshLambertMaterial",
        );
    original.map = readLobbyFoam();
    return original;
};

/** The engine's lit foam with the white water's froth as its map. */
export const createLobbyWhiteWaterMaterial: ModelMaterial = (original) => {
    if (!(original instanceof MeshLambertMaterial))
        throw new Error(
            "The lobby's white water expects the engine's MeshLambertMaterial",
        );
    original.map = readLobbyChurn();
    return original;
};
/** The sailboat's file in the lobby's light: its sail, the file's one
 *  near-white colour, glows a little, so it reads white from the lobby's
 *  camera, which sees its shaded side with the sun ahead. The file paints every part on one material, so the
 *  glow takes the faces whose every channel is light, which only the sail
 *  is. */
const sailGlow = 0.9;
export const createLobbySailboatMaterial: ModelMaterial = (
    original: Material,
) => {
    const material = original.clone();
    glowWhiteFaces(material, sailGlow);
    return material;
};

/** How the lobby's sailboat draws, which its warm copy draws too. */
export const lobbySailboat = {
    name: "sailboat",
    material: createLobbySailboatMaterial,
};

/** Island metres a second it sails, the Sail route's dashes' flow. */
const sailSpeed = 6;

/** Its rock on the swell, as the island's boat rocks; a handle of its
 *  own, since the island's boat may ride the island's at once. */
const sailboatSwell = defineIdleMotion({
    kind: IdleMotionKind.Float,
    periodSeconds: 4.5,
    height: 0,
    rollRadians: 0.045,
    pitchRadians: 0.015,
    pivot: [0, 0.3, 0],
    seed: 11,
});

const point = new Vector3();
const ahead = new Vector3();

/** The boat's turn about y as it sails from `from` to `to`: the engine
 *  draws a model file's +z bow at the view's -z, every entity's front, so
 *  -z leads. */
export function readSailHeading(from: Vector3, to: Vector3) {
    return Math.atan2(from.x - to.x, from.z - to.z);
}

interface LobbySailboatProps {
    spot: MiniatureSpot;
    /** Every island the lobby draws, which the lane keeps clear of. */
    spots: readonly MiniatureSpot[];
}

/** Points the loop is tried at, and lobby metres from its keel that stay
 *  clear of every island's land and every islet, the picked island's too:
 *  at least the hull's half beam, and at best the shore's foam and the
 *  wake's first spread too, so the foam the boat lays never lies on the
 *  shore's. A packed channel cannot keep all of it, so the clearance
 *  between the two is read in steps. */
const loopSamples = 120;
const halfBeam = 1;
const shoreClearance = 2.5;
const clearanceSteps = 4;
/** Lobby metres a cell of the clearance field spans. */
const fieldCell = 0.25;

/** The loop the lobby's boat sails round `spot`, the picked island: in
 *  along the Sail route from past its start, and out along a lane beside
 *  it. It takes the longest loop that keeps the whole clearance from every
 *  island's land and every islet; else the one that keeps the most, and of
 *  those the one whose keel crosses land least. */
export function buildSailLoop(
    spot: MiniatureSpot,
    spots: readonly MiniatureSpot[],
    isUpright: boolean,
) {
    const route = readSailCurve(spot, isUpright);
    const half = readHalfSpan(spot);
    const chord = route.getPoint(1).sub(route.getPoint(0)).normalize();
    const across = new Vector3(-chord.z, 0, chord.x);
    //  The field covers every loop: the route's middle out past its
    //  longest reach, its widest lane and the whole clearance.
    const middle = route.getPoint(0.5);
    const fieldReach =
        route.getLength() / 2 +
        (outerReaches[0] + laneOffsets[0]) * half +
        shoreClearance;
    //  My islands' sandbars come in as spots, read as island
    //  land, so the field keeps the loop clear of it as of every island.
    const field = buildClearanceField({
        x: middle.x,
        z: middle.z,
        reach: fieldReach,
        spots,
        islets: placeIslets({ spots }),
    });
    const buildLoop = (reach: number, turn: number, offset: number) => {
        //  The route's start joins the loop only where the loop reaches
        //  past it.
        const coming = [
            route.getPoint(0).addScaledVector(chord, -reach * half),
            ...(reach > 0 ? [0] : [])
                .concat(turn / 2, turn)
                .map((share) => route.getPoint(share)),
        ];
        return new CatmullRomCurve3(
            [
                ...coming,
                ...[...coming]
                    .reverse()
                    .map((at) =>
                        at.clone().addScaledVector(across, offset * half),
                    ),
            ],
            true,
        );
    };
    let best = buildLoop(0, turnShares[0], laneOffsets[0]);
    let bestClearance: LoopClearanceResult = {
        steps: -1,
        landSamples: Infinity,
    };
    for (const reach of outerReaches)
        for (const turn of turnShares)
            for (const offset of laneOffsets)
                for (const side of [1, -1]) {
                    const loop = buildLoop(reach, turn, offset * side);
                    const clearance = readLoopClearance(loop, field);
                    if (clearance.steps === clearanceSteps) return loop;
                    if (
                        clearance.steps > bestClearance.steps ||
                        (clearance.steps === bestClearance.steps &&
                            clearance.landSamples < bestClearance.landSamples)
                    )
                        [best, bestClearance] = [loop, clearance];
                }
    return best;
}

/** What a clearance field covers: a square `reach` lobby metres each way
 *  round `x`, `z`, and the islands and islets in it. */
export interface ClearanceFieldOptions {
    x: number;
    z: number;
    reach: number;
    spots: readonly MiniatureSpot[];
    islets: readonly IsletRock[];
}

/** Lobby metres from each cell of a square to the nearest land or islet,
 *  from its corner `x`, `z`, a row of `columns` cells at a time. */
export interface ClearanceField {
    x: number;
    z: number;
    columns: number;
    metres: Float32Array;
}

/** How much a chamfer distance of 1 and the square root of 2 a step can
 *  overstate the straight distance: by 1 / cos(22.5°) at most. */
const chamferStretch = 1 / Math.cos(Math.PI / 8);

/** The clearance field round a loop: each cell that any island's land or
 *  islet touches is 0, and every other cell takes its distance to the
 *  nearest of them by a chamfer distance transform, the two-pass sweep of
 *  Borgefors (1986), so each loop reads its clearance in one lookup a
 *  sample rather than a ring of land reads. */
export function buildClearanceField({
    x,
    z,
    reach,
    spots,
    islets,
}: ClearanceFieldOptions): ClearanceField {
    const columns = Math.ceil((2 * reach) / fieldCell) + 1;
    const cornerX = x - reach;
    const cornerZ = z - reach;
    const metres = new Float32Array(columns * columns).fill(Infinity);
    //  Every cell a box of land touches, a cell spanning half a cell each
    //  way round its middle.
    const toCells = (from: number, to: number, corner: number) => [
        Math.max(0, Math.ceil((from - corner) / fieldCell - 0.5)),
        Math.min(columns - 1, Math.floor((to - corner) / fieldCell + 0.5)),
    ];
    const markLand = (
        minX: number,
        maxX: number,
        minZ: number,
        maxZ: number,
    ) => {
        const [firstColumn, lastColumn] = toCells(minX, maxX, cornerX);
        const [firstRow, lastRow] = toCells(minZ, maxZ, cornerZ);
        for (let row = firstRow; row <= lastRow; row++)
            for (let column = firstColumn; column <= lastColumn; column++)
                metres[row * columns + column] = 0;
    };
    for (const islet of islets)
        markLand(
            islet.x - islet.radius,
            islet.x + islet.radius,
            islet.z - islet.radius,
            islet.z + islet.radius,
        );
    const land = readIslandLand();
    for (const spot of spots) {
        const halfCell = (readIslandCell() * spot.scale) / 2;
        for (let index = 0; index < land.length; index += 2) {
            const landX = spot.x + land[index] * spot.scale;
            const landZ = spot.z + land[index + 1] * spot.scale;
            if (
                Math.abs(landX - x) > reach + halfCell ||
                Math.abs(landZ - z) > reach + halfCell
            )
                continue;
            markLand(
                landX - halfCell,
                landX + halfCell,
                landZ - halfCell,
                landZ + halfCell,
            );
        }
    }
    const diagonal = fieldCell * Math.SQRT2;
    const relax = (index: number, from: number, step: number) => {
        if (metres[from] + step < metres[index])
            metres[index] = metres[from] + step;
    };
    for (let row = 0; row < columns; row++)
        for (let column = 0; column < columns; column++) {
            const index = row * columns + column;
            if (column > 0) relax(index, index - 1, fieldCell);
            if (row > 0) {
                relax(index, index - columns, fieldCell);
                if (column > 0) relax(index, index - columns - 1, diagonal);
                if (column < columns - 1)
                    relax(index, index - columns + 1, diagonal);
            }
        }
    for (let row = columns - 1; row >= 0; row--)
        for (let column = columns - 1; column >= 0; column--) {
            const index = row * columns + column;
            if (column < columns - 1) relax(index, index + 1, fieldCell);
            if (row < columns - 1) {
                relax(index, index + columns, fieldCell);
                if (column < columns - 1)
                    relax(index, index + columns + 1, diagonal);
                if (column > 0) relax(index, index + columns - 1, diagonal);
            }
        }
    return { x: cornerX, z: cornerZ, columns, metres };
}

/** Lobby metres from `at` to the nearest land or islet, as `field` bounds
 *  it from below: the chamfer distance at its nearest cell, less what the
 *  chamfer can overstate, less a cell's diagonal, half for `at` within its
 *  cell and half for the land within the cell it touches; past the field,
 *  as far as the field reaches. */
export function readFieldClearance(field: ClearanceField, at: Vector3) {
    const column = Math.round((at.x - field.x) / fieldCell);
    const row = Math.round((at.z - field.z) / fieldCell);
    if (
        column < 0 ||
        row < 0 ||
        column >= field.columns ||
        row >= field.columns
    )
        return shoreClearance;
    return (
        field.metres[row * field.columns + column] / chamferStretch -
        fieldCell * Math.SQRT2
    );
}

/** How many steps of clearance a loop keeps from every island's land and
 *  islet along its whole way, -1 where its keel crosses one, and at how
 *  many of its samples it does. Step 0 keeps the keel off land, step 1 the
 *  hull's beam, and the last the whole shore's clearance. */
interface LoopClearanceResult {
    steps: number;
    landSamples: number;
}

/** The clearance `loop` keeps on `field`. Each read takes off half a
 *  sample's spacing, so the way between two samples is read too. */
function readLoopClearance(
    loop: CatmullRomCurve3,
    field: ClearanceField,
): LoopClearanceResult {
    let steps = clearanceSteps;
    let landSamples = 0;
    const pad = loop.getLength() / loopSamples / 2;
    for (let sample = 0; sample < loopSamples; sample++) {
        loop.getPointAt(sample / loopSamples, point);
        const metres = readFieldClearance(field, point) - pad;
        if (metres <= 0) {
            landSamples++;
            steps = -1;
            continue;
        }
        while (steps > 0 && metres < readClearanceReach(steps)) steps--;
    }
    return { steps, landSamples };
}

/** Lobby metres off the keel that clearance `step` keeps clear. */
function readClearanceReach(step: number) {
    return (
        halfBeam +
        ((step - 1) / (clearanceSteps - 1)) * (shoreClearance - halfBeam)
    );
}

/** The lobby's sailing boat round `spot`, the picked island. */
export function LobbySailboat({ spot, spots }: LobbySailboatProps) {
    const isUpright = useThree(({ size }) => size.width < size.height);
    const boatRef = useRef<Group>(null);
    const curve = useMemo(
        () => buildSailLoop(spot, spots, isUpright),
        [spot, spots, isUpright],
    );
    const lapSeconds = curve.getLength() / (sailSpeed * spot.scale);
    //  Seconds it has sailed, which hold while the world holds, as its
    //  wake's do.
    const sailedRef = useRef(0);
    useFrame((_state, deltaSeconds) => {
        sailedRef.current += deltaSeconds;
        const boat = boatRef.current;
        if (boat === null) return;
        const share = (sailedRef.current / lapSeconds) % 1;
        curve.getPointAt(share, point);
        curve.getPointAt((share + 0.002) % 1, ahead);
        boat.position.copy(point);
        boat.rotation.y = readSailHeading(point, ahead);
    });
    const boatScale = spot.scale * sailboatScale;
    return (
        <group ref={boatRef} name="lobby sailboat" scale={boatScale}>
            <IdleMotion motion={sailboatSwell}>
                <ModelView {...lobbySailboat} />
            </IdleMotion>
            <group position={[...bowSpot]}>
                <Emitter effect={hullFoam} color={foamTint} />
            </group>
            {(
                [
                    [lobbyWhiteWater, createLobbyWhiteWaterMaterial],
                    [lobbyWake, createLobbyWakeMaterial],
                ] as const
            ).map(([props, material]) => (
                <Wake
                    key={props.lifetimeSeconds}
                    position={[...sternSpot]}
                    material={material}
                    {...props}
                    width={props.width * boatScale}
                    spreadSpeed={props.spreadSpeed * boatScale}
                    textureLength={props.textureLength * boatScale}
                />
            ))}
        </group>
    );
}
