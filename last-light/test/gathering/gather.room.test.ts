// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    holdInput,
    InteractTrait,
    OneShotClipTrait,
    UpperBodyClipTrait,
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    readSecondsUntil,
    readTickRate,
    sendCommand,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { characters } from "@spawnite/engine/characters";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { mineralRockRadius } from "../../src/content/mineral-rock";
import { Valley } from "../../src/scenes/Valley";
import { readGroundHeight } from "../../src/night/ground";
import { gathering } from "../../src/gathering/gathering.plugin";
import {
    GatherRefusal,
    GatherTrait,
    ItemsTakenEvent,
    readGatherRate,
    readStrokeTier,
    TakeSource,
} from "../../src/gathering/gather";
import {
    fellable,
    FelledTreeLedgerTrait,
    findNodeEntity,
    GatherNodeTrait,
    nodeStateSave,
    readFelledTrees,
    renewAtDawn,
    writeNodeState,
} from "../../src/gathering/nodes";
import { listFelled } from "../../src/gathering/GatheringNodes";
import { findOrSpawnNode } from "../../src/gathering/nodeEntities";
import { Band, isInWedge, readBand } from "../../src/gathering/bands";
import { type PlacedSite } from "../../src/gathering/forestSites";
import { readStandModel, spawnBirchGrove } from "../../src/forest/standTrees";
import { livingBirchTrunk } from "../../src/content/living-birch-shape";
import { swingReachPastBark } from "../../src/gathering/bite";
import {
    chopClip,
    chopSeconds,
    chopStrikeSeconds,
    isStrokeClip,
    treeFallSeconds,
    Material,
    readMaterialStack,
    NodeKind,
    nodeGathers,
    nodeHealth,
    pickClip,
    readHitDamage,
    readStrokePay,
    Tool,
} from "../../src/gathering/resources";
import { ChunkTrait, readNodeYield } from "../../src/gathering/chunks";
import { readStrokeRoll } from "../../src/gathering/yieldDraws";
import {
    findKeptPageScatter,
    keepPageScatter,
    readPageScatter,
} from "../../src/gathering/scatter";
import { isToolCarried } from "../../src/woodsman/toolCarry";
import { readClickCommand } from "../../src/gathering/SwingClick";
import { gameValley } from "../../src/lantern/valley";
import { interestRadius } from "../../src/room";
import { readTreeTotal } from "./treePays";

//  A swing over a real room, on the swinger's own page and on another
//  player's: the swinger's page plays the stroke from the press, as a
//  predicted step, and every page sees the one play the room keeps. The
//  room still judges the reach, the tool and the node at the strike.
//  test/gathering/gather.test.ts holds the swing's rules on one world.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

/** The first session's plot on the valley, and the marked tree 7 m off,
 *  as test/night/swingSite.room.test.ts stands them. */
const plot = { x: 0, z: 83 };
const treeId = "marked-tree:67:857";
/** The swinger's round trip, so her page runs a few ticks ahead of the
 *  room. */
const latencyMilliseconds = 400;
/** Each test opens a room on the valley and two pages: 40 to 52 s each at
 *  a load of 17 on 24 CPUs (2026-11-16), so a busier machine's run needs
 *  room past 120 s, as test/night/swingSite.room.test.ts gives its own. */
const roomTestMilliseconds = 400_000;

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** One upper-body play, the stroke's record, as a page's record held it. */
interface SeenPlay {
    name: string;
    plays: number;
    atSeconds: number;
}

/** Every distinct upper-body play the entity `find` names held after each
 *  of `page`'s steps, in order, a play taken back and the one after it
 *  among them. */
function watchPlays(page: TestPage, find: () => Entity | null | undefined) {
    const seen: SeenPlay[] = [];
    page.onStep(() => {
        const record = find()?.get(UpperBodyClipTrait);
        if (!record?.name) return;
        const last = seen.at(-1);
        if (
            last?.plays === record.plays &&
            last.atSeconds === record.atSeconds &&
            last.name === record.name
        )
            return;
        seen.push({
            name: record.name,
            plays: record.plays,
            atSeconds: record.atSeconds,
        });
    });
    return seen;
}

