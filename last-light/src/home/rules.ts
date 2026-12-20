import {
    box,
    castRayAll,
    createQuery,
    findCharacter,
    findGroundHeight,
    GroundTrait,
    measureLength,
    overlapShape,
    readEach,
    readPlayerId,
    RigidBodyType,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { listPiecesNear, PieceTrait } from "@spawnite/engine/building";
import { Quaternion, Vector3 } from "three";
import {
    isLanternUser,
    LanternTrait,
    readLanternLights,
    type LanternLight,
} from "../lantern/lantern";
import { readCraftLevel } from "../lantern/bench";
import { readGroundHeight } from "../night/ground";
import { isFuelPausedByNight } from "../night/siege";
import { isWithinHeight } from "./height";
import {
    listCornerMetres,
    readGhostBox,
    readLevelMetres,
    readPieceCentre,
    readPlacedRecord,
    type PlacedPiece,
} from "./layout";
import { findShortMaterialNeed, type ShortMaterialNeed } from "./materials";
import { palette } from "./palette";
import {
    findFacingRow,
    isFacing,
    isHomePiece,
    HomePiece,
    readPieceLevel,
    type Cost,
    type Facing,
} from "./pieces";
import {
    isFloorBuried,
    isFloorOnGroundAlone,
    isFootingTooDeep,
    isTerrainHolding,
    listFloorFootPoints,
    listFloorGround,
} from "./footing";
import {
    groundProbeAboveMetres,
    groundReachMetres,
    listProbePoints,
    readStandingSupports,
    readSupport,
    Support,
    type GroundProbe,
} from "./structure";

//  The home's rules, judged by one function on the player's page for the
//  hammer's ghost and on the room before anything is paid: a piece stands
//  wholly inside the light of a lit lantern the player's group may use,
//  as Rust's building privilege; the home's night is not under way; it
//  keeps clear of every lantern's post on the post's storey; the group's lantern has
//  reached the piece's level; the home stays two storeys high; a roof's
//  eaves meet no tree or rock; something holds it up; and the bag holds
//  its cost. A piece the room places
//  itself, such as a restored one, meets the support rule alone, so a
//  piece saved before a rule changed still stands.

/** Why the home refuses a piece, beside the building kit's own reasons,
 *  such as a slot another piece holds. */
export enum HomeRefusal {
    /** Part of it would stand outside the light of every lit lantern the
     *  player's group may use. */
    OutsideLight = "outside-light",
    /** No lantern of the player's group has reached its level. */
    LevelTooLow = "level-too-low",
    /** Nothing would hold it up. */
    Unsupported = "unsupported",
    /** A roof with no wall's top under it, nor a roof it may rest on. */
    RoofUnheld = "roof-unheld",
    /** The bag holds too little of a material it costs. */
    TooFewMaterials = "too-few-materials",
    /** It is the large kiln, and its group's home has one already. */
    LargeKilnBuilt = "large-kiln-built",
    /** Part of it would stand within `postClearMetres` of a lantern's
     *  post, on the post's storey. */
    PostClear = "post-clear",
    /** It would stand past the second storey. */
    TooHigh = "too-high",
    /** It is stairs whose low end stands past the ground floor. */
    StairsTooHigh = "stairs-too-high",
    /** The home's night runs, from the bell's admission to its
     *  settlement. */
    NightUnderWay = "night-under-way",
    /** It is a roof whose model, eaves included, would meet a tree's
     *  trunk or a rock. */
    RoofBlocked = "roof-blocked",
    /** It is a kind off the menu, kept registered so a saved one stands. */
    Retired = "retired",
    /** It is a player's floor the ground would cover at every point of
     *  its foot. */
    Buried = "buried",
    /** It is a ground floor whose footing would reach too far down to the
     *  ground on a slope's low side. */
    TooSteep = "too-steep",
}

/** A line a HUD shows for each refusal. */
export const homeRefusalLines: Readonly<Record<HomeRefusal, string>> = {
    [HomeRefusal.OutsideLight]: "Build inside your lantern's light",
    [HomeRefusal.LevelTooLow]: "Your lantern's level is too low",
    [HomeRefusal.Unsupported]: "Nothing holds it up",
    [HomeRefusal.RoofUnheld]: "A roof rests on walls",
    [HomeRefusal.TooFewMaterials]: "Not enough materials",
    [HomeRefusal.LargeKilnBuilt]: "Your home has its large kiln",
    [HomeRefusal.PostClear]: "Keep the lantern's post clear",
    [HomeRefusal.TooHigh]: "Homes build up to two storeys high",
    [HomeRefusal.StairsTooHigh]: "Stairs start from the ground floor",
    [HomeRefusal.NightUnderWay]: "Wait for your home's night to end",
    [HomeRefusal.RoofBlocked]: "A tree or rock is in the roof's way",
    [HomeRefusal.Retired]: "This piece is no longer built",
    [HomeRefusal.Buried]: "The ground would cover it",
    [HomeRefusal.TooSteep]: "The ground is too steep here",
};

/** The refusals that say nothing holds a piece up yet. */
const supportRefusals: readonly HomeRefusal[] = [
    HomeRefusal.Unsupported,
    HomeRefusal.RoofUnheld,
    HomeRefusal.TooSteep,
];

/** Whether `detail`, a refusal's line, says nothing holds the piece up
 *  yet, so a sleeping piece the kit refuses waits for a support rather
 *  than for a body or a piece in its space. */
export function isSupportRefusalLine(detail: string | undefined): boolean {
    return supportRefusals.some(
        (refusal) => homeRefusalLines[refusal] === detail,
    );
}

/** Metres from a lantern's post's centre, on the ground plan, no piece on
 *  the post's storey comes nearer: the nearest point of its footprint, or
 *  of a wall's segment. The lamp hangs 0.5 m off the post on its arm
 *  (`lampAt` in `src/lantern/LanternView.tsx`), its glass about 0.15 m
 *  across from there, and a wall's face stands 0.1 m off its line, so
 *  0.8 m keeps the post and the lamp free and a hand reaches them. */
export const postClearMetres = 0.8;

/** Metres a lantern's post stands over its foot, its cap included: the
 *  drawn post's 2.39 m (`lantern-post` in `src/models.json`), over its
 *  2 m collider. A piece whose underside stands over it, an upper floor
 *  or a roof, may stand over the post. */
export const postTopMetres = 2.4;

/** Metres from `post` to the nearest point of what `placed` covers on the
 *  ground: its footprint, or a wall's segment along its line. */
function readPostDistance(
    placed: PlacedPiece,
    post: { x: number; z: number },
): number {
    const corners = listCornerMetres(placed);
    const xs = corners.map(([x]) => x);
    const zs = corners.map(([, z]) => z);
    const [lowX, highX] = [Math.min(...xs), Math.max(...xs)];
    const [lowZ, highZ] = [Math.min(...zs), Math.max(...zs)];
    return measureLength(
        Math.max(lowX - post.x, 0, post.x - highX),
        Math.max(lowZ - post.z, 0, post.z - highZ),
    );
}

/** Metres the underside of `placed` stands at: the foot of its ghost's
 *  box, a floor's board a quarter metre under its plane, a roof's eave
 *  or bargeboard under its own. */
function readUndersideMetres(placed: PlacedPiece): number {
    const { size, lift } = readGhostBox(placed.piece);
    return readLevelMetres(placed.cell[1]) + lift - size[1] / 2;
}

/** Whether `placed` reaches down into the storey of the post at `post`,
 *  its foot, and comes nearer its centre than `postClearMetres`. */
export function isOverPostBlock(
    placed: PlacedPiece,
    post: { x: number; y: number; z: number },
): boolean {
    return (
        readUndersideMetres(placed) < post.y + postTopMetres - 1e-6 &&
        readPostDistance(placed, post) < postClearMetres - 1e-6
    );
}

/** Whether `placed` would stand in the space kept round any lantern's
 *  post in `world`. */
export function isNearAnyPost(world: World, placed: PlacedPiece): boolean {
    return readLanternLights(world).some((light) =>
        isOverPostBlock(placed, light.position),
    );
}

/** A refusal judged, with the material that ran short where it did. */
export interface HomeJudgement {
    refusal: HomeRefusal;
    /** The level it needs, for `LevelTooLow`. */
    level?: number;
    /** The material and counts that ran short, for `TooFewMaterials`. */
    short?: ShortMaterialNeed;
}

/** A piece in the world, with its record as the layout reads it. */
export interface HomePieceEntry {
    entity: Entity;
    placed: PlacedPiece;
}

const placedPieces = createQuery(PieceTrait);

/** Metres round a point within which a piece may hold up another: more
 *  than a ramp's reach, less than two homes apart. */
const nearMetres = 12;

const nearCandidates: Entity[] = [];

/** Every placed home piece within `metres` of `x`, `z`, in entity-id order. */
export function listHomePieces(
    world: World,
    x: number,
    z: number,
    metres = nearMetres,
): HomePieceEntry[] {
    const entries: HomePieceEntry[] = [];
    const candidates = listPiecesNear(world, {
        x,
        z,
        radius: metres,
        out: nearCandidates,
    });
    for (let index = 0; index < candidates.length; index++) {
        const entity = candidates[index];
        const record = entity.get(PieceTrait);
        const placed = record && !record.isStored && readPlacedRecord(record);
        if (!placed) continue;
        const [cornerX, cornerZ] = listCornerMetres(placed)[0];
        if (measureLength(cornerX - x, cornerZ - z) <= metres)
            entries.push({ entity, placed });
    }
    nearCandidates.length = 0;
    return entries;
}

const down = { x: 0, y: -1, z: 0 };
const from = { x: 0, y: 0, z: 0 };
const fixedBodies = [RigidBodyType.Fixed];

/** What a ray down through a probe point met within reach. */
export enum GroundHold {
    /** Nothing fixed that is no piece. */
    None,
    /** Only the ground's own entity: its terrain, or scenery baked into
     *  it. */
    Ground,
    /** Scenery of its own, such as a rock, with or without the ground. */
    Scenery,
}

/** The probe on `world` that says what holds a point: anything fixed that
 *  is no piece, met by a ray down through it, at most `below` metres under
 *  it. */
export function createGroundHoldProbe(
    world: World,
    below = groundReachMetres,
): (x: number, y: number, z: number) => GroundHold {
    return (x, y, z) => {
        from.x = x;
        from.y = y + groundProbeAboveMetres;
        from.z = z;
        const hits = castRayAll(world, {
            from,
            direction: down,
            maxDistance: groundProbeAboveMetres + below,
            bodyTypes: fixedBodies,
        });
        let hold = GroundHold.None;
        for (const { entity } of hits) {
            if (entity.has(PieceTrait)) continue;
            if (!entity.has(GroundTrait)) return GroundHold.Scenery;
            hold = GroundHold.Ground;
        }
        return hold;
    };
}

/** The ground probe on `world`: anything fixed that is no piece, met by a
 *  ray down through the point, at most `below` metres under it. */
export function createGroundProbe(
    world: World,
    below = groundReachMetres,
): GroundProbe {
    const probe = createGroundHoldProbe(world, below);
    return (x, y, z) => probe(x, y, z) !== GroundHold.None;
}

/** Whether scenery of its own, such as a rock, holds `placed` at one of
 *  its probe points, as `probe` reads them. */
export function isHeldByScenery(
    world: World,
    placed: PlacedPiece,
    probe = createGroundHoldProbe(world),
) {
    return listProbePoints(placed).some(
        ([x, y, z]) => probe(x, y, z) === GroundHold.Scenery,
    );
}

/** The ground's heights under a floor's foot, as its footing reads
 *  them. */
export function readFloorGroundHeights(world: World, floor: PlacedPiece) {
    const heights: number[] = [];
    for (const [x, z] of listFloorFootPoints(floor)) {
        const height = findGroundHeight(world, { x, z });
        if (height !== undefined) heights.push(height);
    }
    return heights;
}

/** The roofs, whose eaves reach past the block the building kit's own
 *  clearance measures. */
const roofs: ReadonlySet<HomePiece> = new Set([
    HomePiece.GableRoof,
    HomePiece.Roof,
]);
const roofCentre = new Vector3();
const roofTurn = new Quaternion();
const yAxis = new Vector3(0, 1, 0);

/** Whether `placed`, a roof, would meet scenery: anything fixed that is
 *  no piece and no ground, such as a tree's trunk or a rock, inside the
 *  box its model draws, eaves and ridge included. */
export function isRoofBlocked(world: World, placed: PlacedPiece) {
    if (!roofs.has(placed.piece)) return false;
    const { size, lift } = readGhostBox(placed.piece);
    const [x, y, z] = readPieceCentre(placed);
    const hits = overlapShape(world, {
        shape: box({ size }),
        position: roofCentre.set(x, y + lift, z),
        rotation: roofTurn.setFromAxisAngle(
            yAxis,
            (placed.quarterTurns & 3) * (Math.PI / 2),
        ),
        bodyTypes: fixedBodies,
    });
    return hits.some(
        ({ entity }) => !entity.has(PieceTrait) && !entity.has(GroundTrait),
    );
}

/** Whether `light` holds every corner of `placed`. */
function isInLight(light: LanternLight, placed: PlacedPiece) {
    return listCornerMetres(placed).every(
        ([x, z]) =>
            measureLength(x - light.position.x, z - light.position.z) <=
            light.radius,
    );
}

/** The lanterns the player of id `playerId` may use. */
function listGroupLights(world: World, playerId: string) {
    return readLanternLights(world).filter((light) => {
        const record = light.entity.get(LanternTrait);
        return record !== undefined && isLanternUser(record, playerId);
    });
}

/** The lantern whose land `placed` stands in, the nearest of those whose
 *  light holds it whole, lit or not, that the player of id `playerId` may
 *  use; with no id, any lantern's. */
export function findHomeLantern(
    world: World,
    placed: PlacedPiece,
    playerId?: string,
    isLitOnly = false,
): LanternLight | null {
    return findLightHolding(
        playerId === undefined
            ? readLanternLights(world)
            : listGroupLights(world, playerId),
        placed,
        isLitOnly,
    );
}

/** The nearest of `lights` that holds `placed` whole, lit or not. */
export function findLightHolding(
    lights: readonly LanternLight[],
    placed: PlacedPiece,
    isLitOnly = false,
): LanternLight | null {
    const [cornerX, cornerZ] = listCornerMetres(placed)[0];
    let nearest: LanternLight | null = null;
    let nearestAway = Infinity;
    for (const light of lights) {
        if ((isLitOnly && !light.isLit) || !isInLight(light, placed)) continue;
        const away = measureLength(
            light.position.x - cornerX,
            light.position.z - cornerZ,
        );
        if (away < nearestAway) {
            nearest = light;
            nearestAway = away;
        }
    }
    return nearest;
}

/** Whether the large kiln stands on `group`'s home's land: a home holds
 *  one, and small kilns without end. */
export function hasGroupLargeKiln(world: World, group: Entity): boolean {
    let isBuilt = false;
    readEach(world, placedPieces, ([record]) => {
        if (isBuilt || record.isStored || record.piece !== HomePiece.LargeKiln)
            return;
        const land = findHomeLantern(world, {
            piece: HomePiece.LargeKiln,
            cell: [record.x, record.y, record.z],
            quarterTurns: record.quarterTurns,
        });
        if (land && land.group === group) isBuilt = true;
    });
    return isBuilt;
}

/** The level of the group of the player of id `playerId`, or 0 for a
 *  player in no group: what the player may build, as the lantern's bench
 *  reads what the player may make. */
export function readBuildLevel(world: World, playerId: string): number {
    return readCraftLevel(world, playerId);
}

/** What a home piece asks to be: which piece, where, and faced with what. */
export interface HomeRequest {
    /** Who asks, or null for a system, which skips the light, the level
     *  and the cost. */
    player: PlayerEntity | null;
    placed: PlacedPiece;
    facing: Facing;
    /** The pieces round it, where a caller read them already. */
    near?: readonly HomePieceEntry[];
    /** What the bag must hold, where it is not the piece's row: a door's
     *  fit pays its share alone. */
    cost?: Cost;
}

/** Judges `request` on `world`, the player's page's or the room's: the
 *  light, the night, the post, the level, the height, what holds it
 *  up and the cost, in that order. Null where the home allows it. */
export function judgeHomePiece(
    world: World,
    { player, placed, facing, near, cost: asked }: HomeRequest,
): HomeJudgement | null {
    const cost = asked ?? findFacingRow(placed.piece, facing)?.cost;
    const [cornerX, cornerZ] = listCornerMetres(placed)[0];
    const standing = (near ?? listHomePieces(world, cornerX, cornerZ)).map(
        ({ placed: other }) => other,
    );
    if (player) {
        if (!palette.includes(placed.piece))
            return { refusal: HomeRefusal.Retired };
        const playerId = readPlayerId(player);
        const land = findHomeLantern(world, placed, playerId, true);
        if (!land) return { refusal: HomeRefusal.OutsideLight };
        if (isFuelPausedByNight(world, land.entity))
            return { refusal: HomeRefusal.NightUnderWay };
        if (isNearAnyPost(world, placed))
            return { refusal: HomeRefusal.PostClear };
        const level = readPieceLevel(placed.piece, facing);
        if (readBuildLevel(world, playerId) < level)
            return { refusal: HomeRefusal.LevelTooLow, level };
        if (
            placed.piece === HomePiece.LargeKiln &&
            hasGroupLargeKiln(world, land.group)
        )
            return { refusal: HomeRefusal.LargeKilnBuilt };
        if (
            !isWithinHeight(placed, standing, (x, z) =>
                readGroundHeight(world, x, z),
            )
        )
            return {
                refusal:
                    placed.piece === HomePiece.Ramp
                        ? HomeRefusal.StairsTooHigh
                        : HomeRefusal.TooHigh,
            };
    }
    if (isRoofBlocked(world, placed))
        return { refusal: HomeRefusal.RoofBlocked };
    const isGroundAt = createGroundProbe(world);
    const others = readStandingSupports(placed, standing, isGroundAt);
    if (
        readSupport(placed, others, isGroundAt, { isNew: true }) ===
        Support.None
    )
        return {
            refusal:
                placed.piece === HomePiece.Roof ||
                placed.piece === HomePiece.GableRoof
                    ? HomeRefusal.RoofUnheld
                    : HomeRefusal.Unsupported,
        };
    if (
        placed.piece === HomePiece.Floor &&
        isFloorOnGroundAlone(
            placed,
            isTerrainHolding(placed, (x, z) =>
                findGroundHeight(world, { x, z }),
            ),
            others.map((other) => other.placed),
        ) &&
        isFootingTooDeep(placed, readFloorGroundHeights(world, placed))
    )
        return { refusal: HomeRefusal.TooSteep };
    if (
        player &&
        placed.piece === HomePiece.Floor &&
        isFloorBuried(
            placed,
            listFloorGround(placed, (x, z) =>
                findGroundHeight(world, { x, z }),
            ),
        )
    )
        return { refusal: HomeRefusal.Buried };
    if (player && cost) {
        const holder = findCharacter(world, player);
        const short = holder ? findShortMaterialNeed(holder, cost) : null;
        if (!holder || short !== null)
            return {
                refusal: HomeRefusal.TooFewMaterials,
                ...(short !== null && { short }),
            };
    }
    return null;
}

/** The placed piece an entity's record names, or null for no home piece. */
export function readPlacedFromEntity(entity: Entity): PlacedPiece | null {
    const record = entity.get(PieceTrait);
    if (!record || !isHomePiece(record.piece)) return null;
    return {
        piece: readHomePiece(record.piece),
        cell: [record.x, record.y, record.z],
        quarterTurns: record.quarterTurns,
    };
}

/** The facing a building command's variant names: the variant itself,
 *  checked. */
export function readFacing(variant: string): Facing {
    if (!isFacing(variant))
        throw new Error(
            `home: the variant "${variant}" is no facing: name one of Facing's values.`,
        );
    return variant;
}

/** The piece a home piece's record names, checked. */
export function readHomePiece(name: string): HomePiece {
    if (!isHomePiece(name))
        throw new Error(
            `home: the piece "${name}" is no home piece: register it in HomePiece.`,
        );
    return name;
}
