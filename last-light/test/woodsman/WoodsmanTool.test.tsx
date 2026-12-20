// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    createGameWorld,
    readyRendererForTest,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import {
    addTraitForTest,
    runAfterPoseForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Object3D, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import { Tool } from "../../src/gathering/tool";
import {
    setMountedTool,
    useIsToolInRightHand,
    useMountedTools,
} from "../../src/woodsman/toolInHand";
import { ToolCarryAction, ToolCarryTrait } from "../../src/woodsman/toolCarry";
import { WoodsmanTool } from "../../src/woodsman/WoodsmanTool";

//  The keeper's tool view and the gun's view share his right hand: the
//  real `WoodsmanTool` mounted beside what the gun's view reads of the
//  hand, `useIsToolInRightHand`, each pose run as the engine runs it after it
//  poses him. No body is drawn, so the page draws no clip: a carry and a
//  return show the tool in hand, and an equip shows it at none. Mocked:
//  `ModelView`, which draws the tools' models.

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return { ...engine, ModelView: () => null };
});

const page = vi.hoisted(() => ({ isHandTaken: false }));

function HandProbe({ entity }: { entity: Entity }) {
    page.isHandTaken = useIsToolInRightHand(entity);
    return null;
}

const undo: (() => unknown)[] = [];
afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
});

const carry = { tool: Tool.Axe, action: ToolCarryAction.Carry, play: 0 };
const cleared = { tool: null, action: ToolCarryAction.Carry, play: 0 };

/** A keeper carrying the hatchet, its view mounted and posed once. */
async function mountCarrying() {
    const world = createGameWorld(game);
    undo.push(() => world.destroy());
    const character = spawnBareCharacter(world, {
        position: new Vector3(),
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addTraitForTest(character, ToolCarryTrait, carry);
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={world}>
            <WoodsmanTool entity={character} />
            <HandProbe entity={character} />
        </WorldProvider>,
    );
    undo.push(() => act(() => view.unmount()));
    const root = new Object3D();
    const pose = () => {
        act(() => runAfterPoseForTest(character, root));
    };
    const record = (value: typeof carry | typeof cleared) => {
        act(() => setTraitForTest(character, ToolCarryTrait, value));
    };
    const mounted = () => useMountedTools.getState().tools.get(character);
    pose();
    expect(mounted()).toBe(Tool.Axe);
    return { pose, record, mounted };
}

it("holds the gun back through a return the page still draws after the room clears the record, and lets it in at the let-go", async () => {
    const { pose, record, mounted } = await mountCarrying();
    record({ ...carry, action: ToolCarryAction.Unequip, play: 9 });
    pose();
    record(cleared);
    expect(mounted()).toBe(Tool.Axe);
    expect(page.isHandTaken).toBe(true);
    //  The page draws no return past its let-go.
    pose();
    expect(mounted()).toBeUndefined();
    expect(page.isHandTaken).toBe(false);
});

it("lets the gun in at once on a page that skipped the return", async () => {
    const { record, mounted } = await mountCarrying();
    record(cleared);
    expect(mounted()).toBeUndefined();
    expect(page.isHandTaken).toBe(false);
});

it("mounts the same tool equipped again only once the page draws its grab, after a skipped return", async () => {
    const { pose, record, mounted } = await mountCarrying();
    //  Both records reach the page between two poses.
    record(cleared);
    record({ ...carry, action: ToolCarryAction.Equip, play: 12 });
    expect(mounted()).toBeUndefined();
    pose();
    expect(mounted()).toBeUndefined();
});

it("keeps two worlds' keepers apart in the page's store of mounted tools, though their numbers in their worlds match", () => {
    const [first, second] = [0, 1].map(() => {
        const world = createGameWorld(game);
        undo.push(() => world.destroy());
        return spawnBareCharacter(world, {
            position: new Vector3(),
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
    });
    expect(first.id()).toBe(second.id());
    setMountedTool(first, Tool.Axe);
    undo.push(() => setMountedTool(first, null));
    const { tools } = useMountedTools.getState();
    expect(tools.get(first)).toBe(Tool.Axe);
    expect(tools.has(second)).toBe(false);
});
