// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    addTrait,
    box,
    DownedTrait,
    definePrefab,
    HealthTrait,
    CharacterTrait,
    sendPlayerInput,
    destroy,
    findCommandResult,
    findController,
    readTickRate,
    readUnixSeconds,
    readGameSeconds,
    OneShotClipTrait,
    Refusal,
    requireAuthority,
    setTrait,
    spawn,
    TransformTrait,
    UpperBodyClipTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    countItemSpace,
    inventory,
    InventoryTrait,
    LootTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    changeTickRate,
    it,
    readHeldEvents,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
    pressInteract,
    setHeldWorld,
    editTraitForTest,
    setUnixSeconds,
    captureWorldForTest,
    restoreWorldForTest,
} from "@spawnite/engine/testing";
import { characters } from "@spawnite/engine/characters";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";
import { game } from "../../src/game";
import {
    GatherRefusal,
    GatherTrait,
    ItemsTakenEvent,
    NodeHitEvent,
    TakeSource,
} from "../../src/gathering/gather";
import {
    ChunkTrait,
    chunkSeconds,
    readNodeYield,
} from "../../src/gathering/chunks";
import { gathering } from "../../src/gathering/gathering.plugin";
import { readSiteId } from "../../src/gathering/bands";
import {
    findNodeEntity,
    GatherNodeTrait,
    NodeStatesTrait,
    renewAtDawn,
    readFelledTrees,
    readMinedRocks,
    writeNodeState,
} from "../../src/gathering/nodes";
import { placeSite, readBarkRadius } from "../../src/gathering/forestSites";
import { smallTreeHeight } from "../../src/gathering/clearing";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import {
    createNodeScatter,
    GatherSitesTrait,
} from "../../src/gathering/scatter";
import {
    chopChainSeconds,
    chopClip,
    chopClipSeconds,
    chopLastClip,
    chopRecoverySeconds,
    strokeFadeSeconds,
    pickClip,
    pickLastClip,
    chopSeconds,
    chopStrikeSeconds,
    isStrokeClip,
    Material,
    readMaterialStack,
    NodeKind,
    nodeGathers,
    nodeHealth,
    secondTierYieldRate,
    thirdTierYieldRate,
    Tool,
    ToolItem,
    findToolTier,
    toolTiers,
} from "../../src/gathering/resources";
import {
    isRichNode,
    isRichSite,
    readRichDraw,
    richYieldTimes,
} from "../../src/gathering/rich";
import { cycleSeconds } from "../../src/night/clock";
import { WeaponId } from "../../src/weapons/arms";
import {
    strokeLegsEaseSeconds,
    strokeLegsLeastEaseSeconds,
    strokeLegsTakeSeconds,
    strokeStillSpeed,
} from "../../src/woodsman/strokeLegs";
import {
    isSwingTarget,
    readChosenSite,
} from "../../src/gathering/GatheringNodes";
import { readClickCommand } from "../../src/gathering/SwingClick";
import { swingReachPastBark } from "../../src/gathering/bite";
import { isToolCarried } from "../../src/woodsman/toolCarry";
import { toolClips } from "../../src/woodsman/toolPose";
import { readTreePays, readTreeTotal } from "./treePays";

const { plugins } = game;

const floor = definePrefab("gatherTestFloor", {
    collider: { shape: box({ size: [60, 1, 60] }) },
});

/** A whole node of `kind` at `x`, 0, `z`, pressed within its reach, as a
 *  scene places one: a site beside the world's others, whose entity the
 *  next step spawns near the character, as a world's new scatter is
 *  passed at once. */
function placeNode(made: Ready, kind: NodeKind, x = 1, z = 0): Entity {
    const site = { id: readSiteId(kind, x, z), kind, x, z };
    addOrSetTrait(requireAuthority(made.world), made.world, GatherSitesTrait, {
        sites: [...(made.world.get(GatherSitesTrait)?.sites ?? []), site],
    });
    made.step();
    const node = findNodeEntity(made.world, site.id);
    if (!node) throw new Error(`No node stands at ${site.id}.`);
    return node;
}

/** A floor and one player's character at the origin, with the start
 *  kit's axe and an empty bag otherwise; `tools` added to it, and each of
 *  `without` left out. A character a test brings takes no starting items,
 *  which a join's spawn gives, so the axe goes in by hand. */
function standReady(
    createTestWorld: CreateTestWorld,
    {
        tools = [],
        without = [],
        at = { x: 0, z: 0 },
        inHand = Tool.Axe,
    }: {
        tools?: string[];
        without?: string[];
        at?: { x: number; z: number };
        /** The item the hotbar holds in his right hand: the axe unless
         *  a test names another, or null for none. */
        inHand?: string | null;
    } = {},
) {
    const made = createTestWorld({ plugins });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [at.x, -0.5, at.z] });
    const character = spawnBareCharacter(made.world, {
        position: { x: at.x, y: 0, z: at.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    for (const tool of [Tool.Axe, ...tools])
        if (!without.includes(tool))
            addItem(authority, character, { item: tool, count: 1 });
    made.step();
    const ready = { ...made, character, player };
    if (inHand !== null && countItem(character, inHand) > 0)
        holdInHand(ready, inHand);
    return ready;
}

/** Selects the hotbar position that holds `item`, so the item is in
 *  `made`'s character's right hand, as the player's key selects it, or
 *  puts the hand's item away for null. */
function holdInHand(
    made: {
        world: WritableWorld;
        step: () => void;
        character: Entity;
        player: PlayerEntity;
    },
    item: string | null,
) {
    const select = (hotbarSlot: number) => {
        writeCommand(requireAuthority(made.world), made.player, {
            command: inventory.commands.select,
            payload: { hotbarSlot },
            entity: made.character,
        });
        made.step();
    };
    if (item === null) return select(-1);
    //  The game's six hotbar positions are the bag's first six slots.
    const hotbarSlot = made.character
        .get(InventoryTrait)
        ?.stacks.findIndex((stack) => stack?.item === item);
    if (hotbarSlot === undefined || hotbarSlot < 0 || hotbarSlot >= 6)
        throw new Error(`No hotbar slot holds ${item}.`);
    select(hotbarSlot);
    //  The previous tool's unequip and this tool's equip finish first.
    for (let tick = 0; tick < 2 * readTickRate(made.world); tick++) made.step();
}

type Ready = ReturnType<typeof standReady>;

/** Stands the world's clock in the first cycle from its own whose dawn
 *  draws none of `sites` rich, so a test of a plain yield reads it. */
function holdPlainDawn(
    made: Ready,
    ...sites: { kind: NodeKind; x: number; z: number }[]
) {
    let cycle = Math.floor(readUnixSeconds(made.world) / cycleSeconds);
    const isAnyRich = () =>
        sites.some(({ kind, x, z }) =>
            isRichSite(
                { id: readSiteId(kind, x, z), kind, x, z },
                readRichDraw(made.world, cycle * cycleSeconds),
            ),
        );
    while (isAnyRich()) cycle++;
    setUnixSeconds(made.world, cycle * cycleSeconds + 60);
}

/** The swing command at `node` through `character`, by its site, as the
 *  player's page sends it for a click through the crosshair. Returns the
 *  request id. */
function swingCommand(world: WritableWorld, character: Entity, node: Entity) {
    const player = findController(world, character);
    if (!player) throw new Error("No player controls the character.");
    const at = node.get(TransformTrait)?.position;
    return writeCommand(requireAuthority(world), player as PlayerEntity, {
        command: gathering.commands.swing,
        payload: {
            kind: node.get(GatherNodeTrait)?.kind ?? NodeKind.MarkedTree,
            x: Math.round((at?.x ?? 0) * 10),
            z: Math.round((at?.z ?? 0) * 10),
        },
        entity: character,
    });
}

/** The player's click on `node` through the crosshair, as the room takes
 *  it from the page. */
function click(made: Ready, node: Entity) {
    return swingCommand(made.world, made.character, node);
}

/** The player's click with nothing in reach, as the room takes it from
 *  the page: a swing at nothing. */
function swingFree(made: Ready) {
    return writeCommand(requireAuthority(made.world), made.player, {
        command: gathering.commands.swingFree,
        payload: {},
        entity: made.character,
    });
}

/** Steps `seconds` of the world's ticks. */
function stepSeconds(
    made: { world: World; step: (steps?: number) => void },
    seconds: number,
) {
    made.step(Math.max(Math.round(seconds * readTickRate(made.world)), 1));
}

/** Every chunk lying in the world, with its loot. */
function listChunks(world: World) {
    const chunks: { entity: Entity; item: string; count: number }[] = [];
    world.query(ChunkTrait, LootTrait).forEach((entity) => {
        const loot = entity.get(LootTrait);
        if (loot) chunks.push({ entity, item: loot.item, count: loot.count });
    });
    return chunks;
}

/** Moves `character` to `x`, `z` on the floor. */
function moveTo(made: Ready, x: number, z: number) {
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

/** Steps a tick at a time until `isDone`, for at most five seconds. */
function stepUntil(made: Ready, isDone: () => boolean) {
    for (let tick = 0; tick < 5 * readTickRate(made.world); tick++) {
        if (isDone()) return;
        made.step();
    }
    throw new Error("Five seconds passed and it never happened.");
}

/** Swings at `node` `times` times, one click a swing, each once the last
 *  swing has ended. */
function swingTimes(made: Ready, node: Entity, times: number) {
    const kind = node.get(GatherNodeTrait)?.kind ?? NodeKind.MarkedTree;
    const swing = nodeGathers[kind];
    for (let index = 0; index < times; index++) {
        click(made, node);
        stepSeconds(made, swing.swingSeconds + 0.05);
    }
}

it("lands one hit for one click, at the chop's strike mark, and swings no more until the next click", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    expect(felling.strikeSeconds).toBe(chopStrikeSeconds);
    click(made, tree);
    //  Short of the strike: the blade has not met the wood.
    stepSeconds(made, felling.strikeSeconds - 0.1);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    stepSeconds(made, 0.15);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
    //  No hold, no repeat: the swing ends and nothing more lands.
    stepSeconds(made, 4);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
    expect(made.character.get(GatherTrait)?.node).toBeNull();
    //  The one hit paid its one share of what this dawn's tree holds.
    expect(countItem(made.character, Material.Wood)).toBe(
        readTreePays(readSiteId(NodeKind.MarkedTree, 1, 0), {
            total: readNodeYield(made.world, tree),
        })[0],
    );
});

it("keeps a swing's seconds where the room lowers its rate mid-swing", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    click(made, tree);
    made.step();
    changeTickRate(made.world, {
        atSeconds: readGameSeconds(made.world),
        tickRate: 20,
    });
    const swingStartAtSeconds =
        made.character.get(GatherTrait)?.swingStartAtSeconds;
    //  The strike keeps its seconds and its visual response's identity.
    stepSeconds(made, felling.strikeSeconds - 0.1);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    for (let index = 0; index < 3; index++) {
        made.step();
        if (tree.get(GatherNodeTrait)?.health === nodeHealth - 3) {
            expect(
                readHeldEvents(made.world, NodeHitEvent, { entity: tree }),
            ).toContainEqual(expect.objectContaining({ swingStartAtSeconds }));
            break;
        }
    }
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
});

it.for([
    { tickRate: 20, releaseRate: 20, hasRoomTimer: true, finishes: false },
    { tickRate: 20, releaseRate: 20, hasRoomTimer: false, finishes: false },
    { tickRate: 60, releaseRate: 60, hasRoomTimer: false, finishes: false },
    { tickRate: 60, releaseRate: 60, hasRoomTimer: false, finishes: true },
    { tickRate: 20, releaseRate: 60, hasRoomTimer: false, finishes: false },
] as const)(
    "accepts the first repeat click from $tickRate to $releaseRate Hz (room timer visible: $hasRoomTimer, finishing swap: $finishes)",
    (
        { tickRate, releaseRate, hasRoomTimer, finishes },
        { createTestWorld },
    ) => {
        const made = standReady(createTestWorld);
        if (readTickRate(made.world) !== tickRate)
            changeTickRate(made.world, {
                atSeconds: readGameSeconds(made.world),
                tickRate,
            });
        const node = placeNode(made, NodeKind.MarkedTree);
        const site = placeSite(
            {
                id: readSiteId(NodeKind.MarkedTree, 1, 0),
                kind: NodeKind.MarkedTree,
                x: 1,
                z: 0,
            },
            () => 0,
        );
        expect(readTickRate(made.world)).toBe(tickRate);
        expect(readClickCommand(made.character, site)).toBe("swing");
        const authority = requireAuthority(made.world);
        if (finishes) {
            stepSeconds(made, 4 - readGameSeconds(made.world));
            expect(readGameSeconds(made.world)).toBe(4);
            setTrait(authority, node, GatherNodeTrait, { health: 6 });
        }
        const startedAt = readGameSeconds(made.world);
        click(made, node);
        if (finishes) {
            made.step();
            expect(made.character.get(UpperBodyClipTrait)?.name).toBe(chopClip);
            setTrait(authority, node, GatherNodeTrait, { health: 3 });
        }
        const beforeRateChange = releaseRate === tickRate ? 0 : chopSeconds / 2;
        if (beforeRateChange > 0) {
            made.step(beforeRateChange * tickRate);
            changeTickRate(made.world, {
                atSeconds: readGameSeconds(made.world),
                tickRate: releaseRate,
            });
        }
        made.step(
            (chopSeconds - beforeRateChange) * releaseRate - (finishes ? 3 : 2),
        );
        expect(made.character.get(UpperBodyClipTrait)?.name).toBe(
            finishes ? chopLastClip : chopClip,
        );
        if (!hasRoomTimer)
            setTrait(authority, made.character, GatherTrait, {
                swingEndAtSeconds: null,
            });
        expect(readClickCommand(made.character, site)).toBeNull();
        made.step();
        expect(readClickCommand(made.character, site)).toBe("swing");
        made.step();
        expect(readGameSeconds(made.world)).toBeCloseTo(
            startedAt + chopSeconds,
        );
        expect(readClickCommand(made.character, site)).toBe("swing");
    },
);

it("drops a click while a swing is under way, so a burst of clicks lands one hit", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    click(made, tree);
    stepSeconds(made, 0.2);
    click(made, tree);
    stepSeconds(made, 0.2);
    click(made, tree);
    stepSeconds(made, 3);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
});

