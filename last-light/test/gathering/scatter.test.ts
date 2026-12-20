// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    box,
    castCoverRay,
    createGroundSurface,
    definePrefab,
    defineRoom,
    findCharacter,
    findCommandResult,
    InteractTrait,
    isEvery,
    maximumListLength,
    readTickRate,
    readUnixSeconds,
    readWorldTick,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    captureWorldForTest,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
    type CreateTestWorldResult,
    type WritableWorld,
    editTraitForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import { Ray, Vector3 } from "three";
import { game } from "../../src/game";
import valleyMap from "../../src/maps/valley.json";
import { readSiteId } from "../../src/gathering/bands";
import { GatherRefusal, GatherTrait } from "../../src/gathering/gather";
import { gathering } from "../../src/gathering/gathering.plugin";
import {
    aimSpawnRadius,
    farDestroyRadius,
    farSpawnRadius,
    nearDestroyRadius,
    nearSpawnRadius,
    nodePassSeconds,
    settleQueuedCoverAt,
} from "../../src/gathering/nodeEntities";
import {
    findNodeEntity,
    GatherNodeTrait,
    NodeStatesTrait,
    readFelledTrees,
    writeNodeState,
} from "../../src/gathering/nodes";
import {
    hasNodeSolid,
    listForestSites,
    readDeepTrunkRadius,
} from "../../src/gathering/forestSites";
import {
    Material,
    NodeKind,
    nodeGathers,
    nodeHealth,
    readStandTreeYield,
    Tool,
} from "../../src/gathering/resources";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import {
    isRichSite,
    readRichDraw,
    richYieldTimes,
} from "../../src/gathering/rich";
import { cycleSeconds } from "../../src/night/clock";
import {
    isClearedSite,
    readHomeClearings,
    smallTreeHeight,
} from "../../src/gathering/clearing";
import { spawnTestLantern } from "../group/fixtures";
import {
    createNodeScatter,
    GatherSitesTrait,
    isSiteAimable,
    keepPageScatter,
    type HandPlacedSite,
} from "../../src/gathering/scatter";
import { readTreePays, readTreeTotal } from "./treePays";

//  A node is data until a player comes near or strikes it: the room's step
//  spawns its entity near a player and destroys it past every player, and
//  its state outlives the entity. These worlds have no ground, so the
//  scene's hand-placed sites stand at 0.

const { plugins } = game;

const floor = definePrefab("scatterTestFloor", {
    collider: { shape: box({ size: [600, 1, 600] }) },
});

/** A whole site of `kind` at `x`, `z` on the floor. */
function placeSite(kind: NodeKind, x: number, z: number): HandPlacedSite {
    return { id: readSiteId(kind, x, z), kind, x, z };
}

/** Makes `sites` the world's scatter, as a scene's gathering places them. */
function placeSites(world: WritableWorld, sites: readonly HandPlacedSite[]) {
    addOrSetTrait(requireAuthority(world), world, GatherSitesTrait, {
        sites: [...sites],
    });
}

/** A floor, one player's character at the origin with the starting axe,
 *  and `sites` as the world's scatter. */
