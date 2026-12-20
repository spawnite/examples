// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { ProductOwnership, type World } from "@spawnite/engine/core";
import {
    addPlayer,
    createDevtoolsActionContext,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { afterEach, expect, vi } from "vitest";
import { playtestActions } from "../../src/devtools/playtestActions";
import { products } from "../../src/products";
import {
    GunFinish,
    readGunFinishQuery,
    setLocalGunFinish,
    setOthersGunFinish,
    useGunFinish,
} from "../../src/weapons/gunFinish";

//  The play tools dress the local player's own guns, or every other
//  keeper's, on that page alone, with no purchase, over the finish each
//  player wears (`gunFinishWorn.test.tsx`).

const local = vi.hoisted(() => ({ character: null as unknown }));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return { ...engine, useCharacter: () => local.character };
});

afterEach(() => {
    setLocalGunFinish(null);
    setOthersGunFinish(null);
});

/** What `useGunFinish` reads for `character` on a page of `world`. */
async function readFinish(world: World, character: unknown) {
    let read: GunFinish | undefined;
    function Reader() {
        read = useGunFinish(character as Entity);
        return null;
    }
    const renderer = await create(
        <WorldProvider world={world}>
            <Reader />
        </WorldProvider>,
    );
    await act(async () => renderer.unmount());
    return read;
}

/** A world where Ada, who owns both finishes and wears neither, controls
 *  the page's own keeper, beside a keeper no player controls. */
function setUp(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: [characters()], products });
    const stand = (x: number) =>
        spawnBareCharacter(made.world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
    const keeper = stand(0);
    const other = stand(10);
    addPlayer(made.world, {
        name: "Ada",
        controlled: keeper,
        owned: {
            emberLine: ProductOwnership.Bought,
            bone: ProductOwnership.Bought,
        },
    });
    made.step();
    local.character = keeper;
    return { ...made, keeper, other };
}

it("dresses the local player's guns in the finish a play tool picks, and no one else's", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world, keeper, other } = setUp(createTestWorld);
    const names = {
        [GunFinish.EmberLine]: "Looks: guns Ember Line",
        [GunFinish.Bone]: "Looks: guns Bone",
        [GunFinish.Plain]: "Looks: guns plain",
    };
    for (const [finish, name] of Object.entries(names)) {
        const action = playtestActions.find(
            (each) => `${each.group}: ${each.name}` === name,
        );
        expect(action, name).toBeDefined();
        await action?.run(
            createDevtoolsActionContext(world, { send: vi.fn() }),
        );
        expect(await readFinish(world, keeper), name).toBe(finish);
        expect(await readFinish(world, other), name).toBe(GunFinish.Plain);
    }
});

it("dresses every other keeper's guns apart from the local player's", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();
    const { world, keeper, other } = setUp(createTestWorld);
    const action = playtestActions.find(
        (each) =>
            `${each.group}: ${each.name}` === "Looks: other keepers' guns Bone",
    );
    expect(action).toBeDefined();
    await action?.run(createDevtoolsActionContext(world, { send: vi.fn() }));
    expect(await readFinish(world, other)).toBe(GunFinish.Bone);
    expect(await readFinish(world, keeper)).toBe(GunFinish.Plain);
});

it.each([
    {
        search: "?gunFinish=ember-line",
        isOpen: true,
        finish: GunFinish.EmberLine,
    },
    { search: "?profile&gunFinish=bone", isOpen: true, finish: GunFinish.Bone },
    { search: "?gunFinish=bone", isOpen: false, finish: null },
    { search: "", isOpen: true, finish: null },
])(
    "opens every keeper's guns in $finish from $search where the page may read it, none for the finish worn: $isOpen",
    ({ search, isOpen, finish }) => {
        expect(readGunFinishQuery(search, isOpen)).toBe(finish);
    },
);

it("refuses a finish the address misspells, naming the ones there are", () => {
    expect(() => readGunFinishQuery("?gunFinish=ember", true)).toThrow(
        "plain, ember-line, bone",
    );
});
