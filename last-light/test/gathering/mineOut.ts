import { expect, it } from "vitest";
import { Ray, Vector3 } from "three";
import {
    holdInput,
    InteractChoiceTrait,
    readLocalPlayer,
    sendCommand,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestPage, TestRoom } from "@spawnite/room/testing";
import { characters } from "@spawnite/engine/characters";
import { addItem, inventory, InventoryTrait } from "@spawnite/engine/inventory";
import { readGroundHeight } from "../../src/night/ground";
import { gathering } from "../../src/gathering/gathering.plugin";
import {
    findNodeEntity,
    GatherNodeTrait,
    writeNodeState,
} from "../../src/gathering/nodes";
import {
    findAimedSite,
    isSwingTarget,
    readChosenSite,
} from "../../src/gathering/GatheringNodes";
import { readPageScatter } from "../../src/gathering/scatter";
import { readPressedSwing } from "../../src/gathering/SwingClick";
import { readRockPose } from "../../src/gathering/rockPoses";
import { type PlacedSite } from "../../src/gathering/forestSites";
import { readStoneMatrix } from "../../src/gathering/stoneFace";
import {
    chopSeconds,
    firstTierSwings,
    NodeKind,
    nodeHealth,
    Tool,
} from "../../src/gathering/resources";
import { isToolCarried } from "../../src/woodsman/toolCarry";
import { forestEdgeCamera } from "../../src/scenes/forestEdgeCamera";
import models from "../../src/models.json";
import { readyValley } from "./valleyRoom";

//  A player mines each kind of rock out to nothing from where a walk into
//  it stops, through the page's own click: the crosshair on the piece, or
//  level over the last one, where the interaction's choice names it. The
//  walk stops beside every stage, never on it, on the steepest rock of
//  each kind, from its high side and its low side, as the page predicts
//  it. Before the rock's solid refused a step up, a walk into a last piece
//  stood the keeper on it, 0.1 to 0.4 m up. strikeStance.test.ts beside
//  this file holds the same over every stage, bearing and slope on one
//  rock.

/** A limit only for a hang: each rock is walked to and mined four times,
 *  about 3 minutes at a load of 30 on 16 CPUs (2026-12-05). */
const roomTestMilliseconds = 900_000;

/** Metres the ground rises a metre across `site`, the steepest way. */
function readSlope(world: TestRoom["world"], site: PlacedSite) {
    const along = (dx: number, dz: number) =>
        readGroundHeight(world, site.x + dx, site.z + dz) -
        readGroundHeight(world, site.x - dx, site.z - dz);
    return Math.hypot(along(1, 0), along(0, 1)) / 2;
}

/** The bearing from `site` up its slope, from +z toward +x. */
function readUphill(world: TestRoom["world"], site: PlacedSite) {
    const dx =
        readGroundHeight(world, site.x + 1, site.z) -
        readGroundHeight(world, site.x - 1, site.z);
    const dz =
        readGroundHeight(world, site.x, site.z + 1) -
        readGroundHeight(world, site.x, site.z - 1);
    return Math.atan2(dx, dz);
}

/** The middle of `site`'s drawn stage with `health` left. */
function readPieceMiddle(site: PlacedSite, health: number) {
    if (!site.rock) throw new Error(`${site.id} stands no rock.`);
    const pose = readRockPose(site.rock, health);
    const corners = models[pose.model].collider.hull;
    const matrix = readStoneMatrix(pose);
    const middle = new Vector3();
    for (let index = 0; index < corners.length; index += 3)
        middle.add(
            new Vector3().fromArray(corners, index).applyMatrix4(matrix),
        );
    return middle.divideScalar(corners.length / 3);
}

/** The play camera's crosshair from a keeper at `feet`: on `target`, or
 *  level toward it. */
function readCrosshair(feet: Vector3, target: Vector3, isLevel: boolean) {
    const pivot = new Vector3(
        feet.x,
        feet.y + 1.5 + forestEdgeCamera.pivotRise,
        feet.z,
    );
    const facing = new Vector3(
        target.x - feet.x,
        0,
        target.z - feet.z,
    ).normalize();
    pivot.addScaledVector(
        new Vector3(-facing.z, 0, facing.x),
        forestEdgeCamera.shoulderOffset,
    );
    const direction = isLevel ? facing : target.clone().sub(pivot).normalize();
    return new Ray(
        pivot.clone().addScaledVector(direction, -forestEdgeCamera.distance),
        direction,
    );
}

/** The valley's room with Bea's page, whose link has no round trip, her
 *  keeper holding the pick. */
