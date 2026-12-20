// @vitest-environment node
import { bellLeadSeconds, emberHealShare } from "../../src/night/table";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
    Group,
    Matrix4,
    PerspectiveCamera,
    Vector3,
    type Scene,
    type WebGLRenderer,
} from "three";
import {
    addOrSetTrait,
    createQuery,
    dealDamage,
    emitEvent,
    HealthTrait,
    readGameSeconds,
    readTickRate,
    removeTrait,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { act, create } from "@react-three/test-renderer";
import { createElement } from "react";
import type { InstancedMesh } from "three";
import { useEntityRef, WorldProvider } from "@spawnite/engine";
import { changeTickRate, drainEvents } from "@spawnite/engine/testing";
import { drawPosesForTest } from "@spawnite/engine/testing/page";
import {
    EmberDrops,
    createPocketGlowMap,
    measureBankFlash,
    measureBankFlight,
    measureEmberFlash,
    readPocketLook,
} from "../../src/night/EmberDrops";
import { bankArrivalSeconds } from "../../src/lantern/feedBeat";
import {
    EmberBankedEvent,
    EmberCarryTrait,
    EmberDropTrait,
    readEmberFlightSeconds,
} from "../../src/night/embers";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  What a page reads to draw the embers as they land and expire, and the
//  effects that play as a player carries and banks them.

const creatures = createQuery(SiegeShadeTrait, TransformTrait);
const drops = createQuery(EmberDropTrait, TransformTrait);
const sieges = createQuery(SiegeTrait);

describe("the embers on a page", () => {
    it("holds the drops that lie near its player and removes the one they touch", async () => {
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 1,
            role: WorldRole.Room,
        });
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const ada = addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: character,
        });
        writeStart(night.world, ada);
        night.step(bellLeadSeconds + 1);
        const living = () =>
            night.world
                .query(creatures)
                .filter(
                    (creature) => (creature.get(HealthTrait)?.current ?? 0) > 0,
                );
        //  Keep a common alive so the wave's end does not collect the drops.
        for (let second = 0; second < 60 && living().length < 3; second++)
            night.step(1);
        expect(living().length).toBeGreaterThanOrEqual(3);
        const authority = requireAuthority(night.world);
        const layEmber = (x: number) => {
            const [shade] = living();
            teleport(authority, shade, {
                position: { x, y: 0, z: 0 },
                keepVelocity: false,
            });
            const body = shade.get(TransformTrait)?.position.clone();
            if (!body) throw new Error("No body position.");
            const before = new Set(night.world.query(drops));
            dealDamage(authority, shade, { amount: 10_000 });
            night.step(0.5);
            const laid = night.world
                .query(drops)
                .filter((drop) => !before.has(drop));
            expect(laid).toHaveLength(1);
            const [drop] = laid;
            const at = drop.get(TransformTrait)?.position;
            if (!at) throw new Error("No drop position.");
            expect(at.x).toBeCloseTo(body.x, 4);
            expect(at.z).toBeCloseTo(body.z, 4);
            return drop;
        };
        const first = layEmber(8);
        const page = await night.joinPage({ player: ada });
        const receive = () => {
            page.receive();
            page.step();
            page.receive();
        };
        receive();
        expect(page.world.query(drops)).toHaveLength(1);
        expect(page.findPageEntity(first)?.has(EmberDropTrait)).toBe(true);

        const second = layEmber(-8);
        receive();
        expect(page.world.query(drops)).toHaveLength(2);
        expect(page.findPageEntity(second)?.has(EmberDropTrait)).toBe(true);

        const at = first.get(TransformTrait)?.position;
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!at || !siege || !record) throw new Error("No drop or siege.");
        const { fullFlame } = record;
        const flame = fullFlame / 2;
        setTrait(authority, siege, SiegeTrait, { ...record, flame });
        teleport(authority, character, {
            position: at,
            keepVelocity: false,
        });
        night.step(1 / readTickRate(night.world));
        receive();
        expect(first.isAlive()).toBe(false);
        expect(character.get(EmberCarryTrait)).toBeUndefined();
        expect(siege.get(SiegeTrait)?.flame).toBeCloseTo(
            flame + fullFlame * emberHealShare,
            5,
        );
        expect(page.world.query(drops)).toHaveLength(1);
        expect(page.findPageEntity(second)?.has(EmberDropTrait)).toBe(true);
    }, 60_000);
});

