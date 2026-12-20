// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import {
    createGroundSurface,
    GroundTrait,
    WorldProvider,
    type GroundSurface,
    type LightingHourMix,
} from "@spawnite/engine";
import { changeTickRate, WorldRole } from "@spawnite/engine/testing";
import { drawPosesForTest } from "@spawnite/engine/testing/page";
import {
    type BufferGeometry,
    Mesh,
    type Material,
    type Object3D,
    Vector3,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
    cycleSeconds,
    dawnSeconds,
    nightSeconds,
    readCycleHour,
    twilightSeconds,
} from "../../src/night/clock";
import { readLightRadius } from "../../src/lantern/lantern";
import {
    createQuery,
    readGameSeconds,
    readUnixSeconds,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { columnShape } from "../../src/night/columnShape";
import {
    columnLeaveSeconds,
    firstDuskReach,
    readFirstDusks,
} from "../../src/night/firstDusk";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { laneGlowLeadSeconds } from "../../src/night/table";
import type { ColumnGlow } from "../../src/night/ColumnBody";
import {
    FirstDuskViews,
    laneWarnSeconds,
    readLaneGlow,
} from "../../src/night/FirstDuskViews";
import { NightSky, SiegeViews } from "../../src/night/NightViews";
import { arrival, departure, readSunDiscShare } from "../../src/night/arrival";
import { ringFirstBell } from "./firstDuskPage";
import { openNight, type NightScene } from "./scene";
import { StandIn } from "../standIn";

//  The lighting hours a page's sky was set to, and the mixes, as the
//  engine's own `setLightingHour` takes them.
const lit = vi.hoisted(() => ({
    calls: [] as {
        hour: number | null;
        mix: LightingHourMix | undefined;
    }[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        setLightingHour: (
            world: Parameters<typeof engine.setLightingHour>[0],
            hour: number | null,
            options?: Parameters<typeof engine.setLightingHour>[2],
        ) => {
            lit.calls.push({ hour, mix: options?.mix });
            engine.setLightingHour(world, hour, options);
        },
    };
});

const noon = dawnSeconds + 300;
const rim = readLightRadius(1);
const sieges = createQuery(SiegeTrait);

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    lit.calls.length = 0;
});

/** Stands the page's camera at `at`. */
function PlaceCamera({ at }: { at: Vector3 }) {
    const camera = useThree((state) => state.camera);
    useLayoutEffect(() => {
        camera.position.copy(at);
    }, [camera, at]);
    return null;
}

/** `children` rendered on `world`, and a read of its scene a frame on. */
async function render(world: NightScene["world"], children: ReactNode) {
    const renderer = await create(
        <WorldProvider world={world}>{children}</WorldProvider>,
    );
    unmount = () => renderer.unmount();
    return async () => {
        //  A column stands its body once a frame has read its foot and
        //  its renderer code has loaded, which it does on the first column.
        const columns: Mesh[] = [];
        for (let frame = 0; frame < 20 && columns.length === 0; frame++) {
            await renderer.advanceFrames(1, 1 / 60);
            await act(() => new Promise((done) => setTimeout(done, 5)));
            renderer.scene.instance.traverse((object) => {
                if (
                    object instanceof Mesh &&
                    object.name === "first-dusk-column"
                )
                    columns.push(object);
            });
        }
        return columns;
    };
}

describe("the first bell's column on a page", () => {
    it("stands over its lantern away from the origin on a page in the room, the lanes' markers beside it, opaque at the column's reach, and goes once its night ends", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const read = await render(
            page.world,
            <>
                <SiegeViews />
                <FirstDuskViews />
            </>,
        );
        expect(await read()).toHaveLength(0);
        ringFirstBell(night, 40);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const at = column.getWorldPosition(new Vector3());
        expect([at.x, at.z]).toEqual([
            expect.closeTo(40, 1),
            expect.closeTo(0, 1),
        ]);
        //  Its wall's first ring, under the ground, at the column's reach.
        const ring = column.geometry.getAttribute("position");
        expect(Math.hypot(ring.getX(0), ring.getZ(0))).toBeCloseTo(
            rim + firstDuskReach,
        );
        //  Opaque, so the depth test hides what stands inside it.
        for (const material of column.material as Material[])
            expect(material.transparent).toBe(false);
        //  A held night's end, and the column draws back over its few
        //  seconds: a home night's own dusk holds at its middle and meets
        //  no dawn while it runs.
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege stands.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Held,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        night.step(1 / 60);
        night.jumpUnix(columnLeaveSeconds + 0.5);
        night.step(1 / 60);
        page.receive();
        expect(await read()).toHaveLength(0);
    }, 30_000);
});