/** Each take `page` holds at each of its steps, from the first. */
function watchTakes(page: TestPage) {
    const heard: { source: TakeSource; count: number; by: Entity | null }[] =
        [];
    page.onStep(() => {
        for (const { source, count, by } of readHeldEvents(
            page.world,
            ItemsTakenEvent,
        ))
            heard.push({ source, count, by });
    });
    return heard;
}

/** The swings among `seen`. */
function listSwings(seen: readonly SeenPlay[]) {
    return seen.filter(({ name }) => isStrokeClip(name));
}

/** A room on the valley with Ada's page, her keeper standing 1.6 m short
 *  of a tree inside the line with the start kit's hatchet in hand, and
 *  Bea's page beside her, the tree's node standing whole within her
 *  stride before its first stroke. */
async function openTree(matches = ({ id }: PlacedSite) => id === treeId) {
    room = await startTestRoom({ game, scene: Valley });
    const opened = room;
    const [ada, bea] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds } },
        { name: "Bea" },
    ]);
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    const site = readPageScatter(ada.world)?.sites.find(matches);
    if (!site) throw new Error("No marked tree on Ada's page.");
    expect(site.kind).toBe(NodeKind.MarkedTree);
    const away = Math.hypot(site.x - plot.x, site.z - plot.z);
    const stand = {
        x: site.x + ((plot.x - site.x) / away) * 1.6,
        z: site.z + ((plot.z - site.z) / away) * 1.6,
    };
    await opened.runAuthoritativeSystem((step) =>
        teleport(step, keeper, {
            position: new Vector3(
                stand.x,
                readGroundHeight(step.world, stand.x, stand.z),
                stand.z,
            ),
        }),
    );
    //  A tree inside the line stands as a node once a keeper is within a
    //  stride of it, whole, before its first stroke.
    await opened.play(1);
    expect(
        findNodeEntity(opened.world, site.id)?.get(GatherNodeTrait)?.health,
    ).toBe(nodeHealth);
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    const equipped = sendCommand(
        ada.world,
        inventory.commands.select,
        { hotbarSlot: 2 },
        { entity: own },
    );
    expect((await opened.playUntil(equipped)).status).toBe("accepted");
    await opened.playUntil(
        () => isToolCarried(keeper, Tool.Axe) && isToolCarried(own, Tool.Axe),
        { maxSeconds: 5 },
    );
    //  To a room tick, so the next tick takes a step of every page.
    await opened.play(1);
    return { opened, ada, bea, keeper, own, site };
}

/** Sends Ada's swing at `site` through her own keeper, as her click on it
 *  and her press of its prompt do. */
function swingAt(ada: TestPage, own: Entity, site: PlacedSite) {
    return sendCommand(
        ada.world,
        gathering.commands.swing,
        {
            kind: site.kind,
            x: Math.round(site.x * 10),
            z: Math.round(site.z * 10),
        },
        { entity: own },
    );
}

/** Plays one tick of the room's clock, and with it each page's next step. */
const playTick = (opened: TestRoom) =>
    opened.play(1 / readTickRate(opened.world));