function standAmong(
    createTestWorld: CreateTestWorld,
    sites: readonly HandPlacedSite[],
) {
    const made = createTestWorld({ plugins });
    spawn(requireAuthority(made.world), floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    //  The start kit's axe: a character a test brings takes no starting
    //  items, which a join's spawn gives.
    addItem(requireAuthority(made.world), character, {
        item: Tool.Axe,
        count: 1,
    });
    placeSites(made.world, sites);
    made.step();
    //  The axe on the hotbar's first tools slot, taken in hand, its
    //  equip played out.
    writeCommand(requireAuthority(made.world), player, {
        command: inventory.commands.select,
        payload: { hotbarSlot: 2 },
        entity: character,
    });
    made.step(readTickRate(made.world));
    return { ...made, character, player };
}

type Stand = ReturnType<typeof standAmong>;

/** Steps `seconds` of the world's ticks. */
function stepSeconds(made: Stand, seconds: number) {
    made.step(Math.max(Math.round(seconds * readTickRate(made.world)), 1));
}

/** Steps through the next pass. Distant work can take five ticks. */
function stepPastPass(made: CreateTestWorldResult, distant = false) {
    while (
        !isEvery(
            { world: made.world, tick: readWorldTick(made.world) },
            nodePassSeconds,
        )
    )
        made.step();
    made.step(distant ? 5 : 1);
}

/** Every node entity in `world`. */
function listNodes(world: World): Entity[] {
    const found: Entity[] = [];
    world.query(GatherNodeTrait).forEach((entity) => found.push(entity));
    return found;
}

/** The player's click on `site` through the crosshair, by its site. */
function click(made: Stand, site: HandPlacedSite) {
    return writeCommand(requireAuthority(made.world), made.player, {
        command: gathering.commands.swing,
        payload: {
            kind: site.kind,
            x: Math.round(site.x * 10),
            z: Math.round(site.z * 10),
        },
        entity: made.character,
    });
}

/** Moves the character to `x`, `z` on the floor. */
function moveTo(
    made: Pick<Stand, "world" | "character">,
    x: number,
    z: number,
) {
    const transform = editTraitForTest(made.character, TransformTrait);
    if (!transform) throw new Error("The character stands nowhere.");
    transform.position.set(x, 0, z);
    setTrait(
        requireAuthority(made.world),
        made.character,
        TransformTrait,
        transform,
    );
}

it("spawns a node that stood as data alone for a strike, in the same step, and lands its hit at the strike", ({
    createTestWorld,
}) => {
    const tree = placeSite(NodeKind.MarkedTree, 200, 0);
    const made = standAmong(createTestWorld, [tree]);
    //  A dawn that draws the tree plain.
    let cycle = Math.floor(readUnixSeconds(made.world) / cycleSeconds);
    while (isRichSite(tree, readRichDraw(made.world, cycle * cycleSeconds)))
        cycle++;
    setUnixSeconds(made.world, cycle * cycleSeconds + 60);
    //  Far from the tree, then beside it between two passes, as a join or
    //  a teleport stands a character: no pass has spawned the tree when
    //  the click arrives.
    while (
        !isEvery(
            { world: made.world, tick: readWorldTick(made.world) },
            nodePassSeconds,
            { offsetSeconds: 0.1 },
        )
    )
        made.step();
    moveTo(made, 199, 0);
    expect(listNodes(made.world)).toHaveLength(0);
    click(made, tree);
    made.step();
    const [node] = listNodes(made.world);
    expect(node.get(GatherNodeTrait)).toMatchObject({
        siteId: tree.id,
        kind: NodeKind.MarkedTree,
        health: nodeHealth,
    });
    expect(made.character.get(GatherTrait)?.node).toBe(node);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    const left = nodeHealth - 3;
    expect(node.get(GatherNodeTrait)?.health).toBe(left);
    expect(made.world.get(NodeStatesTrait)?.nodes.get(tree.id)).toEqual({
        kind: NodeKind.MarkedTree,
        health: left,
        dawnsLeft: 0,
        //  The yield its first stroke found, which its harvest pays,
        //  whether it found it rich, and what the stroke paid of it.
        keptYield: readTreeTotal(tree.id),
        isKeptRich: false,
        paidYield: readTreePays(tree.id)[0],
    });
});

/** A tree of the stand inside the line at `x`, `z`, `height` metres tall,
 *  as the map's rule places one: it stands only within a stride of a
 *  player or once struck, and gives wood by its size. */
function placeStandTree(x: number, z: number, height: number): HandPlacedSite {
    return {
        ...placeSite(NodeKind.MarkedTree, x, z),
        tree: { height, age: height / 24, pick: 0.5 },
        struckFirst: { yield: readStandTreeYield(height) },
    };
}

it("stands a tree inside the line as a node only within a stride of a player, lets it go past the stride while whole, and keeps it once struck", ({
    createTestWorld,
}) => {
    const tree = placeStandTree(1.3, 0, 24);
    const beyond = placeStandTree(8, 0, 24);
    const marked = placeSite(NodeKind.MarkedTree, -3, 0);
    const made = standAmong(createTestWorld, [tree, beyond, marked]);
    const listStanding = () =>
        listNodes(made.world)
            .map((node) => node.get(GatherNodeTrait)?.siteId ?? "")
            .sort((a, b) => a.localeCompare(b));
    stepPastPass(made);
    stepPastPass(made);
    //  The marked tree past the line's rule stands near the character, the
    //  stand's tree beside it stands whole, and the one past the stride
    //  does not.
    expect(listStanding()).toEqual(
        [marked.id, tree.id].sort((a, b) => a.localeCompare(b)),
    );
    expect(
        findNodeEntity(made.world, tree.id)?.get(GatherNodeTrait)?.health,
    ).toBe(nodeHealth);
    //  Past both strides, the whole tree goes again.
    moveTo(made, 14.5, 0);
    stepPastPass(made);
    expect(listStanding()).toEqual([marked.id]);
    moveTo(made, 0, 0);
    stepPastPass(made);
    click(made, tree);
    made.step();
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    const struck = findNodeEntity(made.world, tree.id);
    expect(struck?.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
    stepPastPass(made);
    stepPastPass(made);
    expect(findNodeEntity(made.world, tree.id)).toBe(struck);
});

it("spawns no entity for a stroke at a tree inside the line that cannot land on it, as the pick's swing at its trunk", ({
    createTestWorld,
}) => {
    const tree = placeStandTree(200, 0, 24);
    const made = standAmong(createTestWorld, [tree]);
    const authority = requireAuthority(made.world);
    addItem(authority, made.character, { item: Tool.Pick, count: 1 });
    made.step();
    const slot = (made.character.get(InventoryTrait)?.stacks ?? []).findIndex(
        (stack) => stack?.item === Tool.Pick,
    );
    writeCommand(authority, made.player, {
        command: inventory.commands.select,
        payload: { hotbarSlot: slot },
        entity: made.character,
    });
    made.step(readTickRate(made.world));
    //  Beside the tree between two passes, as a teleport stands a
    //  character: no pass has stood the tree when the click arrives.
    while (
        !isEvery(
            { world: made.world, tick: readWorldTick(made.world) },
            nodePassSeconds,
            { offsetSeconds: 0.1 },
        )
    )
        made.step();
    moveTo(made, 198.7, 0);
    click(made, tree);
    made.step();
    expect(made.character.get(GatherTrait)?.refusal).toBe(
        GatherRefusal.WrongTool,
    );
    expect(findNodeEntity(made.world, tree.id)).toBeUndefined();
    //  The next pass stands it whole for the character beside it.
    stepPastPass(made);
    expect(
        findNodeEntity(made.world, tree.id)?.get(GatherNodeTrait)?.health,
    ).toBe(nodeHealth);
});

it("fells a large tree inside the line in the same eight strokes for its own yield, its size's, into the bag, whatever the page's own list holds", ({
    createTestWorld,
}) => {
    const tree = placeStandTree(1.6, 0, 36);
    const total = readStandTreeYield(36);
    expect(total).toBeGreaterThan(nodeGathers[NodeKind.MarkedTree].yield);
    const made = standAmong(createTestWorld, [tree]);
    //  A page's list that misses the tree, which the room never reads.
    const stopKeeping = keepPageScatter(made.world, createNodeScatter([]));
    for (
        let stroke = 0;
        stroke < nodeGathers[NodeKind.MarkedTree].swings;
        stroke++
    ) {
        click(made, tree);
        stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds + 0.05);
    }
    expect(
        findNodeEntity(made.world, tree.id)?.get(GatherNodeTrait)?.health,
    ).toBe(0);
    //  A rich tree's three times where the dawn drew it rich.
    expect([total, total * richYieldTimes]).toContain(
        countItem(made.character, Material.Wood),
    );
    stopKeeping();
});

it("lets an untouched tree inside the line go again once a first swing at it ends before its strike and its swinger is past its stride", ({
    createTestWorld,
}) => {
    const tree = placeStandTree(1.3, 0, 24);
    const made = standAmong(createTestWorld, [tree]);
    click(made, tree);
    made.step();
    const node = findNodeEntity(made.world, tree.id);
    expect(node?.has(InteractTrait)).toBe(true);
    //  A step away before the blade meets the wood ends the swing on
    //  nothing.
    moveTo(made, 9, 0);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].strikeSeconds + 0.05);
    expect(made.character.get(GatherTrait)?.node ?? null).toBeNull();
    stepPastPass(made);
    expect(findNodeEntity(made.world, tree.id)).toBeUndefined();
    expect(node?.isAlive()).toBe(false);
});

