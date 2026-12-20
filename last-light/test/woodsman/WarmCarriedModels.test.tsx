// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { PackModel } from "../../src/woodsman/Pack";
import { Tool } from "../../src/gathering/tool";
import { ToolFinish } from "../../src/woodsman/toolFinish";
import { readToolMaterial } from "../../src/woodsman/toolLooks";
import { toolModels } from "../../src/woodsman/toolModels";
import { WarmCarriedModels } from "../../src/woodsman/WarmCarriedModels";

//  A keeper's first stroke draws his tool and, with the first wood taken,
//  the pack's load for the first time: each draws through an instanced
//  batch whose program would build in that frame. The warm-up holds a
//  hidden copy of each, as the hand and the pack draw it.

/** Each model drawn, whether inside the warm copies, with its material
 *  and its batching. */
const copies = vi.hoisted(
    () =>
        [] as {
            isWarm: boolean;
            name: string;
            material: unknown;
            instanced: boolean;
        }[],
);

vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createContext, createElement, use } = await import("react");
    const Warm = createContext(false);
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        WarmCopies: ({ children }: { children?: unknown }) =>
            createElement(Warm, { value: true }, children as never),
        ModelView: (props: {
            name: string;
            material?: unknown;
            instanced?: boolean;
        }) => {
            copies.push({
                isWarm: use(Warm),
                name: props.name,
                material: props.material,
                instanced: props.instanced ?? false,
            });
            return null;
        },
    };
});

afterEach(() => {
    copies.length = 0;
    vi.unstubAllEnvs();
});

it("holds every tool in every finish and every pack piece, hidden and instanced as the hand and the pack draw them", async () => {
    const page = await create(<WarmCarriedModels />);
    const tools = Object.values(Tool).flatMap((tool) =>
        Object.values(ToolFinish).map((finish) => ({
            isWarm: true,
            name: toolModels[tool],
            material: readToolMaterial(finish),
            instanced: true,
        })),
    );
    const pack = Object.values(PackModel).map((name) => ({
        isWarm: true,
        name,
        material: undefined,
        instanced: true,
    }));
    expect(copies).toEqual(expect.arrayContaining([...tools, ...pack]));
    expect(copies).toHaveLength(tools.length + pack.length);
    await act(async () => page.unmount());
});

it("warms nothing in a room that asks WARM_FELL=off, for the row that prices it", async () => {
    vi.stubEnv("WARM_FELL", "off");
    const page = await create(<WarmCarriedModels />);
    expect(copies).toEqual([]);
    await act(async () => page.unmount());
});