it("leaves a tree whole on a prompt press and lands a hit on a click", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    pressInteract(made.world, made.character, tree);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds + 0.05);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    expect(made.character.get(GatherTrait)?.swingEndAtSeconds ?? null).toBe(
        null,
    );
    click(made, tree);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds + 0.05);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
});

it("fells a marked tree in eight hits, shaking it on each, and spends it until two dawns on", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    //  The design's eight hits with the hatchet.
    expect(felling.swings).toBe(8);
    const heard: number[] = [];
    const choppers: unknown[] = [];
    for (let hit = 0; hit < 8; hit++) {
        click(made, tree);
        stepSeconds(made, felling.strikeSeconds + 0.02);
        for (const { health, by } of readHeldEvents(made.world, NodeHitEvent, {
            entity: tree,
        })) {
            heard.push(health);
            choppers.push(by);
        }
        stepSeconds(made, felling.swingSeconds - felling.strikeSeconds);
    }
    //  One event a hit, each read on the step it landed, so a page shakes
    //  the tree on each and fells it on the last, and each names its
    //  chopper, so his own page knows its own hit from another player's.
    expect(heard).toEqual([21, 18, 15, 12, 9, 6, 3, 0]);
    expect(choppers).toEqual(Array(8).fill(made.character));
    expect(tree.get(GatherNodeTrait)).toMatchObject({
        health: 0,
        dawnsLeft: felling.renewDawns,
    });
    //  A felled tree refuses the next click.
    click(made, tree);
    made.step();
    expect(made.character.get(GatherTrait)?.refusal).toBe(GatherRefusal.Spent);
});

/** Fills every free slot of `made`'s bag with ore, so a stroke's
 *  wood finds no room. */
function fillBag(made: Ready) {
    const stacks = made.character.get(InventoryTrait)?.stacks ?? [];
    for (let slot = 0; slot < stacks.length; slot++)
        if (!stacks[slot])
            addItem(requireAuthority(made.world), made.character, {
                item: Material.Ore,
                count: readMaterialStack(Material.Ore),
            });
}

/** The wood each of `made`'s next `times` swings at `node` puts in the
 *  bag, read once each swing has ended. */
function readStrokePays(
    made: Ready,
    node: Entity,
    times: number,
    item: string = Material.Wood,
) {
    const pays: number[] = [];
    for (let index = 0; index < times; index++) {
        const before = countItem(made.character, item);
        swingTimes(made, node, 1);
        pays.push(countItem(made.character, item) - before);
    }
    return pays;
}

it("pays each stroke's share of a tree's wood into the bag as it lands, and the felling stroke the rest, the largest, with no chunk", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    holdPlainDawn(made, { kind: NodeKind.MarkedTree, x: 1.2, z: 0 });
    const tree = placeNode(made, NodeKind.MarkedTree, 1.2, 0);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    //  The first stroke's share is in the bag on the tick its hit lands.
    click(made, tree);
    stepSeconds(made, felling.strikeSeconds + 0.02);
    const siteId = readSiteId(NodeKind.MarkedTree, 1.2, 0);
    const [first, ...rest] = readTreePays(siteId);
    expect(countItem(made.character, Material.Wood)).toBe(first);
    stepSeconds(made, felling.swingSeconds - felling.strikeSeconds);
    expect(readStrokePays(made, tree, 7)).toEqual(rest);
    stepSeconds(made, felling.fallSeconds + 0.5);
    expect(countItem(made.character, Material.Wood)).toBe(
        readTreeTotal(siteId),
    );
    expect(listChunks(made.world)).toEqual([]);
});

it("announces each stroke's take on the node, for the striker's page's gain line", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    holdPlainDawn(made, { kind: NodeKind.MarkedTree, x: 1.2, z: 0 });
    const tree = placeNode(made, NodeKind.MarkedTree, 1.2, 0);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    const heard: number[] = [];
    for (let hit = 0; hit < felling.swings; hit++) {
        click(made, tree);
        stepSeconds(made, felling.strikeSeconds + 0.02);
        for (const record of readHeldEvents(made.world, ItemsTakenEvent, {
            entity: tree,
        })) {
            expect(record).toMatchObject({
                item: Material.Wood,
                by: made.character,
                source: TakeSource.Stroke,
                x: 1.2,
                z: 0,
            });
            heard.push(record.count);
        }
        stepSeconds(made, felling.swingSeconds - felling.strikeSeconds);
    }
    expect(heard).toEqual(
        readTreePays(readSiteId(NodeKind.MarkedTree, 1.2, 0)),
    );
});

it("keeps a full bag's `dropped` where a swing's strike and its end fall on one step", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    holdPlainDawn(made, { kind: NodeKind.MarkedTree, x: 1.2, z: 0 });
    const tree = placeNode(made, NodeKind.MarkedTree, 1.2, 0);
    made.step();
    fillBag(made);
    click(made, tree);
    made.step();
    //  The swing's end set at its strike, so both land on one step.
    const held = made.character.get(GatherTrait);
    if (held?.strikeAtSeconds == null) throw new Error("No strike is due.");
    setTrait(requireAuthority(made.world), made.character, GatherTrait, {
        ...held,
        swingEndAtSeconds: held.strikeAtSeconds,
    });
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].strikeSeconds + 0.02);
    expect(made.character.get(GatherTrait)).toMatchObject({
        refusal: GatherRefusal.Dropped,
        swingEndAtSeconds: null,
    });
});