describe("a home night's column on the world's night", () => {
    it("stands at the arena's wall from the bell on a page, past a level-2 lantern's light, as its own dusk", async () => {
        //  A replay at level 2 rung on the world's night, at the lantern
        //  at 40, 0: every bell brings its own dusk, at any hour.
        const night = await openNight({
            second: cycleSeconds - nightSeconds + 1,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
            level: 2,
        });
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        expect(await read()).toHaveLength(0);
        ringFirstBell(night, 40);
        expect(readFirstDusks(night.world)).toHaveLength(1);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const ring = column.geometry.getAttribute("position");
        expect(Math.hypot(ring.getX(0), ring.getZ(0))).toBeCloseTo(
            readLightRadius(2) + firstDuskReach,
        );
    }, 30_000);
});

/** Whether `object` and every parent over it draw. */
function isDrawn(object: Object3D) {
    for (let at: Object3D | null = object; at; at = at.parent)
        if (!at.visible) return false;
    return true;
}

describe("the column's rise", () => {
    it("rises out of the ground at its bell, its head climbing slowly through the first metres a player sees, to stand whole by its beat's end", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        ringFirstBell(night, 40);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const { lidHeight, capHeight } = columnShape;
        const { from, to } = arrival.wall;
        const heads: number[] = [];
        const puffs: boolean[] = [];
        let foot = 0;
        //  Wholly under the ground before its beat, it draws nothing.
        page.receive();
        await read();
        expect(isDrawn(column)).toBe(false);
        for (const at of [
            from,
            from + (to - from) / 3,
            (from + to) / 2,
            to + 0.5,
        ]) {
            const since =
                readUnixSeconds(night.world) -
                (night.world.queryFirst(sieges)?.get(SiegeTrait)
                    ?.duskAtSeconds ?? 0);
            night.jumpUnix(at - since);
            page.receive();
            await read();
            //  Never squashed: the whole body moves.
            expect(column.getWorldScale(new Vector3()).y).toBeCloseTo(1, 5);
            foot = column.getWorldPosition(new Vector3()).y;
            heads.push(foot);
            const puff = column.parent?.getObjectByName("first-dusk-puffs");
            puffs.push(!!puff && isDrawn(puff));
        }
        //  No puff rolls over a head still low round the camera or
        //  flickers in mid-climb: they come in once the wall stands.
        expect(puffs).toEqual([false, false, false, true]);
        //  The head's height over the ground at each moment, from the
        //  foot it stands on once risen.
        const over = heads.map((y) => y - foot + lidHeight + capHeight);
        expect(over[0]).toBeLessThan(1);
        //  A third into its beat its head is still low on the wall's face,
        //  and by its middle it has climbed past a player's view.
        expect(over[1]).toBeGreaterThan(2);
        expect(over[1]).toBeLessThan(20);
        expect(over[2]).toBeGreaterThan(15);
        expect(over[2]).toBeLessThan(60);
        expect(over[3]).toBeCloseTo(lidHeight + capHeight, 5);
    }, 30_000);
});

