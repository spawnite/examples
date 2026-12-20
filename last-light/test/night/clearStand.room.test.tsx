// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { Ray, Vector3 } from "three";
import { dumpKey, findRayHit } from "@spawnite/engine";
import {
    addOrSetTrait,
    CommandStatus,
    createQuery,
    destroy,
    FiredShotsTrait,
    HealthTrait,
    NavMeshInvokerTrait,
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    sendCommand,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { pineTrunk } from "../../src/forest/pineShape";
import { game } from "../../src/game";
import { readGroundHeight } from "../../src/night/ground";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { findPinePost, readPostSpot } from "../../src/pine/bell";
import { callPine } from "../../src/pine/event";
import { pineSpawnBand } from "../../src/pine/rules";
import { Valley } from "../../src/scenes/Valley";
import { WeaponId } from "../../src/weapons/arms";
import { findClearStand } from "./clearStand";

//  The Pine's trunk stops the shot on the page and in the room.
//  `findClearStand` picks a position beside it where the shot lands.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);

/** Metres over the feet: the keeper's eye, and the common's chest. */
const eyeRise = 1.6;
const chestRise = 1.2;

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("steps clear of the Pine's trunk and lands a shot on a flame-biter behind it", async () => {
    room = await startTestRoom({ game, scene: Valley });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    const standAt = (x: number, z: number) =>
        opened.runAuthoritativeSystem((step) =>
            teleport(step, keeper, {
                position: new Vector3(x, readGroundHeight(step.world, x, z), z),
            }),
        );
    const postSpot = readPostSpot(opened.world);
    await standAt(postSpot.x, postSpot.z + 1);
    const siege = await opened.runAuthoritativeSystem((step) => {
        // Build floor through the Pine's spawn band before the wave arrives.
        addOrSetTrait(step, keeper, NavMeshInvokerTrait, {
            generationRadius: pineSpawnBand.to + 10,
            removalRadius: pineSpawnBand.to + 20,
        });
        const post = findPinePost(step.world);
        if (!post) throw new Error("The room stood no Pine post.");
        const event = callPine(step, post, ada.player);
        const record = event.get(SiegeTrait);
        if (!record) throw new Error("The Pine's siege has no record.");
        setTrait(step, event, SiegeTrait, {
            ...record,
            stageEndAtSeconds: readGameSeconds(step),
        });
        return event;
    });
    const local = readLocalCharacter(ada.world);
    if (!local) throw new Error("Ada's page has no keeper.");
    const selected = await opened.playUntil(
        sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 0 },
            { entity: local },
        ),
    );
    expect(selected.status).toBe(CommandStatus.Accepted);

    // Wait for a bite to land so the biter has finished its approach.
    const flame = siege.get(SiegeTrait)?.flame ?? 0;
    let biter: Entity | undefined;
    await opened.playUntil(
        () => {
            if ((siege.get(SiegeTrait)?.flame ?? flame) >= flame) return false;
            biter = opened.world.query(creatures).find((creature) => {
                const record = creature.get(SiegeShadeTrait);
                return (
                    record?.siege === siege &&
                    record.isFlameBiter &&
                    creature.get(ShadeTrait)?.kind === ShadeKind.Shade &&
                    record.wardBlowAtSeconds >= 0
                );
            });
            return (
                biter !== undefined &&
                ada.findPageEntity(biter)?.has(TransformTrait) === true
            );
        },
        { maxSeconds: 200 },
    );
    const target = biter;
    if (!target) throw new Error("No flame-biter reached the tree.");
    // Keep the trunk as the cover under test after the live wave reaches it.
    const others = opened.world
        .query(creatures)
        .filter(
            (creature) =>
                creature !== target &&
                creature.get(SiegeShadeTrait)?.siege === siege,
        );
    await opened.runAuthoritativeSystem((step) => {
        for (const creature of others) destroy(step, creature);
    });
    await opened.playUntil(
        () => others.every((creature) => !ada.findPageEntity(creature)),
        { maxSeconds: 4 },
    );
    const seen = ada.findPageEntity(target);
    const feet = seen?.get(TransformTrait)?.position;
    if (!seen || !feet) throw new Error("Ada's page has no flame-biter.");
    const aimAt = { x: feet.x, y: feet.y + chestRise, z: feet.z };

    const away = new Vector3(pineTrunk.x - feet.x, 0, pineTrunk.z - feet.z);
    away.normalize().multiplyScalar(pineTrunk.solidRadius + 1);
    const hidden = { x: pineTrunk.x + away.x, z: pineTrunk.z + away.z };
    const height = (x: number, z: number) => readGroundHeight(ada.world, x, z);
    const eyeAt = ({ x, z }: { x: number; z: number }) =>
        new Vector3(x, height(x, z) + eyeRise, z);
    const shootFrom = async (stand: { x: number; z: number }) => {
        await standAt(stand.x, stand.z);
        await opened.play(1);
        const eye = eyeAt(stand);
        const shown = seen.get(TransformTrait)?.position;
        if (!shown) throw new Error("Ada's page lost the flame-biter.");
        const aimAt = { x: shown.x, y: shown.y + chestRise, z: shown.z };
        const direction = new Vector3(aimAt.x, aimAt.y, aimAt.z)
            .sub(eye)
            .normalize();
        const hit = findRayHit(ada.world, new Ray(eye, direction), local);
        const was = target.get(HealthTrait)?.current ?? 0;
        const id = ada.sendShot({
            weapon: WeaponId.Revolver,
            origin: [eye.x, eye.y, eye.z],
            direction: [direction.x, direction.y, direction.z],
        });
        await opened.play(1);
        expect(
            keeper.get(FiredShotsTrait)?.recent.find((shot) => shot.id === id),
        ).toMatchObject({ refusal: null, judge: "room" });
        return {
            hit,
            damage: was - (target.get(HealthTrait)?.current ?? 0),
        };
    };

    //  The fault: the page's line meets the trunk, and so does the
    //  room's, so the shot takes nothing.
    const blocked = await shootFrom(hidden);
    if (!blocked.hit) throw new Error("The hidden ray met no cover.");
    expect(blocked.hit.isTarget).toBe(false);
    const [coverX, coverY, coverZ] = blocked.hit.at;
    expect(Math.hypot(coverX - pineTrunk.x, coverZ - pineTrunk.z)).toBeCloseTo(
        pineTrunk.solidRadius,
        2,
    );
    expect(coverY - height(coverX, coverZ)).toBeGreaterThan(1);
    expect(blocked.damage, "a shot from behind the trunk").toBe(0);

    // A step beside the trunk gives the shot a clear line.
    const stand = findClearStand(ada.world, {
        from: hidden,
        target: seen,
        aimAt,
        eyeRise,
        readHeight: height,
        keep: { x: pineTrunk.x, z: pineTrunk.z, radius: 7 },
    });
    expect(stand, "a clear stand beside the trunk").not.toBeNull();
    if (!stand) return;
    const exposed = await shootFrom(stand);
    expect(exposed.hit).toMatchObject({
        key: dumpKey(ada.world, seen),
        isTarget: true,
    });
    expect(
        exposed.damage,
        `a shot from ${stand.x.toFixed(2)}, ${stand.z.toFixed(2)}`,
    ).toBeGreaterThan(0);
}, 400_000);