it("lays what a full bag has no room for as chunks: a stroke's at the tree's foot at once, the felling's along its fall once it lands, and says why", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    holdPlainDawn(made, { kind: NodeKind.MarkedTree, x: 1.2, z: 0 });
    //  The tree east of the chopper, so it falls east.
    const tree = placeNode(made, NodeKind.MarkedTree, 1.2, 0);
    made.step();
    fillBag(made);
    const felling = nodeGathers[NodeKind.MarkedTree];
    click(made, tree);
    stepSeconds(made, felling.strikeSeconds + 0.02);
    expect(made.character.get(GatherTrait)?.refusal).toBe(
        GatherRefusal.Dropped,
    );
    const first = listChunks(made.world);
    const siteId = readSiteId(NodeKind.MarkedTree, 1.2, 0);
    const pays = readTreePays(siteId);
    expect(first.map(({ count }) => count)).toEqual([pays[0]]);
    const at = first[0].entity.get(TransformTrait)?.position;
    //  Between the trunk and the chopper, west of the tree.
    expect(at?.x).toBeLessThan(1.2);
    stepSeconds(made, felling.swingSeconds - felling.strikeSeconds);
    swingTimes(made, tree, 7);
    expect(tree.get(GatherNodeTrait)?.health).toBe(0);
    //  The felling's rest is in the air with the trunk.
    expect(listChunks(made.world)).toHaveLength(7);
    stepSeconds(made, felling.fallSeconds + 0.2);
    const chunks = listChunks(made.world);
    expect(chunks.every(({ item }) => item === Material.Wood)).toBe(true);
    expect(chunks.reduce((sum, { count }) => sum + count, 0)).toBe(
        readTreeTotal(siteId),
    );
    const fallen = chunks.filter(({ entity }) => {
        const x = entity.get(TransformTrait)?.position.x ?? 0;
        return x > 2;
    });
    //  The rest along the fall, past the trunk, on the far side.
    expect(fallen.reduce((sum, { count }) => sum + count, 0)).toBe(
        pays[pays.length - 1],
    );
    expect(countItem(made.character, Material.Wood)).toBe(0);
});

it("keeps the part of a vein's yield that fits and drops the rest", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, {
        tools: [Tool.Pick],
        inHand: Tool.Pick,
    });
    const { world, character } = made;
    holdPlainDawn(made, { kind: NodeKind.SulfurVein, x: 1.5, z: 0 });
    const vein = placeNode(made, NodeKind.SulfurVein, 1.5, 0);
    addItem(requireAuthority(world), character, {
        item: Material.Sulfur,
        count: readMaterialStack(Material.Sulfur) - 1,
    });
    fillBag(made);
    expect(countItemSpace(character, Material.Sulfur)).toBe(1);
    made.step();
    //  The first stroke's 3 fill the one room, and the rest drop.
    swingTimes(made, vein, 1);
    expect(countItem(character, Material.Sulfur)).toBe(
        readMaterialStack(Material.Sulfur),
    );
    swingTimes(made, vein, 6);
    click(made, vein);
    stepUntil(made, () => vein.get(GatherNodeTrait)?.health === 0);
    expect(countItem(character, Material.Sulfur)).toBe(
        readMaterialStack(Material.Sulfur),
    );
    expect(made.character.get(GatherTrait)?.refusal).toBe(
        GatherRefusal.Dropped,
    );
    expect(
        listChunks(world)
            .map(({ item, count }) => ({ item, count }))
            .sort((a, b) => a.count - b.count),
    ).toEqual([
        { item: Material.Sulfur, count: 2 },
        { item: Material.Sulfur, count: 2 },
        ...Array.from({ length: 9 }, () => ({
            item: Material.Sulfur,
            count: 3,
        })),
    ]);
    //  The breaking stroke found no room: it took nothing into the bag.
    expect(readHeldEvents(world, ItemsTakenEvent, { entity: vein })).toEqual(
        [],
    );
});

it("takes away a chunk nobody took once its time is up", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    holdPlainDawn(made, { kind: NodeKind.MarkedTree, x: 1.2, z: 0 });
    const tree = placeNode(made, NodeKind.MarkedTree, 1.2, 0);
    made.step();
    fillBag(made);
    swingTimes(made, tree, 7);
    click(made, tree);
    stepUntil(made, () => tree.get(GatherNodeTrait)?.health === 0);
    //  The chopper walks off west before the trunk lands to the east.
    moveTo(made, -20, 0);
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].fallSeconds + 0.2);
    const lying = listChunks(made.world);
    expect(lying.length).toBeGreaterThan(0);
    //  Each chunk's time runs out a second from now, then has run out.
    const now = readUnixSeconds(made.world);
    const age = (entity: Entity, goneAtSeconds: number) =>
        setTrait(requireAuthority(made.world), entity, ChunkTrait, {
            material: entity.get(ChunkTrait)?.material ?? "",
            goneAtSeconds,
        });
    const goneAt =
        lying[lying.length - 1].entity.get(ChunkTrait)?.goneAtSeconds;
    expect(goneAt).toBeGreaterThan(now + chunkSeconds - 1);
    expect(goneAt).toBeLessThanOrEqual(now + chunkSeconds);
    for (const { entity } of lying) age(entity, now + 1);
    made.step();
    expect(listChunks(made.world)).toHaveLength(lying.length);
    for (const { entity } of lying) age(entity, now - 1);
    made.step();
    expect(listChunks(made.world)).toEqual([]);
    expect(countItem(made.character, Material.Wood)).toBe(0);
});

it("mines an ore outcrop in eight pick strokes, paying each its share and the rest on the last", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, {
        tools: [Tool.Pick],
        inHand: Tool.Pick,
    });
    const outcrop = placeNode(made, NodeKind.OreOutcrop, 1.5, 0);
    made.step();
    const breaking = nodeGathers[NodeKind.OreOutcrop];
    expect(breaking).toMatchObject({ swings: 8, tool: Tool.Pick, chunks: 2 });
    holdPlainDawn(made, { kind: NodeKind.OreOutcrop, x: 1.5, z: 0 });
    //  An outcrop inside the line takes 16: seven strokes of 1, and the
    //  rest at the break.
    swingTimes(made, outcrop, 7);
    expect(outcrop.get(GatherNodeTrait)?.health).toBe(3);
    expect(countItem(made.character, Material.Ore)).toBe(7);
    click(made, outcrop);
    stepUntil(made, () => outcrop.get(GatherNodeTrait)?.health === 0);
    expect(countItem(made.character, Material.Ore)).toBe(16);
    expect(listChunks(made.world)).toEqual([]);
});

it("breaks a sulfur vein in 8 hits under the pick for 32 sulfur, 3 a stroke and the rest at the breaking stroke", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, {
        tools: [Tool.Pick],
        inHand: Tool.Pick,
    });
    holdPlainDawn(made, { kind: NodeKind.SulfurVein, x: 1.5, z: 0 });
    const vein = placeNode(made, NodeKind.SulfurVein, 1.5, 0);
    made.step();
    const breaking = nodeGathers[NodeKind.SulfurVein];
    expect([breaking.swings, breaking.yield, breaking.tool]).toEqual([
        8,
        32,
        Tool.Pick,
    ]);
    swingTimes(made, vein, 7);
    expect(vein.get(GatherNodeTrait)?.health).toBe(3);
    expect(countItem(made.character, Material.Sulfur)).toBe(21);
    click(made, vein);
    stepUntil(made, () => vein.get(GatherNodeTrait)?.health === 0);
    //  Spent, it keeps the second it was spent, which its dawn is read from.
    expect(
        made.world
            .get(NodeStatesTrait)
            ?.nodes.get(readSiteId(NodeKind.SulfurVein, 1.5, 0)),
    ).toMatchObject({
        health: 0,
        //  The tick of its last hit, a tick before the read.
        spentAtSeconds: expect.closeTo(readUnixSeconds(made.world), 0),
    });
    expect(listChunks(made.world)).toEqual([]);
    expect(countItem(made.character, Material.Sulfur)).toBe(32);
});

/** Hits `node` takes, one click a swing, until it is spent. */
function countHitsToSpend(made: Ready, node: Entity) {
    let hits = 0;
    while ((node.get(GatherNodeTrait)?.health ?? 0) > 0 && hits < 10) {
        swingTimes(made, node, 1);
        hits++;
    }
    return hits;
}

/** Replaces every tier of the tool in `made`'s bag with `item` and equips it. */
function holdTier(made: Ready, item: Tool | ToolItem) {
    const authority = requireAuthority(made.world);
    const tool = findToolTier(item)?.tool;
    for (const tier of toolTiers)
        if (tier.tool === tool) {
            const count = countItem(made.character, tier.item);
            if (count > 0)
                removeItem(authority, made.character, {
                    item: tier.item,
                    count,
                });
        }
    addItem(authority, made.character, { item, count: 1 });
    holdInHand(made, item);
}

//  One world, so the case stays short: the first tier's 8 hits are the
//  tree's and the outcrop's own cases above.
it(
    "fells a tree in 6 and 4 hits with the second and third axe, and mines an outcrop the same with the pick, each for its tier's take",
    { timeout: 30_000 },
    ({ createTestWorld }) => {
        const made = standReady(createTestWorld, { tools: [Tool.Pick] });
        const sites = [
            { kind: NodeKind.MarkedTree, x: 1, z: 0 },
            { kind: NodeKind.MarkedTree, x: -1, z: 0 },
            { kind: NodeKind.OreOutcrop, x: 0, z: 1.5 },
            { kind: NodeKind.OreOutcrop, x: 0, z: -1.5 },
        ] as const;
        holdPlainDawn(made, ...sites);
        const [firstTree, secondTree, firstOutcrop, secondOutcrop] = sites.map(
            ({ kind, x, z }) => placeNode(made, kind, x, z),
        );
        made.step();
        holdTier(made, ToolItem.BlackwoodAxe);
        const secondTreeHits = countHitsToSpend(made, firstTree);
        holdTier(made, ToolItem.BlackwoodPick);
        const second = [secondTreeHits, countHitsToSpend(made, firstOutcrop)];
        holdTier(made, ToolItem.HeartwoodAxe);
        const thirdTreeHits = countHitsToSpend(made, secondTree);
        holdTier(made, ToolItem.HeartwoodPick);
        const third = [thirdTreeHits, countHitsToSpend(made, secondOutcrop)];
        expect([second, third]).toEqual([
            [6, 6],
            [4, 4],
        ]);
        stepSeconds(made, nodeGathers[NodeKind.MarkedTree].fallSeconds + 1);
        //  Each tier's take, 1.125 and 1.25 times the node's yield, what
        //  each tree holds and an outcrop's 16 inside the line: on the
        //  ground, or in the bag where a chunk fell at his feet.
        const gathered = (material: Material) =>
            listChunks(made.world).reduce(
                (sum, { item, count }) =>
                    item === material ? sum + count : sum,
                countItem(made.character, material),
            );
        const [firstWood, secondWood] = sites.map(({ kind, x, z }) =>
            readTreeTotal(readSiteId(kind, x, z)),
        );
        expect(gathered(Material.Wood)).toBe(
            Math.round(firstWood * secondTierYieldRate) +
                Math.round(secondWood * thirdTierYieldRate),
        );
        expect(gathered(Material.Ore)).toBe(18 + 20);
    },
);