describe("the column's shaders", () => {
    it("hold a hidden copy of each of its parts from its bell, so their programs build before its wall shows", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        ringFirstBell(night, 40);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        //  Still wholly under the ground, and drawing nothing.
        expect(isDrawn(column)).toBe(false);
        const parts = [
            "first-dusk-column",
            "first-dusk-skirt",
            "first-dusk-puffs",
        ];
        const materials = parts.map((name) => {
            const part = column.parent?.getObjectByName(name);
            if (!(part instanceof Mesh)) throw new Error(`No ${name}.`);
            return part.material;
        });
        const copied: unknown[] = [];
        column.parent?.traverse((object) => {
            if (object.name !== "warm copies") return;
            object.traverse((copy) => {
                if (copy instanceof Mesh) copied.push(copy.material);
            });
        });
        expect(copied).toEqual(expect.arrayContaining(materials));
    }, 30_000);
});

describe("the column's materials", () => {
    /** Each material a mesh named `name` under `root` draws with. */
    const readMaterials = (root: Object3D, name: string) => {
        const found: Material[] = [];
        root.traverse((object) => {
            if (object instanceof Mesh && object.name === name)
                found.push(...[object.material].flat());
        });
        return found;
    };

    it("are held in hidden copies from the page's load, before any bell, and the first bell's column draws with those same materials", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const renderer = await create(
            <WorldProvider world={page.world}>
                <FirstDuskViews />
            </WorldProvider>,
        );
        unmount = () => renderer.unmount();
        const warmed = new Set<unknown>();
        for (let frame = 0; frame < 20 && warmed.size === 0; frame++) {
            await renderer.advanceFrames(1, 1 / 60);
            await act(() => new Promise((done) => setTimeout(done, 5)));
            renderer.scene.instance.traverse((object) => {
                if (object.name !== "warm copies") return;
                object.traverse((copy) => {
                    if (copy instanceof Mesh)
                        for (const worn of [copy.material].flat())
                            warmed.add(worn);
                });
            });
        }
        expect(warmed.size).toBeGreaterThan(0);
        ringFirstBell(night, 40);
        page.receive();
        let drawn: Material[] = [];
        for (let frame = 0; frame < 20 && drawn.length === 0; frame++) {
            await renderer.advanceFrames(1, 1 / 60);
            await act(() => new Promise((done) => setTimeout(done, 5)));
            drawn = [
                "first-dusk-column",
                "first-dusk-skirt",
                "first-dusk-puffs",
            ].flatMap((name) => readMaterials(renderer.scene.instance, name));
        }
        expect(drawn).toHaveLength(4);
        for (const material of drawn) expect(warmed.has(material)).toBe(true);
    }, 30_000);

    it("serve the next column whatever its radius, so a column rung again builds no shader", async () => {
        const night = await openNight({ second: noon, role: WorldRole.Room });
        const { ColumnBody } = await import("../../src/night/ColumnBody");
        const glow: ColumnGlow = {
            climb: 0,
            sunk: 0,
            puffs: 1,
            lane: 0,
            lanes: [0, 0, 0, 0, 0, 0, 0, 0],
            seam: 1,
        };
        const stand = async (radius: number) => {
            const renderer = await create(
                <WorldProvider world={night.world}>
                    <ColumnBody
                        foot={{ x: 0, y: 0, z: 0 }}
                        radius={radius}
                        readSeconds={() => 0}
                        glow={glow}
                    />
                </WorldProvider>,
            );
            await renderer.advanceFrames(1, 1 / 60);
            const root = renderer.scene.instance;
            const column = root.getObjectByName("first-dusk-column");
            const materials = [
                "first-dusk-column",
                "first-dusk-skirt",
                "first-dusk-puffs",
            ].flatMap((name) => readMaterials(root, name));
            const ring =
                column instanceof Mesh
                    ? column.geometry.getAttribute("position")
                    : undefined;
            const reach = ring && Math.hypot(ring.getX(0), ring.getZ(0));
            await renderer.unmount();
            return { materials, reach };
        };
        const first = await stand(rim + firstDuskReach);
        const second = await stand(rim + firstDuskReach + 6);
        expect(first.materials).toHaveLength(4);
        expect(
            second.materials.map((worn, at) => worn === first.materials[at]),
        ).toEqual([true, true, true, true]);
        //  Its shape stands at its own radius.
        expect(second.reach).toBeCloseTo(rim + firstDuskReach + 6);
    }, 30_000);
});