describe("an ember's flash", () => {
    it("is whole until it flashes, then beats by brightness alone, never out", () => {
        expect(measureEmberFlash(10, 35, 45)).toBe(1);
        const beats = Array.from({ length: 100 }, (_, index) =>
            measureEmberFlash(35 + index * 0.1, 35, 45),
        );
        expect(Math.min(...beats)).toBeGreaterThanOrEqual(0.2 - 1e-9);
        expect(Math.min(...beats)).toBeLessThan(0.3);
        expect(Math.max(...beats)).toBeCloseTo(1, 2);
    });
});

describe("a carried pocket's look", () => {
    it("draws one glow that grows and brightens with the count, three at most, and none for an empty pocket", () => {
        const [none, one, two, three] = [0, 1, 2, 3].map(readPocketLook);
        expect(none.size).toBe(0);
        expect(one.size).toBeGreaterThan(0);
        expect(two.size).toBeGreaterThan(one.size);
        expect(three.size).toBeGreaterThan(two.size);
        expect(two.bright).toBeGreaterThan(one.bright);
        expect(three.bright).toBeGreaterThan(two.bright);
        //  Three reads clearly larger than one, by area.
        expect((three.size / one.size) ** 2).toBeGreaterThan(2);
        //  Never brighter than the carried lantern's level.
        expect(three.bright).toBeLessThanOrEqual(1);
        expect(readPocketLook(9)).toBe(three);
    });
});

describe("a carried glow's colour", () => {
    it("is authored pure, its blue none, so the Deep's night grade spares it", () => {
        const map = createPocketGlowMap();
        const data = map.image.data as Uint8Array;
        let reddest = 0;
        for (let texel = 0; texel < data.length; texel += 4) {
            expect(data[texel + 2]).toBe(0);
            expect(data[texel + 1]).toBeLessThanOrEqual(data[texel]);
            reddest = Math.max(reddest, data[texel]);
        }
        expect(reddest).toBeGreaterThan(230);
        map.dispose();
    });
});

describe("a bank's beat", () => {
    it("flies the pocket into the lamp, then flashes there, all in about half a second", () => {
        expect(measureBankFlight(0, 0)).toBe(0);
        expect(measureBankFlight(bankArrivalSeconds, 0)).toBe(1);
        //  Each ember of a pocket a little behind the one before, all in.
        expect(measureBankFlight(bankArrivalSeconds, 2)).toBeLessThan(1);
        expect(measureBankFlight(bankArrivalSeconds + 0.2, 2)).toBe(1);
        expect(measureBankFlash(bankArrivalSeconds - 0.01)).toBe(0);
        let peak = 0;
        let lastSeen = 0;
        for (let seconds = 0; seconds < 2; seconds += 0.01) {
            const flash = measureBankFlash(seconds);
            if (seconds < bankArrivalSeconds + 0.2)
                peak = Math.max(peak, flash);
            if (flash > 0) lastSeen = seconds;
        }
        expect(peak).toBeGreaterThan(0.9);
        expect(lastSeen).toBeGreaterThan(0.4);
        expect(lastSeen).toBeLessThan(0.75);
    });
});