it(
    "plays the swing on the swinger's own page from the press's own tick, once, and every other page sees that one play whole",
    async () => {
        const { opened, ada, bea, keeper, own, site } = await openTree();
        const onAda = watchPlays(ada, () => own);
        const onBea = watchPlays(bea, () => bea.findPageEntity(keeper));
        const onRoom: SeenPlay[] = [];
        const takes = watchTakes(ada);
        const health = nodeHealth;
        const woodBefore = countItem(own, Material.Wood);

        const pressedAt = readGameSeconds(ada.world);
        const answer = swingAt(ada, own, site);
        await playTick(opened);
        //  Drawn from the press on Ada's page, before the room has heard it.
        const guessed = own.get(UpperBodyClipTrait);
        expect(guessed?.name).toBe(chopClip);
        expect(guessed?.atSeconds).toBeGreaterThanOrEqual(pressedAt);
        expect(guessed?.atSeconds).toBeLessThanOrEqual(
            pressedAt + 1 / readTickRate(opened.world) + 1e-4,
        );
        expect(isStrokeClip(keeper.get(UpperBodyClipTrait)?.name ?? "")).toBe(
            false,
        );

        expect((await opened.playUntil(answer)).status).toBe("accepted");
        const kept = keeper.get(UpperBodyClipTrait);
        onRoom.push({
            name: kept?.name ?? "",
            plays: kept?.plays ?? 0,
            atSeconds: kept?.atSeconds ?? 0,
        });
        //  The room's play is the page's guess: the same play at the same tick.
        expect(kept?.name).toBe(chopClip);
        expect(kept?.atSeconds).toBe(guessed?.atSeconds);
        expect(kept?.plays).toBe(guessed?.plays);
        //  The room judges the hit at the strike, after the press.
        expect(
            findNodeEntity(opened.world, treeId)?.get(GatherNodeTrait)?.health,
        ).toBe(health);
        const paidBefore =
            findNodeEntity(opened.world, treeId)?.get(GatherNodeTrait)
                ?.paidYield ?? 0;
        //  Standing, the stroke plays on his whole body too, and both plays
        //  cross the strike; the room lands one hit for the one stroke.
        expect(keeper.get(OneShotClipTrait)?.name).toBe(chopClip);
        await opened.play(chopSeconds + 0.5);
        const gather = nodeGathers[NodeKind.MarkedTree];
        const after =
            health - readHitDamage(gather, readGatherRate(keeper, gather));
        const node = findNodeEntity(opened.world, treeId);
        expect(node?.get(GatherNodeTrait)?.health).toBe(after);
        //  The stroke's share reaches the striker's bag on the striker's own
        //  page, and the take that tells it.
        if (!node) throw new Error("The room holds no node for the tree.");
        const paid = readStrokePay(
            gather,
            readNodeYield(opened.world, node),
            readStrokeTier(keeper, gather),
            paidBefore,
            after,
            readStrokeRoll(treeId, after),
        );
        expect(paid).toBeGreaterThan(0);
        await opened.playUntil(
            () => countItem(own, Material.Wood) - woodBefore === paid,
            { maxSeconds: 5 },
        );
        expect(countItem(own, Material.Wood) - woodBefore).toBe(paid);
        await opened.playUntil(() => takes.length > 0, { maxSeconds: 5 });
        expect(takes).toContainEqual({
            source: TakeSource.Stroke,
            count: paid,
            by: own,
        });

        expect(listSwings(onAda)).toEqual(onRoom);
        expect(listSwings(onBea)).toEqual(onRoom);
    },
    roomTestMilliseconds,
);

it(
    "says on the striker's own page why a full bag drops a stroke's share",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        //  Every free slot of the bag filled with ore.
        await opened.runAuthoritativeSystem((step) => {
            const stacks = keeper.get(InventoryTrait)?.stacks ?? [];
            for (let slot = 0; slot < stacks.length; slot++)
                if (!stacks[slot])
                    addItem(step, keeper, {
                        item: Material.Ore,
                        count: readMaterialStack(Material.Ore),
                    });
        });
        const answer = swingAt(ada, own, site);
        expect((await opened.playUntil(answer)).status).toBe("accepted");
        await opened.playUntil(
            () => own.get(GatherTrait)?.refusal === GatherRefusal.Dropped,
            { maxSeconds: 5 },
        );
        expect(own.get(GatherTrait)?.refusal).toBe(GatherRefusal.Dropped);
    },
    roomTestMilliseconds,
);

