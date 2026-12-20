// @vitest-environment node
import { expect } from "vitest";
import { addItem, inventory } from "@spawnite/engine/inventory";
import {
    createGroundSurface,
    GroundTrait,
    ItemInHandTrait,
    readTickRate,
    requireAuthority,
    teleport,
    writeCommand,
    type Entity,
    type GroundSurface,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import { Ray, Vector3 } from "three";
import valleyMap from "../../src/maps/valley.json";
import { game } from "../../src/game";
import { GatherRefusal, swingAt } from "../../src/gathering/gather";
import {
    readStrikeSite,
    type PlacedSite,
} from "../../src/gathering/forestSites";
import { NodeKind, nodeHealth } from "../../src/gathering/kinds";
import {
    findStandingNode,
    GatherNodeTrait,
    writeNodeState,
} from "../../src/gathering/nodes";
import { readAimPose } from "../../src/gathering/rockPoses";
import {
    findSite,
    GatherSitesTrait,
    readWorldScatter,
} from "../../src/gathering/scatter";
import {
    isWithinPickReach,
    measureHullAim,
} from "../../src/gathering/stoneFace";
import { readClickCommand } from "../../src/gathering/SwingClick";
import { Tool } from "../../src/gathering/tool";

//  An ore and a sulfur rock on the valley's slopes, mined whole to spent
//  twice through the room's own swing, from alternate sides, so each stage
//  takes a strike from below and from above. At each stage both sides'
//  click and crosshair ray reach it, and at the last piece a stance past
//  the pick's reach is refused on the page and in the room. Reach is read
//  on the whole rock at every stage, and the crosshair on the half-mined
//  block past the first. The two rocks
//  stand on 12.5° and 7.2° of the valley's ground.

const valley = createGroundSurface(heightfieldMapSchema.parse(valleyMap));

const rocks = [
    {
        id: "ore-outcrop:-1840:-97",
        kind: NodeKind.OreOutcrop,
        x: -184,
        z: -9.66,
    },
    {
        id: "sulfur-vein:3147:-5687",
        kind: NodeKind.SulfurVein,
        x: 314.69,
        z: -568.75,
    },
] as const;

/** Metres over the feet the crosshair's ray starts from: about the eye. */
const eyeHeight = 1.6;

interface Slope {
    step: (steps?: number) => void;
    made: Parameters<typeof runAuthoritativeSystemForTest>[0];
    character: Entity;
    player: PlayerEntity;
    site: PlacedSite;
    node: Entity;
}

/** A world on the valley's ground, which places its own sites, and Ada
 *  4 m downhill of it, the pick in her hand. */
function standBy(
    createTestWorld: CreateTestWorld,
    rock: (typeof rocks)[number],
): Slope {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    made.world.spawn(GroundTrait({ surface: valley }));
    //  No site by hand: the map places its own.
    made.world.add(GatherSitesTrait({ sites: [] }));
    const downhill = readDownhill(valley, rock);
    const start = feetAt(valley, rock, downhill, 4);
    const character = spawnBareCharacter(made.world, {
        position: start,
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addItem(authority, character, { item: Tool.Pick, count: 1 });
    made.step(2);
    for (let hotbarSlot = 0; hotbarSlot < 6; hotbarSlot++) {
        writeCommand(requireAuthority(made.world), player, {
            command: inventory.commands.select,
            payload: { hotbarSlot },
            entity: character,
        });
        made.step();
        if (character.get(ItemInHandTrait)?.right === Tool.Pick) break;
    }
    made.step(Math.round(2 * readTickRate(made.world)));
    const scatter = readWorldScatter(made.world);
    const site = scatter && findSite(scatter, rock.id);
    const node = findStandingNode(made.world, rock.id);
    if (!site?.rock || !node) throw new Error(`${rock.id} stands no rock.`);
    return { ...made, made, character, player, site, node };
}

/** Radians, about the up axis from east, the ground falls away fastest
 *  at `at`. */
function readDownhill(ground: GroundSurface, at: { x: number; z: number }) {
    const east =
        ground.readHeightAt({ x: at.x + 0.5, z: at.z }) -
        ground.readHeightAt({ x: at.x - 0.5, z: at.z });
    const south =
        ground.readHeightAt({ x: at.x, z: at.z + 0.5 }) -
        ground.readHeightAt({ x: at.x, z: at.z - 0.5 });
    return Math.atan2(-south, -east);
}

/** Feet on the ground `away` metres from `at` along `bearing`. */
function feetAt(
    ground: GroundSurface,
    at: { x: number; z: number },
    bearing: number,
    away: number,
) {
    const x = at.x + Math.cos(bearing) * away;
    const z = at.z + Math.sin(bearing) * away;
    return { x, y: ground.readHeightAt({ x, z }), z };
}

/** The room's slack past the pick's reach for its copy of a walking body,
 *  a move or two behind the player's page. */
const roomSlack = 1;

/** The farthest feet along `bearing`, read 1 cm at a time, from which the
 *  pick's point meets the face `site` is struck at with `health` left, as
 *  the page reads it, or with `slack` more, as the room does. */
function findReach(
    site: PlacedSite,
    health: number,
    bearing: number,
    slack = 0,
) {
    for (let away = 4; away > 0; away -= 0.01) {
        const feet = feetAt(valley, site, bearing, away);
        if (isWithinPickReach(feet, readStrikeSite(site, health), slack))
            return away;
    }
    throw new Error(`${site.id} is out of reach along the bearing.`);
}

/** Stands Ada `away` metres from the rock along `bearing`. */
function standAt(slope: Slope, bearing: number, away: number) {
    const feet = feetAt(valley, slope.site, bearing, away);
    teleport(requireAuthority(slope.made.world), slope.character, {
        position: feet,
    });
    //  A step, so the room's body stands where she was put.
    slope.step();
    return feet;
}

/** Whether the crosshair's ray from Ada's eye at `feet` to the middle of
 *  the rock's stage with `health` left meets the hull it aims at. */
function isAimedAt(
    slope: Slope,
    feet: { x: number; y: number; z: number },
    health: number,
) {
    if (!slope.site.rock) throw new Error(`${slope.site.id} stands no rock.`);
    const pose = readAimPose(slope.site.rock, health);
    const eye = new Vector3(feet.x, feet.y + eyeHeight, feet.z);
    //  A hand over the ground at the rock's middle, inside its last piece.
    const middle = new Vector3(
        pose.position[0],
        slope.site.y + 0.25,
        pose.position[2],
    );
    const ray = new Ray(eye, middle.sub(eye).normalize());
    return Number.isFinite(measureHullAim(pose, ray));
}

/** The node's health left. */
const readHealth = (slope: Slope) =>
    slope.node.get(GatherNodeTrait)?.health ?? Number.NaN;

/** Swings from where Ada stands, and steps until the strike lands: the
 *  room's answer, and the health after. */
function strike(slope: Slope) {
    const before = readHealth(slope);
    const refusal = runAuthoritativeSystemForTest(slope.made, (step) =>
        swingAt(step, slope.character, slope.node),
    );
    if (refusal !== null) return { refusal, health: before };
    for (let tick = 0; tick < 600 && readHealth(slope) === before; tick++)
        slope.step();
    slope.step(Math.round(readTickRate(slope.made.world)));
    return { refusal, health: readHealth(slope) };
}

/** The first pick's eight strokes, from `first` and `second` in turn. */
function alternate(first: number, second: number) {
    return Array.from({ length: 8 }, (_, stroke) =>
        stroke % 2 === 0 ? first : second,
    );
}

for (const rock of rocks)
    it(`mines ${rock.id} through each stage from both sides of its slope, and refuses the pick past its reach`, ({
        createTestWorld,
    }) => {
        const slope = standBy(createTestWorld, rock);
        const downhill = readDownhill(valley, slope.site);
        const uphill = downhill + Math.PI;
        //  Mined twice, whole to spent, each time from alternate sides,
        //  so each stage takes a strike from below and from above.
        for (const sides of [
            alternate(downhill, uphill),
            alternate(uphill, downhill),
        ]) {
            writeNodeState(
                requireAuthority(slope.made.world),
                slope.made.world,
                slope.node,
                {
                    health: nodeHealth,
                    dawnsLeft: 0,
                },
            );
            //  A node pass, which hands the whole rock its pick again.
            slope.step(40);
            const struck: { refusal: GatherRefusal | null; health: number }[] =
                [];
            for (const bearing of sides) {
                const health = readHealth(slope);
                for (const side of [bearing + Math.PI, bearing]) {
                    const reach = findReach(slope.site, health, side);
                    if (health === 3) {
                        //  Past the pick's reach the page swings at the
                        //  air, and past the room's slack for a body a
                        //  move behind, the room refuses the swing too.
                        standAt(slope, side, reach + 0.3);
                        expect(
                            readClickCommand(slope.character, slope.site),
                        ).toBe("swingFree");
                        standAt(
                            slope,
                            side,
                            findReach(slope.site, health, side, roomSlack) +
                                0.3,
                        );
                        expect(
                            readClickCommand(slope.character, slope.site),
                        ).toBe("swingFree");
                        expect(strike(slope).refusal).toBe(
                            GatherRefusal.OutOfReach,
                        );
                    }
                    const feet = standAt(slope, side, reach - 0.05);
                    expect(isAimedAt(slope, feet, health)).toBe(true);
                    expect(readClickCommand(slope.character, slope.site)).toBe(
                        "swing",
                    );
                }
                //  From the strike's side, where the loop left her.
                struck.push(strike(slope));
            }
            //  The first pick's eight strokes of 3 each.
            expect(struck).toEqual(
                [21, 18, 15, 12, 9, 6, 3, 0].map((health) => ({
                    refusal: null,
                    health,
                })),
            );
        }
    });