async function openPick() {
    const {
        opened,
        bea: { page: bea, keeper, own },
    } = await readyValley({ isAdaAway: true });
    await opened.runAuthoritativeSystem((step) =>
        addItem(step, keeper, { item: Tool.Pick, count: 1 }),
    );
    const slot = (keeper.get(InventoryTrait)?.stacks ?? []).findIndex(
        (stack) => stack?.item === Tool.Pick,
    );
    const equipped = sendCommand(
        bea.world,
        inventory.commands.select,
        { hotbarSlot: slot },
        { entity: own },
    );
    expect((await opened.playUntil(equipped)).status).toBe("accepted");
    await opened.playUntil(() => isToolCarried(own, Tool.Pick), {
        maxSeconds: 5,
    });
    return { opened, bea, keeper, own };
}

/** Bea's keeper walks in to `site` along `bearing` from 3 m out, with the
 *  rock at `health`, until the walk stops closing on it, and lets go.
 *  Answers the most metres over the ground Bea's page stood the keeper on
 *  the way, read each tenth of a second, and the fields of the keeper's
 *  pose any correction on the way took back. */
async function walkInto(
    opened: TestRoom,
    bea: TestPage,
    keeper: Entity,
    own: Entity,
    site: PlacedSite,
    bearing: number,
    health: number,
) {
    const away = { x: Math.sin(bearing), z: Math.cos(bearing) };
    const start = { x: site.x + away.x * 3, z: site.z + away.z * 3 };
    await opened.runAuthoritativeSystem((step) =>
        teleport(step, keeper, {
            position: new Vector3(
                start.x,
                readGroundHeight(step.world, start.x, start.z),
                start.z,
            ),
        }),
    );
    await opened.play(0.6);
    const node = findNodeEntity(opened.world, site.id);
    if (!node) throw new Error(`The room stands no node at ${site.id}.`);
    await opened.runAuthoritativeSystem((step) =>
        writeNodeState(step, step.world, node, {
            health,
            dawnsLeft: 0,
            keptYield: 0,
            isKeptRich: false,
        }),
    );
    await opened.play(0.3);
    //  The move's x is the map's x, and its y the map's negative z.
    holdInput(bea, characters.inputs.move, { x: -away.x, y: away.z });
    const corrected = bea.corrections.fields.length;
    let closest = Infinity;
    let highest = 0;
    for (let seconds = 0; seconds < 3; seconds += 0.1) {
        await opened.play(0.1);
        const at = own.get(TransformTrait)?.position;
        if (!at) break;
        highest = Math.max(
            highest,
            at.y - readGroundHeight(opened.world, at.x, at.z),
        );
        const distance = Math.hypot(at.x - site.x, at.z - site.z);
        if (seconds > 0.3 && distance > closest - 0.01) break;
        closest = Math.min(closest, distance);
    }
    holdInput(bea, characters.inputs.move, { x: 0, y: 0 });
    await opened.play(0.3);
    //  What the room took back of the page's walk: none of where the
    //  keeper stood, so the height sampled between the room's answers
    //  is the page's own prediction.
    const moved = bea.corrections.fields
        .slice(corrected)
        .filter((field) => /transform/i.test(field));
    return { highest, moved };
}

/** Bea's click at `site` as her page reads it: the crosshair on the piece,
 *  or level toward it, then the interaction's choice where it aims at no
 *  node. */
function readClick(
    bea: TestPage,
    own: Entity,
    site: PlacedSite,
    isLevel: boolean,
) {
    const scatter = readPageScatter(bea.world);
    const at = own.get(TransformTrait)?.position;
    if (!scatter || !at) throw new Error("Bea's page holds no scatter.");
    const feet = new Vector3(at.x, at.y, at.z);
    const readHealth = (id: string) =>
        findNodeEntity(bea.world, id)?.get(GatherNodeTrait)?.health ??
        nodeHealth;
    const ray = readCrosshair(
        feet,
        readPieceMiddle(site, readHealth(site.id)),
        isLevel,
    );
    const candidates = scatter.sites.filter(
        (other) =>
            Math.hypot(other.x - feet.x, other.z - feet.z) < 12 &&
            isSwingTarget(
                bea.world,
                other,
                findNodeEntity(bea.world, other.id),
                own,
            ),
    );
    const aimed = findAimedSite(candidates, ray, { readHealth });
    const choice = readLocalPlayer(bea.world)?.get(InteractChoiceTrait);
    const chosen = choice?.interactable?.has(GatherNodeTrait)
        ? readChosenSite(bea.world, scatter, choice.interactable, own)
        : null;
    return readPressedSwing(own, aimed, chosen);
}