it(
    "predicts an outcrop's pick stroke on the swinger's own page before the page keeps its scatter, reading nothing of the room's",
    async () => {
        const { opened, ada, keeper, own } = await openTree();
        const scatter = findKeptPageScatter(ada.world);
        if (!scatter) throw new Error("Ada's page keeps no scatter.");
        const feet = own.get(TransformTrait)?.position;
        if (!feet) throw new Error("Ada's keeper stands nowhere.");
        const outcrop = scatter.sites
            .filter((site) => site.kind === NodeKind.OreOutcrop)
            .sort(
                (a, b) =>
                    Math.hypot(a.x - feet.x, a.z - feet.z) -
                    Math.hypot(b.x - feet.x, b.z - feet.z),
            )[0];
        if (!outcrop) throw new Error("No ore outcrop on Ada's page.");
        //  The pick in hand, beside the outcrop's face.
        await opened.runAuthoritativeSystem((step) =>
            addItem(step, keeper, { item: Tool.Pick, count: 1 }),
        );
        const slot = (keeper.get(InventoryTrait)?.stacks ?? []).findIndex(
            (stack) => stack?.item === Tool.Pick,
        );
        const away = Math.hypot(feet.x - outcrop.x, feet.z - outcrop.z);
        const out = mineralRockRadius + 0.4;
        const stand = {
            x: outcrop.x + ((feet.x - outcrop.x) / away) * out,
            z: outcrop.z + ((feet.z - outcrop.z) / away) * out,
        };
        await opened.runAuthoritativeSystem((step) =>
            teleport(step, keeper, {
                position: new Vector3(
                    stand.x,
                    readGroundHeight(step.world, stand.x, stand.z),
                    stand.z,
                ),
            }),
        );
        const equipped = sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: slot },
            { entity: own },
        );
        expect((await opened.playUntil(equipped)).status).toBe("accepted");
        await opened.playUntil(
            () =>
                isToolCarried(own, Tool.Pick) &&
                findNodeEntity(ada.world, outcrop.id)?.has(InteractTrait) ===
                    true,
            { maxSeconds: 10 },
        );
        //  As before the page's gathering lists its sites.
        keepPageScatter(ada.world, scatter)();
        expect(findKeptPageScatter(ada.world)).toBeUndefined();
        const answer = swingAt(ada, own, outcrop);
        await playTick(opened);
        expect(own.get(UpperBodyClipTrait)?.name).toBe(pickClip);
        expect((await opened.playUntil(answer)).status).toBe("accepted");
    },
    roomTestMilliseconds,
);

it(
    "takes back the stroke the swinger's page played where the room refuses the swing",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        const onAda = watchPlays(ada, () => own);

        //  The room takes the hatchet from his bag before the press reaches
        //  it, while Ada's page still holds it.
        const answer = swingAt(ada, own, site);
        await opened.runAuthoritativeSystem((step) =>
            removeItem(step, keeper, { item: Tool.Axe, count: 1 }),
        );
        await playTick(opened);
        expect(own.get(UpperBodyClipTrait)?.name).toBe(chopClip);

        const result = await opened.playUntil(answer);
        expect(result).toMatchObject({
            status: "refused",
            reason: GatherRefusal.NoTool,
        });
        await opened.play(0.5);
        //  Taken back on both slots; his upper body then puts away the
        //  hatchet the room took from his bag.
        expect(isStrokeClip(own.get(UpperBodyClipTrait)?.name ?? "")).toBe(
            false,
        );
        expect(isStrokeClip(own.get(OneShotClipTrait)?.name ?? "")).toBe(false);
        expect(isStrokeClip(keeper.get(UpperBodyClipTrait)?.name ?? "")).toBe(
            false,
        );
        //  Guessed once, taken back once, never played again.
        expect(listSwings(onAda)).toHaveLength(1);
    },
    roomTestMilliseconds,
);

it(
    "takes back the stroke where the room has the keeper out of the node's reach as the press lands",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        const answer = swingAt(ada, own, site);
        //  The room stands him back at the plot, 7 m off, before the press
        //  reaches it, while Ada's page still has him at the trunk.
        await opened.runAuthoritativeSystem((step) =>
            teleport(step, keeper, {
                position: new Vector3(
                    plot.x,
                    readGroundHeight(step.world, plot.x, plot.z),
                    plot.z,
                ),
            }),
        );
        await playTick(opened);
        expect(own.get(UpperBodyClipTrait)?.name).toBe(chopClip);
        const result = await opened.playUntil(answer);
        expect(result).toMatchObject({
            status: "refused",
            reason: GatherRefusal.OutOfReach,
        });
        await opened.play(0.5);
        expect(isStrokeClip(own.get(UpperBodyClipTrait)?.name ?? "")).toBe(
            false,
        );
    },
    roomTestMilliseconds,
);

