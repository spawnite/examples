// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { PointLightObject, WorldProvider } from "@spawnite/engine";
import {
    createQuery,
    destroy,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawnCharacter,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setUnixSeconds,
    WorldRole,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Vector3,
} from "three";
import { afterEach, expect, vi } from "vitest";
import type { Ref } from "react";
import { ClaimRing } from "../../src/lantern/ClaimRing";
import { LanternView } from "../../src/lantern/LanternView";
import {
    addFuel,
    LanternTrait,
    lowLightShare,
    readLightRadius,
    readTankSeconds,
    type LanternLevel,
    type LanternRecord,
} from "../../src/lantern/lantern";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { restFlameShare, restSeconds } from "../../src/night/rest";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { openNight, type NightScene } from "../night/scene";
import { spawnTestLantern } from "../group/fixtures";
import { GroupTrait } from "../../src/group/group";
import { readTestGroup, setTestGroup } from "../group/fixtures";
import { writeStart } from "../night/startNight";

//  The ring of lit stones round the claim's lantern follows the lantern
//  standing at its spot: it widens as the lantern rises a level and keeps
//  its glow through the rebuild, its glow dims and goes out with the
//  lantern's fuel and comes back with it, it goes with a lantern taken or
//  moved away, and it stands round one brought or moved back. A lost
//  night leaves it glowing, and its bell's rest after a lost night to
//  level 4 dims the lantern's own flame and light, never the ring.

//  A ring stone about its real size; a node test loads no model file.
const stone = new Group().add(
    new Mesh(new BoxGeometry(0.5, 0.4, 0.5), new MeshStandardMaterial()),
);
//  The flame a plain card; a node test has no image to load its atlas.
//  The module's other exports stay its own.
vi.mock("../../src/lantern/PaintedFlame", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/lantern/PaintedFlame")
    >()),
    PaintedFlame: () => <mesh name="flame" />,
}));

//  The lamp's light a bare light object: its pool is the Game's, which a
//  view test does not mount.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        PointLight: ({
            ref,
            intensity,
        }: {
            ref?: Ref<InstanceType<typeof engine.PointLightObject>>;
            intensity?: number;
        }) => (
            <primitive
                ref={ref}
                object={Object.assign(new engine.PointLightObject(), {
                    intensity,
                })}
            />
        ),
    };
});

//  The lantern's post with its pane, which its view lights as its glass.
const post = new Group().add(
    new Mesh(
        new BoxGeometry(0.29, 0.29, 0.29),
        new MeshBasicMaterial({ name: "lantern-glass" }),
    ),
);
vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        (_loader, url) => ({
            scene: String(url).includes("lantern-post") ? post : stone,
        }),
    ),
);

const now = 1_800_000_000;
const spot = { x: 4.5, z: 1.5 };
const flat = { readHeightAt: () => 0 };
/** Metres a stone's pool of light stands in from it toward the lantern,
 *  as the ring lays them. */
const poolInset = 0.45;

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

function spawnLantern(
    world: CreateTestWorldResult["world"],
    level: LanternLevel,
    at = spot,
) {
    return spawnTestLantern(world, {
        position: [at.x, 0, at.z],
        level,
        emptyAtSeconds: now + readTankSeconds(level),
        planter: "",
        members: [],
    });
}