describe("a carried pocket on a page", () => {
    it("draws one glow and its sparks for a carrier, and none once the pocket is gone", async () => {
        const night = await openNight({ second: 60 });
        const carrier = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addOrSetTrait(requireAuthority(night.world), carrier, EmberCarryTrait, {
            siege: null,
            count: 3,
        });
        const renderer = await create(
            createElement(
                WorldProvider,
                { world: night.world },
                createElement(EmberDrops),
            ),
        );
        onTestFinished(() => renderer.unmount());
        const readGlows = async () => {
            await act(() => renderer.advanceFrames(1, 1 / 60));
            const mesh = renderer.scene.findAll(
                (node) => node.instance.name === "ember-pocket-glows",
            )[0]?.instance as InstancedMesh | undefined;
            return mesh?.count ?? -1;
        };
        //  One glow and two sparks, whatever the count.
        expect(await readGlows()).toBe(3);
        removeTrait(requireAuthority(night.world), carrier, EmberCarryTrait);
        expect(await readGlows()).toBe(0);
    }, 60_000);

    it("marks a glow's buffers for upload in each frame it draws one, and none once it draws none", async () => {
        const night = await openNight({ second: 60 });
        const carrier = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addOrSetTrait(requireAuthority(night.world), carrier, EmberCarryTrait, {
            siege: null,
            count: 3,
        });
        const renderer = await create(
            createElement(
                WorldProvider,
                { world: night.world },
                createElement(EmberDrops),
            ),
        );
        onTestFinished(() => renderer.unmount());
        const glows = renderer.scene.findAll(
            (node) => node.instance.name === "ember-pocket-glows",
        )[0]?.instance as InstancedMesh;
        const readVersions = async () => {
            await act(() => renderer.advanceFrames(1, 1 / 60));
            return [glows.instanceMatrix.version, glows.instanceColor!.version];
        };
        const drawing = await readVersions();
        const next = await readVersions();
        expect(glows.count).toBe(3);
        expect(next[0]).toBeGreaterThan(drawing[0]);
        expect(next[1]).toBeGreaterThan(drawing[1]);
        removeTrait(requireAuthority(night.world), carrier, EmberCarryTrait);
        const emptied = await readVersions();
        expect(glows.count).toBe(0);
        expect(await readVersions()).toEqual(emptied);
    }, 60_000);
});

/** A plain group the engine places as `entity`'s body, standing in for the
 *  keeper's view, handed to `onObject` as it mounts. */
function StandIn({
    entity,
    onObject,
}: {
    entity: Entity;
    onObject?: (object: Group) => void;
}) {
    const ref = useEntityRef(entity);
    return createElement("group", {
        ref: (object: Group | null) => {
            ref(object);
            if (object) onObject?.(object);
        },
    });
}

const camera = new PerspectiveCamera();
camera.position.set(0, 2, 12);
camera.updateMatrixWorld();
const placed = new Matrix4();

/** Where `mesh` draws instance `index` this frame: a glow faced to the
 *  test's camera first, as a draw faces it. */
function readInstanceAt(mesh: InstancedMesh, index: number) {
    if (mesh.name === "ember-pocket-glows")
        mesh.onBeforeRender(
            undefined as unknown as WebGLRenderer,
            undefined as unknown as Scene,
            camera,
            mesh.geometry,
            mesh.material as never,
            null as never,
        );
    mesh.getMatrixAt(index, placed);
    return new Vector3().setFromMatrixPosition(placed);
}

/** `night` stepping at a room's 20 steps a second, as the game plays. */
function stepAtRoomRate(night: NightScene) {
    changeTickRate(night.world, {
        atSeconds: readGameSeconds(night.world) + 0.05,
        tickRate: 20,
    });
    night.step(0.2);
}

/** `EmberDrops` and a stand-in body for `carrier` on `world`, the body
 *  handed back once it mounts. */
async function renderEmbers(world: NightScene["world"], carrier: Entity) {
    let body: Group | undefined;
    const renderer = await create(
        createElement(
            WorldProvider,
            { world },
            createElement(EmberDrops),
            createElement(StandIn, {
                entity: carrier,
                onObject: (object) => (body = object),
            }),
        ),
    );
    onTestFinished(() => renderer.unmount());
    const find = (name: string) =>
        renderer.scene.findAll((node) => node.instance.name === name)[0]
            ?.instance as InstancedMesh;
    //  The first draw waits out the page's loads.
    await act(() => vi.waitFor(() => drawPosesForTest(world)));
    if (!body) throw new Error("The stand-in body did not mount.");
    return {
        renderer,
        body,
        coals: find("ember-drop-coals"),
        glows: find("ember-pocket-glows"),
    };
}

