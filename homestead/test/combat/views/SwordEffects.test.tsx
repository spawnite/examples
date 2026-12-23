// @vitest-environment node
import { holdTestTempo } from "../tempo";
import { act, create } from "@react-three/test-renderer";
import type { Entity } from "@spawnite/engine";
import { Texture } from "three";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { SkillName, SkillStruckEvent } from "../../../src/combat/skillHits";
import { SwordStruckEvent } from "../../../src/combat/swordplay";
import {
    SwordEffects,
    swordFlipbooks,
} from "../../../src/combat/views/Swordplay";

holdTestTempo();

//  The engine's events and particles are pinned by their own tests; the
//  mocks hand each mounted view the same strike, as the world hands every
//  listener each event.

/** What a struck event's handler receives. */
interface Struck {
    entity: Entity;
    record: object;
}

const handlers = new Map<unknown, ((struck: Struck) => void)[]>();

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useEvent: (event: unknown, handler: (struck: Struck) => void) => {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    useParticles: () => ({ emit: () => undefined }),
    useSpriteTexture: () => new Texture(),
    readTrait: () => undefined,
}));

afterEach(() => {
    handlers.clear();
    vi.restoreAllMocks();
});

const striker = { id: () => 1 } as unknown as Entity;
const bystander = { id: () => 2 } as unknown as Entity;
const target = { id: () => 3 } as unknown as Entity;
const at = { x: 1, y: 0, z: 2 };

/** Mounts a sword view for each of `entities`, the striker's and another
 *  player's by default, and counts the cut lines played. */
async function mountSwordViews(entities = [striker, bystander]) {
    const played = vi
        .spyOn(swordFlipbooks, "play")
        .mockImplementation(() => undefined);
    const renderer = await create(
        <>
            {entities.map((entity) => (
                <SwordEffects key={entity.id()} entity={entity} />
            ))}
        </>,
    );
    onTestFinished(() => act(async () => renderer.unmount()));
    return played;
}

/** Hands one event to every view that listens for it. */
function emit(event: unknown, record: object) {
    for (const handler of handlers.get(event) ?? [])
        handler({ entity: target, record });
}

it("plays one cut line for a sword strike with two sword views mounted", async () => {
    const played = await mountSwordViews();
    emit(SwordStruckEvent, { ...at, swing: 1, by: striker });
    expect(played).toHaveBeenCalledTimes(1);
});

it("plays one cut line for a multi slash hit with two sword views mounted", async () => {
    const played = await mountSwordViews();
    emit(SkillStruckEvent, {
        ...at,
        skill: SkillName.TripleSlash,
        by: striker,
    });
    expect(played).toHaveBeenCalledTimes(1);
});

it("plays no cut line for another player's strike", async () => {
    const played = await mountSwordViews([bystander]);
    emit(SwordStruckEvent, { ...at, swing: 1, by: striker });
    expect(played).not.toHaveBeenCalled();
});
