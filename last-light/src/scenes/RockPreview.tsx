import { useMemo } from "react";
import {
    GroundTrait,
    InstancedModel,
    NavMeshAround,
    type InstancePlacement,
    requireHeightfieldSurface,
    useQueryFirst,
    useTrait,
} from "@spawnite/engine";
import { ForestEdge } from "./ForestEdge";
import models from "../models.json";
import {
    MinedState,
    minedStates,
    oreRockBrokenKind,
    oreRockKind,
    seatMineralRock,
    type MineralSeat,
} from "../content/ore-rock";
import { sulfurRockBrokenKind, sulfurRockKind } from "../content/sulfur-rock";

//  A room and `spawnite play` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

//  The mineable rocks' art preview on the valley: the ore's and the
//  sulfur's rock in each mined state at the player's scale, beside a
//  scenery granite, and the last state of each on a slope, uphill and
//  downhill of a point a player stands at to look. Fixed art, no rules: a
//  room mines none of these, so the preview stands without the gathering's
//  states.

/** Where the preview's player spawns, on flat ground in the valley's woods
 *  east of the plaza, at the foot of a hillside, and the way the character
 *  faces, toward the rows. */
export const rockPreviewSpawn = {
    position: [420, 4, 40] as [number, number, number],
    facing: Math.PI,
};

/** Where a player stands to look at the slope's pair: the hillside 40 m east
 *  of the spawn, about 19° (`spawnite map query --map valley --at 460,40`),
 *  its way down toward -x. */
export const rockPreviewSlope = { x: 460, z: 40 };

/** The two families, each its whole and its broken kind. */
const families = {
    ore: { whole: oreRockKind, broken: oreRockBrokenKind },
    sulfur: { whole: sulfurRockKind, broken: sulfurRockBrokenKind },
} as const;

type Family = keyof typeof families;

/** One rock of the preview: its family, its state, and its place in
 *  metres from the spawn, across x and z. */
interface PreviewRock {
    family: Family;
    state: MinedState;
    x: number;
    z: number;
    yawRadians: number;
}

/** The flat rows, right of the forest's own granite by the spawn: the
 *  ore's three states 4 m out, the sulfur's 8 m out, the full rock on the
 *  left of each. */
const rows: readonly PreviewRock[] = [
    { family: "ore", state: MinedState.Full, x: 3, z: -4, yawRadians: 0.3 },
    { family: "ore", state: MinedState.Half, x: 6.2, z: -4, yawRadians: 1.9 },
    { family: "ore", state: MinedState.Last, x: 9.2, z: -4, yawRadians: 4.1 },
    { family: "sulfur", state: MinedState.Full, x: 3, z: -8, yawRadians: 2.6 },
    {
        family: "sulfur",
        state: MinedState.Half,
        x: 6.2,
        z: -8,
        yawRadians: 5.2,
    },
    {
        family: "sulfur",
        state: MinedState.Last,
        x: 9.2,
        z: -8,
        yawRadians: 0.8,
    },
];

/** The other route for the mined states, beside the chosen one 12 m out:
 *  the whole block scaled down, half and last, ore on the left. */
const scaledStates = [
    [0.82, 0.66, 0.82],
    [0.6, 0.46, 0.6],
] as const;

/** The model a rock in `state` of `family` stands as. */
function readModel(family: Family, state: MinedState) {
    const kinds = families[family];
    return (minedStates[state].isBroken ? kinds.broken : kinds.whole).model;
}

/** The scenery granite beside the rows, the boulders' largest. */
const granite = {
    model: "rock-painted-a",
    x: 13.5,
    z: -6,
    yawRadians: 1.1,
} as const;

/** The granite's depth under its origin, which a copy sinks so its origin
 *  stands on the ground. */
const graniteSink = -models[granite.model].bounds.min[1];

interface Ground {
    readHeightAt(point: { x: number; z: number }): number;
}

/** Where the scenery granite stands: its origin on the ground, sunk by
 *  its depth under it. */
