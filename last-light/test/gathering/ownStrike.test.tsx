// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { afterEach, expect, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    addOrSetTrait,
    box,
    CharacterTrait,
    ClipMarkEvent,
    definePrefab,
    emitEvent,
    OneShotClipTrait,
    readTickRate,
    readTrait,
    requireAuthority,
    setTrait,
    spawn,
    SurfaceType,
    TransformTrait,
    UpperBodyClipTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, inventory, InventoryTrait } from "@spawnite/engine/inventory";
import {
    addPlayer,
    drainEvents,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { hammerKnock } from "@spawnite/assets/sounds";
import {
    chopPitch,
    chopSounds,
    dryStoneSounds,
    fellingChopPitch,
    fellingChopSounds,
} from "../../src/gathering/hitSounds";
import { game } from "../../src/game";
import {
    GatherRefusal,
    GatherTrait,
    readOwnRefusalNote,
    StrokeTargetTrait,
} from "../../src/gathering/gather";
import {
    notePressedGrowth,
    type SmallGrowthSpot,
} from "../../src/gathering/smallGrowth";
import { gathering } from "../../src/gathering/gathering.plugin";
import { readSiteId } from "../../src/gathering/bands";
import { findNodeEntity, GatherNodeTrait } from "../../src/gathering/nodes";
import { NodeResponses, OwnStrike } from "../../src/gathering/NodeResponses";
import { TakeResponses } from "../../src/gathering/TakeResponses";
import { removeItem } from "@spawnite/engine/inventory";
import {
    chopClip,
    chopLastClip,
    Material,
    readMaterialStack,
    NodeKind,
    nodeGathers,
    pickClips,
    Tool,
} from "../../src/gathering/resources";
import { GatherSitesTrait } from "../../src/gathering/scatter";
import { spawnTestLantern } from "../group/fixtures";
import { readTreePays } from "./treePays";

//  The player's own page answers his stroke's strike once, with the chips
//  and the chop or the knock, before the room's hit arrives: a standing stroke's two
//  plays both cross the mark, and only his upper body's play answers. The
//  engine raises a clip mark only where a view draws the clip, so this
//  mounts the answer, then the page's whole answer to hits, and raises
//  each play's mark as the drawn body would.

/** The page's chip bursts, the sounds it played and each one's pitch,
 *  and the character it plays as. */
const page = vi.hoisted(() => ({
    bursts: [] as unknown[],
    knocks: [] as unknown[],
    pitches: [] as unknown[],
    own: undefined as unknown,
    /** Each gain line shown: its text, and what its handle was asked. */
    lines: [] as { text: string; updates: unknown[]; dismissed: unknown[] }[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useParticles: () => ({
        spawn: (...args: unknown[]) => page.bursts.push(args),
    }),
    useCharacter: () => page.own,
    useFloatingText: () => ({
        show: ({ text }: { text: string }) => {
            const line = {
                text,
                updates: [] as unknown[],
                dismissed: [] as unknown[],
            };
            page.lines.push(line);
            //  Shows until it is dismissed, as the test's frames never
            //  age a pool.
            return {
                update: (change: unknown) =>
                    line.dismissed.length === 0 &&
                    line.updates.push(change) > 0,
                dismiss: (options: unknown) => line.dismissed.push(options),
                isShowing: () => line.dismissed.length === 0,
            };
        },
    }),
    //  A sound heard: one per play, in the frame the page asked for it.
    playSound: (url: unknown, options?: { pitch?: unknown }) => {
        page.knocks.push(url);
        page.pitches.push(options?.pitch);
        return { stop: () => undefined, isPlaying: () => false };
    },
}));

const floor = definePrefab("ownStrikeTestFloor", {
    collider: { shape: box({ size: [20, 1, 20] }) },
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    page.bursts.length = 0;
    page.knocks.length = 0;
    page.pitches.length = 0;
    page.lines.length = 0;
    page.own = undefined;
});

/** A keeper with the hatchet in hand and a marked tree in reach. */
function chopReady(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addItem(authority, character, { item: Tool.Axe, count: 1 });
    made.step();
    const hotbarSlot =
        character
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === Tool.Axe) ?? -1;
    writeCommand(authority, player, {
        command: inventory.commands.select,
        payload: { hotbarSlot },
        entity: character,
    });
    made.step(2 * readTickRate(made.world));
    const site = {
        id: readSiteId(NodeKind.MarkedTree, 1, 0),
        kind: NodeKind.MarkedTree,
        x: 1,
        z: 0,
    };
    addOrSetTrait(authority, made.world, GatherSitesTrait, { sites: [site] });
    made.step();
    const tree = findNodeEntity(made.world, site.id);
    if (!tree) throw new Error("No tree stands in reach.");
    return { ...made, character, player, tree };
}

type Ready = ReturnType<typeof chopReady>;

/** The click on the tree, as the room takes it from the page. */
function click(made: Ready) {
    const at = made.tree.get(TransformTrait)?.position;
    writeCommand(requireAuthority(made.world), made.player, {
        command: gathering.commands.swing,
        payload: {
            kind: NodeKind.MarkedTree,
            x: Math.round((at?.x ?? 0) * 10),
            z: Math.round((at?.z ?? 0) * 10),
        },
        entity: made.character,
    });
    made.step();
}

/** The page's answer mounted, with every strike it answers. */
async function mountStrike(made: Ready) {
    const onStrike = vi.fn();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <OwnStrike character={made.character} onStrike={onStrike} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    return onStrike;
}

/** Raises the strike mark of each play of `records` on his body, as the
 *  drawn body reaches it, and lets the page hear them. */
async function crossStrike(
    made: Pick<Ready, "world" | "character">,
    ...records: ({ name: string; plays: number } | undefined)[]
) {
    for (const record of records) {
        if (!record) throw new Error("No play to raise the mark of.");
        emitEvent(
            made.world,
            ClipMarkEvent,
            {
                clip: record.name,
                mark: "strike",
                seconds: nodeGathers[NodeKind.MarkedTree].strikeSeconds,
                play: record.plays,
            },
            { entity: made.character },
        );
    }
    await act(async () => {
        drainEvents(made.world);
    });
}

const upperOf = (made: Pick<Ready, "character">) =>
    made.character.get(UpperBodyClipTrait);
const legsOf = (made: Pick<Ready, "character">) =>
    made.character.get(OneShotClipTrait);

it("answers a standing stroke's strike once, though its two plays both cross the mark", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    const onStrike = await mountStrike(made);
    click(made);
    expect(upperOf(made)?.name).toBe(chopClip);
    expect(legsOf(made)?.name).toBe(chopClip);
    expect(legsOf(made)?.plays).not.toBe(upperOf(made)?.plays);
    //  The whole body's play first, as a page may draw it a frame ahead.
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(onStrike).toHaveBeenCalledTimes(1);
    expect(onStrike.mock.calls[0]?.[0]).toMatchObject({ node: made.tree });
});