describe("the column's shape", () => {
    it("reads its ground once a mount, keeps its shape on a ground written again unmoved, and stands one new shape from one new read when the ground moves, the skirt's alone included", async () => {
        const night = await openNight({ second: noon, role: WorldRole.Room });
        const { ColumnBody } = await import("../../src/night/ColumnBody");
        let reads = 0;
        const plain = createGroundSurface();
        const radius = rim + firstDuskReach;
        //  The column's wall rim and its skirt's rings, round a foot off
        //  the ground mesh's whole-metre grid, which the scene reads too.
        const foot = { x: 0.37, y: 0, z: 0.53 };
        const rings = [radius];
        for (let ring = 0; ring <= 10; ring++)
            rings.push(radius + columnShape.skirtReach * (ring / 10));
        /** A ground falling `drop` m to +x, and `skirtDrop` m more past the
         *  wall's rim, under the skirt alone, counting the column's reads. */
        const counting = (drop: number, skirtDrop = 0): GroundSurface => ({
            ...plain,
            readHeightAt: ({ x, z }) => {
                const across = Math.hypot(x - foot.x, z - foot.z);
                if (rings.some((ring) => Math.abs(across - ring) < 1e-6))
                    reads += 1;
                return (
                    -x * 0.2 - drop - (across > radius + 0.5 ? skirtDrop : 0)
                );
            },
        });
        //  The scene's own ground, read by the column's body.
        const ground = night.world.queryFirst(createQuery(GroundTrait));
        if (!ground) throw new Error("The night's scene has no ground.");
        ground.set(GroundTrait, { surface: counting(0) });
        const renderer = await create(
            <WorldProvider world={night.world}>
                <ColumnBody foot={foot} radius={radius} readSeconds={() => 0} />
            </WorldProvider>,
        );
        unmount = () => renderer.unmount();
        /** The wall's, the skirt's and the puffs' geometry. */
        const readShapes = async () => {
            await renderer.advanceFrames(1, 1 / 60);
            return [
                "first-dusk-column",
                "first-dusk-skirt",
                "first-dusk-puffs",
            ].map((name) => {
                const part = renderer.scene.instance.getObjectByName(name);
                if (!(part instanceof Mesh)) throw new Error(`No ${name}.`);
                return part.geometry;
            });
        };
        const readSkirtHeights = (skirt: BufferGeometry) =>
            Array.from(skirt.getAttribute("position").array).filter(
                (_, at) => at % 3 === 1,
            );
        //  Its wall's rim, the skirt's first ring too, and the skirt's 10
        //  rings past it, 192 points round each.
        const sample = 11 * 192;
        const first = await readShapes();
        expect(reads).toBe(sample);
        act(() => ground.set(GroundTrait, { surface: counting(0) }));
        const again = await readShapes();
        expect(again.map((part, at) => part === first[at])).toEqual([
            true,
            true,
            true,
        ]);
        expect(reads).toBe(2 * sample);
        act(() => ground.set(GroundTrait, { surface: counting(2) }));
        const moved = await readShapes();
        expect(moved[0]).not.toBe(first[0]);
        expect(reads).toBe(3 * sample);
        //  The ground moved under the skirt alone, the wall's rim unmoved.
        act(() => ground.set(GroundTrait, { surface: counting(2, 1) }));
        const skirted = await readShapes();
        expect(skirted[1]).not.toBe(moved[1]);
        expect(readSkirtHeights(skirted[1])).not.toEqual(
            readSkirtHeights(moved[1]),
        );
        expect(reads).toBe(4 * sample);
    }, 30_000);
});