it(
    "swings at the tier in his hand, finishes a tree another tier struck by what is left of it, and spends it in the same hits whichever tier struck first",
    { timeout: 30_000 },
    ({ createTestWorld }) => {
        const made = standReady(createTestWorld, {
            tools: [ToolItem.HeartwoodAxe, ToolItem.BlackwoodAxe],
        });
        const [held, half, third, blackFirst, heartFirst] = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [0.8, 0.8],
        ].map(([x, z]) => placeNode(made, NodeKind.MarkedTree, x, z));
        made.step();
        //  The heartwood axe stays in the bag while the first-tier axe swings.
        expect(countHitsToSpend(made, held)).toBe(8);
        //  Four first-tier hits leave half a tree, which two heartwood hits
        //  fell.
        holdInHand(made, Tool.Axe);
        swingTimes(made, half, 4);
        expect(half.get(GatherNodeTrait)?.health).toBe(12);
        holdInHand(made, ToolItem.HeartwoodAxe);
        expect(countHitsToSpend(made, half)).toBe(2);
        //  One blackwood hit takes a sixth of a tree.
        holdInHand(made, ToolItem.BlackwoodAxe);
        swingTimes(made, third, 1);
        expect(third.get(GatherNodeTrait)?.health).toBe(20);
        //  A blackwood then a heartwood hit, and the other way round, leave
        //  each tree at the same health.
        swingTimes(made, blackFirst, 1);
        holdInHand(made, ToolItem.HeartwoodAxe);
        swingTimes(made, blackFirst, 1);
        swingTimes(made, heartFirst, 1);
        holdInHand(made, ToolItem.BlackwoodAxe);
        swingTimes(made, heartFirst, 1);
        expect(
            [blackFirst, heartFirst].map(
                (tree) => tree.get(GatherNodeTrait)?.health,
            ),
        ).toEqual([14, 14]);
    },
);

it("plays the last stroke on the hit that spends the node at a higher tier", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, {
        tools: [ToolItem.HeartwoodAxe],
        without: [Tool.Axe],
        inHand: ToolItem.HeartwoodAxe,
    });
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    //  The heartwood axe's fourth hit fells it.
    swingTimes(made, tree, 3);
    click(made, tree);
    made.step();
    const clip = made.character.get(UpperBodyClipTrait)?.name;
    expect(clip).toBe(chopLastClip);
});

it("pays three times a rich tree's wood over the same strokes", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const site = {
        id: readSiteId(NodeKind.MarkedTree, 1, 0),
        kind: NodeKind.MarkedTree,
        x: 1,
        z: 0,
    };
    //  The first cycle from the test's clock whose dawn draws the site rich.
    const start = Math.floor(readUnixSeconds(made.world) / cycleSeconds);
    let cycle = start;
    while (!isRichSite(site, readRichDraw(made.world, cycle * cycleSeconds)))
        cycle++;
    setUnixSeconds(made.world, cycle * cycleSeconds + 60);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    expect(isRichNode(made.world, site)).toBe(true);
    const felling = nodeGathers[NodeKind.MarkedTree];
    const total = readTreeTotal(site.id) * richYieldTimes;
    const pays = readStrokePays(made, tree, felling.swings);
    expect(pays).toEqual(readTreePays(site.id, { total }));
    //  Its hits read clear of a plain tree's 1 to 3.
    expect(Math.min(...pays)).toBeGreaterThan(3);
    expect(countItem(made.character, Material.Wood)).toBe(total);
});

/** The first cycle at or after `from` whose dawn draws `site` rich, or
 *  plain where `isRich` is false. */
function findDawn(
    made: Ready,
    site: Parameters<typeof isRichSite>[0],
    isRich: boolean,
    from: number,
) {
    let cycle = from;
    while (
        isRichSite(site, readRichDraw(made.world, cycle * cycleSeconds)) !==
        isRich
    )
        cycle++;
    return cycle;
}

/** How a harvest's room carries on between its dawns. */
enum HarvestContinuation {
    /** The same room runs on. */
    Running = "running",
    /** A second room opens on the first's world record, as a restart. */
    Record = "record",
    /** The room goes back to a checkpoint it took, as a continue. */
    Checkpoint = "checkpoint",
}

interface PayAcrossDawnOptions {
    /** Whether the dawn of the first strokes draws the tree rich. */
    isRichFirst: boolean;
    /** First-tier strokes before the dawn changes; the rest after. */
    before: number;
    continuation: HarvestContinuation;
}

/** What a marked tree at 1, 0 pays in all, struck `before` first-tier
 *  strokes in a dawn rich or not as `isRichFirst` says, then the rest in a
 *  later dawn of the other kind, the room carrying on as `continuation`
 *  says. */
function payAcrossDawn(
    createTestWorld: CreateTestWorld,
    { isRichFirst, before, continuation }: PayAcrossDawnOptions,
) {
    const site = {
        id: readSiteId(NodeKind.MarkedTree, 1, 0),
        kind: NodeKind.MarkedTree,
        x: 1,
        z: 0,
    };
    const swings = nodeGathers[NodeKind.MarkedTree].swings;
    //  Eight first-tier strokes, split early, halfway and late each way.
    expect(swings).toBe(8);
    const first = standReady(createTestWorld);
    const record = openWorldRecord(first.world, null, { game });
    const start = Math.floor(readUnixSeconds(first.world) / cycleSeconds);
    const firstDawn = findDawn(first, site, isRichFirst, start);
    const nextDawn = findDawn(first, site, !isRichFirst, firstDawn + 1);
    setUnixSeconds(first.world, firstDawn * cycleSeconds + 60);
    const tree = placeNode(first, NodeKind.MarkedTree);
    first.step();
    const paid = readStrokePays(first, tree, before);
    let made = first;
    let node = tree;
    if (continuation === HarvestContinuation.Checkpoint) {
        const checkpoint = captureWorldForTest(first.world);
        expect(checkpoint.skipped.map(({ trait }) => trait)).not.toContain(
            "gatherNodeStates",
        );
        //  A stroke after the checkpoint, which the continue undoes.
        swingTimes(first, tree, 1);
        expect(restoreWorldForTest(first.world, checkpoint).problems).toEqual(
            [],
        );
    }
    if (continuation === HarvestContinuation.Record) {
        const kept = record.read();
        made = standReady(createTestWorld);
        setUnixSeconds(made.world, firstDawn * cycleSeconds + 60);
        node = placeNode(made, NodeKind.MarkedTree);
        openWorldRecord(made.world, kept, { game });
        made.step();
    }
    setUnixSeconds(made.world, nextDawn * cycleSeconds + 60);
    for (let tick = 0; tick < readTickRate(made.world); tick++) made.step();
    expect(isRichNode(made.world, site)).toBe(!isRichFirst);
    expect(node.get(GatherNodeTrait)?.health).toBe(
        nodeHealth - (before * nodeHealth) / swings,
    );
    //  What the node gives in all is the harvest's, not the new dawn's.
    expect(readNodeYield(made.world, node)).toBe(
        readTreeTotal(site.id) * (isRichFirst ? richYieldTimes : 1),
    );
    paid.push(...readStrokePays(made, node, swings - before));
    expect(node.get(GatherNodeTrait)?.health).toBe(0);
    return paid.reduce((sum, each) => sum + each, 0);
}

/** How a test's name says each way a harvest's room carries on. */
const continuationWords: Record<HarvestContinuation, string> = {
    [HarvestContinuation.Running]: "as the room runs on",
    [HarvestContinuation.Checkpoint]: "across a checkpoint's continue",
    [HarvestContinuation.Record]: "across a room's restart",
};

//  Each way the dawn changes, three splits of a marked tree's eight
//  first-tier strokes across it, and each way the room carries on, one test
//  each, so each holds one or two worlds: the yield its first dawn drew, the
//  tree's wood or three times it.
for (const continuation of Object.values(HarvestContinuation))
    for (const isRichFirst of [true, false])
        for (const before of [1, 4, 7]) {
            const [first, then] = isRichFirst
                ? ["rich", "plain"]
                : ["plain", "rich"];
            it(`pays a tree the yield its first stroke found, ${before} of its strokes in a ${first} dawn and the rest in a ${then} one, ${continuationWords[continuation]}`, ({
                createTestWorld,
            }) => {
                expect(
                    payAcrossDawn(createTestWorld, {
                        isRichFirst,
                        before,
                        continuation,
                    }),
                ).toBe(
                    readTreeTotal(readSiteId(NodeKind.MarkedTree, 1, 0)) *
                        (isRichFirst ? richYieldTimes : 1),
                );
            });
        }

