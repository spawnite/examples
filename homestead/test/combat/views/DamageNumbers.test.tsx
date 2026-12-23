// @vitest-environment jsdom
import { holdTestTempo } from "../tempo";
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { DamagedEvent, TransformTrait, type Entity } from "@spawnite/engine";
import { type Camera, Vector3, type Vector3Like } from "three";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { damageNumberTuning } from "../../../src/combat/damageNumbers";
import { SwordStruckEvent } from "../../../src/combat/swordplay";
import { DamageNumbers } from "../../../src/combat/views/DamageNumbers";
import { healthBarHeight } from "../../../src/combat/views/OverheadHealth";

holdTestTempo();

//  The engine's events and floating text are pinned by their own tests;
//  the mocks hand the view a blow on the player and read where each number
//  stands.

/** What a hit's handler receives. */
interface Struck {
    entity: Entity;
    record: object;
}

const handlers = new Map<unknown, (struck: Struck) => void>();
const shown: Vector3Like[] = [];
const texts: string[] = [];
const transform: { record?: { position: Vector3Like } } = {};
const player = { get: () => transform.record } as unknown as Entity;

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => ({}),
    readLocalCharacter: () => player,
    useEvent: (event: unknown, handler: (struck: Struck) => void) =>
        handlers.set(event, handler),
    useFloatingText: () => ({
        show: ({ at, text }: { at: Vector3Like; text: string }) => {
            shown.push({ x: at.x, y: at.y, z: at.z });
            texts.push(text);
            return {
                dismiss: () => undefined,
                update: (change: { text: string }) => texts.push(change.text),
            };
        },
    }),
}));

afterEach(() => {
    handlers.clear();
    shown.length = 0;
    texts.length = 0;
});

/** A transform record as a frame lends it: a read of its position throws
 *  once the frame it was handed in ends, as a development world's borrow
 *  check does. */
function lendTransform({ x, y, z }: Vector3Like) {
    const frame = { isOpen: true };
    const read = (value: number) => {
        if (!frame.isOpen)
            throw new Error("The position was read after its frame ended");
        return value;
    };
    transform.record = {
        position: {
            get x() {
                return read(x);
            },
            get y() {
                return read(y);
            },
            get z() {
                return read(z);
            },
        },
    };
    return () => {
        frame.isOpen = false;
    };
}

it("sums two blows on the player in one frame into one number, over the first blow's point", async () => {
    const renderer = await create(<DamageNumbers />);
    onTestFinished(() => act(async () => renderer.unmount()));
    const hurt = handlers.get(DamagedEvent);
    if (!hurt) expect.unreachable("no DamagedEvent handler");
    const endFirstBlow = lendTransform({ x: 1, y: 0.5, z: 2 });
    hurt({ entity: player, record: { amount: 5 } });
    endFirstBlow();
    const endSecondBlow = lendTransform({ x: 3, y: 1.5, z: 4 });
    hurt({ entity: player, record: { amount: 7 } });
    endSecondBlow();
    //  One number, 0.2 m over the player's bar, that reads the sum.
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ x: 1, z: 2 });
    expect(shown[0].y).toBeCloseTo(0.5 + healthBarHeight + 0.2);
    expect(texts).toEqual(["5", "12"]);
});

/** An entity standing at `position`, as an enemy the view reads. */
const standAt = (position: Vector3Like) =>
    ({
        get: (trait: unknown) =>
            trait === TransformTrait ? { position } : undefined,
    }) as unknown as Entity;

it("moves the player's number aside from the enemy that hit, standing in front", async () => {
    const renderer = await create(<DamageNumbers />);
    onTestFinished(() => act(async () => renderer.unmount()));
    const hurt = handlers.get(DamagedEvent);
    if (!hurt) expect.unreachable("no DamagedEvent handler");
    const endBlow = lendTransform({ x: 1, y: 0.5, z: 2 });
    //  The enemy stands 1 m south, between the player and the camera.
    hurt({
        entity: player,
        record: { amount: 5, source: standAt({ x: 1, y: 0, z: 3 }) },
    });
    endBlow();
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0].x - 1)).toBeGreaterThanOrEqual(
        damageNumberTuning.faceClearance,
    );
    expect(shown[0].z).toBe(2);
});

it("moves an enemy's number aside from the player standing behind it", async () => {
    const renderer = await create(<DamageNumbers />);
    onTestFinished(() => act(async () => renderer.unmount()));
    const struck = handlers.get(SwordStruckEvent);
    if (!struck) expect.unreachable("no SwordStruckEvent handler");
    //  The player stands 1 m north of the pea, over it on screen.
    const endFrame = lendTransform({ x: 4, y: 0, z: 4 });
    struck({
        entity: standAt({ x: 4, y: 0, z: 5 }),
        record: { swing: 1, damage: 3, level: 0, x: 4, y: 0, z: 5 },
    });
    endFrame();
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0].x - 4)).toBeGreaterThanOrEqual(
        damageNumberTuning.faceClearance,
    );
    expect(shown[0].z).toBe(5);
});

it("keeps an enemy's number its text's width clear of the player at a far zoom", async () => {
    const aim = { camera: undefined as Camera | undefined };
    function FarCamera() {
        const camera = useThree((state) => state.camera);
        //  100 m back, so a screen pixel covers about 0.2 m there.
        camera.position.set(4, 0, 105);
        camera.lookAt(4, 0, 0);
        camera.updateMatrixWorld();
        aim.camera = camera;
        return null;
    }
    const renderer = await create(
        <>
            <FarCamera />
            <DamageNumbers />
        </>,
    );
    onTestFinished(() => act(async () => renderer.unmount()));
    const struck = handlers.get(SwordStruckEvent);
    if (!struck) expect.unreachable("no SwordStruckEvent handler");
    const endFrame = lendTransform({ x: 4, y: 0, z: 4 });
    struck({
        entity: standAt({ x: 4, y: 0, z: 5 }),
        record: { swing: 1, damage: 3, level: 0, x: 4, y: 0, z: 5 },
    });
    endFrame();
    const camera = aim.camera ?? expect.unreachable("no camera");
    const toPixels = (x: number, z: number) =>
        (new Vector3(x, 0, z).project(camera).x * 1280) / 2;
    expect(
        Math.abs(toPixels(shown[0].x, shown[0].z) - toPixels(4, 4)),
    ).toBeGreaterThanOrEqual(damageNumberTuning.textClearance);
});
