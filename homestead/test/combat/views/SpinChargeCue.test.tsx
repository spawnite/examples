// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { act, create } from "@react-three/test-renderer";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import type { Entity } from "@spawnite/engine";
import type { Mesh, RingGeometry } from "three";
import { afterEach, expect, it, vi } from "vitest";
import {
    findSwing,
    SwingName,
    type SwordState,
} from "../../../src/combat/swordplay";
import { CharacterView } from "../../../src/combat/views/Characters";
import {
    SpinChargeCue,
    spinChargeFillName,
} from "../../../src/combat/views/Combo";

holdTestTempo();

//  The engine's Emitter is pinned by its own tests; the mock reads the
//  rate the cue hands it.

const entity = { id: "player" } as unknown as Entity;
let sword: Pick<SwordState, "isCharging" | "swing" | "heldSeconds"> | undefined;
const rates: number[] = [];

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    readTrait: () => sword,
    useTrait: () => undefined,
    //  Homestead's view asks whether the map shows the health bar: a world
    //  that holds no map trait stands on the farm, which shows it.
    useWorld: () => ({ get: () => undefined }),
    useWorldRead: (read: () => unknown) => read(),
    Emitter: ({ rateMultiplier }: { rateMultiplier: number }) => {
        rates.push(rateMultiplier);
        return null;
    },
}));

//  The view reads its light with React's own `use`, plain like the rest.
vi.mock("react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react")>()),
    use: () => true,
}));

afterEach(() => {
    sword = undefined;
    rates.length = 0;
});

type FoundProps = { children?: ReactNode; entity?: Entity };

const findElements = (
    node: ReactNode,
    type: unknown,
): ReactElement<FoundProps>[] => {
    if (Array.isArray(node))
        return node.flatMap((child) => findElements(child, type));
    if (!isValidElement<FoundProps>(node)) return [];
    return [
        ...(node.type === type ? [node] : []),
        ...findElements(node.props.children, type),
    ];
};

it("draws the spin's charge cue in the character's view", () => {
    //  The hooks are mocked plain, so the view's element tree reads as a call.
    const cues = findElements(CharacterView({ entity }), SpinChargeCue);
    expect(cues.map((cue) => cue.props.entity)).toEqual([entity]);
});

it("draws embers while the spin charges and none before", async () => {
    sword = { isCharging: false, swing: 0, heldSeconds: 0 };
    const idle = await create(<SpinChargeCue entity={entity} />);
    expect(rates).toEqual([]);
    await act(async () => idle.unmount());

    sword = { isCharging: true, swing: 0, heldSeconds: 0.3 };
    const charging = await create(<SpinChargeCue entity={entity} />);
    expect(rates.at(-1)).toBeGreaterThan(0);
    await act(async () => charging.unmount());
});

//  The ring's arc is the charge's share: half the ring at half the hold,
//  the whole ring at the ready.
it("fills the ring at the feet with the charge's share", async () => {
    const charge = findSwing(SwingName.Spin)?.chargeSeconds ?? 1;
    const arcAt = async (heldSeconds: number) => {
        sword = { isCharging: true, swing: 0, heldSeconds };
        const cue = await create(<SpinChargeCue entity={entity} />);
        //  The gold fill alone, never the dark track under it, which is a
        //  whole ring at any share.
        const arcs = cue.scene
            .findAll((node) => node.instance.name === spinChargeFillName)
            .map((mesh) => readThetaLength(mesh.instance));
        await act(async () => cue.unmount());
        expect(arcs).toHaveLength(1);
        return arcs[0];
    };
    expect(await arcAt(charge / 2)).toBeCloseTo(Math.PI, 1);
    expect(await arcAt(charge)).toBeCloseTo(2 * Math.PI);
});

//  The test renderer types a node's instance loosely; a ring's mesh holds
//  a RingGeometry.
const readThetaLength = (instance: unknown) =>
    ((instance as Mesh).geometry as RingGeometry).parameters.thetaLength;
