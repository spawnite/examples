// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    readTickRate,
    readTrait,
    sendCommand,
    teleport,
    TransformTrait,
    UpperBodyClipTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { inventory } from "@spawnite/engine/inventory";
import { game } from "../../src/game";
import { Valley } from "../../src/scenes/Valley";
import { readGroundHeight } from "../../src/night/ground";
import { isChoppedTrunk } from "../../src/gathering/bite";
import { gathering } from "../../src/gathering/gathering.plugin";
import { GatherTrait, StrokeTargetTrait } from "../../src/gathering/gather";
import { findNodeEntity } from "../../src/gathering/nodes";
import { type PlacedSite } from "../../src/gathering/forestSites";
import {
    chopRecoverySeconds,
    chopSeconds,
    Tool,
} from "../../src/gathering/resources";
import { isSiteAimable, readPageScatter } from "../../src/gathering/scatter";
import { isToolCarried } from "../../src/woodsman/toolCarry";
import {
    findAimedSite,
    readBittenSite,
    readStrokeNode,
} from "../../src/woodsman/chopWarp";

//  The chop's warp turns the keeper to the node he aimed at from the
//  stroke's first frame on his own page, where two trees stand in his
//  reach and the aimed one is the farther: the stroke's target his page
//  writes on the press is the room's, and every other page reads it.
//  test/woodsman/chopWarp.test.ts holds the choice of node on its own.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

/** The first session's plot on the valley, as
 *  test/gathering/gather.room.test.ts stands it. */
const plot = { x: 0, z: 83 };
/** The swinger's round trip, so the room's answer reaches her page a few
 *  ticks after the press. */
const latencyMilliseconds = 400;
/** A room on the valley with two pages: 40 to 52 s at a load of 17 on 24
 *  CPUs (2026-11-16), as test/gathering/gather.room.test.ts gives its own. */
const roomTestMilliseconds = 400_000;

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Whether `at` stands at `site` as the stream carries a place: rounded
 *  to 0.1 mm, then to 1 mm, so within 0.55 mm on each axis. */
const isAtSite = (at: { x: number; z: number } | undefined, site: PlacedSite) =>
    !!at &&
    Math.abs(at.x - site.x) <= 0.00055 &&
    Math.abs(at.z - site.z) <= 0.00055;

/** `keeper`'s stroke target, undefined where he holds none. */
const readStrokeTarget = (keeper: Entity | undefined) =>
    keeper && readTrait(keeper, StrokeTargetTrait);

/** A place on the ground within reach of both `far` and `near`, nearer
 *  `near` by at least 0.3 m; undefined where none is. */
function findStandBetween(
    readHeight: (x: number, z: number) => number,
    far: PlacedSite,
    near: PlacedSite,
) {
    for (let along = 0.5; along <= 0.9; along += 0.05)
        for (let aside = -1; aside <= 1; aside += 0.25) {
            const dx = near.x - far.x;
            const dz = near.z - far.z;
            const length = Math.hypot(dx, dz);
            const x = far.x + dx * along - (dz / length) * aside;
            const z = far.z + dz * along + (dx / length) * aside;
            const at = new Vector3(x, readHeight(x, z), z);
            const toFar = Math.hypot(x - far.x, z - far.z);
            const toNear = Math.hypot(x - near.x, z - near.z);
            if (
                toNear < toFar - 0.3 &&
                toNear > 0.8 &&
                isSiteAimable(at, far) &&
                isSiteAimable(at, near)
            )
                return at;
        }
    return undefined;
}