it("keeps an untouched tree inside the line while another player's first swing still holds it", ({
    createTestWorld,
}) => {
    const tree = placeStandTree(1.3, 0, 24);
    const made = standAmong(createTestWorld, [tree]);
    const authority = requireAuthority(made.world);
    const bea = spawnBareCharacter(made.world, {
        position: { x: 1.3, y: 0, z: 1.3 },
        facing: Math.PI,
        health: { current: 100, maximum: 100 },
    });
    const beaPlayer = addPlayer(made.world, { name: "Bea", controlled: bea });
    addItem(authority, bea, { item: Tool.Axe, count: 1 });
    made.step();
    writeCommand(authority, beaPlayer, {
        command: inventory.commands.select,
        payload: { hotbarSlot: 2 },
        entity: bea,
    });
    made.step(readTickRate(made.world));
    click(made, tree);
    writeCommand(authority, beaPlayer, {
        command: gathering.commands.swing,
        payload: {
            kind: tree.kind,
            x: Math.round(tree.x * 10),
            z: Math.round(tree.z * 10),
        },
        entity: bea,
    });
    made.step();
    //  Ada steps away before the strike; the pass runs while Bea's swing
    //  still holds the tree.
    moveTo(made, 6, 0);
    stepPastPass(made);
    expect(made.character.get(GatherTrait)?.node ?? null).toBeNull();
    expect(bea.get(GatherTrait)?.node).toBe(
        findNodeEntity(made.world, tree.id),
    );
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    expect(
        findNodeEntity(made.world, tree.id)?.get(GatherNodeTrait)?.health,
    ).toBeLessThan(nodeHealth);
});

it("stands no node on a home's land by either pass, near or far, but its rock as cover, and none comes back while the home stands", ({
    createTestWorld,
}) => {
    //  An outcrop the near pass spawns and a trunk the far pass spawns,
    //  both inside a 20 m land at (14, 0), and an outcrop 22 m from its
    //  middle that stands. The outcrop on the land stays, as cover with no
    //  prompt.
    const outcrop = placeSite(NodeKind.OreOutcrop, 4, 2);
    const trunk = placeSite(NodeKind.Blackwood, 6, -3);
    const past = placeSite(NodeKind.OreOutcrop, -8, 0);
    const made = standAmong(createTestWorld, [outcrop, trunk, past]);
    stepPastPass(made);
    expect(findNodeEntity(made.world, outcrop.id)).toBeDefined();
    expect(findNodeEntity(made.world, trunk.id)).toBeDefined();
    spawnTestLantern(made.world, { position: [14, 0, 0] });
    for (let pass = 0; pass < 3; pass++) {
        stepPastPass(made);
        expect(findNodeEntity(made.world, outcrop.id)?.has(InteractTrait)).toBe(
            false,
        );
        expect(findNodeEntity(made.world, trunk.id)).toBeUndefined();
    }
    expect(findNodeEntity(made.world, past.id)).toBeDefined();
});

it("clears a small tree inside the line from a home's land, refusing its stroke, and leaves a large one there to fell", ({
    createTestWorld,
}) => {
    const small = placeStandTree(1.3, 0, smallTreeHeight - 4);
    const large = placeStandTree(0, 1.6, smallTreeHeight + 12);
    const made = standAmong(createTestWorld, [small, large]);
    spawnTestLantern(made.world, { position: [4, 0, 4] });
    //  The pass after the home takes the small tree its stride stood.
    stepPastPass(made);
    expect(isClearedSite(small, readHomeClearings(made.world))).toBe(true);
    expect(isClearedSite(large, readHomeClearings(made.world))).toBe(false);
    click(made, small);
    made.step();
    expect(findNodeEntity(made.world, small.id)).toBeUndefined();
    expect(made.character.get(GatherTrait)?.node ?? null).toBeNull();
    click(made, large);
    made.step();
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    expect(
        findNodeEntity(made.world, large.id)?.get(GatherNodeTrait)?.health,
    ).toBe(nodeHealth - 3);
});

for (const [strokes, which] of [
    [0, "first"],
    [3, "felling"],
] as const)
    it(`lands nothing at a small tree a home's land cleared while its ${which} swing was under way, whatever the page's own list holds`, ({
        createTestWorld,
    }) => {
        const small = placeStandTree(1.3, 0, smallTreeHeight - 4);
        const made = standAmong(createTestWorld, [small]);
        const swing = nodeGathers[NodeKind.MarkedTree];
        for (let stroke = 0; stroke < strokes; stroke++) {
            click(made, small);
            made.step();
            stepSeconds(made, swing.swingSeconds);
        }
        const health = nodeHealth - strokes * 3;
        const wood = countItem(made.character, Material.Wood);
        //  A page's list that misses the tree, which the room never reads.
        const stopKeeping = keepPageScatter(made.world, createNodeScatter([]));
        stepPastPass(made);
        click(made, small);
        made.step();
        //  Planted just after a pass, so the strike lands before the next
        //  one lets the node go.
        const rate = readTickRate(made.world);
        const pass = Math.round(nodePassSeconds * rate);
        const strike = Math.ceil(swing.strikeSeconds * rate);
        made.step(pass + 1);
        spawnTestLantern(made.world, { position: [4, 0, 4] });
        made.step(strike - pass + 1);
        const node = findNodeEntity(made.world, small.id);
        expect(node?.isAlive()).toBe(true);
        expect(node?.get(GatherNodeTrait)?.health).toBe(health);
        expect(countItem(made.character, Material.Wood)).toBe(wood);
        expect(made.character.get(GatherTrait)?.node ?? null).toBeNull();
        stopKeeping();
    });

