import { act, render } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, vi } from "vitest";
import { AudioBusName } from "@spawnite/engine";
import { Vector3 } from "three";
import {
    teleport,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest, test } from "@spawnite/engine/testing";
import {
    ChestAnsweredEvent,
    type ChestAnswer,
} from "../../src/landmarks/chest";
import {
    chestOpenSound,
    LandmarksView,
} from "../../src/landmarks/LandmarksHud";
import { chestMoment } from "../../src/landmarks/chestMoment";
import { emberBurst } from "@spawnite/assets/sounds";
import { PayTier } from "../../src/landmarks/pay";
import { tierCues } from "../../src/landmarks/payCues";
import { ChestRefusal } from "../../src/landmarks/record";
import { bandOneFort, type LandmarkSite } from "../../src/landmarks/sites";

const page = vi.hoisted(() => ({
    playSound: vi.fn(),
    world: undefined as World | undefined,
    opener: "",
    answer: new Map<string, (event: { record: ChestAnswer }) => void>(),
    /** Whether a world read reads the world, or answers null. */
    isReading: false,
    character: undefined as Entity | undefined,
    sites: null as readonly LandmarkSite[] | null,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Hud: ({ children }: PropsWithChildren) => children,
        Panel: ({ children }: PropsWithChildren) => children,
        Views: ({ children }: PropsWithChildren) => children,
        playSound: page.playSound,
        preloadSound: () => undefined,
        readGameSeconds: () => 0,
        useCharacter: () => page.character,
        useEvent: (
            event: unknown,
            answer: (event: { record: ChestAnswer }) => void,
        ) => {
            if (event === ChestAnsweredEvent)
                page.answer.set(page.opener, answer);
        },
        useHas: () => false,
        useWorld: () => page.world,
        useWorldRead: (read: (world: World) => unknown) =>
            page.isReading && page.world ? read(page.world) : null,
    };
});
vi.mock("../../src/landmarks/GuardianBar", () => ({ GuardianBar: () => null }));
vi.mock("../../src/landmarks/ChestReveal", () => ({
    ChestReveal: ({ stacks }: { stacks: ChestAnswer["stacks"] }) => (
        <ul aria-label="From the chest">
            {stacks.map(({ item, count }) => (
                <li key={item}>{`${count} ${item}`}</li>
            ))}
        </ul>
    ),
    readChestRevealMs: () => 3_000,
}));
vi.mock("../../src/landmarks/sites", async (importOriginal) => {
    const sites =
        await importOriginal<typeof import("../../src/landmarks/sites")>();
    return {
        ...sites,
        readLandmarkSites: (world: World) =>
            page.sites ?? sites.readLandmarkSites(world),
    };
});

test("each credited opener hears its tier sound once, and refusals play no sound", ({
    createTestWorld,
}) => {
    page.world = createTestWorld().world;
    page.opener = "Ada";
    const ada = render(<LandmarksView />);
    page.opener = "Bea";
    const bea = render(<LandmarksView />);
    const answer = (
        opener: string,
        tier: ChestAnswer["tier"],
        refusal: ChestAnswer["refusal"],
    ) => {
        const hear = page.answer.get(opener);
        if (!hear) throw new Error(`No chest listener for ${opener}.`);
        page.opener = opener;
        act(() =>
            hear({ record: { tier, refusal, stacks: [], opensAtSeconds: 0 } }),
        );
    };
    answer("Ada", PayTier.Draw, "");
    answer("Ada", "", ChestRefusal.OpenedThisClear);
    answer("Bea", "", ChestRefusal.BagFull);
    answer("Bea", PayTier.Hoard, "");
    expect(page.playSound.mock.calls).toEqual([
        [tierCues[PayTier.Draw].sound, { bus: AudioBusName.Interface }],
        [tierCues[PayTier.Hoard].sound, { bus: AudioBusName.Interface }],
    ]);
    ada.unmount();
    bea.unmount();
});

test("shows no lamp warning beside a watch fort, since every lamp is lit", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld();
    page.world = world;
    page.sites = [bandOneFort];
    //  The player stands at the fort's middle.
    const character = world.spawn(TransformTrait);
    runAuthoritativeSystemForTest({ world, step }, (authority) =>
        teleport(authority, character, {
            position: new Vector3(
                bandOneFort.middle.x,
                0,
                bandOneFort.middle.z,
            ),
        }),
    );
    page.character = character;
    page.isReading = true;
    const view = render(<LandmarksView />);
    expect(view.queryByText(/lamp/)).toBeNull();
    view.unmount();
    page.isReading = false;
    page.sites = null;
    page.character = undefined;
});

test("an opening that paid plays its moment, the latch and creak at once, the embers as the lid clears and the tier's sound with the first stack, and shows its stacks in place of the line", ({
    createTestWorld,
}) => {
    page.world = createTestWorld().world;
    page.opener = "Ada";
    page.playSound.mockClear();
    const view = render(<LandmarksView />);
    const hear = page.answer.get("Ada");
    if (!hear) throw new Error("No chest listener.");
    act(() =>
        hear({
            record: {
                tier: PayTier.Draw,
                refusal: "",
                stacks: [
                    { item: "wood", count: 6 },
                    { item: "ore", count: 2 },
                ],
                opensAtSeconds: 0,
            },
        }),
    );
    const played = page.playSound.mock.calls.map((call: unknown[]) => [
        call[0],
        (call[1] as { delaySeconds?: number }).delaySeconds,
    ]);
    expect(played.slice(0, 3)).toEqual([
        [chestOpenSound, 0],
        [emberBurst, chestMoment.spillAtMs / 1000],
        [tierCues[PayTier.Draw].sound, chestMoment.firstStackMs / 1000],
    ]);
    //  The second stack knocks softly a step later.
    expect(played[3][1]).toBe(
        (chestMoment.firstStackMs + chestMoment.stackStepMs) / 1000,
    );
    expect(view.getByRole("list", { name: "From the chest" }).textContent).toBe(
        "6 wood2 ore",
    );
    expect(view.queryByText(/taken/)).toBeNull();
    view.unmount();
});