it("answers a crouched stroke, on his upper body alone, once", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    const onStrike = await mountStrike(made);
    //  Crouched, as on the move or in the air, the stroke leaves his legs.
    const body = made.character.get(CharacterTrait);
    if (!body) throw new Error("The character has no body.");
    setTrait(requireAuthority(made.world), made.character, CharacterTrait, {
        ...body,
        isCrouched: true,
    });
    click(made);
    expect(upperOf(made)?.name).toBe(chopClip);
    expect(legsOf(made)?.name).not.toBe(chopClip);
    await crossStrike(made, upperOf(made));
    expect(onStrike).toHaveBeenCalledTimes(1);
});

it("answers nothing where the room's hit reached the page before the drawn strike", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    const onStrike = await mountStrike(made);
    click(made);
    const upper = upperOf(made);
    const legs = legsOf(made);
    //  The room's strike lands and clears the swing's pending strike.
    made.step(
        Math.ceil(
            nodeGathers[NodeKind.MarkedTree].strikeSeconds *
                readTickRate(made.world),
        ) + 1,
    );
    expect(made.character.get(GatherTrait)?.strikeAtSeconds).toBeNull();
    await crossStrike(made, legs, upper);
    expect(onStrike).not.toHaveBeenCalled();
});

it("answers the stroke a last stroke took over once, and the last stroke's own plays not again", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    const onStrike = await mountStrike(made);
    click(made);
    const pressed = { upper: upperOf(made), legs: legsOf(made) };
    //  Another player's hit leaves his the last before his strike.
    const record = made.tree.get(GatherNodeTrait);
    if (!record) throw new Error("The tree has no node record.");
    setTrait(requireAuthority(made.world), made.tree, GatherNodeTrait, {
        ...record,
        health: 3,
    });
    await crossStrike(made, pressed.legs, pressed.upper);
    expect(onStrike).toHaveBeenCalledTimes(1);
    made.step(
        Math.ceil(
            nodeGathers[NodeKind.MarkedTree].strikeSeconds *
                readTickRate(made.world),
        ) + 1,
    );
    expect(upperOf(made)?.name).toBe(chopLastClip);
    expect(legsOf(made)?.name).toBe(chopLastClip);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(onStrike).toHaveBeenCalledTimes(1);
});