async function openRing({ world }: CreateTestWorldResult) {
    setUnixSeconds(world, now);
    const lantern = spawnLantern(world, 1);
    const renderer = await create(
        <WorldProvider world={world}>
            <ClaimRing at={spot} surface={flat} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    /** The ring as it stands after two frames, or null with no ring: its
     *  pools' middle, the ring's reach from it to the stones, and whether
     *  and how strong its embers glow. */
    const readRing = async () => {
        //  A frame reads which lantern stands at the spot, React commits
        //  the ring it marks, and a second frame writes its glow.
        await renderer.advanceFrames(1, 1 / 60);
        await act(() => Promise.resolve());
        await renderer.advanceFrames(1, 1 / 60);
        const meshes = renderer.scene
            .findAll((node) => node.instance instanceof InstancedMesh)
            .map((node) => node.instance as InstancedMesh);
        const pools = meshes.find((mesh) => mesh.name === "ringPools");
        //  The embers in the grass glow by day as by night, with the
        //  lantern's fuel; the pools follow the lamp's share as well.
        const embers = meshes.find((mesh) => mesh.name === "ringEmbers");
        if (!pools || !embers) return null;
        const places = Array.from({ length: pools.count }, (_, index) => {
            const matrix = new Matrix4();
            pools.getMatrixAt(index, matrix);
            return new Vector3().setFromMatrixPosition(matrix);
        });
        const middle = places
            .reduce((sum, place) => sum.add(place), new Vector3())
            .divideScalar(places.length);
        const reach =
            places.reduce(
                (sum, place) =>
                    sum + Math.hypot(place.x - middle.x, place.z - middle.z),
                0,
            ) /
                places.length +
            poolInset;
        return {
            middle,
            reach,
            isVisible: embers.visible,
            glow: (embers.material as MeshBasicMaterial).color.r,
        };
    };
    const change = (work: () => void) => act(async () => work());
    /** Writes `lantern`'s record, and its group's level, with `fields`
     *  changed. */
    const writeLantern = ({
        level,
        ...fields
    }: Partial<Pick<LanternRecord, "emptyAtSeconds">> & {
        level?: LanternLevel;
    }) =>
        change(() => {
            if (level !== undefined) setTestGroup(world, lantern, { level });
            setTrait(requireAuthority(world), lantern, LanternTrait, fields);
        });
    /** Moves `entity`'s foot to `at` on the ground. */
    const moveLantern = (entity: Entity, at: { x: number; z: number }) =>
        change(() => {
            teleport(requireAuthority(world), entity, {
                position: { x: at.x, y: 0, z: at.z },
            });
        });
    return { world, lantern, readRing, change, writeLantern, moveLantern };
}

/** Low fuel with a fifth of a level-1 tank left. */
const lowAt = now + readTankSeconds(1) * 0.2;

it("stands round the lantern at its spot, at its level's light", async ({
    createTestWorld,
}) => {
    const { readRing } = await openRing(createTestWorld());
    const ring = await readRing();
    expect(ring?.reach).toBeCloseTo(readLightRadius(1), 1);
    expect(ring?.middle.x).toBeCloseTo(spot.x, 1);
    expect(ring?.middle.z).toBeCloseTo(spot.z, 1);
    expect(ring?.isVisible).toBe(true);
    expect(ring?.glow).toBeGreaterThan(0);
});

it("widens as the lantern rises a level, at the glow it had", async ({
    createTestWorld,
}) => {
    const { readRing, writeLantern } = await openRing(createTestWorld());
    const lit = (await readRing())?.glow;
    await writeLantern({ level: 2 });
    const ring = await readRing();
    expect(ring?.reach).toBeCloseTo(readLightRadius(2), 1);
    expect(ring?.glow).toBeCloseTo(lit ?? -1);
});

it("keeps a low lantern's dim glow and a dark one's none as it rises a level", async ({
    createTestWorld,
}) => {
    const { readRing, writeLantern } = await openRing(createTestWorld());
    const lit = (await readRing())?.glow ?? 0;
    await writeLantern({ emptyAtSeconds: lowAt });
    await readRing();
    await writeLantern({ level: 2, emptyAtSeconds: lowAt });
    expect((await readRing())?.glow).toBeCloseTo(lit * lowLightShare);
    await writeLantern({ level: 2, emptyAtSeconds: 0 });
    await readRing();
    await writeLantern({ level: 3, emptyAtSeconds: 0 });
    expect((await readRing())?.isVisible).toBe(false);
});

it("goes dark with the lantern's fuel and glows again when fed embers", async ({
    createTestWorld,
}) => {
    const { world, lantern, readRing, change, writeLantern } =
        await openRing(createTestWorld());
    const lit = (await readRing())?.glow ?? 0;
    await writeLantern({ emptyAtSeconds: 0 });
    expect((await readRing())?.isVisible).toBe(false);
    await change(() => addFuel(requireAuthority(world), lantern, 6, now));
    const relit = await readRing();
    expect(relit?.isVisible).toBe(true);
    expect(relit?.glow).toBeCloseTo(lit);
});

it("dims as the lantern's fuel runs low, as its light does", async ({
    createTestWorld,
}) => {
    const { readRing, writeLantern } = await openRing(createTestWorld());
    const lit = (await readRing())?.glow ?? 0;
    await writeLantern({ emptyAtSeconds: lowAt });
    expect((await readRing())?.glow).toBeCloseTo(lit * lowLightShare);
});

it("goes with the lantern taken away, and stands round one brought back", async ({
    createTestWorld,
}) => {
    const { world, lantern, readRing, change } =
        await openRing(createTestWorld());
    await change(() => destroy(requireAuthority(world), lantern));
    expect(await readRing()).toBeNull();
    let restored!: Entity;
    await change(() => {
        restored = spawnLantern(world, 3);
    });
    expect(readTestGroup(restored).get(GroupTrait)?.level).toBe(3);
    expect((await readRing())?.reach).toBeCloseTo(readLightRadius(3), 1);
});

it("goes with the lantern moved off its spot, and stands round whichever lantern moves onto it", async ({
    createTestWorld,
}) => {
    const { world, lantern, readRing, change, moveLantern } =
        await openRing(createTestWorld());
    const aside = { x: spot.x + 0.6, z: spot.z };
    await moveLantern(lantern, aside);
    expect(await readRing()).toBeNull();
    await moveLantern(lantern, spot);
    expect((await readRing())?.middle.x).toBeCloseTo(spot.x, 1);

    let other!: Entity;
    await change(() => {
        other = spawnLantern(world, 4, { x: spot.x + 3, z: spot.z });
    });
    await moveLantern(lantern, aside);
    await moveLantern(other, spot);
    const ring = await readRing();
    expect(ring?.reach).toBeCloseTo(readLightRadius(4), 1);
    expect(ring?.middle.x).toBeCloseTo(spot.x, 1);
});

/** The ring at `at` on `world`'s page: a reader of its pools of light
 *  after two frames, or undefined with no ring. */
async function renderRingAt(
    world: NightScene["world"],
    at: { x: number; z: number },
) {
    const renderer = await create(
        <WorldProvider world={world}>
            <ClaimRing at={at} surface={flat} />
        </WorldProvider>,
    );
    const previous = unmount;
    unmount = async () => {
        await renderer.unmount();
        await previous?.();
    };
    return async () => {
        await renderer.advanceFrames(1, 1 / 60);
        await act(() => Promise.resolve());
        await renderer.advanceFrames(1, 1 / 60);
        return renderer.scene
            .findAll((node) => node.instance instanceof InstancedMesh)
            .map((node) => node.instance as InstancedMesh)
            .find((mesh) => mesh.name === "ringPools");
    };
}

const sieges = createQuery(SiegeTrait);
const readStage = (night: NightScene) =>
    night.world.queryFirst(sieges)?.get(SiegeTrait)?.stage;

/** A player rings the bell of the lantern at the meadow's middle and
 *  walks off past the roster's reach before the first wave: nobody
 *  defends, the shades drain the flame, and the siege is lost. `afterStep`,
 *  where given, runs after each step, as a page receives the room's. */
function loseSiege(night: NightScene, afterStep?: () => void) {
    const ringer = addPlayer(night.world, { name: "ada", account: "ada" });
    const character = spawnCharacter(requireAuthority(night.world), ringer, {
        position: new Vector3(2, 0, 0),
    });
    night.step(1 / 60);
    writeStart(night.world, ringer);
    night.step(1 / 60);
    teleport(requireAuthority(night.world), character, {
        position: { x: -40, y: 0, z: 0 },
        keepVelocity: false,
    });
    //  The shades drain the flame to nothing, as the siege's own tests
    //  drain it: a whole night of waves at the alive cap takes a minute.
    const siege = night.world.queryFirst(sieges);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record) throw new Error("The bell called no siege.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        flame: 0,
    });
    night.step(1);
    afterStep?.();
    expect(readStage(night)).toBe(SiegeStage.Lost);
}