/** The steepest rock of `kind` on Bea's page. */
function findSteepest(opened: TestRoom, bea: TestPage, kind: NodeKind) {
    const steepest = readPageScatter(bea.world)
        ?.sites.filter((site) => site.kind === kind && site.rock)
        .map((site) => ({ site, slope: readSlope(opened.world, site) }))
        .sort((a, b) => b.slope - a.slope)[0];
    if (!steepest) throw new Error(`No ${kind} rock on Bea's page.`);
    return steepest.site;
}

/** Mines a rock of each kind out: cases of the file that calls it, on its
 *  one valley (`openValleyForFile`). */
export function testMineOut() {
    it(
        "mines an ore rock and a sulfur vein out to nothing from where a walk into each stops, from its high side and its low side",
        async () => {
            const { opened, bea, keeper, own } = await openPick();
            for (const kind of [NodeKind.OreOutcrop, NodeKind.SulfurVein]) {
                const site = findSteepest(opened, bea, kind);
                const uphill = readUphill(opened.world, site);
                for (const bearing of [uphill, uphill + Math.PI]) {
                    await walkInto(
                        opened,
                        bea,
                        keeper,
                        own,
                        site,
                        bearing,
                        nodeHealth,
                    );
                    let health = nodeHealth;
                    for (let strike = 0; strike < 8 && health > 0; strike++) {
                        //  Never on the stone: the feet stand on the ground.
                        const at = own.get(TransformTrait)?.position;
                        if (!at)
                            throw new Error("Bea's keeper stands nowhere.");
                        expect(
                            at.y - readGroundHeight(opened.world, at.x, at.z),
                        ).toBeLessThan(0.1);
                        //  The last strike aimed level over the low piece.
                        const node = findNodeEntity(bea.world, site.id);
                        const left = node?.get(GatherNodeTrait)?.health ?? 0;
                        const pressed = readClick(bea, own, site, left <= 3);
                        expect(pressed.command).toBe("swing");
                        expect(pressed.site?.id).toBe(site.id);
                        const answer = sendCommand(
                            bea.world,
                            gathering.commands.swing,
                            {
                                kind: site.kind,
                                x: Math.round(site.x * 10),
                                z: Math.round(site.z * 10),
                            },
                            { entity: own },
                        );
                        expect((await opened.playUntil(answer)).status).toBe(
                            "accepted",
                        );
                        await opened.play(chopSeconds + 0.4);
                        const after =
                            findNodeEntity(opened.world, site.id)?.get(
                                GatherNodeTrait,
                            )?.health ?? 0;
                        expect(after).toBeLessThan(health);
                        health = after;
                    }
                    expect(health).toBe(0);
                }
            }
        },
        roomTestMilliseconds,
    );

    it(
        "walks into a last piece and stands beside it, never on it, as the page predicts, and breaks it with one swing, on the steepest rock of each kind, from every side",
        async () => {
            const { opened, bea, keeper, own } = await openPick();
            for (const kind of [NodeKind.OreOutcrop, NodeKind.SulfurVein]) {
                const site = findSteepest(opened, bea, kind);
                for (let side = 0; side < 6; side++) {
                    const { highest, moved } = await walkInto(
                        opened,
                        bea,
                        keeper,
                        own,
                        site,
                        (side * Math.PI) / 3,
                        //  A last piece one first-tier swing breaks.
                        nodeHealth / firstTierSwings,
                    );
                    //  The page never stood the keeper on it, and the room
                    //  took back nothing of where the page walked it.
                    expect(highest).toBeLessThan(0.1);
                    expect(moved).toEqual([]);
                    const at = own.get(TransformTrait)?.position;
                    if (!at) throw new Error("Bea's keeper stands nowhere.");
                    expect(
                        at.y - readGroundHeight(opened.world, at.x, at.z),
                    ).toBeLessThan(0.1);
                    //  The page walked where the room did: no correction.
                    const held = keeper.get(TransformTrait)?.position;
                    if (!held)
                        throw new Error("The room's keeper stands nowhere.");
                    expect(
                        Math.hypot(at.x - held.x, at.y - held.y, at.z - held.z),
                    ).toBeLessThan(0.05);
                    const pressed = readClick(bea, own, site, false);
                    expect(pressed.command).toBe("swing");
                    expect(pressed.site?.id).toBe(site.id);
                    const answer = sendCommand(
                        bea.world,
                        gathering.commands.swing,
                        {
                            kind: site.kind,
                            x: Math.round(site.x * 10),
                            z: Math.round(site.z * 10),
                        },
                        { entity: own },
                    );
                    expect((await opened.playUntil(answer)).status).toBe(
                        "accepted",
                    );
                    await opened.play(chopSeconds + 0.4);
                    expect(
                        findNodeEntity(opened.world, site.id)?.get(
                            GatherNodeTrait,
                        )?.health,
                    ).toBe(0);
                }
            }
        },
        roomTestMilliseconds,
    );
}