it(
    "names the farther tree he aimed at from the press on his own page, as the room does, and on every other page",
    async () => {
        //  At 30 ticks a second, where a tick's seconds round in the
        //  stream's 4 decimals, so a watcher's page reads the records
        //  rounded.
        room = await startTestRoom({ game, scene: Valley, tickRate: 30 });
        const opened = room;
        const [ada, bea] = await opened.joinPages([
            { name: "Ada", link: { latencyMilliseconds } },
            { name: "Bea" },
        ]);
        const [keeper] = readControlled(opened.world, ada.player);
        if (!keeper) throw new Error("Ada's page has no keeper.");
        const sites = readPageScatter(ada.world)?.sites ?? [];
        //  Two trunks 1.6 to 3.2 m apart, the nearest such pair to the plot,
        //  the farther from his stand the one he aims at.
        const trees = sites
            .filter((site) => isChoppedTrunk(site.kind))
            .sort(
                (a, b) =>
                    Math.hypot(a.x - plot.x, a.z - plot.z) -
                    Math.hypot(b.x - plot.x, b.z - plot.z),
            )
            .slice(0, 400);
        const pair = trees
            .flatMap((far) =>
                trees
                    .filter((near) => {
                        const apart = Math.hypot(
                            near.x - far.x,
                            near.z - far.z,
                        );
                        return near !== far && apart > 1.6 && apart < 3.2;
                    })
                    .map((near) => ({ far, near })),
            )
            .find(({ far, near }) =>
                findStandBetween(
                    (x, z) => readGroundHeight(opened.world, x, z),
                    far,
                    near,
                ),
            );
        if (!pair)
            throw new Error(
                `No two of the ${trees.length} trunks nearest the plot stand in one reach.`,
            );
        const { far, near } = pair;
        const stand = findStandBetween(
            (x, z) => readGroundHeight(opened.world, x, z),
            far,
            near,
        );
        if (!stand) throw new Error("The pair's stand went.");
        //  Away from every keeper the tree stands as its site alone, so the
        //  stroke's node reads the site's place.
        expect(findNodeEntity(ada.world, far.id)).toBeUndefined();
        const unstood = readStrokeNode(ada.world, far.id);
        expect([unstood?.position.x, unstood?.position.z]).toEqual([
            far.x,
            far.z,
        ]);
        //  Bea's keeper stands 3 m off, so her page holds his.
        const [watcher] = readControlled(opened.world, bea.player);
        if (!watcher) throw new Error("Bea's page has no keeper.");
        const beside = { x: stand.x + 3, z: stand.z };
        await opened.runAuthoritativeSystem((step) => {
            teleport(step, keeper, { position: stand });
            teleport(step, watcher, {
                position: new Vector3(
                    beside.x,
                    readGroundHeight(step.world, beside.x, beside.z),
                    beside.z,
                ),
            });
        });
        await opened.play(1);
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
            () =>
                isToolCarried(keeper, Tool.Axe) && isToolCarried(own, Tool.Axe),
            { maxSeconds: 5 },
        );
        await opened.play(1);

        const pressedAt = readGameSeconds(ada.world);
        const answer = sendCommand(
            ada.world,
            gathering.commands.swing,
            {
                kind: far.kind,
                x: Math.round(far.x * 10),
                z: Math.round(far.z * 10),
            },
            { entity: own },
        );
        await opened.play(1 / readTickRate(opened.world));
        //  On the press's tick, before the room has heard it: the swing's
        //  record names no node yet, and the stroke's target does.
        expect(own.get(GatherTrait)?.node ?? null).toBeNull();
        const guessed = readStrokeTarget(own);
        expect(guessed?.siteId).toBe(far.id);
        const play = own.get(UpperBodyClipTrait);
        if (!play?.name) throw new Error("Ada's page played no stroke.");
        expect(guessed?.swingStartAtSeconds).toBeGreaterThanOrEqual(pressedAt);
        const aimed = findAimedSite(
            guessed ? [guessed] : [],
            play,
            readTickRate(ada.world),
        );
        const site = readBittenSite(null, aimed, () => near.id);
        expect(site).toBe(far.id);
        //  Within a stride of him the room stands the tree's node before the
        //  swing, where its site stood: the stroke reads the node's own place,
        //  so its turn moves nothing.
        const stood = findNodeEntity(ada.world, far.id)?.get(TransformTrait);
        expect(stood).toBeDefined();
        const read = readStrokeNode(ada.world, far.id)?.position;
        expect([read?.x, read?.z]).toEqual([
            stood?.position.x,
            stood?.position.z,
        ]);
        expect(isAtSite(read, far)).toBe(true);

        expect((await opened.playUntil(answer)).status).toBe("accepted");
        //  The room's target is the page's guess, the same swing.
        expect(readStrokeTarget(keeper)).toEqual(guessed);
        const watched = () => bea.findPageEntity(keeper) ?? undefined;
        await opened.playUntil(
            () => readStrokeTarget(watched())?.siteId === far.id,
            { maxSeconds: 5 },
        );
        const seen = readStrokeTarget(watched());
        expect(seen?.siteId).toBe(far.id);
        //  The watcher's page matches the target to the play it draws, both
        //  as its stream rounded them.
        const seenPlay = watched()?.get(UpperBodyClipTrait);
        await opened.playUntil(
            () => watched()?.get(UpperBodyClipTrait)?.name === play.name,
            { maxSeconds: 5 },
        );
        expect(
            findAimedSite(
                seen ? [seen] : [],
                watched()?.get(UpperBodyClipTrait) ?? seenPlay,
                readTickRate(bea.world),
            ),
        ).toBe(far.id);
        //  The struck node still stands where its site did, so the warp's
        //  turn moves nothing.
        expect(isAtSite(readStrokeNode(ada.world, far.id)?.position, far)).toBe(
            true,
        );

        //  A swing at the air names nothing, on her page and the room.
        //  Past the stroke and its recovery, so the press starts a swing.
        await opened.play(chopSeconds + chopRecoverySeconds + 0.5);
        const free = sendCommand(
            ada.world,
            gathering.commands.swingFree,
            {},
            { entity: own },
        );
        await opened.play(1 / readTickRate(opened.world));
        expect(readStrokeTarget(own)?.siteId).toBe("");
        expect((await opened.playUntil(free)).status).toBe("accepted");
        expect(readStrokeTarget(keeper)?.siteId).toBe("");
    },
    roomTestMilliseconds,
);