/** The page's whole answer to hits and takes mounted, playing as
 *  `made`'s keeper. */
async function mountResponses(made: Ready) {
    page.own = made.character;
    const renderer = await create(
        <WorldProvider world={made.world}>
            <NodeResponses />
            <TakeResponses />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    return renderer;
}

/** Steps the room past the stroke's strike, the page hearing its hit. */
async function stepPastStrike(made: Ready) {
    await act(async () => {
        made.step(
            Math.ceil(
                nodeGathers[NodeKind.MarkedTree].strikeSeconds *
                    readTickRate(made.world),
            ) + 1,
        );
        drainEvents(made.world);
    });
}

it("throws one burst of chips and one chop for a standing stroke whose drawn strike comes before the room's hit", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    await mountResponses(made);
    click(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(page.bursts).toHaveLength(1);
    //  Played in the strike's own frame, from the chop's takes, each at
    //  a pitch drawn from its spread.
    expect(page.knocks).toEqual([chopSounds]);
    expect(page.pitches).toEqual([chopPitch]);
    //  The room's hit for the same swing, already answered.
    await stepPastStrike(made);
    expect(page.bursts).toHaveLength(1);
    expect(page.knocks).toEqual([chopSounds]);
});

it("plays the heavier chop at the strike and the creak when the room starts the fall", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    await mountResponses(made);
    //  One hit from felled.
    const record = made.tree.get(GatherNodeTrait);
    if (!record) throw new Error("The tree has no node record.");
    setTrait(requireAuthority(made.world), made.tree, GatherNodeTrait, {
        ...record,
        health: 3,
    });
    click(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(page.knocks).toEqual([fellingChopSounds]);
    expect(page.pitches).toEqual([fellingChopPitch]);
    //  The room starts the fall without replaying the chop.
    await stepPastStrike(made);
    expect(page.knocks).toEqual([
        fellingChopSounds,
        "/assets/sounds/tree-fall-movement.mp3",
    ]);
});

it("throws one burst of chips and one chop for a standing stroke whose room hit comes before the drawn strike", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    await mountResponses(made);
    click(made);
    const upper = upperOf(made);
    const legs = legsOf(made);
    await stepPastStrike(made);
    expect(page.bursts).toHaveLength(1);
    expect(page.knocks).toEqual([chopSounds]);
    await crossStrike(made, legs, upper);
    expect(page.bursts).toHaveLength(1);
    expect(page.knocks).toEqual([chopSounds]);
});

/** A keeper with `tool` in hand on open ground, with no node in reach. */
function toolReady(createTestWorld: CreateTestWorld, tool: Tool) {
    const made = createTestWorld({ plugins: game.plugins });
    const authority = requireAuthority(made.world);
    spawn(authority, floor, { position: [0, -0.5, 0] });
    const character = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    addItem(authority, character, { item: tool, count: 1 });
    made.step();
    const hotbarSlot =
        character
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === tool) ?? -1;
    writeCommand(authority, player, {
        command: inventory.commands.select,
        payload: { hotbarSlot },
        entity: character,
    });
    made.step(2 * readTickRate(made.world));
    return { ...made, character, player };
}

/** A free stroke of the tool in hand, then the swing's record cleared, as
 *  a connected page holds it before the room's state of the swing
 *  arrives: the clip plays from the press, the record trails it. */