function seatGranite(ground: Ground, x: number, z: number) {
    return {
        position: [x, ground.readHeightAt({ x, z }) - graniteSink, z] as [
            number,
            number,
            number,
        ],
        yawRadians: granite.yawRadians,
    };
}

/** The slope's degrees at `x`, `z`, and the way down it across x and z. */
function readSlope(ground: Ground, x: number, z: number) {
    const step = 1;
    const dx =
        (ground.readHeightAt({ x: x + step, z }) -
            ground.readHeightAt({ x: x - step, z })) /
        (2 * step);
    const dz =
        (ground.readHeightAt({ x, z: z + step }) -
            ground.readHeightAt({ x, z: z - step })) /
        (2 * step);
    const rise = Math.hypot(dx, dz);
    return {
        degrees: (Math.atan(rise) * 180) / Math.PI,
        down: rise > 1e-6 ? { x: -dx / rise, z: -dz / rise } : { x: 0, z: 1 },
    };
}

/** The preview's rocks on the ground: the rows, the granite, and on the
 *  slope each family's last piece, the ore's 1.5 m uphill of the point
 *  and the sulfur's 1.5 m downhill, so a player looks at one above the
 *  feet and one below. The game's contact reaches a last piece on this
 *  slope from below and from beside it, never from straight uphill
 *  (`test/content/ore-rock-contact.test.ts`). */
function placePreview(ground: Ground) {
    const [sx, , sz] = rockPreviewSpawn.position;
    const placed = new Map<string, InstancePlacement[]>();
    const add = (model: string, placement: InstancePlacement) =>
        placed.set(model, [...(placed.get(model) ?? []), placement]);
    const place = (
        model: MineralSeat["model"],
        x: number,
        z: number,
        yawRadians: number,
        scale: readonly [number, number, number],
    ) =>
        add(model, seatMineralRock(ground, { model, x, z, yawRadians, scale }));
    for (const rock of rows)
        place(
            readModel(rock.family, rock.state),
            sx + rock.x,
            sz + rock.z,
            rock.yawRadians,
            minedStates[rock.state].scale,
        );
    scaledStates.forEach((scale, index) => {
        place(oreRockKind.model, sx + 3 + index * 2.2, sz - 12, 1.3, scale);
        place(sulfurRockKind.model, sx + 8 + index * 2.2, sz - 12, 4.4, scale);
    });
    const slope = {
        ...rockPreviewSlope,
        ...readSlope(ground, rockPreviewSlope.x, rockPreviewSlope.z),
    };
    const last = minedStates[MinedState.Last];
    place(
        readModel("ore", MinedState.Last),
        slope.x - slope.down.x * 1.5,
        slope.z - slope.down.z * 1.5,
        2.2,
        last.scale,
    );
    place(
        readModel("sulfur", MinedState.Last),
        slope.x + slope.down.x * 1.5,
        slope.z + slope.down.z * 1.5,
        3.7,
        last.scale,
    );
    const scenery = seatGranite(ground, sx + granite.x, sz + granite.z);
    return { placed, scenery, slope };
}

/** The preview's rocks, drawn once the ground stands. */
function PreviewRocks() {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    const preview = useMemo(
        () => (surface ? placePreview(surface) : null),
        [surface],
    );
    if (!preview) return null;
    return (
        <>
            {Object.values(families).flatMap((kinds) =>
                [kinds.whole, kinds.broken].map((kind) => (
                    <InstancedModel
                        key={kind.model}
                        {...kind}
                        instances={preview.placed.get(kind.model) ?? []}
                    />
                )),
            )}
            <InstancedModel
                model={granite.model}
                instances={[preview.scenery]}
            />
        </>
    );
}

/** The mineable rocks' preview on the valley, the game's own look, hour
 *  and lantern, the character spawned beside the rows. Navigation builds
 *  around actors as in the shipping valley, not over its unvisited tiles. */
export function RockPreview() {
    return (
        <ForestEdge
            map="valley"
            navMesh={{
                around: NavMeshAround.Invokers,
                buildOnClient: false,
            }}
            spawn={rockPreviewSpawn}
        >
            <PreviewRocks />
        </ForestEdge>
    );
}