describe("a lane's glow", () => {
    it("rises over its warning's seconds before its wave's call and stands at the call", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        ringFirstBell(night, 40);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege stands.");
        const glow = {
            climb: 0,
            sunk: 0,
            puffs: 1,
            lane: 0,
            lanes: [0, 0, 0, 0, 0, 0, 0, 0] as ColumnGlow["lanes"],
            seam: 1,
        };
        //  A lane off the axes, so a bearing read the wrong way shows.
        const laneAngle = 1.1;
        //  A stage before the next wave, its opening `beforeCall` past the
        //  call's lead from now.
        const readAt = (
            beforeCall: number,
            stage: SiegeStage = SiegeStage.Gap,
        ) => {
            const record = siege.get(SiegeTrait);
            if (!record) throw new Error("No record.");
            const now = readGameSeconds(night.world);
            return readLaneGlow(
                night.world,
                {
                    ...record,
                    stage,
                    stageEndAtSeconds: now + laneGlowLeadSeconds + beforeCall,
                    lanes: 1,
                    laneAngle,
                },
                glow,
            );
        };
        expect(readAt(laneWarnSeconds + 1)).toBe(0);
        expect(readAt(laneWarnSeconds / 2)).toBeCloseTo(0.25, 1);
        expect(readAt(0)).toBeCloseTo(1, 5);
        //  The first wave's call, from the bell's lead, warns alike: the
        //  bell brings its own dusk, so no world's dusk holds it later.
        expect(readAt(laneWarnSeconds + 1, SiegeStage.Ready)).toBe(0);
        expect(readAt(laneWarnSeconds / 2, SiegeStage.Ready)).toBeCloseTo(
            0.25,
            1,
        );
        expect(readAt(0, SiegeStage.Ready)).toBeCloseTo(1, 5);
        //  Once the wave is out the view fades the glow from where it
        //  stood, so the reader gives none.
        expect(readAt(0, SiegeStage.Wave)).toBe(-1);
        //  It points along the lane's bearing from the lantern.
        expect(glow.lanes[0]).toBeCloseTo(Math.cos(laneAngle), 5);
        expect(glow.lanes[1]).toBeCloseTo(Math.sin(laneAngle), 5);
        expect(glow.lanes.slice(2).every((value) => value === 0)).toBe(true);
    }, 30_000);
});

describe("a night that ends mid-arrival", () => {
    it("never raises its wall after the end", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        ringFirstBell(night, 40);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege stands.");
        //  Lost 2 s after the bell, before its wall's beat.
        const since = () =>
            readUnixSeconds(night.world) -
            (siege.get(SiegeTrait)?.duskAtSeconds ?? 0);
        night.jumpUnix(2 - since());
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Lost,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        night.step(1 / 60);
        //  Through what would have been its rise, within its draw back.
        for (const at of [
            arrival.wall.from + 0.5,
            (arrival.wall.from + arrival.wall.to) / 2,
        ]) {
            night.jumpUnix(at - since());
            page.receive();
            await read();
            expect(isDrawn(column)).toBe(false);
        }
    }, 30_000);
});

describe("a night that ends mid-rise", () => {
    it("takes its wall down at once from the height it reached", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        ringFirstBell(night, 40);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege stands.");
        const since = () =>
            readUnixSeconds(night.world) -
            (siege.get(SiegeTrait)?.duskAtSeconds ?? 0);
        //  Lost with its wall a share of the way up.
        const end = arrival.wall.from + 1.5;
        night.jumpUnix(end - since());
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Lost,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        night.step(1 / 60);
        const heads: number[] = [];
        const climbs: number[] = [];
        const { glow } = column.userData as {
            glow: { climb: { value: number } };
        };
        for (const after of [0.02, 0.5]) {
            night.jumpUnix(end + after - since());
            page.receive();
            await read();
            heads.push(column.getWorldPosition(new Vector3()).y);
            climbs.push(glow.climb.value);
        }
        //  Going down from the height it reached, and gone by half a
        //  second.
        expect(heads[1]).toBeLessThan(heads[0] - 0.5);
        expect(isShown(column)).toBe(false);
        //  Its climb's glow goes down with it, never held at the end's.
        expect(climbs[0]).toBeGreaterThan(0.5);
        expect(climbs[1]).toBeLessThan(climbs[0] * 0.2);
    }, 30_000);
});

