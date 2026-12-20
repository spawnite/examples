// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { Ray, Vector3 } from "three";
import {
    createGroundSurface,
    GroundTrait,
    InteractTrait,
    readControlled,
    readTrait,
    requireHeightfieldSurface,
    readLocalCharacter,
    sendCommand,
    teleport,
    UpperBodyClipTrait,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { countItem, inventory, readItem } from "@spawnite/engine/inventory";
import { heightfieldMapSchema } from "@spawnite/schema";
import { game } from "../../src/game";
import { Valley } from "../../src/scenes/Valley";
import { readGroundHeight } from "../../src/night/ground";
import { gathering } from "../../src/gathering/gathering.plugin";
import { GatherRefusal, readOwnRefusal } from "../../src/gathering/gather";
import { findNodeEntity, GatherNodeTrait } from "../../src/gathering/nodes";
import { refusalLines } from "../../src/gathering/GatheringNodes";
import {
    readClickCommand,
    readPressedSwing,
    sendFreeSwing,
} from "../../src/gathering/SwingClick";
import { writeTakenText } from "../../src/gathering/TakeResponses";
import { isInsideLine, readSiteId } from "../../src/gathering/bands";
import {
    readBarkRadius,
    type PlacedSite,
} from "../../src/gathering/forestSites";
import {
    chopClip,
    chopSeconds,
    Material,
    NodeKind,
    nodeHealth,
    Tool,
} from "../../src/gathering/resources";
import { readPageScatter } from "../../src/gathering/scatter";
import {
    findAimedSmallGrowth,
    keepSmallGrowth,
    listSmallGrowthSpots,
    refuseSmallGrowth,
    type SmallGrowthSpot,
} from "../../src/gathering/smallGrowth";
import { fullGrownTrees, readStandModel } from "../../src/forest/standTrees";
import { plantForest, smallGrowth } from "../../src/forest/forestPlanting";
import { scenicStub } from "../../src/deep/scenicStub";
import { isBeforeFullSmoke } from "../../src/border/darkSteps";
import { forestEdge } from "../../src/maps/forestEdgeBiome";
import { gameValley } from "../../src/lantern/valley";
import { isToolCarried } from "../../src/woodsman/toolCarry";
import valleyMap from "../../src/maps/valley.json";

//  The valley's harvest rule, case by case over one real room: every
//  full-grown tree takes its first axe hit and names its wood, every kind of
//  small growth and the low stub refuse on the swing, and the Pine and a
//  tree past the full smoke are scenery no swing reaches.
//  test/gathering/gather.room.test.ts holds the swing's own rules.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

/** The first session's plot on the valley, which every case stands near. */
const plot = { x: 0, z: 83 };
/** One room with one page, and eleven swings: about 60 s at a load of 20
 *  on 16 CPUs, so a busier machine's run needs room past it. */
const roomTestMilliseconds = 600_000;
/** Metres over the feet, and behind them, the follow camera's eye
 *  stands, which the crosshair's ray starts from. */
const eye = { rise: 1.8, back: 4 };

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

const surface = requireHeightfieldSurface(
    createGroundSurface(heightfieldMapSchema.parse(valleyMap)),
);

/** The point `away` metres from `target` toward the plot, where the
 *  keeper stands for its case. */
function standBeside(target: { x: number; z: number }, away: number) {
    const along = Math.hypot(plot.x - target.x, plot.z - target.z);
    return {
        x: target.x + ((plot.x - target.x) / along) * away,
        z: target.z + ((plot.z - target.z) / along) * away,
    };
}

/** The crosshair's ray from the camera behind a keeper standing at
 *  `stand`, through `rise` metres over `target`'s foot. */
function aimFrom(
    stand: { x: number; z: number },
    target: { x: number; y: number; z: number },
    rise: number,
) {
    const along = Math.hypot(stand.x - target.x, stand.z - target.z);
    const back = {
        x: stand.x + ((stand.x - target.x) / along) * eye.back,
        z: stand.z + ((stand.z - target.z) / along) * eye.back,
    };
    const from = new Vector3(
        back.x,
        surface.readHeightAt(stand) + eye.rise,
        back.z,
    );
    const toward = new Vector3(target.x, target.y + rise, target.z)
        .sub(from)
        .normalize();
    return new Ray(from, toward);
}

/** Whether `world` holds the node of `site` with its Interact, whose
 *  prompt the page draws on the trunk. */
const isPrompting = (world: World, site: string) =>
    world
        .query(GatherNodeTrait)
        .some(
            (entity) =>
                entity.get(GatherNodeTrait)?.siteId === site &&
                entity.has(InteractTrait),
        );

/** The full-grown tree of `model` inside the line nearest the plot. */
function findFullGrown(sites: readonly PlacedSite[], model: string) {
    let best: PlacedSite | undefined;
    for (const site of sites) {
        if (!site.tree || !isInsideLine(site.x, site.z)) continue;
        if (
            readStandModel({ ...site.tree, x: site.x, z: site.z }).name !==
            model
        )
            continue;
        if (
            !best ||
            Math.hypot(site.x - plot.x, site.z - plot.z) <
                Math.hypot(best.x - plot.x, best.z - plot.z)
        )
            best = site;
    }
    return best;
}

/** The small growth of `model` nearest the plot. */
function findGrowth(spots: readonly SmallGrowthSpot[], model: string) {
    let best: SmallGrowthSpot | undefined;
    for (const spot of spots)
        if (
            spot.name === model &&
            (!best ||
                Math.hypot(spot.x - plot.x, spot.z - plot.z) <
                    Math.hypot(best.x - plot.x, best.z - plot.z))
        )
            best = spot;
    return best;
}

/** A tree of the stand past the full smoke, which no player reaches. */
function findPastSmoke() {
    const half = surface.size / 2;
    const inMap = (x: number, z: number) =>
        Math.abs(x) < half - 1 && Math.abs(z) < half - 1;
    const ground = {
        readHeight: (x: number, z: number) => surface.readHeightAt({ x, z }),
        readSlope: (x: number, z: number) => surface.readSlopeAt({ x, z }),
        half,
    };
    return forestEdge
        .listStand(ground, half * Math.SQRT2, inMap)
        .find(
            ({ x, z }) => inMap(x, z) && !isBeforeFullSmoke(gameValley, x, z),
        );
}

it(
    "fells every full-grown tree with its wood named, refuses each kind of small growth and the low stub, and leaves the Pine and the trees past the smoke as scenery",
    async () => {
        room = await startTestRoom({ game, scene: Valley });
        const opened = room;
        const [ada] = await opened.joinPages([{ name: "Ada" }]);
        const [keeper] = readControlled(opened.world, ada.player);
        const own = readLocalCharacter(ada.world);
        if (!keeper || !own) throw new Error("Ada's page has no keeper.");
        const sites = readPageScatter(ada.world)?.sites ?? [];
        expect(sites.length).toBeGreaterThan(10_000);
        //  The page keeps the small growth its dressing draws, as
        //  `ForestDressing` keeps it from its planting.
        const ground = opened.world.query(GroundTrait)[0];
        const planted = plantForest(
            requireHeightfieldSurface(readTrait(ground, GroundTrait)!.surface),
        );
        const spots = listSmallGrowthSpots(planted.lists);
        const release = keepSmallGrowth(ada.world, spots);
        const equipped = sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 2 },
            { entity: own },
        );
        expect((await opened.playUntil(equipped)).status).toBe("accepted");
        await opened.playUntil(
            () =>
                isToolCarried(keeper, Tool.Axe) && isToolCarried(own, Tool.Axe),
            { maxSeconds: 5 },
        );
        const standAt = async (at: { x: number; z: number }) => {
            await opened.runAuthoritativeSystem((step) =>
                teleport(step, keeper, {
                    position: new Vector3(
                        at.x,
                        readGroundHeight(step.world, at.x, at.z),
                        at.z,
                    ),
                }),
            );
            await opened.play(0.5);
        };
        const swingAt = (site: Pick<PlacedSite, "kind" | "x" | "z">) =>
            sendCommand(
                ada.world,
                gathering.commands.swing,
                {
                    kind: site.kind,
                    x: Math.round(site.x * 10),
                    z: Math.round(site.z * 10),
                },
                { entity: own },
            );

        const woodName = readItem(Material.Wood).displayName;
        expect(woodName).toBeTruthy();
        //  Every full-grown tree, the trial stand's birch among them,
        //  takes its first hit through the room's plain path: its gain line
        //  names the item it gives.
        expect([...fullGrownTrees].sort()).toEqual([
            "living-birch-leafed",
            "spruce-old-a-v2",
            "spruce-old-b-v2",
            "spruce-old-c-v2",
            "spruce-old-d-v2",
            "spruce-valley-a-v2",
            "spruce-valley-b-v2",
        ]);
        for (const model of fullGrownTrees) {
            const site = findFullGrown(sites, model);
            if (!site) throw new Error(`No full-grown ${model} stands.`);
            expect(site.struckFirst, model).toBeDefined();
            //  The item's own name, as the bag says it.
            expect(writeTakenText(Material.Wood, 1), model).toBe(
                `+1 ${woodName}`,
            );
            await standAt(standBeside(site, readBarkRadius(site) + 1));
            //  Aimed at before any swing, the trunk holds its prompt on the
            //  keeper's page, as every node within reach does.
            await opened.playUntil(() => isPrompting(ada.world, site.id), {
                maxSeconds: 2,
            });
            expect(isPrompting(ada.world, site.id), model).toBe(true);
            expect(readClickCommand(own, site), model).toBe("swing");
            const wood = countItem(own, Material.Wood);
            const answer = swingAt(site);
            expect((await opened.playUntil(answer)).status, model).toBe(
                "accepted",
            );
            await opened.play(chopSeconds + 0.3);
            expect(
                findNodeEntity(opened.world, site.id)?.get(GatherNodeTrait)
                    ?.health,
                model,
            ).toBeLessThan(nodeHealth);
            await opened.playUntil(() => countItem(own, Material.Wood) > wood, {
                maxSeconds: 5,
            });
        }

        //  Every kind of small growth, and the low stub, refuses on the
        //  swing: the stroke plays, nothing is taken, no node stands, and
        //  the player's own page says the tree is too small to fell.
        expect([...smallGrowth].sort()).toEqual([
            "spruce-young-b-v2",
            "spruce-young-c-v2",
        ]);
        expect(refusalLines[GatherRefusal.SmallGrowth]).toBe(
            "Too small to fell",
        );
        const stubY = surface.readHeightAt(scenicStub);
        const refusing = [
            ...smallGrowth.map((model) => {
                const spot = findGrowth(spots, model);
                if (!spot) throw new Error(`No ${model} stands.`);
                return { name: model, spot, rise: spot.height * 0.6 };
            }),
            {
                name: "the low stub",
                spot: { ...scenicStub, y: stubY },
                rise: scenicStub.height * 0.6,
            },
        ];
        for (const { name, spot, rise } of refusing) {
            const stand = standBeside(spot, 1);
            await standAt(stand);
            const ray = aimFrom(stand, spot, rise);
            //  The axe's aim meets this very plant, and the press takes it
            //  as a swing at the air that remembers it.
            const aimed = findAimedSmallGrowth(ada.world, ray, own);
            expect(aimed?.spot, name).toMatchObject({ x: spot.x, z: spot.z });
            if (!aimed) throw new Error(`No aim at ${name}.`);
            const press = readPressedSwing(own, { growth: aimed.spot }, null);
            expect(press.command, name).toBe("swingFree");
            const wood = countItem(own, Material.Wood);
            const answer = sendFreeSwing(ada.world, own, press.growth);
            expect((await opened.playUntil(answer)).status, name).toBe(
                "accepted",
            );
            expect(own.get(UpperBodyClipTrait)?.name, name).toBe(chopClip);
            await opened.play(chopSeconds + 0.3);
            //  At the stroke's strike the page answers the plant the press
            //  aimed at, wherever the camera turned since, and once.
            expect(refuseSmallGrowth(ada.world, own), name).toBe(aimed.spot);
            expect(readOwnRefusal(ada.world, own), name).toBe(
                GatherRefusal.SmallGrowth,
            );
            expect(refuseSmallGrowth(ada.world, own), name).toBeNull();
            expect(countItem(own, Material.Wood), name).toBe(wood);
            expect(
                findNodeEntity(
                    opened.world,
                    readSiteId(NodeKind.MarkedTree, spot.x, spot.z),
                ),
                name,
            ).toBeUndefined();
            //  A click crafted at its place is no node, and spawns none.
            const crafted = swingAt({ kind: NodeKind.MarkedTree, ...spot });
            expect((await opened.playUntil(crafted)).status, name).toBe(
                "refused",
            );
        }

        //  A press at the air remembers no plant, so its strike refuses
        //  nothing. Of presses sent before a step, up to the command's burst
        //  of ten, the axe takes the first and refuses the rest as busy, and
        //  the stroke's strike answers the first press's aim alone, in
        //  either order. The pick's aim never takes small growth.
        const last = refusing.at(-1);
        if (!last) throw new Error("No small growth was tried.");
        const strikeAfter = async (...aims: (SmallGrowthSpot | null)[]) => {
            const answers = aims.map((aim) =>
                sendFreeSwing(ada.world, own, aim),
            );
            const settled = [];
            for (const answer of answers)
                settled.push((await opened.playUntil(answer)).status);
            expect(settled).toEqual(
                answers.map((_, index) => (index ? "refused" : "accepted")),
            );
            await opened.play(chopSeconds + 0.3);
            return refuseSmallGrowth(ada.world, own);
        };
        const young = refusing[0].spot as SmallGrowthSpot;
        const burst = (first: SmallGrowthSpot | null, rest: SmallGrowthSpot) =>
            strikeAfter(first, ...Array.from({ length: 9 }, () => rest));
        await standAt(standBeside(young, 1));
        expect(readPressedSwing(own, null, null).command).toBe("swingFree");
        expect(await strikeAfter(null)).toBeNull();
        expect(await strikeAfter(young, null)).toBe(young);
        expect(await strikeAfter(null, young)).toBeNull();
        expect(await burst(young, last.spot as SmallGrowthSpot)).toBe(young);
        expect(await burst(null, young)).toBeNull();
        const picked = sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 3 },
            { entity: own },
        );
        expect((await opened.playUntil(picked)).status).toBe("accepted");
        await opened.playUntil(() => isToolCarried(own, Tool.Pick), {
            maxSeconds: 5,
        });
        const lastStand = standBeside(last.spot, 1);
        await standAt(lastStand);
        expect(
            findAimedSmallGrowth(
                ada.world,
                aimFrom(lastStand, last.spot, last.rise),
                own,
            ),
        ).toBeNull();

        //  The Pine never chops, and a tree past the full smoke is
        //  scenery: no site stands at either, and a crafted swing is no
        //  node.
        const pastSmoke = findPastSmoke();
        if (!pastSmoke) throw new Error("No tree stands past the smoke.");
        const scenery = [
            { name: "the Pine", at: gameValley.pine },
            { name: "a tree past the smoke", at: pastSmoke },
        ];
        for (const { name, at } of scenery) {
            const id = readSiteId(NodeKind.MarkedTree, at.x, at.z);
            expect(
                sites.some((site) => site.id === id),
                name,
            ).toBe(false);
            const crafted = swingAt({ kind: NodeKind.MarkedTree, ...at });
            const result = await opened.playUntil(crafted);
            expect(result.status, name).toBe("refused");
            expect(findNodeEntity(opened.world, id), name).toBeUndefined();
        }
        release();
    },
    roomTestMilliseconds,
);