//  Half struck, as a state with no yield kept holds it: the stroke after
//  reads its dawn's yield, and the rest pay from it in a dawn of the other
//  kind, the last all its take the strokes left. One test each way, so each
//  holds one world.
for (const isRichFirst of [false, true])
    it(`pays a tree struck before its state kept a yield, ${isRichFirst ? "rich then plain" : "plain then rich"}, from the dawn of its next stroke, keeps that yield to its fall, and starts its next harvest afresh`, ({
        createTestWorld,
    }) => {
        const site = {
            id: readSiteId(NodeKind.MarkedTree, 1, 0),
            kind: NodeKind.MarkedTree,
            x: 1,
            z: 0,
        };
        const felling = nodeGathers[NodeKind.MarkedTree];
        const made = standReady(createTestWorld);
        const start = Math.floor(readUnixSeconds(made.world) / cycleSeconds);
        const firstDawn = findDawn(made, site, isRichFirst, start);
        const nextDawn = findDawn(made, site, !isRichFirst, firstDawn + 1);
        const laterDawn = findDawn(made, site, false, nextDawn + 1);
        setUnixSeconds(made.world, firstDawn * cycleSeconds + 60);
        const tree = placeNode(made, NodeKind.MarkedTree);
        setTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
            checkedKey: "",
            nodes: new Map([
                [
                    site.id,
                    { kind: NodeKind.MarkedTree, health: 12, dawnsLeft: 0 },
                ],
            ]),
        });
        made.step();
        expect(tree.get(GatherNodeTrait)?.health).toBe(12);
        const plain = readTreeTotal(site.id);
        const kept = plain * (isRichFirst ? richYieldTimes : 1);
        const pays = readTreePays(site.id, { total: kept, health: 12 });
        const paid = readStrokePays(made, tree, 1);
        expect(made.world.get(NodeStatesTrait)?.nodes.get(site.id)).toEqual(
            expect.objectContaining({
                keptYield: kept,
                isKeptRich: isRichFirst,
            }),
        );
        setUnixSeconds(made.world, nextDawn * cycleSeconds + 60);
        for (let tick = 0; tick < readTickRate(made.world); tick++) made.step();
        expect(isRichNode(made.world, site)).toBe(!isRichFirst);
        paid.push(...readStrokePays(made, tree, 3));
        expect({ isRichFirst, paid }).toEqual({ isRichFirst, paid: pays });
        //  Felled, it keeps no yield, and grows back at its second dawn to
        //  pay the yield of the dawn its next harvest starts in.
        const spent = made.world.get(NodeStatesTrait)?.nodes.get(site.id);
        expect(spent?.keptYield).toBeUndefined();
        expect(spent?.isKeptRich).toBeUndefined();
        setUnixSeconds(made.world, laterDawn * cycleSeconds + 60);
        //  A dawn is counted as the clock comes into it.
        for (const isDawnNow of [true, false, true, false])
            renewAtDawn(requireAuthority(made.world), made.world, isDawnNow);
        made.step();
        expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
        expect(
            readStrokePays(made, tree, felling.swings).reduce(
                (sum, each) => sum + each,
                0,
            ),
        ).toBe(plain);
    });

it("pays a yield kept with no richness beside it", ({ createTestWorld }) => {
    const made = standReady(createTestWorld);
    const site = {
        id: readSiteId(NodeKind.MarkedTree, 1, 0),
        kind: NodeKind.MarkedTree,
        x: 1,
        z: 0,
    };
    const start = Math.floor(readUnixSeconds(made.world) / cycleSeconds);
    setUnixSeconds(
        made.world,
        findDawn(made, site, false, start) * cycleSeconds + 60,
    );
    const tree = placeNode(made, NodeKind.MarkedTree);
    const kept = 96;
    //  Half struck in a rich dawn, its yield kept and not its richness.
    setTrait(requireAuthority(made.world), made.world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map([
            [
                site.id,
                {
                    kind: NodeKind.MarkedTree,
                    health: 12,
                    dawnsLeft: 0,
                    keptYield: kept,
                },
            ],
        ]),
    });
    made.step();
    const [next, ...rest] = readTreePays(site.id, { total: kept, health: 12 });
    expect(readStrokePays(made, tree, 1)).toEqual([next]);
    expect(made.world.get(NodeStatesTrait)?.nodes.get(site.id)).toEqual({
        kind: NodeKind.MarkedTree,
        health: 9,
        dawnsLeft: 0,
        keptYield: kept,
        paidYield: next,
    });
    expect(readStrokePays(made, tree, 3)).toEqual(rest);
});

it("plays the one stroke each swing, the hatchet in hand throughout", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const swingSeconds = nodeGathers[NodeKind.MarkedTree].swingSeconds;
    const played: string[] = [];
    const plays: number[] = [];
    for (let swing = 0; swing < 3; swing++) {
        click(made, tree);
        made.step();
        played.push(made.character.get(UpperBodyClipTrait)?.name ?? "");
        plays.push(made.character.get(UpperBodyClipTrait)?.plays ?? 0);
        expect(isToolCarried(made.character, Tool.Axe)).toBe(true);
        stepSeconds(made, swingSeconds);
        expect(isToolCarried(made.character, Tool.Axe)).toBe(true);
    }
    expect(played).toEqual([chopClip, chopClip, chopClip]);
    //  Each swing starts the stroke over: one stroke's name alone stays on
    //  through the next swing's press.
    expect(plays[1]).toBeGreaterThan(plays[0]);
    expect(plays[2]).toBeGreaterThan(plays[1]);
});

it("plays each stroke on past the swing's end through the hold on its opening pose, fading out from it, where the next swing takes it over", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const gather = nodeGathers[NodeKind.MarkedTree];
    expect(gather.swingSeconds).toBe(chopSeconds);
    expect(gather.recoverySeconds).toBe(chopRecoverySeconds);
    expect(gather.chainSeconds).toBe(chopChainSeconds);
    //  The pick's files hold their opening pose as long, keyed by the same
    //  `packStroke.py`, so its stroke chains alike.
    expect(nodeGathers[NodeKind.OreOutcrop].chainSeconds).toBe(
        chopChainSeconds,
    );
    expect(chopClipSeconds).toBeCloseTo(chopSeconds + chopRecoverySeconds);
    //  A stroke another swing may follow ends, faded out, while its file
    //  still holds the pose it opens on, so a swing pressed as it fades
    //  out opens on the pose it fades from, and one pressed after it fades
    //  in from the carry over the draw.
    const chainEnd = chopSeconds + chopChainSeconds;
    click(made, tree);
    made.step();
    expect(made.character.get(UpperBodyClipTrait)).toMatchObject({
        name: chopClip,
        end: chainEnd,
        fadeSeconds: strokeFadeSeconds,
    });
    const firstPlay = made.character.get(UpperBodyClipTrait)?.plays ?? 0;
    //  The swing ends on its beat, so the next press lands in the recovery.
    stepSeconds(made, chopSeconds);
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(chopClip);
    click(made, tree);
    made.step();
    //  Each standing stroke is two plays: his upper body's and his legs'.
    expect(made.character.get(UpperBodyClipTrait)).toMatchObject({
        name: chopClip,
        end: chainEnd,
        plays: firstPlay + 2,
    });
});

it("plays the last stroke at a node's last swing, on through its recovery", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    const played: string[] = [];
    for (let hit = 0; hit < felling.swings; hit++) {
        click(made, tree);
        made.step();
        played.push(made.character.get(UpperBodyClipTrait)?.name ?? "");
        stepSeconds(made, felling.swingSeconds);
    }
    expect(played).toEqual([...Array(7).fill(chopClip), chopLastClip]);
    expect(tree.get(GatherNodeTrait)?.health).toBe(0);
    //  The last stroke plays past the swing's end into its recovery.
    stepSeconds(made, 0.1);
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(chopLastClip);
    stepSeconds(made, felling.recoverySeconds - 0.3);
    expect(made.character.get(UpperBodyClipTrait)).toMatchObject({
        name: chopLastClip,
        end: chopClipSeconds,
        fadeSeconds: strokeFadeSeconds,
    });
    stepSeconds(made, 0.3);
    expect(isToolCarried(made.character, Tool.Axe)).toBe(true);
    expect(isStrokePlaying(made)).toBe(false);
});

it("plays the pick's last stroke when it breaks an ore outcrop", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, {
        tools: [Tool.Pick],
        inHand: Tool.Pick,
    });
    const outcrop = placeNode(made, NodeKind.OreOutcrop, 1.5, 0);
    made.step();
    const breaking = nodeGathers[NodeKind.OreOutcrop];
    const played: string[] = [];
    for (let hit = 0; hit < breaking.swings; hit++) {
        click(made, outcrop);
        made.step();
        played.push(made.character.get(UpperBodyClipTrait)?.name ?? "");
        stepSeconds(made, breaking.swingSeconds);
    }
    expect(outcrop.get(GatherNodeTrait)?.health).toBe(0);
    expect(played.at(-1)).toBe(pickLastClip);
});

it("plays the last stroke from the strike where another's hit left his the last, on the same swing's time", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    for (let hit = 0; hit < felling.swings - 2; hit++) {
        click(made, tree);
        stepSeconds(made, felling.swingSeconds);
    }
    //  Two left at his press, so a plain stroke; then another player's
    //  hit lands before his strike.
    click(made, tree);
    made.step();
    const pressed = made.character.get(UpperBodyClipTrait);
    expect(pressed?.name).toBe(chopClip);
    const record = tree.get(GatherNodeTrait);
    if (!record) throw new Error("The tree has no node record.");
    setTrait(requireAuthority(made.world), tree, GatherNodeTrait, {
        ...record,
        health: 3,
    });
    stepSeconds(made, felling.strikeSeconds + 0.05);
    expect(tree.get(GatherNodeTrait)?.health).toBe(0);
    const swapped = made.character.get(UpperBodyClipTrait);
    expect(swapped?.name).toBe(chopLastClip);
    //  His legs held the stroke he pressed standing, so they take the
    //  last stroke over at its upper play's second.
    expect(isLegsHeld(made)).toBe(true);
    //  Picked up where the stroke stood, so its swing ends on the same tick.
    const rate = readTickRate(made.world);
    const endOf = (play: typeof pressed) =>
        (play?.atSeconds ?? 0) +
        (felling.swingSeconds - (play?.start ?? 0)) / (play?.speed ?? 1);
    expect(Math.abs(endOf(swapped) - endOf(pressed))).toBeLessThanOrEqual(
        1 / rate + 1e-9,
    );
});