it(
    "drops a second press mid-swing on the swinger's page and on the room, as a swing under way does",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        const onAda = watchPlays(ada, () => own);
        expect((await opened.playUntil(swingAt(ada, own, site))).status).toBe(
            "accepted",
        );
        const first = own.get(UpperBodyClipTrait);
        //  Before the strike, mid-swing.
        await opened.play(chopStrikeSeconds / 2);
        const again = swingAt(ada, own, site);
        await playTick(opened);
        expect(own.get(UpperBodyClipTrait)).toEqual(first);
        const result = await opened.playUntil(again);
        expect(result).toMatchObject({
            status: "refused",
            reason: GatherRefusal.Swinging,
        });
        expect(keeper.get(UpperBodyClipTrait)?.plays).toBe(first?.plays);
        expect(listSwings(onAda)).toHaveLength(1);
    },
    roomTestMilliseconds,
);

it(
    "leaves the visible stroke in place when the room refuses a click one step early",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        const onAda = watchPlays(ada, () => own);
        expect((await opened.playUntil(swingAt(ada, own, site))).status).toBe(
            "accepted",
        );
        const end = keeper.get(GatherTrait)?.swingEndAtSeconds;
        if (end == null) throw new Error("The room has no swing timer.");
        const stepSeconds = 1 / readTickRate(ada.world);
        await opened.playUntil(
            () => readSecondsUntil(ada.world, end) <= stepSeconds,
        );
        expect(readSecondsUntil(ada.world, end)).toBe(stepSeconds);
        expect(readClickCommand(own, site)).toBe("swing");

        const first = own.get(UpperBodyClipTrait);
        expect(first?.name).toBe(chopClip);
        const clips = [first];
        const stopWatching = ada.onStep(() => {
            clips.push(own.get(UpperBodyClipTrait));
        });
        const result = await opened.playUntil(swingAt(ada, own, site));
        stopWatching();
        expect(result).toMatchObject({
            status: "refused",
            reason: GatherRefusal.Swinging,
        });
        expect(clips.length).toBeGreaterThan(1);
        expect(clips).toEqual(clips.map(() => first));
        expect(listSwings(onAda)).toHaveLength(1);
        expect(keeper.get(UpperBodyClipTrait)?.plays).toBe(first?.plays);
    },
    roomTestMilliseconds,
);

it(
    "takes one of two swings sent on one tick, as the interact key and a click together send them, on the swinger's page as on the room",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        const onAda = watchPlays(ada, () => own);
        const first = swingAt(ada, own, site);
        const second = swingAt(ada, own, site);
        await playTick(opened);
        const guessed = own.get(UpperBodyClipTrait);
        expect(guessed?.name).toBe(chopClip);
        expect((await opened.playUntil(first)).status).toBe("accepted");
        expect(await opened.playUntil(second)).toMatchObject({
            status: "refused",
            reason: GatherRefusal.Swinging,
        });
        expect(keeper.get(UpperBodyClipTrait)?.plays).toBe(guessed?.plays);
        await opened.play(0.3);
        expect(listSwings(onAda)).toEqual([
            {
                name: chopClip,
                plays: guessed?.plays,
                atSeconds: guessed?.atSeconds,
            },
        ]);
    },
    roomTestMilliseconds,
);

/** Seconds into its clip `record`'s play stands at `seconds`. */
function readSecondsIn(
    record: { start: number; atSeconds: number; speed: number },
    seconds: number,
) {
    return record.start + (seconds - record.atSeconds) * record.speed;
}