it("lets a struck small tree go once a home's land clears it", ({
    createTestWorld,
}) => {
    const small = placeStandTree(1.3, 0, smallTreeHeight - 4);
    const made = standAmong(createTestWorld, [small]);
    click(made, small);
    made.step();
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    expect(findNodeEntity(made.world, small.id)).toBeDefined();
    spawnTestLantern(made.world, { position: [4, 0, 4] });
    stepPastPass(made);
    expect(findNodeEntity(made.world, small.id)).toBeUndefined();
});

it("spawns nothing for a click on a place the scatter holds no node at, or on a node past the striker's reach", ({
    createTestWorld,
}) => {
    //  A marked tree, which stands whole only near: a rock stands to the
    //  far radius as a solid.
    const far = placeSite(NodeKind.MarkedTree, 40, 0);
    const made = standAmong(createTestWorld, [far]);
    stepPastPass(made);
    expect(listNodes(made.world)).toHaveLength(0);
    for (const site of [placeSite(NodeKind.MarkedTree, 1, 0), far]) {
        click(made, site);
        made.step();
        expect(listNodes(made.world)).toHaveLength(0);
        expect(made.character.get(GatherTrait)?.node ?? null).toBeNull();
    }
});

it("destroys a struck node past every player and spawns it again, struck, for a player who comes back", ({
    createTestWorld,
}) => {
    const tree = placeSite(NodeKind.MarkedTree, 1, 0);
    //  A second marked tree, whole: it stands only near.
    const whole = placeSite(NodeKind.MarkedTree, 4, 2);
    const made = standAmong(createTestWorld, [tree, whole]);
    stepPastPass(made);
    expect(listNodes(made.world)).toHaveLength(2);
    click(made, tree);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds + 0.05);
    const left = nodeHealth - 3;
    //  Past every radius, every node goes; the struck one's state stays.
    moveTo(made, farDestroyRadius + 20, 0);
    stepPastPass(made, true);
    expect(listNodes(made.world)).toHaveLength(0);
    expect(made.world.get(NodeStatesTrait)?.nodes.get(tree.id)?.health).toBe(
        left,
    );
    expect(made.world.get(NodeStatesTrait)?.nodes.has(whole.id)).toBe(false);
    //  Past the far spawn, nothing comes back yet; inside it the struck
    //  tree does and the whole tree waits for the near one.
    moveTo(made, farSpawnRadius + 5, 0);
    stepPastPass(made);
    expect(listNodes(made.world)).toHaveLength(0);
    moveTo(made, nearDestroyRadius, 0);
    stepPastPass(made);
    expect(
        listNodes(made.world).map((node) => node.get(GatherNodeTrait)?.siteId),
    ).toEqual([tree.id]);
    moveTo(made, 0, 0);
    stepPastPass(made);
    expect(listNodes(made.world)).toHaveLength(2);
    const back = listNodes(made.world).find(
        (node) => node.get(GatherNodeTrait)?.siteId === tree.id,
    );
    expect(back?.get(GatherNodeTrait)?.health).toBe(left);
    //  Near the woodsman, it takes his press again.
    expect(back?.has(InteractTrait)).toBe(true);
});

it("stands a restored struck or spent node of every kind but a trunk within the far radius and no farther, as the player moves", ({
    createTestWorld,
}) => {
    const kinds = Object.values(NodeKind).filter(
        (kind) => readDeepTrunkRadius(kind) === null,
    );
    expect(kinds.length).toBeGreaterThan(2);
    //  Each kind at 50 m and at 110 m along x, a few metres apart, half
    //  part-struck and half spent, as a restored record holds them.
    const inner = kinds.map((kind, index) => placeSite(kind, 50, index * 4));
    const outer = kinds.map((kind, index) => placeSite(kind, 110, index * 4));
    const made = standAmong(createTestWorld, [...inner, ...outer]);
    const nodes = new Map(
        [...inner, ...outer].map((site, index) => [
            site.id,
            {
                kind: site.kind,
                health: index % 2 === 0 ? nodeHealth - 3 : 0,
                dawnsLeft: index % 2 === 0 ? 0 : 1,
            },
        ]),
    );
    addOrSetTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
        checkedKey: "",
        nodes,
    });
    const standingIds = () =>
        listNodes(made.world)
            .map((node) => node.get(GatherNodeTrait)?.siteId ?? "")
            .sort();
    const idsOf = (sites: readonly HandPlacedSite[]) =>
        sites.map(({ id }) => id).sort();
    stepPastPass(made);
    expect(standingIds()).toEqual(idsOf(inner));
    //  The inner ones go past 90 m, and the outer ones are past 75 m.
    moveTo(made, -45, 0);
    stepPastPass(made, true);
    expect(standingIds()).toEqual([]);
    //  Within 75 m of the outer ones alone.
    moveTo(made, 130, 0);
    stepPastPass(made, true);
    expect(standingIds()).toEqual(idsOf(outer));
});