describe("the embers between the room's steps", () => {
    it("start a bank's flight from its carrier's drawn hip on the frame it banks, on the clock it flies on", async () => {
        const night = await openNight({ second: 60 });
        stepAtRoomRate(night);
        const authority = requireAuthority(night.world);
        const carrier = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const siege = spawn(authority, {
            position: [-6, 0, 0],
            traits: [SiegeTrait({ lantern: null })],
        });
        const { renderer, body, glows } = await renderEmbers(
            night.world,
            carrier,
        );
        //  Half a step on, the frame's ease has carried the body a metre
        //  past its stepped place when the bank lands.
        await act(async () => {
            drawPosesForTest(night.world, { seconds: 1 / 40 });
            await renderer.advanceFrames(1, 1 / 120);
        });
        body.position.x += 1;
        act(() => {
            emitEvent(
                authority,
                EmberBankedEvent,
                { by: carrier, count: 1, x: 2, y: 0, z: 0 },
                { entity: siege },
            );
            drainEvents(night.world);
        });
        await act(() => renderer.advanceFrames(1, 1 / 120));
        const start = readInstanceAt(glows, 0);
        //  At the drawn hip, the arc not yet begun.
        expect(start.x).toBeCloseTo(3, 2);
        expect(start.y).toBeCloseTo(0.92, 2);
    }, 60_000);

    it("ride a pocket on its carrier's drawn body, wherever the step left the carrier", async () => {
        const night = await openNight({ second: 60 });
        const carrier = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addOrSetTrait(requireAuthority(night.world), carrier, EmberCarryTrait, {
            siege: null,
            count: 1,
        });
        const { renderer, body, glows } = await renderEmbers(
            night.world,
            carrier,
        );
        await act(() => renderer.advanceFrames(1, 1 / 120));
        const before = readInstanceAt(glows, 0);
        //  The frame's ease carries the body half a metre on from its
        //  step, as a page draws a walker between two steps.
        body.position.x += 0.5;
        await act(() => renderer.advanceFrames(1, 1 / 120));
        const after = readInstanceAt(glows, 0);
        expect(after.x - before.x).toBeCloseTo(0.5, 5);
        expect(after.z).toBeCloseTo(before.z, 5);
    }, 60_000);

    it("move a thrown drop on its arc, a pocket's sparks and a bank's flight on every frame, with no step between", async () => {
        const night = await openNight({ second: 60 });
        stepAtRoomRate(night);
        const authority = requireAuthority(night.world);
        const carrier = spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        addOrSetTrait(authority, carrier, EmberCarryTrait, {
            siege: null,
            count: 1,
        });
        //  Halfway along its flight from the origin.
        const lands =
            readGameSeconds(night.world) + readEmberFlightSeconds(6) / 2;
        const now = readGameSeconds(night.world);
        spawn(authority, {
            position: [6, 0, 0],
            traits: [
                EmberDropTrait({
                    siege: null,
                    landsAtSeconds: lands,
                    flashAtSeconds: now + 30,
                    goneAtSeconds: now + 40,
                }),
            ],
        });
        const siege = spawn(authority, {
            position: [-6, 0, 0],
            traits: [SiegeTrait({ lantern: null })],
        });
        const { renderer, coals, glows } = await renderEmbers(
            night.world,
            carrier,
        );
        act(() => {
            emitEvent(
                authority,
                EmberBankedEvent,
                { by: null, count: 1, x: 0, y: 0, z: 0 },
                { entity: siege },
            );
            drainEvents(night.world);
        });
        //  One frame, an eighth of the room's step at 120 Hz, as a page
        //  draws between two steps.
        const readFrame = async () => {
            await act(async () => {
                drawPosesForTest(night.world, { seconds: 1 / 120 });
                await renderer.advanceFrames(1, 1 / 120);
            });
            return {
                drop: readInstanceAt(coals, 0),
                //  The pocket's glow, its two sparks, then the flight.
                spark: readInstanceAt(glows, 1),
                flight: readInstanceAt(glows, 3),
            };
        };
        const first = await readFrame();
        const second = await readFrame();
        expect(glows.count).toBe(4);
        expect(second.drop.x - first.drop.x).toBeGreaterThan(0.01);
        expect(Math.abs(second.spark.y - first.spark.y)).toBeGreaterThan(1e-3);
        expect(second.flight.distanceTo(first.flight)).toBeGreaterThan(0.01);
    }, 60_000);
});