/** His upper body's play: the stroke's one record, which every read of
 *  the stroke reads. */
const upperOf = (made: Ready) => made.character.get(UpperBodyClipTrait);
/** His whole body's play, which gives him the stroke's legs while he
 *  stands. */
const legsOf = (made: Ready) => made.character.get(OneShotClipTrait);

/** Seconds into its clip `record`'s play stands on the world's tick. */
function readSecondsIn(
    made: Ready,
    record: { start: number; atSeconds: number; speed: number },
) {
    return (
        record.start +
        (readGameSeconds(made.world) - record.atSeconds) * record.speed
    );
}

/** Whether a stroke plays on his upper body on the world's tick. */
function isStrokePlaying(made: Ready) {
    const upper = upperOf(made);
    return (
        upper !== undefined &&
        isStrokeClip(upper.name) &&
        readSecondsIn(made, upper) < upper.end
    );
}

/** Whether his legs hold the stroke his upper body plays: the same clip
 *  on his whole body, at the same second, short of its end. */
function isLegsHeld(made: Ready) {
    const upper = upperOf(made);
    const legs = legsOf(made);
    if (!upper || !legs || !isStrokeClip(legs.name)) return false;
    if (readSecondsIn(made, legs) >= legs.end) return false;
    expect(legs.name).toBe(upper.name);
    expect(readSecondsIn(made, legs)).toBeCloseTo(
        readSecondsIn(made, upper),
        9,
    );
    return true;
}

const walk = (made: Ready, y: number) =>
    sendPlayerInput(made.character, characters.inputs.move, { x: 0, y });

/** Writes `stance` on his body, as his last move left it: in the air or
 *  crouched. */
function setStance(
    made: Ready,
    stance: { isGrounded?: boolean; isCrouched?: boolean },
) {
    const body = made.character.get(CharacterTrait);
    if (!body) throw new Error("The character has no body.");
    setTrait(requireAuthority(made.world), made.character, CharacterTrait, {
        ...body,
        ...stance,
    });
}

/** Steps `ticks` ticks with `stance` written on his body before each. */
function stepInStance(
    made: Ready,
    stance: { isGrounded?: boolean; isCrouched?: boolean },
    ticks: number,
    each?: () => void,
) {
    for (let tick = 0; tick < ticks; tick++) {
        setStance(made, stance);
        made.step();
        each?.();
    }
}

/** What ends a stroke's hold on his legs, his upper body playing on. */
const legsInterruptions: [string, (made: Ready) => void][] = [
    ["a step", (made) => walk(made, 1)],
    [
        "his feet leaving the ground",
        (made) => setStance(made, { isGrounded: false }),
    ],
    ["a crouch", (made) => setStance(made, { isCrouched: true })],
];

it.for(legsInterruptions)(
    "lets his legs go of a stroke on %s, his upper body playing it on",
    ([, interrupt], { createTestWorld }) => {
        const made = standReady(createTestWorld);
        const tree = placeNode(made, NodeKind.MarkedTree);
        made.step();
        click(made, tree);
        made.step();
        stepSeconds(made, chopStrikeSeconds - 0.1);
        expect(isLegsHeld(made)).toBe(true);
        const upper = upperOf(made);
        interrupt(made);
        let isLetGo = false;
        for (let tick = 0; tick < 4; tick++) {
            made.step();
            isLetGo ||= legsOf(made)?.stoppedName === chopClip;
        }
        expect(isLetGo).toBe(true);
        expect(upperOf(made)).toEqual(upper);
        expect(isStrokePlaying(made)).toBe(true);
    },
);

/** What ends a stroke on his upper body and his legs both. */
const strokeInterruptions: [string, (made: Ready) => void, string][] = [
    [
        "a knockout",
        (made) =>
            addTrait(requireAuthority(made.world), made.character, DownedTrait),
        "",
    ],
    [
        "a death",
        (made) =>
            setTrait(
                requireAuthority(made.world),
                made.character,
                HealthTrait,
                {
                    current: 0,
                    maximum: 100,
                },
            ),
        "",
    ],
    [
        "the tool's unequip on his upper body",
        (made) => holdInHand(made, null),
        toolClips[Tool.Axe].unequip,
    ],
];

it.for(strokeInterruptions)(
    "lets go of a stroke's recovery on %s",
    ([, interrupt, upperAfter], { createTestWorld }) => {
        const made = standReady(createTestWorld);
        const tree = placeNode(made, NodeKind.MarkedTree);
        made.step();
        click(made, tree);
        made.step();
        stepSeconds(made, chopSeconds + 0.05);
        expect(isLegsHeld(made)).toBe(true);
        interrupt(made);
        made.step(4);
        expect(legsOf(made)?.name).toBe("");
        expect(upperOf(made)?.name).toBe(upperAfter);
    },
);

it("plays a standing stroke on his upper body and the same clip on his whole body, at one second on every tick", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    click(made, tree);
    made.step();
    expect(upperOf(made)?.name).toBe(chopClip);
    const rate = readTickRate(made.world);
    //  To the play's end, where another swing may follow, short of the
    //  file's.
    const end = upperOf(made)?.end ?? 0;
    expect(end).toBeCloseTo(chopSeconds + chopChainSeconds, 9);
    for (let tick = 0; tick < (end - 0.05) * rate; tick++) {
        expect(isLegsHeld(made)).toBe(true);
        made.step();
    }
    stepSeconds(made, 0.1);
    expect(isStrokePlaying(made)).toBe(false);
    expect(isLegsHeld(made)).toBe(false);
});

it("plays a stroke while he walks on his upper body alone, so his legs keep the walk", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    walk(made, 1);
    stepSeconds(made, 0.5);
    swingFree(made);
    made.step();
    expect(upperOf(made)?.name).toBe(chopClip);
    for (let tick = 0; tick < 0.5 * readTickRate(made.world); tick++) {
        expect(isLegsHeld(made)).toBe(false);
        made.step();
    }
    walk(made, 0);
});

it("plays a stroke in the air on his upper body alone", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const rate = readTickRate(made.world);
    swingFree(made);
    stepInStance(made, { isGrounded: false }, 1);
    expect(upperOf(made)?.name).toBe(chopClip);
    stepInStance(made, { isGrounded: false }, 0.5 * rate, () =>
        expect(isLegsHeld(made)).toBe(false),
    );
});

it("plays a crouched stroke on his upper body alone, and lands its hit at the strike as a standing one does", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const rate = readTickRate(made.world);
    const felling = nodeGathers[NodeKind.MarkedTree];
    const crouched = { isCrouched: true };
    click(made, tree);
    stepInStance(
        made,
        crouched,
        Math.round((felling.strikeSeconds - 0.1) * rate),
        () => expect(isLegsHeld(made)).toBe(false),
    );
    expect(upperOf(made)?.name).toBe(chopClip);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    stepInStance(made, crouched, Math.round(0.15 * rate), () =>
        expect(isLegsHeld(made)).toBe(false),
    );
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
});

/** Steps to the end of the stroke his upper body plays, checking his
 *  legs never hold it, and says whether he stood still inside it with
 *  time for his legs to take it. */
function stepStrokeOnGait(made: Ready) {
    let isStoodInside = false;
    while (isStrokePlaying(made)) {
        expect(isStrokeClip(legsOf(made)?.name)).toBe(false);
        const upper = upperOf(made);
        const speed = made.character.get(CharacterTrait)?.groundSpeed ?? 0;
        if (
            upper &&
            speed < strokeStillSpeed &&
            (upper.end - readSecondsIn(made, upper)) / upper.speed >
                strokeLegsEaseSeconds
        )
            isStoodInside = true;
        made.step();
    }
    return isStoodInside;
}

/** Steps until his upper body's stroke stands past the latest second a
 *  stop gives it his legs, short of its strike. */
function stepPastTake(made: Ready) {
    stepUntil(made, () => {
        const upper = upperOf(made);
        return (
            upper !== undefined &&
            readSecondsIn(made, upper) > strokeLegsTakeSeconds
        );
    });
}

it("takes his legs into a stroke clicked on the run as he stops in its wind-up, at his upper body's second, to its end", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    walk(made, 1);
    stepSeconds(made, 0.5);
    swingFree(made);
    made.step();
    const upper = upperOf(made);
    expect(upper?.name).toBe(chopClip);
    expect(isLegsHeld(made)).toBe(false);
    walk(made, 0);
    stepUntil(made, () => isLegsHeld(made));
    expect(readSecondsIn(made, upper!)).toBeLessThanOrEqual(
        strokeLegsTakeSeconds + 1 / readTickRate(made.world),
    );
    const end = upper?.end ?? 0;
    while (readSecondsIn(made, upper!) < end - 0.05) {
        expect(isLegsHeld(made)).toBe(true);
        made.step();
    }
    expect(upperOf(made)).toEqual(upper);
});

it("keeps his legs on the gait to the end of a stroke clicked on the run, as he stops too late to have them whole by its strike", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    walk(made, 1);
    stepSeconds(made, 0.5);
    swingFree(made);
    made.step();
    const upper = upperOf(made);
    expect(upper?.name).toBe(chopClip);
    stepPastTake(made);
    walk(made, 0);
    expect(stepStrokeOnGait(made)).toBe(true);
    expect(upperOf(made)).toEqual(upper);
});

/** Seconds into the pick's stroke its top stands at, about 0.367 s: its
 *  contact at 0.5 s less its 0.133 s downswing (`packStroke.json`). */
const pickTopSeconds = 0.36;