function swingFreeUnrecorded(made: ReturnType<typeof toolReady>) {
    const authority = requireAuthority(made.world);
    writeCommand(authority, made.player, {
        command: gathering.commands.swingFree,
        payload: {},
        entity: made.character,
    });
    made.step();
    const held = made.character.get(GatherTrait);
    if (!held) throw new Error("The keeper holds no gather record.");
    setTrait(authority, made.character, GatherTrait, {
        ...held,
        node: null,
        swingStartAtSeconds: -1,
        strikeAtSeconds: null,
        swingEndAtSeconds: null,
    });
}

/** `OwnStrike` mounted with its answer to a stroke at nothing. */
async function mountDry(made: ReturnType<typeof toolReady>) {
    const onDryStroke = vi.fn();
    const renderer = await create(
        <WorldProvider world={made.world}>
            <OwnStrike
                character={made.character}
                onStrike={vi.fn()}
                onDryStroke={onDryStroke}
            />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    return onDryStroke;
}

it("answers a free pick stroke once at its strike mark, before the room's record of the swing reaches the page", async ({
    createTestWorld,
}) => {
    const made = toolReady(createTestWorld, Tool.Pick);
    const onDryStroke = await mountDry(made);
    swingFreeUnrecorded(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(onDryStroke.mock.calls).toEqual([[Tool.Pick]]);
});

it("answers a free stroke of the hatchet once with its own tool, for the small growth it may meet", async ({
    createTestWorld,
}) => {
    const made = toolReady(createTestWorld, Tool.Axe);
    const onDryStroke = await mountDry(made);
    swingFreeUnrecorded(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(onDryStroke.mock.calls).toEqual([[Tool.Axe]]);
});

/** A free axe stroke at a young spruce 0.8 m ahead, with the page's whole
 *  answer to hits mounted, its press noted under the stroke's own press id
 *  plus `offset`, and `setup` made between the press and the strike: the
 *  knocks the drawn strike played and the refusal the page noted. */
async function strikeAtYoung(
    createTestWorld: CreateTestWorld,
    offset: number,
    setup: (made: ReturnType<typeof toolReady>) => void = () => undefined,
) {
    const made = toolReady(createTestWorld, Tool.Axe);
    page.own = made.character;
    const renderer = await create(
        <WorldProvider world={made.world}>
            <NodeResponses />
        </WorldProvider>,
        { camera: { position: [0, 1.5, 5] } },
    );
    unmount = () => renderer.unmount();
    const young: SmallGrowthSpot = {
        name: "spruce-young-b-v2",
        x: 0,
        y: 0,
        z: 0.8,
        height: 2.4,
        bark: 0.05,
        crown: 1,
    };
    swingFreeUnrecorded(made);
    const pressId = readTrait(made.character, StrokeTargetTrait)?.pressId;
    if (pressId === undefined) throw new Error("The stroke names no press.");
    notePressedGrowth(made.world, made.character, pressId + offset, young);
    setup(made);
    made.step();
    await crossStrike(made, legsOf(made), upperOf(made));
    return {
        knocks: [...page.knocks],
        refusal:
            readOwnRefusalNote(made.world, made.character)?.refusal ?? null,
    };
}

it("knocks once at the young spruce the stroke's own press aimed at, as the drawn stroke crosses its strike, and says it is too small to fell", async ({
    createTestWorld,
}) => {
    expect(await strikeAtYoung(createTestWorld, 0)).toEqual({
        knocks: [hammerKnock],
        refusal: GatherRefusal.SmallGrowth,
    });
});

it("answers no young spruce another press aimed at", async ({
    createTestWorld,
}) => {
    expect(await strikeAtYoung(createTestWorld, 1)).toEqual({
        knocks: [],
        refusal: null,
    });
});

it("answers no young spruce a home's land cleared between the press and the strike", async ({
    createTestWorld,
}) => {
    expect(
        await strikeAtYoung(createTestWorld, 0, (made) =>
            spawnTestLantern(made.world, { position: [4, 0, -4] }),
        ),
    ).toEqual({ knocks: [], refusal: null });
});

it("answers no pick stroke at an outcrop as a stroke at nothing", async ({
    createTestWorld,
}) => {
    const made = toolReady(createTestWorld, Tool.Pick);
    const onDryStroke = await mountDry(made);
    const authority = requireAuthority(made.world);
    const site = {
        id: readSiteId(NodeKind.OreOutcrop, 1.5, 0),
        kind: NodeKind.OreOutcrop,
        x: 1.5,
        z: 0,
    };
    addOrSetTrait(authority, made.world, GatherSitesTrait, { sites: [site] });
    made.step();
    if (!findNodeEntity(made.world, site.id))
        throw new Error("No outcrop stands in reach.");
    writeCommand(authority, made.player, {
        command: gathering.commands.swing,
        payload: { kind: NodeKind.OreOutcrop, x: 15, z: 0 },
        entity: made.character,
    });
    made.step();
    expect(upperOf(made)?.name).toBe(pickClips[0]);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(onDryStroke).not.toHaveBeenCalled();
});

/** A scenery boulder's stand-in: a solid of rock that is no node. Its far
 *  side stands clear of the character's capsule. */
const rock = definePrefab("ownStrikeTestRock", {
    collider: { shape: box({ size: [2, 2, 0.9] }), surface: SurfaceType.Rock },
});

it("knocks once with one burst of chips for a free pick stroke at scenery rock, which a stop ends after its strike", async ({
    createTestWorld,
}) => {
    const made = toolReady(createTestWorld, Tool.Pick);
    //  Ahead of him, under the crosshair of a camera behind him, its
    //  face 1.3 m from his feet: within the pick's reach.
    spawn(requireAuthority(made.world), rock, { position: [0, 1, 0.85] });
    made.step();
    page.own = made.character;
    const renderer = await create(
        <WorldProvider world={made.world}>
            <NodeResponses />
        </WorldProvider>,
        { camera: { position: [0, 1.5, 5] } },
    );
    unmount = () => renderer.unmount();
    swingFreeUnrecorded(made);
    const upper = upperOf(made);
    if (!upper) throw new Error("No stroke plays on his upper body.");
    //  Downed past the strike: the stop empties the record and raises the
    //  mark it crossed, beside the whole body's play.
    setTrait(requireAuthority(made.world), made.character, UpperBodyClipTrait, {
        ...upper,
        name: "",
    });
    await crossStrike(made, legsOf(made), {
        name: upper.name,
        plays: upper.plays,
    });
    expect(page.bursts).toHaveLength(1);
    expect(page.knocks).toEqual([dryStoneSounds]);
});

/** A free pick stroke at the scenery rock ahead, with an ore outcrop at
 *  `at` and `setup` made first: the chip bursts and the knocks it threw. */
async function strikeBesideOutcrop(
    createTestWorld: CreateTestWorld,
    at: { x: number; z: number },
    setup: (made: ReturnType<typeof toolReady>, outcrop: Entity) => void = () =>
        undefined,
) {
    const made = toolReady(createTestWorld, Tool.Pick);
    const authority = requireAuthority(made.world);
    //  Its face 1.3 m ahead of his feet, under the crosshair.
    spawn(authority, rock, { position: [0, 1, 0.85] });
    const site = {
        id: readSiteId(NodeKind.OreOutcrop, at.x, at.z),
        kind: NodeKind.OreOutcrop,
        ...at,
    };
    addOrSetTrait(authority, made.world, GatherSitesTrait, { sites: [site] });
    made.step();
    const outcrop = findNodeEntity(made.world, site.id);
    if (!outcrop) throw new Error("No outcrop stands.");
    setup(made, outcrop);
    made.step();
    page.own = made.character;
    const renderer = await create(
        <WorldProvider world={made.world}>
            <NodeResponses />
        </WorldProvider>,
        { camera: { position: [0, 1.5, 5] } },
    );
    unmount = () => renderer.unmount();
    swingFreeUnrecorded(made);
    //  The stroke's two plays, his legs' and his upper body's, cross the
    //  mark, as a standing stroke's do.
    await crossStrike(made, legsOf(made), upperOf(made));
    return { bursts: page.bursts.length, knocks: [...page.knocks] };
}

//  A spent ore rock's rubble stops nothing, so a stroke at the scenery
//  rock behind it knocks.
it("knocks at the rock behind a spent ore rock's rubble", async ({
    createTestWorld,
}) => {
    expect(
        await strikeBesideOutcrop(
            createTestWorld,
            { x: 0, z: 0.8 },
            (made, outcrop) => {
                const node = outcrop.get(GatherNodeTrait);
                if (!node) throw new Error("The outcrop holds no node.");
                setTrait(
                    requireAuthority(made.world),
                    outcrop,
                    GatherNodeTrait,
                    { ...node, health: 0 },
                );
            },
        ),
    ).toEqual({ bursts: 1, knocks: [dryStoneSounds] });
});

it("knocks at the rock behind an ore rock a home's land cleared, which stands no solid", async ({
    createTestWorld,
}) => {
    expect(
        await strikeBesideOutcrop(createTestWorld, { x: 0, z: 0.8 }, (made) =>
            spawnTestLantern(made.world, { position: [4, 0, -4] }),
        ),
    ).toEqual({ bursts: 1, knocks: [dryStoneSounds] });
});

it("knocks at rock beside an outcrop that is no part of its stone", async ({
    createTestWorld,
}) => {
    //  1.7 m from the struck point, inside the search's 2 m and past the
    //  outcrop's own stone.
    expect(
        await strikeBesideOutcrop(createTestWorld, { x: 1.6, z: 0.8 }),
    ).toEqual({ bursts: 1, knocks: [dryStoneSounds] });
});

it("knocks nothing for a free pick stroke at rock past the pick's reach, as at an outcrop stood too far to mine", async ({
    createTestWorld,
}) => {
    const made = toolReady(createTestWorld, Tool.Pick);
    //  Its face 1.5 m from his feet: past the 1.36 m the pick's point
    //  meets a stone within, short of the 1.96 m the knock once allowed.
    spawn(requireAuthority(made.world), rock, { position: [0, 1, 1.05] });
    made.step();
    page.own = made.character;
    const renderer = await create(
        <WorldProvider world={made.world}>
            <NodeResponses />
        </WorldProvider>,
        { camera: { position: [0, 1.5, 5] } },
    );
    unmount = () => renderer.unmount();
    swingFreeUnrecorded(made);
    const upper = upperOf(made);
    if (!upper) throw new Error("No stroke plays on his upper body.");
    await crossStrike(made, upper, {
        name: upper.name,
        plays: upper.plays,
    });
    expect(page.bursts).toHaveLength(0);
    expect(page.knocks).toEqual([]);
});

it("shows one gain line at the drawn strike, which the room's take confirms with no second line", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    await mountResponses(made);
    click(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    //  On the beat, with the chop and its chips.
    const [first] = readTreePays(readSiteId(NodeKind.MarkedTree, 1, 0));
    expect(page.lines.map(({ text }) => text)).toEqual([`+${first} Wood`]);
    expect(page.knocks).toHaveLength(1);
    await stepPastStrike(made);
    expect(page.lines).toHaveLength(1);
    expect(page.lines[0]).toMatchObject({ updates: [], dismissed: [] });
});

it("withdraws the gain line shown at a strike the room refuses, once its word on the strike comes with no take, and draws none", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    const renderer = await mountResponses(made);
    click(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(page.lines).toHaveLength(1);
    //  The hatchet leaves his bag before the room's strike, which then
    //  lands nothing.
    removeItem(requireAuthority(made.world), made.character, {
        item: Tool.Axe,
        count: 1,
    });
    await stepPastStrike(made);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(page.lines[0]?.dismissed).toEqual([]);
    //  A quarter second on, no take came for it.
    made.step(readTickRate(made.world) / 4);
    await act(() => renderer.advanceFrames(1, 1 / 60));
    expect(page.lines[0]?.dismissed).toEqual([{ fadeSeconds: 0.1 }]);
    expect(page.lines).toHaveLength(1);
});

it("shows no gain line at a strike whose stroke the bag has no room for", async ({
    createTestWorld,
}) => {
    const made = chopReady(createTestWorld);
    await mountResponses(made);
    const stacks = made.character.get(InventoryTrait)?.stacks ?? [];
    for (let slot = 0; slot < stacks.length; slot++)
        if (!stacks[slot])
            addItem(requireAuthority(made.world), made.character, {
                item: Material.Ore,
                count: readMaterialStack(Material.Ore),
            });
    click(made);
    await crossStrike(made, legsOf(made), upperOf(made));
    expect(page.knocks).toHaveLength(1);
    await stepPastStrike(made);
    expect(page.lines).toEqual([]);
});