describe("the column's end", () => {
    it("sinks the wall at its full rim within a fraction of a second of the night's end, never drawing it in", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        ringFirstBell(night, 40);
        night.jumpUnix(arrival.wall.to + 1);
        page.receive();
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const wholeScale = column.getWorldScale(new Vector3()).x;
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege stands.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Held,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        night.step(1 / 60);
        const readAt = async (seconds: number) => {
            const since =
                readUnixSeconds(night.world) -
                (siege.get(SiegeTrait)?.endedAtSeconds ?? 0);
            night.jumpUnix(seconds - since);
            page.receive();
            await read();
            return {
                scale: column.getWorldScale(new Vector3()).x,
                isShown: isShown(column),
            };
        };
        const early = await readAt(0.1);
        expect(early.scale).toBeCloseTo(wholeScale, 3);
        const gone = await readAt(0.5);
        expect(gone.isShown).toBe(false);
        expect(departure.wall.to * columnLeaveSeconds).toBeLessThanOrEqual(0.5);
    }, 30_000);
});

/** Whether `mesh` and every group it stands in show. */
function isShown(mesh: Mesh) {
    for (let at: Object3D | null = mesh; at; at = at.parent)
        if (!at.visible) return false;
    return true;
}

describe("the column's billows", () => {
    it("move by the room's seconds since its dusk, so a page that joins late draws them where every other page does", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
        });
        ringFirstBell(night);
        night.jumpUnix(100);
        night.step(1 / 60);
        const page = await night.joinPage();
        const read = await render(page.world, <FirstDuskViews />);
        const [column] = await read();
        if (!column) throw new Error("The page draws no column.");
        const { clock } = column.userData as { clock: { value: number } };
        //  The page's renderer has run a few frames; the column's dusk fell
        //  100 s ago on the room's clock, and its rise churned it on.
        expect(clock.value).toBeGreaterThan(99 + arrival.wallChurn);
        expect(clock.value).toBeLessThan(102 + arrival.wallChurn);
    }, 30_000);
});

describe("the sky on a page", () => {
    /** The last lighting the page set with its camera at `x` metres from
     *  the column's lantern, `seconds` after the bell fell. */
    async function readLit(x: number, seconds: number) {
        const night = await openNight({ second: noon });
        ringFirstBell(night);
        night.jumpUnix(seconds);
        const read = await render(
            night.world,
            <>
                <PlaceCamera at={new Vector3(x, 2, 0)} />
                <NightSky />
            </>,
        );
        await read();
        //  Read before the unmount, which hands the lighting back.
        const last = lit.calls.at(-1);
        await unmount?.();
        unmount = undefined;
        return last;
    }
    const reach = rim + firstDuskReach;

    it("follows the clock, and mixes the column's hour in whole inside it", async () => {
        //  The first dusk 200 s into its night; the world still at its
        //  noon, whose clock the jump does not move.
        const inside = await readLit(rim + 5, 200);
        expect(inside?.hour).toBeNull();
        expect(inside?.mix?.hour).toBeCloseTo(
            readCycleHour(cycleSeconds - nightSeconds + 200),
            1,
        );
        expect(inside?.mix?.weight).toBe(1);
        const outside = await readLit(rim + 60, 200);
        expect(outside).toEqual({ hour: null, mix: undefined });
    });

    it("sends the sun's disc share with the mix: out by a noon bell's 2 s, and part way on the column's rim", async () => {
        const early = await readLit(rim + 5, 2);
        expect(early?.mix?.weight).toBeLessThan(1);
        expect(early?.mix?.sunDiscShare).toBe(0);
        const onRim = await readLit(reach, 200);
        const weight = onRim?.mix?.weight ?? 0;
        expect(weight).toBeGreaterThan(0);
        expect(weight).toBeLessThan(arrival.sunDiscOutWeight);
        expect(onRim?.mix?.sunDiscShare).toBe(readSunDiscShare(weight));
    });

    it("mixes in a just-rung column's whole night, past its twilight, so its sky reads as night while its wall rises", async () => {
        const rising = await readLit(rim + 5, arrival.wall.from);
        expect(rising?.mix?.hour).toBeCloseTo(
            readCycleHour(cycleSeconds - nightSeconds + twilightSeconds),
            2,
        );
        expect(rising?.mix?.weight).toBeGreaterThan(0.95);
    });

    it("darkens the view no further once its night ends mid-arrival", async () => {
        const night = await openNight({ second: noon });
        ringFirstBell(night);
        night.jumpUnix(1);
        const siege = night.world.queryFirst(sieges);
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No siege stands.");
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Lost,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        night.step(1 / 60);
        const weights: number[] = [];
        for (const later of [0.1, 2]) {
            night.jumpUnix(later);
            const draw = await render(
                night.world,
                <>
                    <PlaceCamera at={new Vector3(rim + 5, 2, 0)} />
                    <NightSky />
                </>,
            );
            await draw();
            weights.push(lit.calls.at(-1)?.mix?.weight ?? 0);
            await unmount?.();
            unmount = undefined;
        }
        expect(weights[0]).toBeGreaterThan(0);
        expect(weights[1]).toBeLessThanOrEqual(weights[0]);
    });

    it("eases the column in over its edge's few metres and its first seconds", async () => {
        const edge = (await readLit(reach, 200))?.mix?.weight;
        expect(edge).toBeGreaterThan(0.3);
        expect(edge).toBeLessThan(0.7);
        const justRung = (await readLit(rim + 5, 0.5))?.mix?.weight;
        expect(justRung).toBeGreaterThan(0);
        expect(justRung).toBeLessThan(0.5);
    });
});