//  Each stop of a pick stroke clicked on the run: the second he lets go
//  of the walk, whether his legs take the stroke, and the words for it.
const pickStops = [
    { letGoAt: pickTopSeconds - 0.06, isTaken: true, words: "in its wind-up" },
    {
        letGoAt: pickTopSeconds + 0.04,
        isTaken: false,
        words: "too late to have them whole by its strike",
    },
    {
        letGoAt: chopStrikeSeconds + 0.02,
        isTaken: false,
        words: "past its strike",
    },
];

for (const { letGoAt, isTaken, words } of pickStops)
    it(`${isTaken ? "takes his legs into" : "keeps his legs off"} a pick stroke clicked on the run as he stops ${words}`, ({
        createTestWorld,
    }) => {
        const made = standReady(createTestWorld, {
            tools: [Tool.Pick],
            inHand: Tool.Pick,
        });
        walk(made, 1);
        stepSeconds(made, 0.5);
        swingFree(made);
        made.step();
        const upper = upperOf(made);
        expect(upper?.name).toBe(pickClip);
        //  His stop takes a few ticks past the let-go.
        stepUntil(made, () => readSecondsIn(made, upper!) >= letGoAt);
        walk(made, 0);
        if (!isTaken) {
            expect(stepStrokeOnGait(made)).toBe(true);
            return;
        }
        stepUntil(made, () => isLegsHeld(made));
        const takenAt = readSecondsIn(made, upper!);
        expect(takenAt).toBeGreaterThan(pickTopSeconds);
        //  Whole by the strike, over at least the least ease.
        const legs = legsOf(made)!;
        expect(legs.fadeSeconds).toBeGreaterThanOrEqual(
            strokeLegsLeastEaseSeconds - 1e-9,
        );
        expect(legs.start + legs.fadeSeconds).toBeLessThanOrEqual(
            chopStrikeSeconds + 1e-9,
        );
    });

it("lets his legs go as he steps in a stroke clicked standing, and leaves them on the gait as he stops too late for its strike, three times", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    swingFree(made);
    made.step();
    const upper = upperOf(made);
    expect(isLegsHeld(made)).toBe(true);
    stepPastTake(made);
    for (let stop = 0; stop < 3; stop++) {
        walk(made, 1);
        stepUntil(made, () => !isLegsHeld(made));
        made.step(2);
        walk(made, 0);
        for (let tick = 0; tick < 8; tick++) {
            expect(isStrokeClip(legsOf(made)?.name)).toBe(false);
            made.step();
        }
    }
    expect(stepStrokeOnGait(made)).toBe(true);
    expect(upperOf(made)).toEqual(upper);
});

it("plays the stroke again whichever of his slots played the last one", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    walk(made, 1);
    stepSeconds(made, 0.5);
    swingFree(made);
    made.step();
    expect(upperOf(made)?.name).toBe(chopClip);
    expect(isLegsHeld(made)).toBe(false);
    walk(made, 0);
    stepSeconds(made, chopSeconds + 0.5);
    swingFree(made);
    made.step();
    expect(upperOf(made)?.name).toBe(chopClip);
    expect(isLegsHeld(made)).toBe(true);
});

it("drops a click while a stroke plays on his upper body alone", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    walk(made, 1);
    stepSeconds(made, 0.5);
    swingFree(made);
    made.step();
    const first = upperOf(made);
    expect(first?.name).toBe(chopClip);
    stepSeconds(made, chopStrikeSeconds / 2);
    const again = swingFree(made);
    made.step();
    expect(findCommandResult(made.world, made.player, again)).toMatchObject({
        reason: GatherRefusal.Swinging,
    });
    expect(upperOf(made)?.plays).toBe(first?.plays);
    walk(made, 0);
});

it("lets a swing go on his upper body and his legs as the hotbar names another item mid-swing, and puts the tool away", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    click(made, tree);
    stepSeconds(made, chopStrikeSeconds / 2);
    expect(isLegsHeld(made)).toBe(true);
    writeCommand(requireAuthority(made.world), made.player, {
        command: inventory.commands.select,
        payload: { hotbarSlot: -1 },
        entity: made.character,
    });
    stepUntil(made, () => upperOf(made)?.name === toolClips[Tool.Axe].unequip);
    expect(legsOf(made)?.name).toBe("");
    stepSeconds(made, chopSeconds);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
});

it("plays the stroke on his upper body to its end through a step, which takes his legs", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    click(made, tree);
    made.step();
    const upper = upperOf(made);
    stepSeconds(made, chopSeconds + 0.15);
    walk(made, 1);
    made.step(3);
    expect(isLegsHeld(made)).toBe(false);
    expect(upperOf(made)).toEqual(upper);
    stepUntil(made, () => !isStrokePlaying(made));
    expect(upperOf(made)?.name).toBe(chopClip);
    walk(made, 0);
});

it("plays the chop once a swing, never held", ({ createTestWorld }) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    const before = Math.max(
        made.character.get(UpperBodyClipTrait)?.plays ?? 0,
        made.character.get(UpperBodyClipTrait)?.plays ?? 0,
    );
    click(made, tree);
    made.step();
    //  His upper body's play, then his legs' of the same stroke.
    expect(made.character.get(UpperBodyClipTrait)).toMatchObject({
        name: chopClip,
        plays: before + 1,
        hold: false,
    });
    expect(made.character.get(OneShotClipTrait)).toMatchObject({
        name: chopClip,
        plays: before + 2,
        hold: false,
    });
    stepSeconds(made, nodeGathers[NodeKind.MarkedTree].swingSeconds);
    click(made, tree);
    made.step();
    expect(made.character.get(UpperBodyClipTrait)?.plays).toBe(before + 3);

    //  A tree that goes as the chop starts lets the chop go.
    const felling = standReady(createTestWorld);
    const gone = placeNode(felling, NodeKind.MarkedTree);
    felling.step();
    click(felling, gone);
    felling.step();
    expect(felling.character.get(UpperBodyClipTrait)?.name).toBe(chopClip);
    destroy(requireAuthority(felling.world), gone);
    felling.step();
    expect(felling.character.get(GatherTrait)?.node).toBeNull();
    expect(felling.character.get(UpperBodyClipTrait)?.name).toBe("");
    expect(isToolCarried(felling.character, Tool.Axe)).toBe(true);
});

const inWedge = pastLine(wedgeMiddleDegrees, 30);
const outsideWedge = pastLine(270, 30);

interface FellTreeOptions {
    kind?: NodeKind.MarkedTree | NodeKind.Blackwood;
    mode?: "pve" | "pvp";
}

/** The wood a tree of `kind` at `at` pays in all once felled, and the
 *  yield the same tree outside the zone would pay. */
function fellTree(
    createTestWorld: CreateTestWorld,
    at: { x: number; z: number },
    { kind = NodeKind.MarkedTree, mode = "pve" }: FellTreeOptions = {},
) {
    const axe = kind === NodeKind.Blackwood ? ToolItem.BlackwoodAxe : Tool.Axe;
    const made = standReady(createTestWorld, {
        at,
        tools: axe === Tool.Axe ? [] : [axe],
        inHand: axe,
    });
    setHeldWorld(made.world, { settings: { mode } });
    const tree = placeNode(made, kind, at.x + 1, at.z);
    const site = {
        id: readSiteId(kind, at.x + 1, at.z),
        kind,
        x: at.x + 1,
        z: at.z,
    };
    const { item } = nodeGathers[kind];
    const plain =
        (kind === NodeKind.MarkedTree
            ? readTreeTotal(site.id)
            : nodeGathers[kind].yield) *
        (isRichNode(made.world, site) ? richYieldTimes : 1);
    const total = readNodeYield(made.world, tree);
    const paid = readStrokePays(made, tree, nodeGathers[kind].swings, item);
    const lying = listChunks(made.world)
        .filter((chunk) => chunk.item === item)
        .reduce((sum, chunk) => sum + chunk.count, 0);
    return {
        plain,
        total,
        felled: paid.reduce((sum, each) => sum + each, 0) + lying,
    };
}

it.for(["pve", "pvp"] as const)(
    "pays 2.5 times a felled tree's wood in the PvP zone and the plain yield outside it in %s worlds",
    (mode, { createTestWorld }) => {
        const zone = fellTree(createTestWorld, inWedge, { mode });
        //  A part of one rounds by the node's place.
        expect(Math.abs(zone.total - zone.plain * 2.5)).toBeLessThan(1);
        expect(zone.felled).toBe(zone.total);
        const outside = fellTree(createTestWorld, outsideWedge, { mode });
        expect(outside.total).toBe(outside.plain);
        expect(outside.felled).toBe(outside.plain);
    },
);

it("scales a zone tree's yield to a whole count, 60 from a yield of 24, and pays the blackwood axe's take of it", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, { at: inWedge });
    const yields = new Set<number>();
    for (let index = 0; index < 16; index++) {
        const x = inWedge.x + 2 + index;
        const z = inWedge.z + 3;
        const site = {
            id: readSiteId(NodeKind.Blackwood, x, z),
            kind: NodeKind.Blackwood,
            x,
            z,
        };
        if (isRichNode(made.world, site)) continue;
        const tree = placeNode(made, NodeKind.Blackwood, x, z);
        yields.add(readNodeYield(made.world, tree));
    }
    //  Every unit is even, so 2.5 times a yield is whole and no place
    //  rounds it; `test/pvp/yields.test.ts` holds the rounding.
    expect([...yields]).toEqual([60]);
    const felled = fellTree(createTestWorld, inWedge, {
        kind: NodeKind.Blackwood,
    });
    expect(felled.total).toBe(felled.plain * 2.5);
    //  Felled with the blackwood axe, whose take rounds 1.125 times it.
    expect(felled.felled).toBe(Math.round(felled.total * secondTierYieldRate));
});

it("refuses a tree's swing `no-tool` while the axe is in the bag but not in his hand", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, { inHand: null });
    expect(countItem(made.character, Tool.Axe)).toBe(1);
    const tree = placeNode(made, NodeKind.MarkedTree, 1, 0);
    made.step();
    const asked = click(made, tree);
    made.step();
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        reason: GatherRefusal.NoTool,
    });
    expect(made.character.get(UpperBodyClipTrait)?.name ?? "").toBe("");
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
});