/** A second into the night. */
const nightStart = cycleSeconds - nightSeconds + 1;

/** A level-2 home, past its first bell. */
const pastFirstBell = 2;

const lanternRecords = createQuery(LanternTrait);

/** Stands the group of `night`'s lantern in its bell's rest, as a lost
 *  night to level 4 stamps it. */
function restBell(night: NightScene) {
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    setTestGroup(night.world, lantern, {
        restEndsAtSeconds: readUnixSeconds(night.world) + restSeconds,
    });
    night.step(1 / 60);
}

it("keeps glowing through a lost night and its bell's rest", async () => {
    const night = await openNight({ second: nightStart, level: pastFirstBell });
    const readPools = await renderRingAt(night.world, { x: 0, z: 0 });
    expect((await readPools())?.visible).toBe(true);
    loseSiege(night);
    expect((await readPools())?.visible).toBe(true);
    restBell(night);
    expect((await readPools())?.visible).toBe(true);
}, 30_000);

it("keeps glowing on a page as its room's siege is lost, and on one that joins while its bell rests", async () => {
    const night = await openNight({
        second: nightStart,
        level: pastFirstBell,
        role: WorldRole.Room,
    });
    const page = await night.joinPage();
    const readLost = await renderRingAt(page.world, { x: 0, z: 0 });
    expect((await readLost())?.visible).toBe(true);
    loseSiege(night, () => page.receive());
    expect((await readLost())?.visible).toBe(true);
    restBell(night);
    page.receive();
    expect((await readLost())?.visible).toBe(true);
    const later = await night.joinPage();
    const readLater = await renderRingAt(later.world, { x: 0, z: 0 });
    expect((await readLater())?.visible).toBe(true);
}, 60_000);