it(
    "holds the stroke's legs to its upper body's second, and leaves them on the gait once a step lets them go, on the room and on the swinger's page as she stops and starts three times in one stroke",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree();
        /** Ticks each world read his legs holding the stroke, letting it
         *  go, and holding it again after letting it go, and the largest
         *  gap between the two plays' seconds. */
        const watch = (
            read: () => Entity | null | undefined,
            world: () => number,
        ) => {
            const seen = { held: 0, let: 0, retaken: 0, gap: 0 };
            return {
                seen,
                check() {
                    const body = read();
                    const upper = body?.get(UpperBodyClipTrait);
                    const legs = body?.get(OneShotClipTrait);
                    if (!upper || !isStrokeClip(upper.name)) return;
                    if (!legs || legs.name !== upper.name) {
                        seen.let++;
                        return;
                    }
                    if (seen.let > 0) seen.retaken++;
                    seen.held++;
                    seen.gap = Math.max(
                        seen.gap,
                        Math.abs(
                            readSecondsIn(legs, world()) -
                                readSecondsIn(upper, world()),
                        ),
                    );
                },
            };
        };
        const onAda = watch(
            () => own,
            () => readGameSeconds(ada.world),
        );
        const onRoom = watch(
            () => keeper,
            () => readGameSeconds(opened.world),
        );
        ada.onStep(() => onAda.check());
        expect((await opened.playUntil(swingAt(ada, own, site))).status).toBe(
            "accepted",
        );
        for (let stop = 0; stop < 3; stop++) {
            holdInput(ada, characters.inputs.move, { x: 1, y: 0 });
            for (let tick = 0; tick < 3; tick++) {
                await playTick(opened);
                onRoom.check();
            }
            holdInput(ada, characters.inputs.move, { x: 0, y: 0 });
            for (let tick = 0; tick < 12; tick++) {
                await playTick(opened);
                onRoom.check();
            }
        }
        for (const { seen } of [onAda, onRoom]) {
            expect(seen.held).toBeGreaterThan(0);
            expect(seen.let).toBeGreaterThan(0);
            expect(seen.retaken).toBe(0);
            expect(seen.gap).toBeLessThan(1e-6);
        }
    },
    roomTestMilliseconds,
);

it(
    "starts Deep plain trees on the first swing and pays each its own wood on either side of the wedge",
    async () => {
        const { opened, ada, bea, keeper, own, site } = await openTree(
            ({ kind, x, z }) =>
                kind === NodeKind.MarkedTree &&
                readBand(x, z) === Band.Fourth &&
                isInWedge(x, z),
        );
        const outside = readPageScatter(ada.world)?.sites.find(
            ({ kind, x, z }) =>
                kind === NodeKind.MarkedTree &&
                readBand(x, z) === Band.Fourth &&
                !isInWedge(x, z),
        );
        if (!outside) throw new Error("No plain tree outside the wedge.");
        for (const trunk of [site, outside]) {
            const before = countItem(keeper, Material.Wood);
            const stand = { x: trunk.x + 1.5, z: trunk.z };
            await opened.runAuthoritativeSystem((step) =>
                teleport(step, keeper, {
                    position: new Vector3(
                        stand.x,
                        readGroundHeight(step.world, stand.x, stand.z),
                        stand.z,
                    ),
                }),
            );
            await opened.play(1);
            expect(
                findNodeEntity(opened.world, trunk.id)?.get(GatherNodeTrait)
                    ?.health,
            ).toBe(nodeHealth);
            expect(readFelledTrees(bea.world)).not.toContain(trunk.id);
            const answer = swingAt(ada, own, trunk);
            expect((await opened.playUntil(answer)).status).toBe("accepted");
            await opened.play(chopSeconds + 0.5);
            const node = findNodeEntity(opened.world, trunk.id);
            if (!node)
                throw new Error("The first swing did not create a node.");
            expect(node.get(GatherNodeTrait)?.health).toBe(nodeHealth - 3);
            expect(readNodeYield(opened.world, node)).toBe(
                readTreeTotal(trunk.id),
            );
            //  The first axe's other seven strokes.
            for (let hit = 0; hit < 7; hit++) {
                expect(
                    (await opened.playUntil(swingAt(ada, own, trunk))).status,
                ).toBe("accepted");
                await opened.play(chopSeconds + 0.5);
            }
            expect(readFelledTrees(opened.world)).toContain(trunk.id);
            await opened.play(treeFallSeconds + 0.25);
            expect(readFelledTrees(bea.world)).toContain(trunk.id);
            const chunks = [...opened.world.query(ChunkTrait)].filter(
                (chunk) => chunk.get(ChunkTrait)?.material === Material.Wood,
            );
            for (const chunk of chunks) {
                const at = chunk.get(TransformTrait)?.position;
                if (!at) throw new Error("A Wood chunk has no position.");
                await opened.runAuthoritativeSystem((step) =>
                    teleport(step, keeper, {
                        position: new Vector3(at.x, at.y, at.z),
                    }),
                );
                await opened.play(0.25);
            }
            expect(countItem(keeper, Material.Wood) - before).toBe(
                readTreeTotal(trunk.id),
            );

            await opened.runAuthoritativeSystem((step) => {
                for (const dawn of [false, true, false, true, false])
                    renewAtDawn(step, step.world, dawn);
                teleport(step, keeper, {
                    position: new Vector3(
                        stand.x,
                        readGroundHeight(step.world, stand.x, stand.z),
                        stand.z,
                    ),
                });
            });
            await opened.play(1);
            expect(readFelledTrees(opened.world)).not.toContain(trunk.id);
            expect(readFelledTrees(bea.world)).not.toContain(trunk.id);
            const next = swingAt(ada, own, trunk);
            expect((await opened.playUntil(next)).status).toBe("accepted");
            await opened.play(chopSeconds + 0.5);
            expect(
                findNodeEntity(opened.world, trunk.id)?.get(GatherNodeTrait)
                    ?.health,
            ).toBe(nodeHealth - 3);
        }
    },
    roomTestMilliseconds,
);

