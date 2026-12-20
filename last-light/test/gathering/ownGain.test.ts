// @vitest-environment node
import { expect, vi } from "vitest";
import {
    addOrSetTrait,
    addTrait,
    box,
    definePrefab,
    DownedTrait,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    spawn,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addItem,
    countItemSpace,
    inventory,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    readHeldEvents,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { readSiteId } from "../../src/gathering/bands";
import { ItemsTakenEvent } from "../../src/gathering/gather";
import { gathering } from "../../src/gathering/gathering.plugin";
import { findNodeEntity, GatherNodeTrait } from "../../src/gathering/nodes";
import {
    confirmShownGain,
    noteShownGain,
    predictStrokeGain,
    readTakeAnswer,
    withdrawLapsedGains,
} from "../../src/gathering/ownGain";
import {
    Material,
    readMaterialStack,
    NodeKind,
    nodeGathers,
    Tool,
} from "../../src/gathering/resources";
import { cycleSeconds } from "../../src/night/clock";
import { isRichSite, readRichDraw } from "../../src/gathering/rich";
import { GatherSitesTrait } from "../../src/gathering/scatter";
import { readTreePays } from "./treePays";

//  The gain the player's own page shows at his drawn strike is read as the
//  room will land it: for each stroke of a plain tree and a rich one, at
//  the tier in hand, and up to the bag's room. A bag with no room shows
//  none. test/gathering/ownGain.room.test.tsx reads it on a page over a
//  real room's link.

const floor = definePrefab("ownGainTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

/** A keeper with the hatchet in hand and a marked tree in reach, at a dawn
 *  that draws the tree rich or plain. */
function treeReady(createTestWorld: CreateTestWorld, isRich: boolean) {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addItem(authority, character, { item: Tool.Axe, count: 1 });
    made.step();
    const hotbarSlot =
        character
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === Tool.Axe) ?? -1;
    writeCommand(authority, player, {
        command: inventory.commands.select,
        payload: { hotbarSlot },
        entity: character,
    });
    made.step(2 * readTickRate(made.world));
    const site = {
        id: readSiteId(NodeKind.MarkedTree, 1.2, 0),
        kind: NodeKind.MarkedTree,
        x: 1.2,
        z: 0,
    };
    //  The first dawn from the world's own whose draw makes the tree as
    //  asked.
    let cycle = Math.floor(readUnixSeconds(made.world) / cycleSeconds);
    while (
        isRichSite(site, readRichDraw(made.world, cycle * cycleSeconds)) !==
        isRich
    )
        cycle++;
    setUnixSeconds(made.world, cycle * cycleSeconds + 60);
    addOrSetTrait(authority, made.world, GatherSitesTrait, { sites: [site] });
    made.step();
    const tree = findNodeEntity(made.world, site.id);
    if (!tree) throw new Error("No tree stands in reach.");
    return { ...made, character, player, tree };
}

type Ready = ReturnType<typeof treeReady>;

/** One swing at the tree: what the page predicts at its press, then what
 *  the room's take put in the bag. */
function swingOnce(made: Ready) {
    const at = made.tree.get(TransformTrait)?.position;
    writeCommand(requireAuthority(made.world), made.player, {
        command: gathering.commands.swing,
        payload: {
            kind: NodeKind.MarkedTree,
            x: Math.round((at?.x ?? 0) * 10),
            z: Math.round((at?.z ?? 0) * 10),
        },
        entity: made.character,
    });
    made.step();
    const predicted = predictStrokeGain(made.world, made.character, made.tree);
    const gather = nodeGathers[NodeKind.MarkedTree];
    const taken: number[] = [];
    for (
        let tick = 0;
        tick < gather.swingSeconds * readTickRate(made.world) + 2;
        tick++
    ) {
        made.step();
        for (const record of readHeldEvents(made.world, ItemsTakenEvent, {
            entity: made.tree,
        }))
            taken.push(record.count);
    }
    return { predicted: predicted?.count ?? 0, taken: taken[0] ?? 0 };
}

/** Each of the tree's strokes, predicted and taken. */
function fell(made: Ready) {
    const strokes: { predicted: number; taken: number }[] = [];
    for (
        let stroke = 0;
        stroke < nodeGathers[NodeKind.MarkedTree].swings;
        stroke++
    )
        strokes.push(swingOnce(made));
    return strokes;
}

it("predicts each stroke of a plain tree as the room pays it", ({
    createTestWorld,
}) => {
    const made = treeReady(createTestWorld, false);
    const siteId = made.tree.get(GatherNodeTrait)?.siteId ?? "";
    const strokes = fell(made);
    //  Seven strokes of 1 to 3, and the rest at the fall.
    const pays = readTreePays(siteId);
    expect(new Set(pays.slice(0, -1)).size).toBeGreaterThan(1);
    expect(strokes.map(({ taken }) => taken)).toEqual(pays);
    for (const { predicted, taken } of strokes) expect(predicted).toBe(taken);
});

it("predicts each stroke of a rich tree as the room pays it", ({
    createTestWorld,
}) => {
    const strokes = fell(treeReady(createTestWorld, true));
    expect(strokes[0]?.taken).toBeGreaterThan(1);
    for (const { predicted, taken } of strokes) expect(predicted).toBe(taken);
});

/** Fills `made`'s bag with ore but for `room` wood's room. */
function fillBagBut(made: Ready, room: number) {
    const authority = requireAuthority(made.world);
    const stacks = made.character.get(InventoryTrait)?.stacks ?? [];
    for (let slot = 0; slot < stacks.length; slot++)
        if (!stacks[slot])
            addItem(authority, made.character, {
                item: Material.Ore,
                count: readMaterialStack(Material.Ore),
            });
    if (room > 0) {
        //  One slot of wood, `room` short of a full stack, in place of
        //  a slot of ore.
        removeItem(authority, made.character, {
            item: Material.Ore,
            count: readMaterialStack(Material.Ore),
        });
        addItem(authority, made.character, {
            item: Material.Wood,
            count: readMaterialStack(Material.Wood) - room,
        });
    }
    expect(countItemSpace(made.character, Material.Wood)).toBe(room);
}

it("predicts no more than the bag's room, and no line for a full bag", ({
    createTestWorld,
}) => {
    const made = treeReady(createTestWorld, true);
    fillBagBut(made, 1);
    const first = swingOnce(made);
    expect(first).toEqual({ predicted: 1, taken: 1 });
    fillBagBut(made, 0);
    expect(predictStrokeGain(made.world, made.character, made.tree)).toBe(
        undefined,
    );
    expect(swingOnce(made)).toEqual({ predicted: 0, taken: 0 });
});

it("predicts nothing with no hatchet in hand", ({ createTestWorld }) => {
    const made = treeReady(createTestWorld, false);
    writeCommand(requireAuthority(made.world), made.player, {
        command: inventory.commands.select,
        payload: { hotbarSlot: -1 },
        entity: made.character,
    });
    made.step(2 * readTickRate(made.world));
    expect(predictStrokeGain(made.world, made.character, made.tree)).toBe(
        undefined,
    );
});

it("predicts nothing for a stroke its own page sees miss: out of reach, or downed", ({
    createTestWorld,
}) => {
    const made = treeReady(createTestWorld, false);
    const authority = requireAuthority(made.world);
    expect(
        predictStrokeGain(made.world, made.character, made.tree),
    ).toBeDefined();
    //  Stepped 3 m back from the tree, past its reach.
    teleport(authority, made.character, { position: { x: -3, y: 0, z: 0 } });
    expect(predictStrokeGain(made.world, made.character, made.tree)).toBe(
        undefined,
    );
    teleport(authority, made.character, { position: { x: 0, y: 0, z: 0 } });
    addTrait(authority, made.character, DownedTrait);
    expect(predictStrokeGain(made.world, made.character, made.tree)).toBe(
        undefined,
    );
});

/** A line as the pool holds it: showing until taken away or its life
 *  ends, which `end` stands for, and taking no change once withdrawn. */
function fakeLine() {
    const state = { isShowing: true, isFading: false };
    return {
        state,
        setCount: vi.fn(() => state.isShowing && !state.isFading),
        withdraw: vi.fn(() => {
            state.isFading = true;
        }),
        remove: vi.fn(() => {
            state.isShowing = false;
        }),
        isShowing: () => state.isShowing,
        /** Its life ends on the pool's own frames. */
        end: () => {
            state.isShowing = false;
        },
    };
}

/** The room's take of `count` from `node` for the swing that started at
 *  `swing`. */
function take(node: Entity | undefined, swing: number, count: number) {
    return { node, swingStartAtSeconds: swing, count };
}

/** A gain of 1 shown at the strike of the swing that started at `swing`
 *  on `node`, whose strike the room's word holds pending while
 *  `room.pending` is. */
function shownAt(node: Entity, swing: number, room = { pending: true }) {
    const line = fakeLine();
    return {
        line,
        room,
        gain: {
            node,
            swingStartAtSeconds: swing,
            count: 1,
            isStrikePending: () => room.pending,
            line,
        },
    };
}

it.each([
    { isShowing: true, isWithdrawn: false, answer: "confirm" },
    { isShowing: true, isWithdrawn: true, answer: "replace" },
    { isShowing: false, isWithdrawn: false, answer: "draw" },
    { isShowing: false, isWithdrawn: true, answer: "draw" },
] as const)(
    "answers a take of a line showing $isShowing and withdrawn $isWithdrawn by $answer",
    ({ isShowing, isWithdrawn, answer }) => {
        expect(readTakeAnswer({ isShowing, isWithdrawn })).toBe(answer);
    },
);

it("confirms a shown gain once by the room's take of its own swing, taking the room's count in place", () => {
    const world = {} as World;
    const tree = 3 as Entity;
    const other = 4 as Entity;
    const { gain, line } = shownAt(tree, 5);
    noteShownGain(world, gain);
    //  Another node's take, or another swing's on the same node, is no
    //  confirmation of it.
    expect(confirmShownGain(world, take(other, 5, 1))).toBe(false);
    expect(confirmShownGain(world, take(tree, 3.8, 1))).toBe(false);
    expect(confirmShownGain(world, take(tree, 5, 2))).toBe(true);
    expect(line.setCount).toHaveBeenCalledWith(2);
    //  Confirmed once: a second take of it draws its own line.
    expect(confirmShownGain(world, take(tree, 5, 1))).toBe(false);
    withdrawLapsedGains(world);
    expect(line.withdraw).not.toHaveBeenCalled();
    expect(line.remove).not.toHaveBeenCalled();
    //  The same count needs no change, and a take whose node the page
    //  let go still finds its swing.
    const same = shownAt(tree, 6);
    noteShownGain(world, same.gain);
    expect(confirmShownGain(world, take(undefined, 6, 1))).toBe(true);
    expect(same.line.setCount).not.toHaveBeenCalled();
});

it("waits while the room's word holds its strike pending, then a frame more, then withdraws a line no take came for", () => {
    const world = {} as World;
    const tree = 3 as Entity;
    const lapsed = shownAt(tree, 7);
    const kept = shownAt(tree, 8.2);
    noteShownGain(world, lapsed.gain);
    noteShownGain(world, kept.gain);
    //  Many frames past the strike, its word not yet come: it waits.
    for (let frame = 0; frame < 30; frame++) withdrawLapsedGains(world);
    expect(lapsed.line.withdraw).not.toHaveBeenCalled();
    //  The room's word: the strike is past. Its take may be in the same
    //  send, heard later in the frame.
    lapsed.room.pending = false;
    withdrawLapsedGains(world);
    expect(lapsed.line.withdraw).not.toHaveBeenCalled();
    //  The next frame, no take came.
    withdrawLapsedGains(world);
    expect(lapsed.line.withdraw).toHaveBeenCalledTimes(1);
    withdrawLapsedGains(world);
    expect(lapsed.line.withdraw).toHaveBeenCalledTimes(1);
    //  The other swing's take still confirms its own line.
    kept.room.pending = false;
    expect(confirmShownGain(world, take(tree, 8.2, 1))).toBe(true);
    expect(kept.line.setCount).not.toHaveBeenCalled();
    withdrawLapsedGains(world);
    expect(kept.line.withdraw).not.toHaveBeenCalled();
});

it("keeps a withdrawn line in mind while the pool still draws its fade, however many frames, and takes it away at once for its late take", () => {
    const world = {} as World;
    const tree = 3 as Entity;
    const fading = shownAt(tree, 5, { pending: false });
    noteShownGain(world, fading.gain);
    withdrawLapsedGains(world);
    withdrawLapsedGains(world);
    expect(fading.line.withdraw).toHaveBeenCalledTimes(1);
    //  Its fade runs on the pool's frames, whatever any clock says.
    for (let frame = 0; frame < 60; frame++) withdrawLapsedGains(world);
    expect(confirmShownGain(world, take(tree, 5, 1))).toBe(false);
    expect(fading.line.remove).toHaveBeenCalledTimes(1);
    expect(fading.line.setCount).not.toHaveBeenCalled();
});

it("forgets a line once the pool no longer draws it, so its take draws its own and touches nothing", () => {
    const world = {} as World;
    const tree = 3 as Entity;
    //  Its fade ended on the pool's frames.
    const faded = shownAt(tree, 5, { pending: false });
    noteShownGain(world, faded.gain);
    withdrawLapsedGains(world);
    withdrawLapsedGains(world);
    faded.line.end();
    withdrawLapsedGains(world);
    expect(confirmShownGain(world, take(tree, 5, 1))).toBe(false);
    expect(faded.line.remove).not.toHaveBeenCalled();
    //  Its life ended, or a later text took its slot, while its strike
    //  was still pending: the take, before any frame, draws its own.
    const stalled = shownAt(tree, 7);
    noteShownGain(world, stalled.gain);
    stalled.line.end();
    expect(confirmShownGain(world, take(tree, 7, 2))).toBe(false);
    expect(stalled.line.setCount).not.toHaveBeenCalled();
    expect(stalled.line.remove).not.toHaveBeenCalled();
    //  A gone line is never withdrawn.
    const gone = shownAt(tree, 9, { pending: false });
    noteShownGain(world, gone.gain);
    gone.line.end();
    withdrawLapsedGains(world);
    withdrawLapsedGains(world);
    expect(gone.line.withdraw).not.toHaveBeenCalled();
});

it("keeps no line that no pool drew, so its take draws its own", () => {
    const world = {} as World;
    const tree = 3 as Entity;
    const unseen = shownAt(tree, 5);
    unseen.line.end();
    noteShownGain(world, unseen.gain);
    expect(confirmShownGain(world, take(tree, 5, 1))).toBe(false);
});