it("ends a swing whose player steps away before the strike, with no hit, and destroys the whole node past the near radius", ({
    createTestWorld,
}) => {
    const tree = placeSite(NodeKind.MarkedTree, 1, 0);
    const made = standAmong(createTestWorld, [tree]);
    stepPastPass(made);
    click(made, tree);
    made.step();
    expect(made.character.get(GatherTrait)?.node).toBe(
        listNodes(made.world)[0],
    );
    //  Past the near radius before the strike, through a pass: the swing
    //  ends out of reach, and nothing holds the whole tree.
    moveTo(made, nearDestroyRadius + 5, 0);
    stepPastPass(made);
    expect(made.character.get(GatherTrait)?.node).toBeNull();
    expect(listNodes(made.world)).toHaveLength(0);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    expect(made.world.get(NodeStatesTrait)?.nodes.size).toBe(0);
});

it("spawns a Deep trunk's solid for a player who joins beside it between two passes, in the step the join lands", ({
    createTestWorld,
}) => {
    const trunk = placeSite(NodeKind.Blackwood, 200, 0);
    const made = standAmong(createTestWorld, [trunk]);
    while (
        !isEvery(
            { world: made.world, tick: readWorldTick(made.world) },
            nodePassSeconds,
            { offsetSeconds: 0.1 },
        )
    )
        made.step();
    expect(listNodes(made.world)).toHaveLength(0);
    addPlayer(made.world, {
        name: "Bo",
        controlled: spawnBareCharacter(made.world, {
            position: { x: 199, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    made.step();
    //  In the one step: the trunk stands, and its solid stops a ray.
    expect(
        isEvery(
            { world: made.world, tick: readWorldTick(made.world) },
            nodePassSeconds,
        ),
    ).toBe(false);
    const [node] = listNodes(made.world);
    expect(node?.get(GatherNodeTrait)?.siteId).toBe(trunk.id);
    const hit = castCoverRay(made.world, {
        ray: new Ray(new Vector3(197, 1.4, 0), new Vector3(1, 0, 0)),
        range: 6,
    });
    expect(hit?.entity).toBe(node);
});

it("answers a click at a far site out of reach, whatever the node's state and whether it stands", ({
    createTestWorld,
}) => {
    const felled = placeSite(NodeKind.MarkedTree, 1, 0);
    const whole = placeSite(NodeKind.MarkedTree, 3, 0);
    const unseen = placeSite(NodeKind.OreOutcrop, 250, 0);
    const made = standAmong(createTestWorld, [felled, whole, unseen]);
    stepPastPass(made);
    //  Ada fells one tree, which stands spent beside her.
    for (let hit = 0; hit < nodeGathers[NodeKind.MarkedTree].swings; hit++) {
        click(made, felled);
        stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds + 0.05);
    }
    expect(made.world.get(NodeStatesTrait)?.nodes.get(felled.id)).toMatchObject(
        { health: 0 },
    );
    //  Bo, 40 m off, clicks the spent tree, the whole one and a site no
    //  player stands near: each answer is the same.
    const bo = addPlayer(made.world, {
        name: "Bo",
        controlled: spawnBareCharacter(made.world, {
            position: { x: -40, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    made.step();
    const boCharacter = findCharacter(made.world, bo);
    if (!boCharacter) throw new Error("Bo has no character.");
    const nodesBefore = listNodes(made.world).length;
    for (const site of [felled, whole, unseen]) {
        const asked = writeCommand(requireAuthority(made.world), bo, {
            command: gathering.commands.swing,
            payload: {
                kind: site.kind,
                x: Math.round(site.x * 10),
                z: Math.round(site.z * 10),
            },
            entity: boCharacter,
        });
        made.step();
        expect(findCommandResult(made.world, bo, asked), site.id).toMatchObject(
            { reason: GatherRefusal.OutOfReach },
        );
    }
    //  Nor from 20 m straight above the spent tree, nor from 3.8 m off it,
    //  past the room's own reach of its 2 m and the press's slack.
    for (const position of [
        { x: felled.x, y: 20, z: felled.z },
        { x: felled.x - 3.8, y: 0, z: felled.z },
    ]) {
        teleport(requireAuthority(made.world), boCharacter, { position });
        const asked = writeCommand(requireAuthority(made.world), bo, {
            command: gathering.commands.swing,
            payload: {
                kind: felled.kind,
                x: Math.round(felled.x * 10),
                z: Math.round(felled.z * 10),
            },
            entity: boCharacter,
        });
        made.step();
        expect(
            findCommandResult(made.world, bo, asked),
            JSON.stringify(position),
        ).toMatchObject({ reason: GatherRefusal.OutOfReach });
    }
    //  And no prompt stands on the stump after the clicks.
    expect(findNodeEntity(made.world, felled.id)?.has(InteractTrait)).toBe(
        false,
    );
    //  Nothing spawned for the far clicks, and Bo's readout shows nothing.
    expect(listNodes(made.world).length).toBe(nodesBefore);
    expect(boCharacter.get(GatherTrait)?.refusal ?? "").toBe("");
});

it("writes a standing node whole when its state is dropped as matching no site of its kind", ({
    createTestWorld,
}) => {
    const tree = placeSite(NodeKind.MarkedTree, 1, 0);
    const made = standAmong(createTestWorld, [tree]);
    stepPastPass(made);
    const [node] = listNodes(made.world);
    //  As a restored record holds it: a spent outcrop at the tree's site,
    //  written on the standing tree, not yet checked.
    setTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map([
            [tree.id, { kind: NodeKind.OreOutcrop, health: 0, dawnsLeft: 1 }],
        ]),
    });
    const record = node.get(GatherNodeTrait);
    if (!record) throw new Error("The tree holds no node.");
    setTrait(requireAuthority(made.world), node, GatherNodeTrait, {
        ...record,
        health: 0,
        dawnsLeft: 1,
    });
    made.step();
    expect(made.world.get(NodeStatesTrait)?.nodes.size).toBe(0);
    expect(node.get(GatherNodeTrait)).toMatchObject({
        health: nodeHealth,
        dawnsLeft: 0,
    });
});

it("lists the felled marked trees a restored record holds once the step checks it, and takes out one that stands again", ({
    createTestWorld,
}) => {
    const first = placeSite(NodeKind.MarkedTree, 1, 0);
    const second = placeSite(NodeKind.MarkedTree, 300, 0);
    const third = placeSite(NodeKind.MarkedTree, -300, 0);
    const made = standAmong(createTestWorld, [first, second, third]);
    const spent = { kind: NodeKind.MarkedTree, health: 0, dawnsLeft: 2 };
    //  As a restored record holds them, not yet checked: three felled
    //  trees, one struck and standing, and a felled tree at a site the
    //  scatter no longer places.
    setTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map([
            [first.id, spent],
            [second.id, spent],
            [third.id, { ...spent, health: 6, dawnsLeft: 0 }],
            [readSiteId(NodeKind.MarkedTree, 90, 90), spent],
        ]),
    });
    expect(readFelledTrees(made.world)).toEqual([]);
    made.step();
    expect([...readFelledTrees(made.world)].sort()).toEqual(
        [first.id, second.id].sort(),
    );
    //  The tree beside the player stands again, and leaves the list.
    stepPastPass(made);
    const node = findNodeEntity(made.world, first.id);
    if (!node) throw new Error("The near tree holds no node.");
    writeNodeState(requireAuthority(made.world), made.world, node, {
        health: nodeHealth,
        dawnsLeft: 0,
    });
    expect(readFelledTrees(made.world)).toEqual([second.id]);
});

it("lists a felled blackwood and heartwood in the ledger and leaves out a broken sulfur vein", ({
    createTestWorld,
}) => {
    const black = placeSite(NodeKind.Blackwood, 300, 0);
    const heart = placeSite(NodeKind.Heartwood, -300, 0);
    const vein = placeSite(NodeKind.SulfurVein, 0, 300);
    const made = standAmong(createTestWorld, [black, heart, vein]);
    const spent = (kind: NodeKind) => ({ kind, health: 0, dawnsLeft: 2 });
    setTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map([
            [black.id, spent(NodeKind.Blackwood)],
            [heart.id, spent(NodeKind.Heartwood)],
            [vein.id, { ...spent(NodeKind.SulfurVein), dawnsLeft: 1 }],
        ]),
    });
    made.step();
    expect([...readFelledTrees(made.world)].sort()).toEqual(
        [black.id, heart.id].sort(),
    );
});

it("aims at a site the room has not sent only within its reach and the press's slack, in three dimensions", () => {
    const rock = { x: 4.4, y: 0, z: 0, reach: 2 };
    const tree = { x: 2, y: 0, z: 0, reach: 2 };
    const origin = { x: 0, y: 0, z: 0 };
    //  The rock past the room's reach, the tree inside it.
    expect(isSiteAimable(origin, rock)).toBe(false);
    expect(isSiteAimable(origin, tree)).toBe(true);
    expect(isSiteAimable(origin, { ...tree, x: 0, y: -3.5 })).toBe(false);
    expect(isSiteAimable(origin, { ...tree, x: 2.9 })).toBe(true);
    expect(isSiteAimable(origin, { ...tree, x: 3.1 })).toBe(false);
});

it("refuses a scatter that places two nodes at one site", () => {
    const tree = { ...placeSite(NodeKind.MarkedTree, 1, 0), y: 0, reach: 2 };
    expect(() => createNodeScatter([tree, tree])).toThrow(/two nodes at/);
});

it("holds a whole node's Interact only within the prompt's reach of a player, from the next node pass", ({
    createTestWorld,
}) => {
    const near = placeSite(NodeKind.OreOutcrop, 3, 0);
    const beyond = placeSite(NodeKind.OreOutcrop, 14, 0);
    const made = standAmong(createTestWorld, [near, beyond]);
    stepPastPass(made);
    const nodes = listNodes(made.world);
    const of = (site: HandPlacedSite) =>
        nodes.find((node) => node.get(GatherNodeTrait)?.siteId === site.id);
    expect(of(near)?.has(InteractTrait)).toBe(true);
    expect(of(beyond)?.has(InteractTrait)).toBe(false);
    moveTo(made, 14, 0);
    //  Between two passes the prompts hold as the last pass left them.
    made.step();
    expect(of(near)?.has(InteractTrait)).toBe(true);
    stepPastPass(made);
    expect(of(near)?.has(InteractTrait)).toBe(false);
    expect(of(beyond)?.has(InteractTrait)).toBe(true);
});

/** The valley's ground, 2.4 km across on 4 m cells. */
const valley = createGroundSurface(heightfieldMapSchema.parse(valleyMap));

it("holds the valley's nodes to those near a hundred players spread over it", ({
    createTestWorld,
}) => {
    //  The forest's rules over the valley's own ground.
    const sites = listForestSites(
        {
            readHeight: (x, z) => valley.readHeightAt({ x, z }),
            readSlope: (x, z) => valley.readSlopeAt({ x, z }),
            half: valley.size / 2,
        },
        valley.sea,
    );
    expect(sites.length).toBeGreaterThan(4_000);
    //  Every marked tree fits the ledger of felled trees, felled at once.
    expect(
        sites.filter(({ kind }) => kind === NodeKind.MarkedTree).length,
    ).toBeLessThanOrEqual(maximumListLength);
    const made = createTestWorld({ plugins });
    placeSites(made.world, sites);
    //  A hundred players on a 10 by 10 grid 220 m apart, so no two share
    //  a node: the most nodes a hundred stand near.
    const spread: { x: number; z: number }[] = [];
    for (let column = 0; column < 10; column++)
        for (let row = 0; row < 10; row++) {
            const at = { x: (column - 4.5) * 220, z: (row - 4.5) * 220 };
            spread.push(at);
            const character = spawnBareCharacter(made.world, {
                position: { x: at.x, y: 10, z: at.z },
                facing: 0,
                health: { current: 100, maximum: 100 },
            });
            addPlayer(made.world, {
                name: `bot-${column}-${row}`,
                controlled: character,
            });
        }
    stepPastPass(made, true);
    //  Each site within 15 m of a player but a tree inside the line, which
    //  stands only within a stride of one or once struck, or a Deep trunk
    //  within 75 m, measured here site by site.
    const within = (site: { x: number; z: number }, metres: number) =>
        spread.some(
            (at) =>
                (site.x - at.x) * (site.x - at.x) +
                    (site.z - at.z) * (site.z - at.z) <=
                metres * metres,
        );
    const expected = sites
        .filter(
            (site) =>
                (!site.struckFirst && within(site, nearSpawnRadius)) ||
                (site.struckFirst && within(site, aimSpawnRadius)) ||
                (hasNodeSolid(site.kind) && within(site, farSpawnRadius)),
        )
        .map(({ id }) => id)
        .sort();
    const standingIds = listNodes(made.world)
        .map((node) => node.get(GatherNodeTrait)?.siteId ?? "")
        .sort();
    expect(standingIds).toEqual(expected);
    const standing = standingIds.length;
    //  649 here, on the valley's ground with the forest edge's bands,
    //  which the config pins: a few whole nodes by each player, and the
    //  solids, the Deep's trunks and the ore and sulfur rocks, within the
    //  far radius of each. The rocks are 569 of them: with no rock
    //  solids, 91 would stand.
    expect(standing).toBeLessThan(750);
});

/** A tree in each of ten distant cells or points along their boundaries. */
const distantTrunks = [
    [72, 0],
    [70, -20],
    [18, -70],
    [0, -72],
    [-18, -70],
    [-72, 0],
    [-70, 20],
    [-18, 70],
    [0, 72],
    [18, 70],
].map(([x, z]) => placeSite(NodeKind.Blackwood, x, z));

function seatForNodes(world: WritableWorld, name: string, x: number) {
    const character = spawnBareCharacter(world, {
        position: { x, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(world, { name, controlled: character });
    return character;
}

it("spreads distant trunks over five ticks while nearby nodes serve on the join tick", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins,
        room: defineRoom({ tickRate: 20 }),
        worlds: true,
    });
    const rock = placeSite(NodeKind.OreOutcrop, 1, 0);
    const cover = placeSite(NodeKind.Blackwood, 57, 0);
    placeSites(made.world, [rock, cover, ...distantTrunks]);
    seatForNodes(made.world, "Ada", 0);
    made.step();

    expect(findNodeEntity(made.world, rock.id)?.has(InteractTrait)).toBe(true);
    const coverNode = findNodeEntity(made.world, cover.id);
    expect(coverNode).toBeDefined();
    expect(
        castCoverRay(made.world, {
            ray: new Ray(new Vector3(2, 1.4, 0), new Vector3(1, 0, 0)),
            range: 60,
        })?.entity,
    ).toBe(coverNode);
    const counts = [listNodes(made.world).length];
    for (let tick = 1; tick < 5; tick++) {
        made.step();
        counts.push(listNodes(made.world).length);
    }
    expect(counts).toEqual([4, 6, 8, 10, 12]);
});

it("keeps a distant trunk when another player enters its retention radius before its batch", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins,
        room: defineRoom({ tickRate: 20 }),
        worlds: true,
    });
    placeSites(made.world, distantTrunks);
    const ada = seatForNodes(made.world, "Ada", 0);
    made.step(5);
    stepPastPass(made);
    const last = distantTrunks[0];
    const held = findNodeEntity(made.world, last.id);
    expect(held).toBeDefined();

    moveTo({ world: made.world, character: ada }, -200, 0);
    const bo = seatForNodes(made.world, "Bo", last.x + farDestroyRadius + 1);
    made.step();
    expect(listNodes(made.world)).toHaveLength(8);

    // The move is too small to replan. The delayed removal must read Bo again.
    moveTo(
        { world: made.world, character: bo },
        last.x + farDestroyRadius - 1,
        0,
    );
    const unneeded = distantTrunks[1];
    expect(findNodeEntity(made.world, unneeded.id)).toBeDefined();
    runAuthoritativeSystemForTest(made, (step) => {
        settleQueuedCoverAt(step, { at: unneeded, character: ada });
        settleQueuedCoverAt(step, { at: last, character: ada });
    });
    expect(findNodeEntity(made.world, unneeded.id)).toBeUndefined();
    expect(findNodeEntity(made.world, last.id)).toBe(held);
    made.step(4);
    expect(listNodes(made.world)).toEqual([held]);
});