it(
    "updates surviving stump ledgers while quiet pages keep their snapshot",
    async () => {
        const { opened, ada, keeper, site } = await openTree();
        const sites = readPageScatter(ada.world)?.sites;
        const whole = sites?.find(({ kind }) => kind === NodeKind.Blackwood);
        if (!whole) throw new Error("The Valley has no Blackwood to stream.");
        // Only whole trees may enter and leave the page's interest during
        // the travel between the spawn and the Blackwood.
        const clearOf = [gameValley.spawn, whole];
        const seeded = sites
            ?.filter(
                ({ id, kind, x, z }) =>
                    id !== site.id &&
                    fellable.has(kind) &&
                    clearOf.every(
                        (at) =>
                            Math.hypot(x - at.x, z - at.z) > interestRadius * 2,
                    ),
            )
            .slice(0, 8_200);
        if (!seeded || seeded.length !== 8_200)
            throw new Error("The Valley has no 8,200-tree restore fixture.");
        const nodes = seeded.map(({ id: siteId, kind }, index) => ({
            siteId,
            kind,
            health: 0,
            dawnsLeft: index % 2 === 0 ? 1 : 2,
        }));
        await opened.runAuthoritativeSystem((step) =>
            nodeStateSave.restore(
                { world: step.world, writer: step },
                { nodes },
            ),
        );
        await opened.play(1);
        const partitions = [...opened.world.query(FelledTreeLedgerTrait)];
        expect(partitions).toHaveLength(2);
        const remote = await opened.joinPage({ name: "Cy" });
        await opened.play(1);
        expect(readFelledTrees(remote.world)).toHaveLength(8_200);
        const quiet = listFelled(remote.world);
        await opened.play(1);
        expect(listFelled(remote.world)).toBe(quiet);

        const [observer] = readControlled(opened.world, remote.player);
        const spawnAt = observer?.get(TransformTrait)?.position;
        if (!observer || !spawnAt)
            throw new Error("Cy has no keeper at the spawn.");
        const spawn = new Vector3(spawnAt.x, spawnAt.y, spawnAt.z);
        expect(findNodeEntity(remote.world, whole.id)).toBeUndefined();
        await opened.runAuthoritativeSystem((step) =>
            teleport(step, observer, {
                position: new Vector3(
                    whole.x + 2,
                    readGroundHeight(step.world, whole.x + 2, whole.z),
                    whole.z,
                ),
            }),
        );
        await opened.playUntil(
            () => findNodeEntity(remote.world, whole.id) !== undefined,
            { maxSeconds: 4 },
        );
        expect(
            findNodeEntity(remote.world, whole.id)?.get(GatherNodeTrait)
                ?.health,
        ).toBe(nodeHealth);
        expect(listFelled(remote.world)).toBe(quiet);
        await opened.runAuthoritativeSystem((step) =>
            teleport(step, observer, { position: spawn }),
        );
        await opened.playUntil(
            () => findNodeEntity(remote.world, whole.id) === undefined,
            { maxSeconds: 4 },
        );
        expect(listFelled(remote.world)).toBe(quiet);

        await opened.runAuthoritativeSystem((step) => {
            renewAtDawn(step, step.world, false);
            renewAtDawn(step, step.world, true);
        });
        await opened.play(1);
        const afterDawn = new Set(readFelledTrees(remote.world));
        expect(afterDawn.size).toBe(4_100);
        expect(
            nodes.every(
                ({ siteId, dawnsLeft }) =>
                    afterDawn.has(siteId) === (dawnsLeft === 2),
            ),
        ).toBe(true);
        expect(partitions.every((entity) => entity.isAlive())).toBe(true);

        await opened.runAuthoritativeSystem((step) => {
            const found = findOrSpawnNode(step, site.id, keeper);
            if (typeof found === "string")
                throw new Error(`The room refused the fresh trunk: ${found}.`);
            writeNodeState(step, step.world, found.node, {
                health: 0,
                dawnsLeft: 2,
            });
        });
        await opened.play(1);
        expect(readFelledTrees(remote.world)).toHaveLength(4_101);
        expect(
            listFelled(remote.world).some(({ site: id }) => id === site.id),
        ).toBe(true);
        expect(partitions.every((entity) => entity.isAlive())).toBe(true);
    },
    roomTestMilliseconds,
);