it("swings the pick at a tree and gathers nothing, its readout `wrong-tool`", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, {
        tools: [Tool.Pick],
        inHand: Tool.Pick,
    });
    const tree = placeNode(made, NodeKind.MarkedTree, 1, 0);
    made.step();
    const asked = click(made, tree);
    made.step();
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        status: "accepted",
    });
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(pickClip);
    expect(made.character.get(GatherTrait)?.refusal).toBe(
        GatherRefusal.WrongTool,
    );
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
});

it("takes a node as a click's target only while it is whole and in the tool's reach, whichever way the page found it", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    const site = placeSite(
        {
            id: readSiteId(NodeKind.MarkedTree, 1, 0),
            kind: NodeKind.MarkedTree,
            x: 1,
            z: 0,
        },
        () => 0,
    );
    expect(isSwingTarget(made.world, site, tree, made.character)).toBe(true);
    //  Spent by another player's hit, while the page still names it.
    const record = tree.get(GatherNodeTrait);
    if (!record) throw new Error("The tree has no node record.");
    setTrait(requireAuthority(made.world), tree, GatherNodeTrait, {
        ...record,
        health: 0,
    });
    expect(isSwingTarget(made.world, site, tree, made.character)).toBe(false);
});

it("takes no felled tree the room has sent no node for as a click's target, so its stump never shadows a whole tree", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    const site = placeSite(
        {
            id: readSiteId(NodeKind.MarkedTree, 1, 0),
            kind: NodeKind.MarkedTree,
            x: 1,
            z: 0,
        },
        () => 0,
    );
    expect(isSwingTarget(made.world, site, undefined, made.character)).toBe(
        true,
    );
    //  Felled, its site in the ledger every page holds, while this page
    //  holds no node for it, as just after a teleport.
    writeNodeState(requireAuthority(made.world), made.world, tree, {
        health: 0,
        dawnsLeft: 2,
    });
    made.step();
    expect(readFelledTrees(made.world)).toContain(site.id);
    expect(isSwingTarget(made.world, site, undefined, made.character)).toBe(
        false,
    );
});

it("takes no node a home's land cleared as a click's target, nor a mined outcrop the room has sent no node for", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    const small = {
        ...placeSite(
            {
                id: readSiteId(NodeKind.MarkedTree, 1, 0),
                kind: NodeKind.MarkedTree,
                x: 1,
                z: 0,
            },
            () => 0,
        ),
        tree: { height: smallTreeHeight - 4, age: 0.5, pick: 0.5 },
        struckFirst: { yield: 8 },
    };
    expect(isSwingTarget(made.world, small, tree, made.character)).toBe(true);
    //  A home planted over it, before the room's pass lets its node go.
    const home = spawnTestLantern(made.world, { position: [4, 0, 4] });
    expect(isSwingTarget(made.world, small, tree, made.character)).toBe(false);
    destroy(requireAuthority(made.world), home);
    const outcropNode = placeNode(made, NodeKind.OreOutcrop, -1.2, 0);
    const outcrop = placeSite(
        {
            id: readSiteId(NodeKind.OreOutcrop, -1.2, 0),
            kind: NodeKind.OreOutcrop,
            x: -1.2,
            z: 0,
        },
        () => 0,
    );
    expect(isSwingTarget(made.world, outcrop, undefined, made.character)).toBe(
        true,
    );
    writeNodeState(requireAuthority(made.world), made.world, outcropNode, {
        health: 0,
        dawnsLeft: 2,
    });
    made.step();
    expect(readMinedRocks(made.world)).toContain(outcrop.id);
    expect(isSwingTarget(made.world, outcrop, undefined, made.character)).toBe(
        false,
    );
});

it("swings at nothing for a click with the crosshair clear and the interaction still choosing a spent tree, or one past the blade's reach", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree);
    const site = placeSite(
        {
            id: readSiteId(NodeKind.MarkedTree, 1, 0),
            kind: NodeKind.MarkedTree,
            x: 1,
            z: 0,
        },
        () => 0,
    );
    const scatter = createNodeScatter([site]);
    //  The click's fallback when the crosshair names no node: the node the
    //  interaction chose, through the same checks as an aimed one.
    const clickOn = () =>
        readClickCommand(
            made.character,
            readChosenSite(made.world, scatter, tree, made.character),
        );
    expect(clickOn()).toBe("swing");
    //  Past the blade's reach from the bark.
    moveTo(made, 1 - readBarkRadius(site) - swingReachPastBark - 0.1, 0);
    expect(clickOn()).toBe("swingFree");
    moveTo(made, 0, 0);
    expect(clickOn()).toBe("swing");
    //  Spent by another player's hit, while the page still chooses it.
    const record = tree.get(GatherNodeTrait);
    if (!record) throw new Error("The tree has no node record.");
    setTrait(requireAuthority(made.world), tree, GatherNodeTrait, {
        ...record,
        health: 0,
    });
    expect(clickOn()).toBe("swingFree");
});

it("swings the tool in hand at nothing: the stroke plays and no node is hit", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree, 1, 0);
    made.step();
    const asked = swingFree(made);
    made.step();
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        status: "accepted",
    });
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(chopClip);
    const firstPlay = made.character.get(UpperBodyClipTrait)?.plays ?? 0;
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    //  The next swing at nothing plays the stroke again, as at a tree.
    swingFree(made);
    made.step();
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(chopClip);
    expect(made.character.get(UpperBodyClipTrait)?.plays).toBeGreaterThan(
        firstPlay,
    );
});

it("swings nothing at nothing with an empty hand or a gun in it", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, { inHand: null });
    const asked = swingFree(made);
    made.step();
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        reason: GatherRefusal.NoTool,
    });
    addItem(requireAuthority(made.world), made.character, {
        item: WeaponId.Revolver,
        count: 1,
    });
    holdInHand(made, WeaponId.Revolver);
    const again = swingFree(made);
    made.step();
    expect(findCommandResult(made.world, made.player, again)).toMatchObject({
        reason: GatherRefusal.NoTool,
    });
    expect(made.character.get(UpperBodyClipTrait)?.name ?? "").toBe("");
});

it("refuses a tree to a bag with no axe and an outcrop to a bag with no pick", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld, { without: [Tool.Axe] });
    expect(countItem(made.character, Tool.Axe)).toBe(0);
    const tree = placeNode(made, NodeKind.MarkedTree, 1, 0);
    made.step();
    const asked = click(made, tree);
    made.step();
    expect(made.character.get(GatherTrait)?.refusal).toBe(GatherRefusal.NoTool);
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        reason: GatherRefusal.NoTool,
    });
    stepSeconds(made, 3);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);

    const outcrop = placeNode(made, NodeKind.OreOutcrop, -1, 0);
    made.step();
    click(made, outcrop);
    made.step();
    expect(made.character.get(GatherTrait)?.refusal).toBe(GatherRefusal.NoTool);
});

it("refuses a click on a node out of reach, and lands no hit on a node the chopper walked from before the strike", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const far = placeNode(made, NodeKind.MarkedTree, 9, 0);
    const tree = placeNode(made, NodeKind.MarkedTree, 1, 0);
    made.step();
    const asked = click(made, far);
    made.step();
    expect(findCommandResult(made.world, made.player, asked)).toMatchObject({
        reason: GatherRefusal.OutOfReach,
    });
    click(made, tree);
    stepSeconds(made, 0.2);
    moveTo(made, -12, 0);
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    //  The readout says why the stroke landed nothing.
    expect(made.character.get(GatherTrait)).toMatchObject({
        node: null,
        refusal: GatherRefusal.OutOfReach,
    });
});

it("stops a last stroke the chopper walked from before the strike, as it stops any other", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const tree = placeNode(made, NodeKind.MarkedTree, 1, 0);
    made.step();
    const felling = nodeGathers[NodeKind.MarkedTree];
    swingTimes(made, tree, felling.swings - 1);
    stepSeconds(made, felling.swingSeconds);
    click(made, tree);
    made.step();
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe(chopLastClip);
    stepSeconds(made, 0.2);
    moveTo(made, -12, 0);
    stepSeconds(made, 0.2);
    expect(made.character.get(GatherTrait)?.node).toBeNull();
    expect(made.character.get(UpperBodyClipTrait)?.name).toBe("");
    expect(made.character.get(OneShotClipTrait)?.name).toBe("");
    expect(tree.get(GatherNodeTrait)?.health).toBeGreaterThan(0);
});

it("lands no hit for a swing whose axe left the bag, or whose character went down, before the strike", ({
    createTestWorld,
}) => {
    const made = standReady(createTestWorld);
    const { world, character } = made;
    const tree = placeNode(made, NodeKind.MarkedTree);
    made.step();
    click(made, tree);
    stepSeconds(made, 0.2);
    removeItem(requireAuthority(world), character, {
        item: Tool.Axe,
        count: 1,
    });
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    expect(character.get(GatherTrait)).toMatchObject({
        node: null,
        refusal: GatherRefusal.NoTool,
    });

    addItem(requireAuthority(world), character, { item: Tool.Axe, count: 1 });
    holdInHand(made, Tool.Axe);
    click(made, tree);
    stepSeconds(made, 0.2);
    addTrait(requireAuthority(world), character, DownedTrait);
    made.step();
    //  Down: the stroke stops, on his upper body and his legs.
    expect(character.get(UpperBodyClipTrait)?.name).toBe("");
    expect(character.get(OneShotClipTrait)?.name).toBe("");
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    const pressed = click(made, tree);
    made.step();
    expect(findCommandResult(world, made.player, pressed)).toMatchObject({
        reason: Refusal.Downed,
    });
    stepSeconds(made, 2);
    expect(tree.get(GatherNodeTrait)?.health).toBe(nodeHealth);
    expect(countItem(character, Material.Wood)).toBe(0);
});