it("stands queued cover and struck nodes when a player jumps into range", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins,
        room: defineRoom({ tickRate: 20 }),
        worlds: true,
    });
    const cover = distantTrunks[0];
    const struck = placeSite(NodeKind.MarkedTree, 71, 4);
    placeSites(made.world, [...distantTrunks, struck]);
    addOrSetTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map([
            [
                struck.id,
                { kind: struck.kind, health: nodeHealth - 3, dawnsLeft: 0 },
            ],
        ]),
    });
    const character = seatForNodes(made.world, "Ada", 0);
    made.step();
    expect(findNodeEntity(made.world, cover.id)).toBeUndefined();
    expect(findNodeEntity(made.world, struck.id)).toBeUndefined();

    moveTo({ world: made.world, character }, 30, 0);
    made.step();
    const node = findNodeEntity(made.world, cover.id);
    expect(node).toBeDefined();
    expect(
        findNodeEntity(made.world, struck.id)?.get(GatherNodeTrait)?.health,
    ).toBe(nodeHealth - 3);
    expect(
        castCoverRay(made.world, {
            ray: new Ray(new Vector3(31, 1.4, 0), new Vector3(1, 0, 0)),
            range: 60,
        })?.entity,
    ).toBe(node);
});

it("keeps cover when a player returns after its distant batch drains", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins,
        room: defineRoom({ tickRate: 20 }),
        worlds: true,
    });
    placeSites(made.world, distantTrunks);
    const character = seatForNodes(made.world, "Ada", 0);
    const cover = distantTrunks[0];
    made.step();

    moveTo({ world: made.world, character }, -200, 0);
    made.step(4);
    moveTo({ world: made.world, character }, 30, 0);
    made.step();

    const node = findNodeEntity(made.world, cover.id);
    expect(node).toBeDefined();
    expect(
        castCoverRay(made.world, {
            ray: new Ray(new Vector3(31, 1.4, 0), new Vector3(1, 0, 0)),
            range: 60,
        })?.entity,
    ).toBe(node);
});