it(
    "strikes a spawn grove birch from either side at the edge of its swing's reach, paying Wood",
    async () => {
        const { opened, ada, keeper, own, site } = await openTree(
            ({ kind, tree, x, z }) =>
                kind === NodeKind.MarkedTree &&
                tree?.isBirch === true &&
                Math.hypot(x - spawnBirchGrove.x, z - spawnBirchGrove.z) <
                    spawnBirchGrove.radius,
        );
        //  Just inside the swing's reach past the exported bark, on opposite
        //  sides: the birch's axis stands on its placement at the chop, so
        //  both blades meet it.
        const [scale] = readStandModel({
            ...site.tree!,
            x: site.x,
            z: site.z,
        }).scale;
        const away =
            livingBirchTrunk.shape.radius * scale + swingReachPastBark - 0.03;
        let before = countItem(own, Material.Wood);
        let health = nodeHealth;
        for (const side of [1, -1]) {
            const stand = { x: site.x + side * away, z: site.z };
            await opened.runAuthoritativeSystem((step) =>
                teleport(step, keeper, {
                    position: new Vector3(
                        stand.x,
                        readGroundHeight(step.world, stand.x, stand.z),
                        stand.z,
                    ),
                }),
            );
            await opened.play(1);
            expect(
                (await opened.playUntil(swingAt(ada, own, site))).status,
            ).toBe("accepted");
            await opened.play(chopSeconds + 0.5);
            const node = findNodeEntity(opened.world, site.id);
            const now = node?.get(GatherNodeTrait)?.health ?? health;
            expect(now).toBeLessThan(health);
            health = now;
            //  Each strike pays its share of Wood before the next.
            await opened.playUntil(
                () => countItem(own, Material.Wood) > before,
                { maxSeconds: 5 },
            );
            expect(countItem(own, Material.Wood)).toBeGreaterThan(before);
            before = countItem(own, Material.Wood);
        }
    },
    roomTestMilliseconds,
);