/** The lamp `renderer` draws after a frame: its light's intensity,
 *  whether its glass glows, and whether its flame shows. */
async function readLamp(renderer: Awaited<ReturnType<typeof create>>) {
    await act(() => Promise.resolve());
    await renderer.advanceFrames(1, 1 / 60);
    const light = renderer.scene.findAll(
        (node) => node.instance instanceof PointLightObject,
    )[0]?.instance as PointLightObject | undefined;
    const glass = renderer.scene
        .findAll((node) => node.instance instanceof Mesh)
        .map((node) => node.instance as Mesh)
        .find(
            (mesh) =>
                (mesh.material as MeshBasicMaterial).name === "lantern-glass",
        )?.material as MeshBasicMaterial | undefined;
    const flame = renderer.scene.findAll(
        (node) => node.instance.name === "flame",
    )[0]?.instance as Mesh | undefined;
    let isFlameShown = flame !== undefined;
    flame?.traverseAncestors((parent) => {
        isFlameShown &&= parent.visible;
    });
    return {
        intensity: light?.intensity,
        isGlassLit: glass?.depthWrite,
        isFlameShown: isFlameShown && flame?.visible === true,
    };
}

it("keeps the lantern's own light, glass and flame lit through a lost night, dims its flame and light while its bell rests, and burns whole after", async () => {
    const night = await openNight({ second: nightStart, level: pastFirstBell });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const home = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => home.unmount();
    const lit = await readLamp(home);
    expect(lit.intensity).toBeGreaterThan(0);
    expect(lit).toMatchObject({ isGlassLit: true, isFlameShown: true });
    loseSiege(night);
    const lost = await readLamp(home);
    expect(lost).toMatchObject({ isGlassLit: true, isFlameShown: true });
    expect(lost.intensity).toBeGreaterThan(0);
    restBell(night);
    const resting = await readLamp(home);
    expect(resting).toMatchObject({ isGlassLit: true, isFlameShown: true });
    expect(resting.intensity).toBeCloseTo(
        (lost.intensity ?? 0) * restFlameShare,
        0,
    );
    night.jumpUnix(restSeconds + 1);
    night.step(1 / 60);
    expect((await readLamp(home)).intensity).toBeCloseTo(
        lost.intensity ?? 0,
        0,
    );
}, 60_000);

it("lights the lantern and its ring at night's strength under its first bell's own dusk at noon, eased in over its first seconds", async () => {
    //  Past the morning, whose lamps fade over 130 s from sunrise.
    const night = await openNight({ second: 600 });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    const readPools = await renderRingAt(night.world, { x: 0, z: 0 });
    const previous = unmount;
    unmount = async () => {
        await renderer.unmount();
        await previous?.();
    };
    /** The lamp's glass and the ring's glow after a frame, both written
     *  from the night's share alone. */
    const read = async () => {
        await act(() => Promise.resolve());
        await renderer.advanceFrames(1, 1 / 60);
        const glass = renderer.scene
            .findAll((node) => node.instance instanceof Mesh)
            .map((node) => node.instance as Mesh)
            .find(
                (mesh) =>
                    (mesh.material as MeshBasicMaterial).name ===
                    "lantern-glass",
            )?.material as MeshBasicMaterial | undefined;
        const pools = await readPools();
        return {
            glass: glass?.opacity ?? 0,
            glow: (pools?.material as MeshBasicMaterial | undefined)?.color.r,
        };
    };
    const noon = await read();
    //  No pool on the ground in the noon sun: the lamp's share is none.
    expect(noon.glow ?? 0).toBe(0);
    const ringer = addPlayer(night.world, { name: "ada", account: "ada" });
    spawnCharacter(requireAuthority(night.world), ringer, {
        position: new Vector3(2, 0, 0),
    });
    night.step(1 / 60);
    writeStart(night.world, ringer);
    night.step(1 / 60);
    //  The column's light comes in over its first 5 s, so no lamp jumps
    //  as the bell falls.
    const rung = await read();
    night.jumpUnix(6);
    const dusk = await read();
    expect(rung.glow ?? 0).toBeLessThan((dusk.glow ?? 0) / 2);
    expect(dusk.glass).toBeGreaterThan(noon.glass);
    expect(dusk.glow).toBeGreaterThan(1);
}, 30_000);