it("keeps queued cover inside its retention radius across a scheduled pass", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins,
        room: defineRoom({ tickRate: 20 }),
        worlds: true,
    });
    placeSites(made.world, distantTrunks);
    // Tick six starts a join's batch. The scheduled scan runs on tick seven.
    made.step(6);
    const character = seatForNodes(made.world, "Ada", 0);
    const cover = distantTrunks[0];
    made.step();
    expect(findNodeEntity(made.world, cover.id)).toBeUndefined();

    // At 82 m the pass would keep this trunk if its batch had stood it.
    moveTo({ world: made.world, character }, -10, 0);
    made.step();
    moveTo({ world: made.world, character }, 30, 0);
    made.step();

    const node = findNodeEntity(made.world, cover.id);
    expect(node).toBeDefined();
    expect(
        castCoverRay(made.world, {
            ray: new Ray(new Vector3(31, 1.4, 0), new Vector3(1, 0, 0)),
            range: 60,
        })?.entity,
    ).toBe(node);
});

it("gives new distant work five ticks when a scheduled pass meets the end of a batch", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins,
        room: defineRoom({ tickRate: 20 }),
        worlds: true,
    });
    const easternTrunks = distantTrunks.map(({ kind, x, z }) =>
        placeSite(kind, x + 300, z),
    );
    placeSites(made.world, [...distantTrunks, ...easternTrunks]);
    made.step(3);
    const character = seatForNodes(made.world, "Ada", 0);
    made.step(4);
    moveTo({ world: made.world, character }, 300, 0);

    made.step();
    expect(
        easternTrunks.filter((site) => findNodeEntity(made.world, site.id)),
    ).toHaveLength(2);
    made.step(4);
    expect(
        easternTrunks.filter((site) => findNodeEntity(made.world, site.id)),
    ).toHaveLength(10);
});

