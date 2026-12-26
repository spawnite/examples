// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    useTrait,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import {
    holdInput,
    ProductOwnership,
    stepSeconds,
} from "@spawnite/engine/core";
import { setOwnedProductsForTest } from "@spawnite/engine/testing";
import { beforeAll, expect, onTestFinished, vi } from "vitest";
import {
    HorseCall,
    useHorseCall,
    type HorseCanter,
} from "../../src/farm/CalledHorse";
import {
    horseArrivalSeconds,
    horses,
    MountTrait,
} from "../../src/farm/horse.plugin";
import { it, openFarm } from "./farmyard";
import { untilCommitted } from "../runInAct";

//  The horse's call as the character's view reads it: on foot with the
//  horse coming from the render that sees the mount, and for the game's
//  0.6 s, whatever the wall clock does.

beforeAll(async () => {
    await readyRendererForTest();
});

/** What one render of the character's view read. */
interface CallRender {
    isMounted: boolean;
    call: HorseCall | null;
    endsAtSeconds: number | null;
}

/** What `CallProbe` takes. */
interface CallProbeProps {
    character: Entity;
    renders: CallRender[];
}

/** Reads the mount and the call as `CharacterView` does, at each render. */
function CallProbe({ character, renders }: CallProbeProps) {
    const isMounted = useTrait(character, MountTrait)?.isMounted ?? false;
    const canter: HorseCanter | null = useHorseCall(character);
    renders.push({
        isMounted,
        call: canter?.call ?? null,
        endsAtSeconds: canter?.endsAtSeconds ?? null,
    });
    return null;
}

//  The farm mounted headless takes several seconds on a cold worker.
const timeout = 30_000;

it(
    "draws the farmer on foot with the horse coming from the first render that sees the mount, for the game's arrival seconds and not the wall clock's",
    { timeout },
    async ({ scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        const renders: CallRender[] = [];
        await untilCommitted(farm);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CallProbe character={character} renders={renders} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        onTestFinished(() => {
            vi.useRealTimers();
        });

        await act(async () => {
            holdInput(farm, horses.inputs.ride, true);
            stepSeconds(farm, 0.05);
            holdInput(farm, horses.inputs.ride, false);
        });
        const mountedRenders = renders.filter((render) => render.isMounted);
        //  A second of the wall clock and frames drawn, with no step of
        //  the game: the canter holds where it stands.
        await act(async () => {
            vi.advanceTimersByTime(1000);
            await renderer.advanceFrames(30, 1 / 60);
        });
        const heldCall = renders.at(-1)?.call;
        await act(async () => {
            stepSeconds(farm, horseArrivalSeconds + 0.05);
            await renderer.advanceFrames(2, 1 / 60);
        });
        const arrivedCall = renders.at(-1)?.call;

        expect(mountedRenders.length).toBeGreaterThan(0);
        expect(mountedRenders.map((render) => render.call)).toEqual(
            mountedRenders.map(() => HorseCall.Arriving),
        );
        expect(heldCall).toBe(HorseCall.Arriving);
        expect(arrivedCall).toBeNull();
    },
);

//  The page can first see the mount steps after the call, as on a slow
//  frame: the canter still reaches the farmer as the step's hold on him
//  ends, never later.
it.for([
    { seenAfterSeconds: 0.3, seenCall: HorseCall.Arriving },
    { seenAfterSeconds: horseArrivalSeconds + 0.1, seenCall: null },
])(
    "ends the canter with the step's hold when the page first sees the mount $seenAfterSeconds s after the call",
    { timeout },
    async ({ seenAfterSeconds, seenCall }, { scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        const renders: CallRender[] = [];
        await untilCommitted(farm);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CallProbe character={character} renders={renders} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());

        await act(async () => {
            holdInput(farm, horses.inputs.ride, true);
            stepSeconds(farm, 1 / 60);
            holdInput(farm, horses.inputs.ride, false);
            stepSeconds(farm, seenAfterSeconds - 1 / 60);
        });
        const seen = renders.find((render) => render.isMounted)?.call;
        await act(async () => {
            stepSeconds(farm, horseArrivalSeconds - seenAfterSeconds + 0.05);
            await renderer.advanceFrames(2, 1 / 60);
        });

        expect(seen).toBe(seenCall);
        expect(renders.at(-1)?.call).toBeNull();
    },
);

//  A dismount and a new call can both land between two renders, so the
//  page sees the farmer mounted at each: the new call's hold still draws
//  him on foot with the horse coming, after the last canter ended and
//  while it still runs.
it.for([
    { firstSeenSeconds: horseArrivalSeconds + 0.1 },
    { firstSeenSeconds: 0.2 },
])(
    "draws the next call's canter when the page misses the dismount between two renders $firstSeenSeconds s after the first call",
    { timeout },
    async ({ firstSeenSeconds }, { scene }) => {
        const { farm, character, player } = await openFarm(scene);
        setOwnedProductsForTest(farm.world, player, {
            horse: ProductOwnership.Bought,
        });
        const renders: CallRender[] = [];
        await untilCommitted(farm);
        const renderer = await create(
            <WorldProvider world={farm.world}>
                <CallProbe character={character} renders={renders} />
            </WorldProvider>,
        );
        onTestFinished(() => renderer.unmount());
        const press = () => {
            holdInput(farm, horses.inputs.ride, true);
            stepSeconds(farm, 1 / 60);
            holdInput(farm, horses.inputs.ride, false);
            stepSeconds(farm, 1 / 60);
        };

        await act(async () => {
            press();
            stepSeconds(farm, firstSeenSeconds);
            await renderer.advanceFrames(1, 1 / 60);
        });
        await act(async () => {
            press();
            press();
        });
        const mount = character.get(MountTrait);

        expect(mount?.isMounted).toBe(true);
        expect(renders.at(-1)).toMatchObject({
            call: HorseCall.Arriving,
            endsAtSeconds: mount?.arrivesAtSeconds,
        });
    },
);