describe("the column between the room's steps", () => {
    it("raises its wall and churns its billows on every frame at 120 Hz, with no step between", async () => {
        const night = await openNight({
            second: noon,
            role: WorldRole.Room,
            lanterns: [[40, 0]],
        });
        const page = await night.joinPage();
        ringFirstBell(night, 40);
        //  Then at a room's 20 steps a second, as the game plays.
        changeTickRate(night.world, {
            atSeconds: readGameSeconds(night.world) + 0.05,
            tickRate: 20,
        });
        night.step(0.2);
        const siege = night.world.queryFirst(sieges);
        if (!siege) throw new Error("No siege stands.");
        //  Into the wall's rise, which moves on every frame.
        const { from, to } = arrival.wall;
        const since =
            readUnixSeconds(night.world) -
            (siege.get(SiegeTrait)?.duskAtSeconds ?? 0);
        night.jumpUnix((from + to) / 2 - since);
        page.receive();
        const drawnSiege = page.world.queryFirst(sieges);
        if (!drawnSiege) throw new Error("The page holds no siege.");
        const renderer = await create(
            <WorldProvider world={page.world}>
                <FirstDuskViews />
                <StandIn entity={drawnSiege} />
            </WorldProvider>,
        );
        unmount = () => renderer.unmount();
        let column: Mesh | undefined;
        for (let frame = 0; frame < 20 && !column; frame++) {
            await renderer.advanceFrames(1, 1 / 60);
            await act(() => new Promise((done) => setTimeout(done, 5)));
            column = renderer.scene.instance.getObjectByName(
                "first-dusk-column",
            ) as Mesh | undefined;
        }
        if (!column) throw new Error("The page draws no column.");
        const wall = column;
        const { clock } = wall.userData as { clock: { value: number } };
        await act(() =>
            vi.waitFor(() => drawPosesForTest(page.world, { seconds: 0 })),
        );
        const readFrame = async () => {
            await act(async () => {
                drawPosesForTest(page.world, { seconds: 1 / 120 });
                await renderer.advanceFrames(1, 1 / 120);
            });
            return {
                foot: wall.getWorldPosition(new Vector3()).y,
                churn: clock.value,
            };
        };
        const first = await readFrame();
        const second = await readFrame();
        expect(second.foot - first.foot).toBeGreaterThan(1e-3);
        expect(second.churn - first.churn).toBeGreaterThan(1e-3);
    }, 30_000);
});