function readNextBatch({ world, step }: CreateTestWorldResult) {
    return Array.from({ length: 4 }, () => {
        step();
        return listNodes(world)
            .map((node) => node.get(GatherNodeTrait)?.siteId ?? "")
            .sort((first, second) => first.localeCompare(second));
    });
}

function rewindNodes(
    room: CreateTestWorldResult,
    checkpoint: ReturnType<typeof captureWorldForTest>,
) {
    expect(restoreWorldForTest(room.world, checkpoint).problems).toEqual([]);
}

it("resumes pending births after a fresh continue and an in-place rewind", ({
    createTestWorld,
}) => {
    const room = defineRoom({ tickRate: 20 });
    const startRoom = () => createTestWorld({ plugins, room, worlds: true });
    const made = startRoom();
    placeSites(made.world, distantTrunks);
    seatForNodes(made.world, "Ada", 0);
    made.step();
    expect(listNodes(made.world)).toHaveLength(2);
    const births = captureWorldForTest(made.world);
    const expected = readNextBatch(made);

    rewindNodes(made, births);
    expect(readNextBatch(made)).toEqual(expected);

    // The new world must take the first world's Koota slot to load its entities.
    made.world.destroy();
    const continued = startRoom();
    rewindNodes(continued, births);
    expect(readNextBatch(continued)).toEqual(expected);
});

it("resumes pending removals after a fresh continue and an in-place rewind", ({
    createTestWorld,
}) => {
    const room = defineRoom({ tickRate: 20 });
    const startRoom = () => createTestWorld({ plugins, room, worlds: true });
    const made = startRoom();
    placeSites(made.world, distantTrunks);
    const character = seatForNodes(made.world, "Ada", 0);
    made.step(5);
    moveTo({ world: made.world, character }, -200, 0);
    stepPastPass(made);
    expect(listNodes(made.world)).toHaveLength(8);
    const removals = captureWorldForTest(made.world);
    const expected = readNextBatch(made);

    rewindNodes(made, removals);
    expect(readNextBatch(made)).toEqual(expected);

    made.world.destroy();
    const continued = startRoom();
    expect(
        findNodeEntity(continued.world, distantTrunks[0].id),
    ).toBeUndefined();
    rewindNodes(continued, removals);
    expect(readNextBatch(continued)).toEqual(expected);
});

it("promotes pending cover after a checkpoint when the restored player jumps", ({
    createTestWorld,
}) => {
    const room = defineRoom({ tickRate: 20 });
    const startRoom = () => createTestWorld({ plugins, room, worlds: true });
    const made = startRoom();
    placeSites(made.world, distantTrunks);
    const character = seatForNodes(made.world, "Ada", 0);
    made.step();

    expect(findNodeEntity(made.world, distantTrunks[0].id)).toBeUndefined();
    const checkpoint = captureWorldForTest(made.world);
    made.world.destroy();
    const continued = startRoom();
    rewindNodes(continued, checkpoint);
    const world = continued.world;
    expect(character.isAlive()).toBe(true);
    const cover = distantTrunks[0];
    expect(findNodeEntity(world, cover.id)).toBeUndefined();

    moveTo({ world, character }, 30, 0);
    continued.step();
    const node = findNodeEntity(world, cover.id);
    expect(node).toBeDefined();
    expect(
        castCoverRay(world, {
            ray: new Ray(new Vector3(31, 1.4, 0), new Vector3(1, 0, 0)),
            range: 60,
        })?.entity,
    ).toBe(node);
});
