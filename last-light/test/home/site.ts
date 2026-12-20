import {
    addTrait,
    box,
    CommandStatus,
    createGroundSurface,
    GroundTrait,
    definePrefab,
    readPlayerId,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { building, placePiece } from "@spawnite/engine/building";
import { addInventory } from "@spawnite/engine/inventory";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { homes } from "../../src/home/home.plugin";
import { homePieces } from "../../src/home/kit";
import { levelMetres, type HomeCell } from "../../src/home/layout";
import { giveMaterials } from "../../src/home/materials";
import { linkPieceLantern } from "../../src/home/settle";
import {
    Facing,
    HomePiece,
    Material,
    readPieceLevel,
} from "../../src/home/pieces";
import { readTankSeconds, type LanternLevel } from "../../src/lantern/lantern";
import { spawnTestLantern } from "../group/fixtures";
import { readTestGroup, setTestGroup } from "../group/fixtures";
import { GroupTrait } from "../../src/group/group";

//  A building site for the home's tests: flat ground, the engine's default,
//  one lantern at `site` of the level asked, and its keeper standing a few
//  metres south of it with a bag of materials.

/** Unix seconds the site's clock starts at. */
export const start = 1_800_000_000;

/** The site: between two roads, 212 m from the Pine. */
export const site = { x: 150, z: 150 } as const;

/** Where the lantern's post stands by default: a metre west of the site,
 *  so the block whose low corner is at the site keeps 3 m clear
 *  round the post. */
export const post = { x: site.x - 1, z: site.z } as const;

/** The engine's default ground, flat at the site, and its height there:
 *  the site's level 0 is that height's level plane. */
const surface = createGroundSurface();
export const groundY = surface.readHeightAt(site);
export const baseLevel = Math.round(groundY / levelMetres);

/** The cell `x`, `level` levels over the ground's plane, `z`. */
export function at(x: number, level: number, z: number): HomeCell {
    return [x, baseLevel + level, z];
}

/** The ground: a box the rays meet, marked as the map's ground so the
 *  building kit's clearance passes it, with a surface flat at y 0. */
const ground = definePrefab("homeTestGround", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

/** Plenty of each material. */
export const plenty = {
    [Material.Wood]: 396,
    [Material.Iron]: 99,
    [Material.Blackwood]: 792,
} as const;

/** The site, with its lantern at `level` and its keeper Ada holding
 *  `materials`. */
export function makeSite(
    createTestWorld: CreateTestWorld,
    {
        level = 12,
        materials = plenty,
        lanternOffset = [post.x - site.x, 0],
        isPost = false,
    }: {
        level?: LanternLevel;
        materials?: Partial<Record<Material, number>>;
        /** Metres east and north of the site the lantern stands, a metre
         *  west of it by default. */
        lanternOffset?: readonly [number, number];
        /** Whether the lantern stands as its prefab, its post's collider
         *  included. */
        isPost?: boolean;
    } = {},
) {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const writer = requireAuthority(made.world);
    const floor = spawn(writer, ground, {
        position: [site.x, groundY - 0.5, site.z],
    });
    addTrait(writer, floor, GroundTrait, { surface });
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x, y: groundY, z: site.z - 7 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addInventory(writer, character, 16);
    giveMaterials(writer, character, materials);
    const lantern = spawnTestLantern(made.world, {
        position: [
            site.x + lanternOffset[0],
            groundY,
            site.z + lanternOffset[1],
        ],
        isPrefab: isPost,
        level,
        emptyAtSeconds: start + readTankSeconds(level),
        planter: readPlayerId(player),
    });
    //  The ground's body builds on the step.
    made.step();
    return { ...made, player, character, lantern };
}

export type Site = ReturnType<typeof makeSite>;

/** Sets the site's ground to `readHeight` metres at each point, as its
 *  footings and the footing rule read it, while the box the rays meet
 *  stays flat. The engine's default map ends short of the site, so the
 *  ground also reads as standing there. */
export function shapeGround(
    made: Site,
    readHeight: (x: number, z: number) => number,
) {
    const [ground] = made.world.query(GroundTrait);
    if (!ground) throw new Error("Expected the site's ground.");
    setTrait(requireAuthority(made.world), ground, GroundTrait, {
        surface: Object.create(surface, {
            isGroundAt: { value: () => true },
            readHeightAt: {
                value: (point: { x: number; z: number }) =>
                    readHeight(point.x, point.z),
            },
        }),
    });
}

/** Drops the site's ground `drop` metres where `isDropped`, as
 *  `shapeGround` sets it. */
export function dropGround(
    made: Site,
    drop: number,
    isDropped: (x: number, z: number) => boolean,
) {
    shapeGround(
        made,
        (x, z) => surface.readHeightAt({ x, z }) - (isDropped(x, z) ? drop : 0),
    );
}

/** Drops the site's ground `drop` metres past x `pastX`, as `dropGround`
 *  does. */
export function dropGroundEast(made: Site, drop: number, pastX = 155) {
    dropGround(made, drop, (x) => x > pastX);
}

/** The site's cell of a block, `blocksX` and `blocksZ` 4 m blocks east and
 *  north of the one whose low corner is 2 m east of the site, 3 m east
 *  of the lantern's post. */
export function blockCell(
    blocksX: number,
    blocksZ: number,
    level = 0,
): HomeCell {
    return at(76 + blocksX * 2, level, 74 + blocksZ * 2);
}

/** Places `piece` at `cell` as Ada's page asks it, stepping once, and
 *  answers the room's answer and the piece it placed. */
export async function placeAs(
    made: Site,
    piece: HomePiece,
    cell: HomeCell,
    { quarterTurns = 0, facing = Facing.Wood } = {},
) {
    const sent = sendCommand(made.world, building.commands.place, {
        piece: homePieces[piece].name,
        x: cell[0],
        y: cell[1],
        z: cell[2],
        quarterTurns,
        variant: facing,
    });
    made.step();
    const answer = await sent;
    const placed =
        answer.status === CommandStatus.Accepted ? answer.value.piece : null;
    return { answer, piece: placed };
}

/** Fits a door into `doorway` as Ada's page asks it, stepping once, and
 *  answers the room's answer and the door it stood. */
export async function fitDoorAs(made: Site, doorway: Entity) {
    const sent = sendCommand(made.world, homes.commands.fitDoor, { doorway });
    made.step();
    const answer = await sent;
    const door =
        answer.status === CommandStatus.Accepted ? answer.value.piece : null;
    return { answer, door };
}

/** Places `piece` and throws where the room refuses it. A door stands as
 *  a player builds one: a doorway, then the door fitted into it. */
export async function mustPlace(
    made: Site,
    piece: HomePiece,
    cell: HomeCell,
    options: { quarterTurns?: number; facing?: Facing } = {},
): Promise<Entity> {
    if (piece === HomePiece.Door) {
        const doorway = await mustPlace(made, HomePiece.Doorway, cell, options);
        const { answer, door } = await fitDoorAs(made, doorway);
        if (!door)
            throw new Error(
                `The room refused a door at ${cell.join(", ")}: ${JSON.stringify(answer)}`,
            );
        return door;
    }
    const { answer, piece: placed } = await placeAs(made, piece, cell, options);
    if (!placed)
        throw new Error(
            `The room refused ${piece} at ${cell.join(", ")}: ${JSON.stringify(answer)}`,
        );
    return placed;
}

/** Stands `piece` at `cell` as a system does, a save's restore or a play
 *  tool, linked to the lantern whose land it stands on: support alone
 *  judges it, never a player's rules such as the post's clearance, the height
 *  or the night's lock. Throws where it is refused. */
export function mustStand(
    made: Site,
    piece: HomePiece,
    cell: HomeCell,
    { quarterTurns = 0, facing = Facing.Wood } = {},
): Entity {
    const result = runAuthoritativeSystemForTest(made, (step) => {
        const placed = placePiece(step, homePieces[piece], {
            cell,
            quarterTurns,
            variant: facing,
            placedBy: readPlayerId(made.player),
        });
        if (placed.entity) linkPieceLantern(step, placed.entity);
        return placed;
    });
    if (!result.entity)
        throw new Error(
            `The room refused ${piece} at ${cell.join(", ")}: ${JSON.stringify(result)}`,
        );
    return result.entity;
}

/** Stands `piece` as a home saved before its level gate holds it: placed
 *  at the level that opens it, the group then set back to its own. */
export async function mustPlaceSaved(
    made: Site,
    piece: HomePiece,
    cell: HomeCell,
): Promise<Entity> {
    const level: LanternLevel =
        readTestGroup(made.lantern).get(GroupTrait)?.level ?? 1;
    const opens = readPieceLevel(piece, Facing.Wood) as LanternLevel;
    setLevel(made, opens > level ? opens : level);
    const placed = await mustPlace(made, piece, cell);
    setLevel(made, level);
    return placed;
}

/** Ada's player, typed. */
export function readKeeper(made: Site): PlayerEntity {
    return made.player;
}

/** Sets the site's group to `level`, as a night won or lost would. */
export function setLevel(made: Site, level: LanternLevel) {
    setTestGroup(made.world, made.lantern, { level });
}
