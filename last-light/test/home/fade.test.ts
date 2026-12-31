// @vitest-environment node
import { describe, expect } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    addTrait,
    BodyTrait,
    box,
    castRay,
    CharacterCapsuleTrait,
    ColliderTrait,
    destroy,
    CommandStatus,
    GroundTrait,
    HealthTrait,
    InteractTrait,
    isEvery,
    onTraitRemove,
    readTrait,
    readWorldTick,
    removeTrait,
    requireAuthority,
    requireHeightfieldSurface,
    sendCommand,
    setCollider,
    setTrait,
    spawn,
    TargetableTrait,
    teleport,
    TransformTrait,
    type Entity,
    readUnixSeconds,
} from "@spawnite/engine/core";
import {
    building,
    BuildRefusal,
    demolishPiece,
    movePiece,
    PieceTrait,
    replacePiece,
} from "@spawnite/engine/building";
import {
    addPlayer,
    addTraitForTest,
    captureWorldForTest,
    it,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    setTraitForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { LootTrait, StorageTrait } from "@spawnite/engine/inventory";
import { Material } from "../../src/gathering/resources";
import { canOpenHomeStorage } from "../../src/home/chest";
import { DoorTrait, setDoorOpen } from "../../src/home/doors";
import {
    findClearPlaces,
    homeFadeAfterSeconds,
    homeFadeSeconds,
    HomeFadeTrait,
    readBackSeconds,
    readFadeEdge,
    readFadeRadius,
    returnPiece,
    takePiece,
} from "../../src/home/fade";
import { homePressTolerance } from "../../src/home/pressTolerance";
import {
    homePieces,
    readHomeColliders,
    type HomeCollider,
} from "../../src/home/kit";
import { readWallAnchor, storeyLevels } from "../../src/home/layout";
import { Facing, HomePiece } from "../../src/home/pieces";
import {
    HomeGoneTrait,
    HomeHeldTrait,
    KilnInput,
    KilnRecordTrait,
    KilnTrait,
} from "../../src/home/traits";
import { LanternPieceTrait } from "../../src/lantern/save";
import { playtest } from "../../src/devtools/playtest.plugin";
import { HomeWallTrait } from "../../src/night/shades";
import { spawnTestLantern } from "../group/fixtures";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { readLightRadius } from "../../src/lantern/lantern";
import { readLanternLights } from "../../src/night/lanterns";
import { dawnSeconds, nightSeconds } from "../../src/night/clock";
import { columnLeaveSeconds, firstDuskReach } from "../../src/night/firstDusk";
import {
    callSiege,
    endSiege,
    isAtBuilding,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { NightRole } from "../../src/night/record";
import { readStartList } from "../../src/night/list";
import {
    at,
    baseLevel,
    blockCell,
    groundY,
    makeSite,
    mustPlace,
    mustStand,
    placeAs,
    post,
    site,
    start,
    type Site,
} from "./site";

//  The bell's sweep: a rung night takes every home piece inside its column
//  for the night, and gives each back as it stood when the night ends.

it("returns a gone floor without a sweep on the recovery tick", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const { world } = made;
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const isRecoveryTick = () =>
        isEvery({ world, tick: readWorldTick(world) }, 1);
    while (!isRecoveryTick()) made.step();
    made.step();
    runAuthoritativeSystemForTest(made, (step) => takePiece(step, floor));
    expect(floor.has(HomeGoneTrait)).toBe(true);
    while (!isRecoveryTick()) {
        made.step();
        expect(floor.has(HomeGoneTrait)).toBe(true);
    }
    made.step();
    expect(floor.has(HomeGoneTrait)).toBe(false);
});

/** A small home: a floor, a wall on its west edge, a door on its south
 *  edge, a chest and a kiln on the floor, at level 3 for the door. */
async function buildHome(made: Site) {
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const south = readWallAnchor(2, true, 74, 76, baseLevel);
    const door = await mustPlace(made, HomePiece.Door, south.cell, {
        quarterTurns: south.quarterTurns,
    });
    const chest = await mustPlace(made, HomePiece.Chest, at(77, 0, 75));
    const kiln = await mustPlace(made, HomePiece.Kiln, at(76, 0, 76));
    return { floor, wall, door, chest, kiln };
}

/** The account of the keeper a case stands where a piece returns. */
const keeper = "bo";

/** A night rung at the site's lantern, under way, listing the home's
 *  members inside its circle and `listed`: a keeper off the list would
 *  stand outside its wall from the bell. */
function ring(made: Site, firstDusk = false, listed: readonly string[] = []) {
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        return callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            list: [
                ...readStartList(step.world, lantern, ""),
                ...listed.map((account) => ({
                    account,
                    role: NightRole.Member,
                })),
            ],
            isOpen: true,
            firstDusk,
        });
    });
    if (!siege) throw new Error("No siege.");
    return siege;
}

/** Steps the site `seconds` on, a tenth at a time. */
function pass(made: Site, from: number, seconds: number) {
    for (let at = 0.1; at <= seconds + 1e-6; at += 0.1) {
        setUnixSeconds(made.world, from + at);
        made.step();
    }
    return from + seconds;
}

/** The piece a ray straight down onto `x`, `z` from 6 m up meets first,
 *  or null where it meets none but the ground. */
function readStoodOn(made: Site, x: number, z: number) {
    const hit = castRay(made.world, {
        from: new Vector3(x, groundY + 6, z),
        direction: new Vector3(0, -1, 0),
        maxDistance: 10,
    });
    return hit?.entity?.has(PieceTrait) ? hit.entity : null;
}

/** Whether a ray across `piece`'s middle a metre up meets it. */
function isMet(made: Site, piece: Entity, along: "x" | "z") {
    const middle = piece.get(TransformTrait)!.position;
    const from = new Vector3(middle.x, middle.y + 1.1, middle.z);
    const direction = new Vector3(
        along === "x" ? 1 : 0,
        0,
        along === "z" ? 1 : 0,
    );
    from.addScaledVector(direction, -3);
    const hit = castRay(made.world, { from, direction, maxDistance: 6 });
    return hit?.entity === piece;
}

it("takes every piece inside the column as its edge passes, and leaves one outside it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    //  Walls of the home a metre either side of the column's reach, and a
    //  neighbour's wall inside it, on a lantern of its own.
    const reach = readLightRadius(3) + firstDuskReach;
    const far = spawnPiece(made, HomePiece.Wall, {
        x: post.x + reach + 1,
        lantern: made.lantern,
    });
    const near = spawnPiece(made, HomePiece.Wall, {
        x: post.x + reach - 1,
        lantern: made.lantern,
    });
    const neighbour = spawnTestLantern(made.world, {
        position: [site.x - 60, groundY, site.z],
        level: 3,
        planter: "cy",
    });
    const theirs = spawnPiece(made, HomePiece.Wall, {
        x: site.x - 10,
        lantern: neighbour,
    });
    made.step();
    const floorAt = home.floor.get(TransformTrait)!.position;
    expect(readStoodOn(made, floorAt.x, floorAt.z)).toBe(home.floor);
    expect(isMet(made, far, "z")).toBe(true);
    expect(home.wall.has(HomeWallTrait)).toBe(true);
    const [light] = readLanternLights(made.world);
    const wallAt = home.wall.get(TransformTrait)!.position.clone();
    expect(isAtBuilding(made.world, wallAt, light)).toBe(true);

    ring(made);
    made.step();
    const fades = made.world.query(HomeFadeTrait);
    expect(fades).toHaveLength(1);
    expect(fades[0].get(HomeFadeTrait)?.radius).toBeCloseTo(reach);

    pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    for (const piece of Object.values(home))
        expect(piece.has(HomeGoneTrait)).toBe(true);
    //  Nothing stands on it, meets it, presses it or aims at it.
    expect(readStoodOn(made, floorAt.x, floorAt.z)).toBeNull();
    expect(isMet(made, home.wall, "x")).toBe(false);
    expect(home.chest.has(InteractTrait)).toBe(false);
    expect(home.kiln.has(InteractTrait)).toBe(false);
    expect(home.door.has(InteractTrait)).toBe(false);
    expect(home.wall.has(TargetableTrait)).toBe(false);
    //  No night's route stops short at it, though it keeps its mark for
    //  its return.
    expect(isAtBuilding(made.world, wallAt, light)).toBe(false);
    expect(home.wall.has(HomeWallTrait)).toBe(true);
    expect(canOpenHomeStorage(made.world, made.character, home.chest)).toBe(
        false,
    );
    //  The home's wall a metre inside the reach goes; its wall a metre
    //  past it, and the neighbour's inside it, stand.
    expect(near.has(HomeGoneTrait)).toBe(true);
    expect(far.has(HomeGoneTrait)).toBe(false);
    expect(isMet(made, far, "z")).toBe(true);
    expect(theirs.has(HomeGoneTrait)).toBe(false);
    expect(isMet(made, theirs, "z")).toBe(true);
});

it("drops a keeper on a middle floor, a keeper on the roof and a creature to the ground as the edge passes, unhurt, and stands the stack back clear of them", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    //  Three floors stacked on one block, each storey on a wall under it.
    const middle = await mustPlace(
        made,
        HomePiece.Floor,
        blockCell(0, 0, storeyLevels),
    );
    const upperWall = readWallAnchor(
        2,
        false,
        76,
        74,
        baseLevel + storeyLevels,
    );
    await mustPlace(made, HomePiece.Wall, upperWall.cell, {
        quarterTurns: upperWall.quarterTurns,
    });
    //  A third floor stands only as a save kept it from before the height
    //  rule, which a player's placement meets.
    const roof = mustStand(
        made,
        HomePiece.Floor,
        blockCell(0, 0, storeyLevels * 2),
    );
    const stack = [home.floor, middle, roof];
    const [groundAt, middleAt, roofAt] = stack.map(
        (floor) => floor.get(TransformTrait)!.position,
    );
    const stand = (
        on: { x: number; y: number; z: number },
        dx: number,
        dz: number,
    ) =>
        spawnBareCharacter(made.world, {
            position: { x: on.x + dx, y: on.y + 0.05, z: on.z + dz },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
    const bo = stand(middleAt, 1.5, -1.2);
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    const cy = stand(roofAt, -1.2, -1.2);
    addPlayer(made.world, { name: "Cy", account: "cy", controlled: cy });
    //  A body no player controls, as the Deep's creatures are. The three
    //  stand apart, so none lands on another.
    const shade = stand(middleAt, -1.2, 1.5);
    const bodies = [bo, cy, shade];
    const feet = () =>
        bodies.map((body) => body.get(TransformTrait)!.position.y);
    pass(made, start - 2, 1);
    //  Each stands on its floor before the bell.
    feet().forEach((y, index) =>
        expect(y).toBeCloseTo([middleAt, roofAt, middleAt][index].y, 1),
    );
    const siege = ring(made, false, [keeper, "cy"]);
    const gone = pass(
        made,
        start,
        homeFadeAfterSeconds + homeFadeSeconds + 0.5,
    );
    expect(stack.every((floor) => floor.has(HomeGoneTrait))).toBe(true);
    //  Time to land: the roof's keeper falls two storeys.
    const now = pass(made, gone, 4);
    //  Down through every gone floor to the ground under the stack, the
    //  roof's keeper two storeys, with no harm: the game has no fall damage.
    for (const y of feet()) {
        expect(y).toBeLessThan(groundAt.y + 0.3);
        expect(y).toBeGreaterThan(groundAt.y - 0.6);
    }
    expect(bodies.map((body) => body.get(HealthTrait)?.current)).toEqual([
        100, 100, 100,
    ]);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    pass(made, now, columnLeaveSeconds + 0.5);
    //  The whole stack stands again, nobody inside the floors over the
    //  ground, and nobody under the ground floor's top.
    expect(stack.some((floor) => floor.has(HomeGoneTrait))).toBe(false);
    const slab = readColliders(HomePiece.Floor)[0];
    for (const body of bodies) {
        const at = body.get(TransformTrait)!.position;
        for (const floor of [middle, roof]) {
            const { position, rotation } = floor.get(TransformTrait)!;
            expect(isInsideBox(at, position, rotation, slab)).toBe(false);
        }
        expect(at.y).toBeGreaterThan(groundAt.y - 0.05);
        expect(body.get(HealthTrait)?.current).toBe(100);
    }
});

it("keeps a chest's stacks through the night, shut while its home is gone", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    const storage = home.chest.get(StorageTrait)!;
    const stacks = storage.stacks.map((stack, index) =>
        index === 0 ? { item: Material.Wood, count: 7 } : stack,
    );
    setTraitForTest(home.chest, StorageTrait, { stacks });
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(home.chest.has(HomeGoneTrait)).toBe(true);
    expect(canOpenHomeStorage(made.world, made.character, home.chest)).toBe(
        false,
    );
    expect(home.chest.get(StorageTrait)?.stacks).toEqual(stacks);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    expect(home.chest.has(HomeGoneTrait)).toBe(false);
    expect(home.chest.get(StorageTrait)?.stacks).toEqual(stacks);
    expect(canOpenHomeStorage(made.world, made.character, home.chest)).toBe(
        true,
    );
});

it("refuses a player's piece inside a standing sweep, and takes a system's in the step it stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    //  A step on, past any one-second pass's tick.
    setUnixSeconds(made.world, now + 0.1);
    made.step();
    //  The night's lock holds a player's placement until the night ends.
    expect(
        (await placeAs(made, HomePiece.Floor, blockCell(1, 0))).answer,
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
    });
    const placed = mustStand(made, HomePiece.Floor, blockCell(1, 0));
    expect(placed.has(HomeGoneTrait)).toBe(true);
    const at = placed.get(TransformTrait)!.position;
    expect(readStoodOn(made, at.x, at.z)).toBeNull();
});

it("takes a piece linked to the home after its sweep began once the edge passes, and leaves one never linked", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    ring(made);
    //  The sweep stands and has passed over the home's pieces once.
    const now = pass(made, start, 0.5);
    const reach = readLightRadius(3) + firstDuskReach;
    //  Two walls a metre inside the reach: one spawned with its link, one
    //  linked a step later, and a third never linked.
    const born = spawnPiece(made, HomePiece.Wall, {
        x: post.x + reach - 1,
        lantern: made.lantern,
    });
    const later = spawnPiece(made, HomePiece.Wall, {
        x: site.x - reach + 1,
    });
    const loose = spawnPiece(made, HomePiece.Wall, { x: site.x + 4 });
    setUnixSeconds(made.world, now + 0.1);
    made.step();
    addTraitForTest(later, LanternPieceTrait, { lantern: made.lantern });
    pass(made, now + 0.1, homeFadeAfterSeconds + homeFadeSeconds);
    expect(born.has(HomeGoneTrait)).toBe(true);
    expect(later.has(HomeGoneTrait)).toBe(true);
    expect(loose.has(HomeGoneTrait)).toBe(false);
});

it("leaves a piece whose link is taken off, and a piece in a gone piece's place, while the sweep stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    const reach = readLightRadius(3) + firstDuskReach;
    const unlinked = spawnPiece(made, HomePiece.Wall, {
        x: site.x - reach + 1,
        lantern: made.lantern,
    });
    const gone = spawnPiece(made, HomePiece.Wall, {
        x: site.x + 4,
        lantern: made.lantern,
    });
    ring(made);
    const now = pass(made, start, 0.5);
    const writer = requireAuthority(made.world);
    removeTrait(writer, unlinked, LanternPieceTrait);
    destroy(writer, gone);
    //  A piece of no home, which may take the gone wall's slot.
    const newer = spawnPiece(made, HomePiece.Wall, { x: site.x + 4 });
    pass(made, now, homeFadeAfterSeconds + homeFadeSeconds);
    expect(unlinked.has(HomeGoneTrait)).toBe(false);
    expect(newer.has(HomeGoneTrait)).toBe(false);
});

it("burns nothing in a gone kiln and gives its input the time it had left", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    //  A wood 5 s from its charcoal as the sweep out ends, so 5 to 8.5 s
    //  from it as the edge takes the kiln.
    const startedAtSeconds =
        start - 10 + homeFadeAfterSeconds + homeFadeSeconds;
    setTraitForTest(home.kiln, KilnTrait, {
        queue: [KilnInput.Wood],
        startedAtSeconds,
    });
    setTraitForTest(home.kiln, KilnRecordTrait, {
        queue: [KilnInput.Wood],
        startedAtSeconds,
        laneOffsetsSeconds: [],
        heldAtSeconds: 0,
        stacks: [],
    });
    const siege = ring(made);
    let now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(home.kiln.has(HomeGoneTrait)).toBe(true);
    now = pass(made, now, 30);
    expect(readCharcoal(home.kiln)).toBe(0);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    now = pass(made, now, columnLeaveSeconds + 0.2);
    expect(home.kiln.has(HomeGoneTrait)).toBe(false);
    //  Back with what it had left as it went, 5 to 8.5 s.
    now = pass(made, now, 3);
    expect(readCharcoal(home.kiln)).toBe(0);
    pass(made, now, 6);
    expect(readCharcoal(home.kiln)).toBe(1);
});

it("holds a gone kiln's burn when it is taken down, giving its unburnt input back", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    //  A wood 5 s from its charcoal as the sweep out ends, so 5 to 8.5 s
    //  from it as the edge takes the kiln.
    const startedAtSeconds =
        start - 10 + homeFadeAfterSeconds + homeFadeSeconds;
    setTraitForTest(home.kiln, KilnTrait, {
        queue: [KilnInput.Wood],
        startedAtSeconds,
    });
    setTraitForTest(home.kiln, KilnRecordTrait, {
        queue: [KilnInput.Wood],
        startedAtSeconds,
        laneOffsetsSeconds: [],
        heldAtSeconds: 0,
        stacks: [],
    });
    ring(made);
    pass(made, start, 30);
    expect(home.kiln.has(HomeGoneTrait)).toBe(true);
    //  Player take-down is refused during the home's night; room demolition
    //  still holds the gone kiln's burn and returns its unburnt input.
    const refused = sendCommand(made.world, building.commands.remove, {
        piece: home.kiln,
        store: false,
    });
    made.step();
    expect(await refused).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: "Wait for your home's night to end",
    });
    const removed = runAuthoritativeSystemForTest(made, (step) =>
        demolishPiece(step, home.kiln),
    );
    expect(removed.refusal).toBeUndefined();
    made.step();
    const dropped = new Map<string, number>();
    for (const loot of made.world.query(LootTrait)) {
        const stack = loot.get(LootTrait);
        if (stack)
            dropped.set(
                stack.item,
                (dropped.get(stack.item) ?? 0) + stack.count,
            );
    }
    expect(dropped.get(Material.Charcoal) ?? 0).toBe(0);
    expect(dropped.get(Material.Wood)).toBe(4);
});

it("returns what a sweep held in the step the sweep ends", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    //  A floor on the lantern's own foot, where the edge reaches last.
    const [light] = readLanternLights(made.world);
    const foot = light.entity.get(TransformTrait)!.position;
    const floor = spawn(
        requireAuthority(made.world),
        homePieces[HomePiece.Floor],
        {
            position: [foot.x, groundY, foot.z],
            traits: [
                LanternPieceTrait({ lantern: light.entity }),
                PieceTrait({
                    piece: HomePiece.Floor,
                    x: Math.round(foot.x / 2),
                    y: baseLevel,
                    z: Math.round(foot.z / 2),
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        },
    );
    const siege = ring(made);
    let now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(floor.has(HomeGoneTrait)).toBe(true);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    //  Up to the step the sweep ends in, and no further.
    while (made.world.query(HomeFadeTrait).length > 0) {
        now += 0.1;
        setUnixSeconds(made.world, now);
        made.step();
    }
    expect(floor.has(HomeGoneTrait)).toBe(false);
});

it("gives every piece back as the night ends, a door open as it stood", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    runAuthoritativeSystemForTest(made, (step) =>
        setDoorOpen(step, home.door, true),
    );
    const siege = ring(made);
    let now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(home.door.has(HomeGoneTrait)).toBe(true);

    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    now = pass(made, now, columnLeaveSeconds + 0.2);
    for (const piece of Object.values(home))
        expect(piece.has(HomeGoneTrait)).toBe(false);
    const floorAt = home.floor.get(TransformTrait)!.position;
    expect(readStoodOn(made, floorAt.x, floorAt.z)).toBe(home.floor);
    expect(isMet(made, home.wall, "x")).toBe(true);
    expect(home.chest.get(InteractTrait)?.prompt).toBe("Open");
    expect(home.kiln.get(InteractTrait)?.prompt).toBe("Open");
    expect(home.wall.has(TargetableTrait)).toBe(true);
    //  The door stands open, its leaf a trigger, its prompt to close.
    expect(home.door.get(DoorTrait)?.isOpen).toBe(true);
    expect(home.door.get(InteractTrait)?.prompt).toBe("Close");
    expect(isMet(made, home.door, "z")).toBe(false);
    expect(canOpenHomeStorage(made.world, made.character, home.chest)).toBe(
        true,
    );
    //  The sweep is gone once back.
    pass(made, now, 0.5);
    expect(made.world.query(HomeFadeTrait)).toHaveLength(0);
});

it("moves a creature standing where a piece returns clear of it, as it does a keeper", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    const chestAt = home.chest.get(TransformTrait)!.position.clone();
    const chestTurn = home.chest.get(TransformTrait)!.rotation.clone();
    const chestBox = readColliders(HomePiece.Chest);
    //  A body no player controls, as the Deep's creatures are, where the
    //  chest stood.
    const shade = spawnBareCharacter(made.world, {
        position: { x: chestAt.x, y: chestAt.y, z: chestAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.5);
    const after = shade.get(TransformTrait)!.position;
    //  Either moved clear of the returned chest, or the chest still waits.
    expect(
        !home.chest.has(HomeGoneTrait) &&
            isInsideBox(after, chestAt, chestTurn, chestBox[0]),
    ).toBe(false);
});

it("moves a creature standing in a returning wall clear of it and of a returning chest behind it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    //  Against the wall's outside face, where its west way out leads, a
    //  metre from the post: a save's chest from before the clear ring.
    const behind = mustStand(made, HomePiece.Chest, at(75, 0, 75));
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(behind.has(HomeGoneTrait)).toBe(true);
    const placed = [
        [home.wall, readColliders(HomePiece.Wall)[0]],
        [behind, readColliders(HomePiece.Chest)[0]],
    ] as const;
    const wallAt = home.wall.get(TransformTrait)!.position;
    const behindAt = behind.get(TransformTrait)!.position;
    const shade = spawnBareCharacter(made.world, {
        position: { x: wallAt.x, y: wallAt.y, z: behindAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    made.step();
    const [wall, wallBox] = placed[0];
    const { position, rotation } = wall.get(TransformTrait)!;
    expect(
        isInsideBox(
            shade.get(TransformTrait)!.position,
            position,
            rotation,
            wallBox,
        ),
    ).toBe(true);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.5);
    const after = shade.get(TransformTrait)!.position;
    expect(home.wall.has(HomeGoneTrait)).toBe(false);
    expect(behind.has(HomeGoneTrait)).toBe(false);
    for (const [piece, collider] of placed) {
        const transform = piece.get(TransformTrait)!;
        expect(
            !piece.has(HomeGoneTrait) &&
                isInsideBox(
                    after,
                    transform.position,
                    transform.rotation,
                    collider,
                ),
        ).toBe(false);
    }
});

it("moves a character that arrives inside a piece in the step it returns, after the sweep's own rules", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const behind = mustStand(made, HomePiece.Chest, at(75, 0, 75));
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    const wallAt = home.wall.get(TransformTrait)!.position.clone();
    const behindAt = behind.get(TransformTrait)!.position.clone();
    const shade = spawnBareCharacter(made.world, {
        position: { x: wallAt.x - 12, y: wallAt.y, z: wallAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    made.step();
    //  The step the sweep ends: its rules first, then a teleport into the
    //  wall, as a later rule's or a respawn's, then the return.
    setUnixSeconds(made.world, now + columnLeaveSeconds + 1);
    runAuthoritativeSystemForTest(made, (step) =>
        teleport(step, shade, {
            position: { x: wallAt.x, y: wallAt.y, z: behindAt.z },
            keepVelocity: false,
        }),
    );
    //  Read in that step's end, before any recovery of the next.
    expect(made.world.query(HomeFadeTrait)).toHaveLength(0);
    expect(home.wall.has(HomeGoneTrait)).toBe(false);
    expect(behind.has(HomeGoneTrait)).toBe(false);
    const after = shade.get(TransformTrait)!.position;
    for (const [piece, collider] of [
        [home.wall, readColliders(HomePiece.Wall)[0]],
        [behind, readColliders(HomePiece.Chest)[0]],
    ] as const) {
        const transform = piece.get(TransformTrait)!;
        expect(
            isInsideBox(
                after,
                transform.position,
                transform.rotation,
                collider,
            ),
        ).toBe(false);
    }
});

it("moves a creature standing in a returning floor's slab onto it, never under it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const { floor: upper } = await buildHome(made);
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(upper.has(HomeGoneTrait)).toBe(true);
    const { position: floorAt, rotation: floorTurn } =
        upper.get(TransformTrait)!;
    const slab = readColliders(HomePiece.Floor)[0];
    //  Feet a tenth into the slab's 0.25 m, held there each step until the
    //  floor returns, as a creature on a floor over lower ground stands.
    const inSlab = { x: floorAt.x + 1, y: floorAt.y - 0.1, z: floorAt.z + 1 };
    const shade = spawnBareCharacter(made.world, {
        position: inSlab,
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    let at = now;
    for (let index = 0; index < 100 && upper.has(HomeGoneTrait); index++) {
        runAuthoritativeSystemForTest(made, (step) =>
            teleport(step, shade, { position: inSlab, keepVelocity: false }),
        );
        at += 0.1;
        setUnixSeconds(made.world, at);
        made.step();
    }
    expect(upper.has(HomeGoneTrait)).toBe(false);
    pass(made, at, 0.5);
    const after = shade.get(TransformTrait)!.position;
    expect(isInsideBox(after, floorAt, floorTurn, slab)).toBe(false);
    expect(after.y).toBeGreaterThan(floorAt.y - 0.05);
});

it("moves a keeper standing where a piece returns clear of it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    //  A keeper comes in where the chest stood, which meets nothing.
    const chestAt = home.chest.get(TransformTrait)!.position.clone();
    const chestTurn = home.chest.get(TransformTrait)!.rotation.clone();
    const chestBox = readColliders(HomePiece.Chest);
    expect(home.chest.has(HomeGoneTrait)).toBe(true);
    const bo = spawnBareCharacter(made.world, {
        position: { x: chestAt.x, y: chestAt.y, z: chestAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    const inside = bo.get(TransformTrait)!.position.clone();
    expect(isInsideBox(inside, chestAt, chestTurn, chestBox[0])).toBe(true);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    expect(home.chest.has(HomeGoneTrait)).toBe(false);
    const feet = bo.get(TransformTrait)!.position;
    expect(isInsideBox(feet, chestAt, chestTurn, chestBox[0])).toBe(false);
    //  Out by the nearest side, not flung.
    expect(feet.distanceTo(inside)).toBeLessThan(1.5);
});

it("moves a keeper whose capsule is as short as its width out of a returning chest", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    const chestAt = home.chest.get(TransformTrait)!.position.clone();
    const chestTurn = home.chest.get(TransformTrait)!.rotation.clone();
    const [chestBox] = readColliders(HomePiece.Chest);
    //  A sphere of a capsule: its height twice its radius, the least a
    //  capsule takes.
    const bo = spawnBareCharacter(made.world, {
        position: { x: chestAt.x, y: chestAt.y, z: chestAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addTraitForTest(bo, CharacterCapsuleTrait, { radius: 0.28, height: 0.56 });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    expect(home.chest.has(HomeGoneTrait)).toBe(false);
    const feet = bo.get(TransformTrait)!.position;
    expect(
        isInsideBox(feet, chestAt, chestTurn, chestBox, {
            radius: 0.28,
            height: 0.56,
        }),
    ).toBe(false);
});

it("moves a keeper by a returning chest's end at the ground's edge out of a side the edge leaves open", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    const chestAt = home.chest.get(TransformTrait)!.position.clone();
    const chestTurn = home.chest.get(TransformTrait)!.rotation.clone();
    const [chestBox] = readColliders(HomePiece.Chest);
    const [length] = (chestBox.shape as unknown as { size: number[] }).size;
    //  Bo by the chest's east end, whose way out east, the nearest, lies
    //  past the ground's edge: a teleport there stands Bo back inside.
    const east = new Vector3(1, 0, 0).applyQuaternion(chestTurn).x > 0 ? 1 : -1;
    const end = new Vector3(east * (length / 2 - 0.15), 0, 0)
        .applyQuaternion(chestTurn)
        .add(chestAt);
    const ground = made.world.queryFirst(GroundTrait)!;
    const surface = ground.get(GroundTrait)!.surface;
    setTraitForTest(ground, GroundTrait, {
        surface: Object.freeze({
            ...requireHeightfieldSurface(surface),
            width: 2 * (end.x + 0.4),
        }),
    });
    const bo = spawnBareCharacter(made.world, {
        position: { x: end.x, y: end.y, z: end.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    expect(home.chest.has(HomeGoneTrait)).toBe(false);
    const feet = bo.get(TransformTrait)!.position;
    expect(isInsideBox(feet, chestAt, chestTurn, chestBox)).toBe(false);
});

it("moves a keeper past a returning chest's blocked nearest ways to a clear one", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    const chestAt = home.chest.get(TransformTrait)!.position.clone();
    const chestTurn = home.chest.get(TransformTrait)!.rotation.clone();
    const [chestBox] = readColliders(HomePiece.Chest);
    //  Crates no sweep takes, against the chest's two long sides, where
    //  its nearest ways out lead.
    const crate: HomeCollider = {
        shape: box({ size: [1.2, 1.6, 0.8] }),
        offset: [0, 0.8, 0],
    };
    const crates = [-1, 1].map((side) => {
        const position = new Vector3(0, 0, side * 0.95)
            .applyQuaternion(chestTurn)
            .add(chestAt);
        return {
            at: position,
            entity: spawn(requireAuthority(made.world), {
                position: [position.x, position.y, position.z],
                rotation: chestTurn,
                collider: crate,
            }),
        };
    });
    const bo = spawnBareCharacter(made.world, {
        position: { x: chestAt.x, y: chestAt.y, z: chestAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    const feet = bo.get(TransformTrait)!.position;
    expect(isInsideBox(feet, chestAt, chestTurn, chestBox)).toBe(false);
    for (const each of crates)
        expect(isInsideBox(feet, each.at, chestTurn, crate)).toBe(false);
    expect(feet.distanceTo(chestAt)).toBeLessThan(1.5);
});

it("takes a cabin a play tool places inside a standing sweep in the step it lands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    setUnixSeconds(made.world, now + 0.1);
    setCreatorClaim(made.world, made.player, true);
    const furnished = sendCommand(
        made.world,
        playtest.commands.furnishHome,
        {},
    );
    made.step();
    expect(await furnished).toMatchObject({ status: CommandStatus.Accepted });
    const placed = made.world
        .query(PieceTrait)
        .filter(
            (piece) =>
                piece.get(LanternPieceTrait)?.lantern === made.lantern &&
                !piece.get(PieceTrait)?.isStored,
        );
    expect(placed.length).toBeGreaterThan(10);
    for (const piece of placed) expect(piece.has(HomeGoneTrait)).toBe(true);
});

it("holds a returning chest gone while its keeper has no clear way out, and returns it once they step out", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    const chestAt = home.chest.get(TransformTrait)!.position.clone();
    const chestTurn = home.chest.get(TransformTrait)!.rotation.clone();
    //  Crates on its four sides and a slab over it, which no sweep takes,
    //  where each of its six ways out leads.
    const walls: [HomeCollider, Vector3][] = [
        [readCrate([1.2, 1.6, 0.8]), new Vector3(0, 0, 0.95)],
        [readCrate([1.2, 1.6, 0.8]), new Vector3(0, 0, -0.95)],
        [readCrate([0.8, 1.6, 0.8]), new Vector3(1.15, 0, 0)],
        [readCrate([0.8, 1.6, 0.8]), new Vector3(-1.15, 0, 0)],
        [readCrate([3, 0.2, 3], 1.6), new Vector3(0, 0, 0)],
    ];
    for (const [collider, offset] of walls) {
        const position = offset.applyQuaternion(chestTurn).add(chestAt);
        spawn(requireAuthority(made.world), {
            position: [position.x, position.y, position.z],
            rotation: chestTurn,
            collider,
        });
    }
    const bo = spawnBareCharacter(made.world, {
        position: { x: chestAt.x, y: chestAt.y, z: chestAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    const inside = bo.get(TransformTrait)!.position.clone();
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.5);
    //  The rest came back; the chest waits, and Bo stands where Bo stood.
    expect(home.wall.has(HomeGoneTrait)).toBe(false);
    expect(home.chest.has(HomeGoneTrait)).toBe(true);
    //  Marked for every page, so none draws it whole while Bo walks in it.
    expect(home.chest.has(HomeHeldTrait)).toBe(true);
    expect(home.wall.has(HomeHeldTrait)).toBe(false);
    expect(bo.get(TransformTrait)!.position.distanceTo(inside)).toBeLessThan(
        0.05,
    );
    //  Once Bo steps out, the next tick's pass returns it, mark and all.
    runAuthoritativeSystemForTest(made, (step) =>
        teleport(step, bo, {
            position: { x: chestAt.x + 6, y: chestAt.y, z: chestAt.z + 6 },
            keepVelocity: false,
        }),
    );
    made.step();
    made.step();
    expect(home.chest.has(HomeGoneTrait)).toBe(false);
    expect(home.chest.has(HomeHeldTrait)).toBe(false);
});

it("holds a returning wall gone while its keeper's only ways out lie past the farthest a return moves anyone", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    const wallAt = home.wall.get(TransformTrait)!.position.clone();
    const wallTurn = home.wall.get(TransformTrait)!.rotation.clone();
    //  Crates no sweep takes along both faces of the 0.2 m wall, 0.37 m off
    //  its middle, so a keeper 0.7 m wide stands between them, and 1.4 m
    //  thick, so the ways out across it lead into or past them, 2 m on. What
    //  is left is over its 3 m top and past its ends, 2 m along: each further
    //  than a return moves a keeper.
    for (const side of [-1, 1]) {
        const position = new Vector3(side * 1.07, 0, 0)
            .applyQuaternion(wallTurn)
            .add(wallAt);
        spawn(requireAuthority(made.world), {
            position: [position.x, position.y, position.z],
            rotation: wallTurn,
            collider: readCrate([1.4, 2, 4.4]),
        });
    }
    const bo = spawnBareCharacter(made.world, {
        position: { x: wallAt.x, y: wallAt.y, z: wallAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    const inside = bo.get(TransformTrait)!.position.clone();
    expect(home.wall.has(HomeGoneTrait)).toBe(true);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.5);
    expect(home.chest.has(HomeGoneTrait)).toBe(false);
    expect(home.wall.has(HomeGoneTrait)).toBe(true);
    //  Where Bo stood, but for the walk settling Bo on the ground.
    expect(bo.get(TransformTrait)!.position.distanceTo(inside)).toBeLessThan(
        0.2,
    );
});

it("moves a keeper overlapping a returning chest's corner straight off it", () => {
    const chest = readColliders(HomePiece.Chest);
    const [width, , depth] = (chest[0].shape as unknown as { size: number[] })
        .size;
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const feet = { x: 0.75, y: 0, z: 0.55 };
    //  The axis stands 0.21 m past the corner, inside the 0.28 m radius.
    const corner = { x: width / 2, z: depth / 2 };
    expect(Math.hypot(feet.x - corner.x, feet.z - corner.z)).toBeLessThan(0.28);
    const [first] = findClearPlaces(feet, at, turn, chest);
    //  Off the corner along its normal, 0.28 + 0.05 - 0.21 m, not 0.18 m
    //  out of a side.
    const moved = Math.hypot(first.x - feet.x, first.z - feet.z);
    expect(moved).toBeCloseTo(0.28 + 0.05 - Math.hypot(0.15, 0.15), 3);
    expect(Math.hypot(first.x - corner.x, first.z - corner.z)).toBeGreaterThan(
        0.28,
    );
});

it("leaves a keeper whose capsule clears a returning wall where they stand", () => {
    const wall = readColliders(HomePiece.Wall);
    const shape = wall[0].shape as unknown as { size: readonly number[] };
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    //  The keeper's 0.28 m capsule a hand's width off the wall's face.
    const face = shape.size[2] / 2;
    expect(
        findClearPlaces({ x: 0, y: 0, z: face + 0.31 }, at, turn, wall),
    ).toEqual([]);
    //  Inside it, every way out is offered, the nearest first.
    const places = findClearPlaces(
        { x: 0, y: 0, z: face - 0.05 },
        at,
        turn,
        wall,
    );
    expect(places.length).toBeGreaterThan(0);
    expect(places[0].z).toBeGreaterThan(face + 0.28);
});

it("leaves a keeper by a returning chest's corner whose capsule clears it", () => {
    const chest = readColliders(HomePiece.Chest);
    const [width, , depth] = (chest[0].shape as unknown as { size: number[] })
        .size;
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const feet = { x: 0.85, y: 0, z: 0.65 };
    //  The capsule's axis stands past the corner by more than its radius,
    //  though inside the box grown by the radius on each axis.
    const off = Math.hypot(feet.x - width / 2, feet.z - depth / 2);
    expect(off).toBeGreaterThan(0.28);
    expect(Math.abs(feet.x)).toBeLessThan(width / 2 + 0.28);
    expect(Math.abs(feet.z)).toBeLessThan(depth / 2 + 0.28);
    expect(findClearPlaces(feet, at, turn, chest)).toEqual([]);
});

it("moves a keeper under a returning ramp the short way along the ground, either way the ramp faces", () => {
    const ramp = readColliders(HomePiece.Ramp);
    //  A slab over the ramp, where its top way out would lead.
    const roofed: HomeCollider[] = [
        ...ramp,
        { shape: box({ size: [4, 0.2, 5] }), offset: [0, 3.4, 0] },
    ];
    const at = { x: 0, y: 0, z: 0 };
    const crouched = { radius: 0.28, height: 1.05 };
    //  Each keeper meets the ramp where it stands: standing on the ground,
    //  and crouched on a step 0.35 m up.
    for (const [turn, z] of [
        [{ x: 0, y: 0, z: 0, w: 1 }, -0.1],
        [{ x: 0, y: 1, z: 0, w: 0 }, 0.1],
    ] as const)
        for (const colliders of [ramp, roofed])
            for (const [capsule, y] of [
                [keeperCapsule, 0],
                [crouched, 0.35],
            ] as const) {
                const feet = { x: 0, y, z };
                //  A way down into the ground or the step may come first:
                //  the world's own test refuses it, so the step at its own
                //  height, never a metre and more off it, is among them.
                const step = findClearPlaces(
                    feet,
                    at,
                    turn,
                    colliders,
                    capsule,
                ).find(
                    (each) =>
                        Math.abs(each.y - y) < 0.1 &&
                        Math.hypot(each.x - feet.x, each.z - feet.z) < 0.5,
                );
                expect(step).toBeDefined();
            }
});

it("walks a keeper out under a returning ramp along the ground whichever order the pieces come in", () => {
    //  A post behind the keeper, which its capsule meets, blocking the walk
    //  one way: the walk the other way, 0.3 m, stands in either order.
    const post: HomeCollider = {
        shape: box({ size: [0.2, 2, 0.2] }),
        offset: [-0.2, 1, -0.45],
    };
    const ramp = readColliders(HomePiece.Ramp);
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const feet = { x: 0, y: 0, z: -0.1 };
    for (const colliders of [
        [post, ...ramp],
        [...ramp, post],
    ]) {
        const step = findClearPlaces(feet, at, turn, colliders).find(
            (each) =>
                Math.abs(each.y) < 0.1 &&
                Math.hypot(each.x - feet.x, each.z - feet.z) < 0.5,
        );
        expect(step).toBeDefined();
    }
});

it("walks a keeper out to an exit at the farthest a return moves anyone, not a hair past it", () => {
    //  A pitched slab 2.42 m wide over the feet: its sides clear 1.5 m out.
    //  2.44 m wide, its sides clear exactly at the cap.
    for (const width of [2.42, 2.44]) {
        const slab: HomeCollider[] = [
            {
                shape: box({ size: [width, 4, 4] }),
                offset: [0, 0.7, 0],
                rotation: [-0.25, 0, 0],
            },
        ];
        const at = { x: 0, y: 0, z: 0 };
        const turn = { x: 0, y: 0, z: 0, w: 1 };
        const feet = { x: 0, y: 0, z: 0 };
        //  A way out past the cap may stand among them: the placing check
        //  refuses it, so one must stand within the cap.
        const exit = findClearPlaces(feet, at, turn, slab).find(
            (each) =>
                Math.abs(each.y) < 1e-6 &&
                Math.abs(each.z) < 1e-6 &&
                Math.abs(each.x) <= 1.5,
        );
        expect(exit).toBeDefined();
    }
});

it("walks a keeper out to an exit at the cap away from the world's origin", () => {
    //  The pitched slab off the origin, its west way blocked: its east
    //  exit at 1.5 m must stand within the cap once added to the feet.
    const colliders: HomeCollider[] = [
        {
            shape: box({ size: [2.42, 4, 4] }),
            offset: [0, 0.7, 0],
            rotation: [-0.25, 0, 0],
        },
        { shape: box({ size: [0.2, 4, 4] }), offset: [-1.5, 0.7, 0] },
    ];
    const at = { x: 0.506, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const feet = new Vector3(0.506, 0, 0);
    const exit = findClearPlaces(feet, at, turn, colliders).find(
        (each) => Math.abs(each.y) < 1e-6 && each.distanceTo(feet) <= 1.5,
    );
    expect(exit).toBeDefined();
});

it("lands a keeper moved onto a returning chest's top a margin over it", () => {
    const chest = readColliders(HomePiece.Chest);
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    //  Feet 0.1 m under the chest's 0.8 m top: its top is the nearest way.
    const feet = { x: 0, y: 0.7, z: 0 };
    const [first] = findClearPlaces(feet, at, turn, chest);
    expect(first).toBeDefined();
    expect(first.y).toBeGreaterThanOrEqual(0.8 + 0.05 - 1e-6);
});

it("moves a keeper in the air under a returning floor a step down, not past the floor", () => {
    //  A slab whose underside stands 2.8 m up, over a keeper whose feet are
    //  1.45 m up, mid-jump: the crown 0.05 m into it.
    const floor: HomeCollider[] = [
        { shape: box({ size: [4, 0.2, 4] }), offset: [0, 2.9, 0] },
    ];
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const feet = { x: 0, y: 1.45, z: 0 };
    const [first] = findClearPlaces(feet, at, turn, floor);
    expect(first).toBeDefined();
    expect(first.y).toBeLessThan(feet.y);
    expect(first.distanceTo(new Vector3(feet.x, feet.y, feet.z))).toBeLessThan(
        0.2,
    );
});

it("reads a crouched keeper's capsule under a returning beam", () => {
    //  A beam whose underside stands 1.2 m up: over a standing keeper's
    //  1.4 m crown, clear of a crouched one's 1.05 m.
    const beam: HomeCollider[] = [
        { shape: box({ size: [2, 0.2, 2] }), offset: [0, 1.3, 0] },
    ];
    const at = { x: 0, y: 0, z: 0 };
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const feet = { x: 0, y: 0, z: 0 };
    expect(findClearPlaces(feet, at, turn, beam).length).toBeGreaterThan(0);
    expect(
        findClearPlaces(feet, at, turn, beam, { radius: 0.28, height: 1.05 }),
    ).toEqual([]);
});

it("gives the home back in the pass that sees an end after its column has gone", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    const home = await buildHome(made);
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(home.wall.has(HomeGoneTrait)).toBe(true);
    //  A dusk whose dawn ended 40 s before the room saw it held.
    setTraitForTest(siege, SiegeTrait, (record) => ({
        ...record,
        duskAtSeconds: now - nightSeconds - dawnSeconds - 40,
    }));
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    setUnixSeconds(made.world, now + 0.1);
    made.step();
    expect(made.world.query(HomeFadeTrait)).toHaveLength(0);
    expect(home.wall.has(HomeGoneTrait)).toBe(false);
});

it("takes a packed home's sweep away with its lantern", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    await buildHome(made);
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    pass(made, now, 1);
    expect(made.world.query(HomeFadeTrait)).toHaveLength(1);
    const lantern = siege.get(SiegeTrait)!.lantern!;
    runAuthoritativeSystemForTest(made, (step) => destroy(step, lantern));
    made.step();
    expect(made.world.query(HomeFadeTrait)).toHaveLength(0);
});

it.for([1, 2] as const)(
    "reaches its column's wall on a level-%i lantern's own dusk, so its ground and ring meet the wall",
    async (level, { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level });
        ring(made, true);
        made.step();
        const [fade] = made.world.query(HomeFadeTrait);
        expect(fade?.get(HomeFadeTrait)?.radius).toBeCloseTo(
            readLightRadius(level) + firstDuskReach,
            5,
        );
    },
);

it.for([false, true] as const)(
    "stamps its sweep at its siege's own bell, a first dusk %s, so its beats meet the wall's and the drain's",
    async (firstDusk, { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 1 });
        const siege = ring(made, firstDusk);
        //  The room's sweep first meets the night a tick later.
        setUnixSeconds(made.world, readUnixSeconds(made.world) + 0.05);
        made.step();
        const record = siege.get(SiegeTrait);
        const [fade] = made.world.query(HomeFadeTrait);
        expect(fade?.get(HomeFadeTrait)?.outAtSeconds).toBe(
            firstDusk ? record?.duskAtSeconds : record?.rungAtSeconds,
        );
    },
);

it("runs the sweep back from the night's end stamp over its column's draw back", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    made.step();
    const [fade] = made.world.query(HomeFadeTrait);
    const record = fade?.get(HomeFadeTrait);
    expect(record?.backAtSeconds).toBe(siege.get(SiegeTrait)?.endedAtSeconds);
    expect(record?.backForSeconds).toBe(columnLeaveSeconds);
    //  Still out short of the draw back's end, gone at it.
    pass(made, now, columnLeaveSeconds - 0.5);
    expect(made.world.query(HomeFadeTrait)).toHaveLength(1);
    pass(made, now + columnLeaveSeconds - 0.5, 0.7);
    expect(made.world.query(HomeFadeTrait)).toHaveLength(0);
});

it("takes the column's 5 s for every end, or what is left of its dawn where that is less", () => {
    const dusk = 1000;
    const atDawn = dusk + nightSeconds;
    //  Held, lost or retreated at its dawn: no dawn hold, the column's 5 s.
    for (const stage of [SiegeStage.Held, SiegeStage.Lost, SiegeStage.Retreat])
        expect(
            readBackSeconds({
                stage,
                duskAtSeconds: dusk,
                endedAtSeconds: atDawn,
            }),
        ).toBe(columnLeaveSeconds);
    //  Ended a second before its column's dawn ends: the sweep ends with
    //  the column, not 5 s on; ended after it, at once.
    for (const stage of [SiegeStage.Held, SiegeStage.Lost, SiegeStage.Retreat])
        expect(
            readBackSeconds({
                stage,
                duskAtSeconds: dusk,
                endedAtSeconds: atDawn + dawnSeconds - 1,
            }),
        ).toBe(1);
    expect(
        readBackSeconds({
            stage: SiegeStage.Held,
            duskAtSeconds: dusk,
            endedAtSeconds: atDawn + dawnSeconds + 5,
        }),
    ).toBe(0);
    expect(
        readFadeEdge(
            {
                lantern: null,
                x: 0,
                z: 0,
                radius: 32,
                outAtSeconds: 10,
                backAtSeconds: 100,
                backForSeconds: 0,
            },
            100,
        ),
    ).toBe(0);
    //  Held before its dawn, by its last wave.
    expect(
        readBackSeconds({
            stage: SiegeStage.Held,
            duskAtSeconds: dusk,
            endedAtSeconds: atDawn - 60,
        }),
    ).toBe(columnLeaveSeconds);
    //  A night on the world's clock, which carries no dusk of its own.
    expect(
        readBackSeconds({
            stage: SiegeStage.Held,
            duskAtSeconds: -1,
            endedAtSeconds: atDawn,
        }),
    ).toBe(columnLeaveSeconds);
});

it("runs the edge out from the lantern over the sweep, and back in at the night's end", () => {
    const fade = {
        lantern: null,
        x: 0,
        z: 0,
        radius: 32,
        outAtSeconds: 10,
        backAtSeconds: -1,
        backForSeconds: columnLeaveSeconds,
    };
    //  The home stands while the ground spreads and the wall rises.
    expect(readFadeEdge(fade, 10)).toBe(0);
    expect(readFadeEdge(fade, 10 + homeFadeAfterSeconds)).toBe(0);
    expect(
        readFadeEdge(fade, 10 + homeFadeAfterSeconds + homeFadeSeconds / 2),
    ).toBeCloseTo(16);
    expect(readFadeEdge(fade, 100)).toBe(32);
    const back = { ...fade, backAtSeconds: 100 };
    //  Back from the night's end at once, over the first half of the
    //  column's draw back, not over the sweep out's time.
    expect(readFadeEdge(back, 100)).toBe(32);
    expect(readFadeEdge(back, 100 + 0.2)).toBeLessThan(32);
    expect(readFadeEdge(back, 100 + columnLeaveSeconds / 4)).toBeCloseTo(16);
    expect(readFadeEdge(back, 100 + columnLeaveSeconds / 2)).toBe(0);
    //  A night that ends 7 s into its bell runs back from where the edge
    //  stood then, never further out.
    const early = { ...fade, backAtSeconds: 17 };
    const atEnd = readFadeEdge(early, 17);
    expect(atEnd).toBeGreaterThan(0);
    for (let at = 17; at <= 17 + columnLeaveSeconds; at += 0.1)
        expect(readFadeEdge(early, at)).toBeLessThanOrEqual(atEnd + 1e-9);
});

/** Widens the site's ground surface past the site: the engine's default
 *  map spans 100 m round the origin, and a teleport clamps feet inside the
 *  surface's edge, so a move at the site would land 100 m off. */
function widenGround(made: Site) {
    const ground = made.world.queryFirst(GroundTrait);
    const surface = ground?.get(GroundTrait)?.surface;
    if (!ground || !surface) throw new Error("The site has no ground.");
    const wide = Object.freeze({
        ...requireHeightfieldSurface(surface),
        width: 1000,
        depth: 1000,
        isGroundAt: () => true,
    });
    setTraitForTest(ground, GroundTrait, { surface: wide });
    made.step();
}

/** How much charcoal `kiln` holds. */
function readCharcoal(kiln: Entity) {
    return (kiln.get(StorageTrait)?.stacks ?? []).reduce(
        (sum, stack) =>
            sum + (stack?.item === Material.Charcoal ? stack.count : 0),
        0,
    );
}

/** Whether the keeper's capsule from `feet` meets `collider`'s box, placed
 *  at `at` turned by `turn`, read apart from the sweep's own search. */
function isInsideBox(
    feet: Vector3,
    at: { x: number; y: number; z: number },
    turn: { x: number; y: number; z: number; w: number },
    collider: HomeCollider,
    capsule = { radius: 0.28, height: 1.4 },
) {
    const [width, height, depth] = (
        collider.shape as unknown as { size: number[] }
    ).size;
    const half = capsule.height / 2;
    const middle = new Vector3(...(collider.offset ?? [0, 0, 0]))
        .applyQuaternion(new Quaternion(turn.x, turn.y, turn.z, turn.w))
        .add(at);
    const local = feet
        .clone()
        .add(new Vector3(0, half, 0))
        .sub(middle)
        .applyQuaternion(
            new Quaternion(turn.x, turn.y, turn.z, turn.w).invert(),
        );
    return (
        Math.abs(local.x) < width / 2 + capsule.radius &&
        Math.abs(local.y) < height / 2 + half &&
        Math.abs(local.z) < depth / 2 + capsule.radius
    );
}

/** A box `size` metres across standing on its foot, or `lift` metres
 *  over it. */
function readCrate(size: [number, number, number], lift = 0): HomeCollider {
    return { shape: box({ size }), offset: [0, lift + size[1] / 2, 0] };
}

/** `piece`'s colliders as its kit declares them. */
function readColliders(piece: HomePiece): readonly HomeCollider[] {
    return readHomeColliders(piece);
}

/** Spawns `piece` as a scene's fixture would, at `x` and `z`, by default
 *  on the site's line, placed by nobody, linked to `lantern` where one is
 *  named, and kept in storage where `isStored`. */
function spawnPiece(
    made: Site,
    piece: HomePiece,
    {
        x,
        z = site.z,
        lantern,
        isStored = false,
    }: { x: number; z?: number; lantern?: Entity; isStored?: boolean },
): Entity {
    return spawn(requireAuthority(made.world), homePieces[piece], {
        position: [x, groundY, z],
        traits: [
            ...(lantern ? [LanternPieceTrait({ lantern })] : []),
            PieceTrait({
                piece,
                x: Math.round(x / 2),
                y: baseLevel,
                z: Math.round(z / 2),
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored,
                storedBy: "",
            }),
        ],
    });
}

it("sweeps a bell's own dusk out to its column's reach at its lantern's level", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const siege = ring(made, true);
    expect(readFadeRadius(made.world, siege)).toBeCloseTo(
        readLightRadius(3) + firstDuskReach,
    );
});

it("takes a piece's collisions with one write to its body, its colliders left as declared, and gives them back the same way", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    const [light] = readLanternLights(made.world);
    const wallAt = home.wall.get(TransformTrait)!.position.clone();
    const declared = new Map(
        Object.values(home).map((piece) => [
            piece,
            readTrait(piece, ColliderTrait)!.colliders,
        ]),
    );
    const siege = ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    for (const piece of Object.values(home)) {
        expect(piece.has(HomeGoneTrait)).toBe(true);
        //  No collider written: the body alone meets nothing.
        expect(readTrait(piece, ColliderTrait)!.colliders).toEqual(
            declared.get(piece),
        );
        expect(readTrait(piece, BodyTrait)?.collisionMask).not.toBeNull();
    }
    const floorAt = home.floor.get(TransformTrait)!.position;
    expect(readStoodOn(made, floorAt.x, floorAt.z)).toBeNull();
    expect(isMet(made, home.wall, "x")).toBe(false);
    expect(isAtBuilding(made.world, wallAt, light)).toBe(false);

    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    for (const piece of Object.values(home)) {
        expect(piece.has(HomeGoneTrait)).toBe(false);
        expect(readTrait(piece, ColliderTrait)!.colliders).toEqual(
            declared.get(piece),
        );
        expect(readTrait(piece, BodyTrait)?.collisionMask).toBeNull();
    }
    expect(readStoodOn(made, floorAt.x, floorAt.z)).toBe(home.floor);
    expect(isMet(made, home.wall, "x")).toBe(true);
    expect(isAtBuilding(made.world, wallAt, light)).toBe(true);
});

it("returns whole a gone piece a checkpoint kept with its colliders turned to triggers", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const declared = readTrait(floor, ColliderTrait)!.colliders;
    //  As a sweep before the body's write left a piece it took.
    runAuthoritativeSystemForTest(made, (step) => {
        setCollider(step, floor, { trigger: true, collisionMask: [] });
        addTrait(step, floor, HomeGoneTrait, {});
    });
    const isRecoveryTick = () =>
        isEvery({ world: made.world, tick: readWorldTick(made.world) }, 1);
    while (!isRecoveryTick()) made.step();
    made.step();
    expect(floor.has(HomeGoneTrait)).toBe(false);
    expect(readTrait(floor, ColliderTrait)!.colliders).toEqual(declared);
    const at = floor.get(TransformTrait)!.position;
    expect(readStoodOn(made, at.x, at.z)).toBe(floor);
});

it("takes a piece relinked to the ringing lantern during its night, and gives back a gone one relinked away", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    const neighbour = spawnTestLantern(made.world, {
        position: [site.x - 60, groundY, site.z],
        level: 3,
        planter: "cy",
    });
    //  Inside the column, on the neighbour's land as the world first read
    //  it.
    const moved = spawnPiece(made, HomePiece.Wall, {
        x: site.x - 4,
        lantern: neighbour,
    });
    ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(moved.has(HomeGoneTrait)).toBe(false);
    expect(home.wall.has(HomeGoneTrait)).toBe(true);

    setTraitForTest(moved, LanternPieceTrait, { lantern: made.lantern });
    setTraitForTest(home.wall, LanternPieceTrait, { lantern: neighbour });
    pass(made, now, 0.2);
    expect(moved.has(HomeGoneTrait)).toBe(true);
    expect(isMet(made, moved, "x")).toBe(false);
    //  No sweep of its own lantern holds it any more.
    expect(home.wall.has(HomeGoneTrait)).toBe(false);
    expect(isMet(made, home.wall, "x")).toBe(true);
});

it("takes a piece taken out of storage inside a standing sweep", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    const kept = spawnPiece(made, HomePiece.Wall, {
        x: site.x - 4,
        lantern: made.lantern,
        isStored: true,
    });
    ring(made);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    //  A stored piece stands nowhere, so no sweep takes it.
    expect(kept.has(HomeGoneTrait)).toBe(false);

    //  As the building kit takes it out: placed again, with no placing's
    //  event.
    setTraitForTest(kept, PieceTrait, (record) => ({
        ...record,
        isStored: false,
    }));
    pass(made, now, 0.2);
    expect(kept.has(HomeGoneTrait)).toBe(true);
});

it("goes on taking its home's pieces after a checkpoint taken during its sweep is restored", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    await buildHome(made);
    const reach = readLightRadius(3) + firstDuskReach;
    const neighbour = spawnTestLantern(made.world, {
        position: [site.x - 60, groundY, site.z],
        level: 3,
        planter: "cy",
    });
    //  Near the column's reach, where the edge comes last.
    const late = spawnPiece(made, HomePiece.Wall, {
        x: post.x + reach - 1,
        lantern: made.lantern,
    });
    ring(made);
    const half = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds / 3);
    expect(late.has(HomeGoneTrait)).toBe(false);
    const checkpoint = captureWorldForTest(made.world);

    //  On the way the checkpoint is left: the piece goes to the neighbour.
    setTraitForTest(late, LanternPieceTrait, { lantern: neighbour });
    pass(made, half, 0.5);
    expect(restoreWorldForTest(made.world, checkpoint).problems).toHaveLength(
        0,
    );
    expect(late.get(LanternPieceTrait)?.lantern).toBe(made.lantern);
    pass(made, half, homeFadeSeconds);
    expect(late.has(HomeGoneTrait)).toBe(true);
});

//  A chest with a wall a metre east of it, both 10 m north of the lantern
//  and alike off its line, so one tick takes them and one gives them back.
const pairAt = {
    chest: { x: site.x - 0.5, z: site.z + 10 },
    wall: { x: site.x + 0.5, z: site.z + 10 },
};

/** Spawns the pair's `piece` on `lantern`'s land. */
function spawnPair(made: Site, piece: "wall" | "chest", lantern: Entity) {
    return spawnPiece(
        made,
        piece === "wall" ? HomePiece.Wall : HomePiece.Chest,
        { ...pairAt[piece], lantern },
    );
}

/** Ends `siege` once its sweep has taken the pair, with a keeper inside
 *  both where they return, and answers which of the two went back first:
 *  the first box the keeper meets sets the ways out it tries, the wall's
 *  out past it, the chest's along the wall to the ground beside the chest. */
function returnPairOverKeeper(
    made: Site,
    siege: Entity,
    from: number,
    pair: { wall: Entity; chest: Entity },
) {
    const now = pass(
        made,
        from,
        homeFadeAfterSeconds + homeFadeSeconds + 0.2 - (from - start),
    );
    expect(pair.wall.has(HomeGoneTrait)).toBe(true);
    expect(pair.chest.has(HomeGoneTrait)).toBe(true);
    //  0.55 m east of the chest's middle, its capsule 0.35 m round.
    const bo = spawnBareCharacter(made.world, {
        position: { x: pairAt.chest.x + 0.55, y: groundY, z: pairAt.chest.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, { name: "Bo", account: keeper, controlled: bo });
    made.step();
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    pass(made, now, columnLeaveSeconds + 0.2);
    expect(pair.wall.has(HomeGoneTrait)).toBe(false);
    expect(pair.chest.has(HomeGoneTrait)).toBe(false);
    const feet = bo.get(TransformTrait)!.position;
    if (Math.abs(feet.y - groundY) >= 0.05) return "neither";
    if (feet.x > pairAt.wall.x) return "wall";
    //  Past the chest's side, 0.4 m from its middle, by the capsule's 0.35 m.
    if (Math.abs(feet.z - pairAt.chest.z) > 0.75) return "chest";
    return "neither";
}

it.for(["wall", "chest"] as const)(
    "returns two pieces taken in one tick in the order the world's walk met them, the %s first",
    async (first, { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        widenGround(made);
        await buildHome(made);
        const second = first === "wall" ? "chest" : "wall";
        const pair = {
            [first]: spawnPair(made, first, made.lantern),
            [second]: spawnPair(made, second, made.lantern),
        } as { wall: Entity; chest: Entity };
        const siege = ring(made, false, [keeper]);
        expect(returnPairOverKeeper(made, siege, start, pair)).toBe(first);
    },
);

it("returns a pair in the world walk's order after the first is linked to the ringing lantern mid-sweep", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    await buildHome(made);
    const neighbour = spawnTestLantern(made.world, {
        position: [site.x - 60, groundY, site.z],
        level: 3,
        planter: "cy",
    });
    //  The wall first in the world's walk, on the neighbour's land as the
    //  sweep first reads it.
    const wall = spawnPair(made, "wall", neighbour);
    const chest = spawnPair(made, "chest", made.lantern);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + 0.2);
    expect(chest.has(HomeGoneTrait)).toBe(false);
    setTraitForTest(wall, LanternPieceTrait, { lantern: made.lantern });
    expect(returnPairOverKeeper(made, siege, now, { wall, chest })).toBe(
        "wall",
    );
});

it("returns a pair in the world walk's order after a demolition mid-sweep moves the later one ahead", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    widenGround(made);
    await buildHome(made);
    //  Far outside the column, so no edge takes it, and ahead of the pair
    //  in the world's walk: its removal moves the walk's last, the wall,
    //  into its place, ahead of the chest.
    const doomed = spawnPiece(made, HomePiece.Wall, {
        x: site.x + 40,
        lantern: made.lantern,
    });
    const chest = spawnPair(made, "chest", made.lantern);
    const wall = spawnPair(made, "wall", made.lantern);
    const siege = ring(made, false, [keeper]);
    const now = pass(made, start, homeFadeAfterSeconds + 0.2);
    runAuthoritativeSystemForTest(made, (step) => destroy(step, doomed));
    expect(returnPairOverKeeper(made, siege, now, { wall, chest })).toBe(
        "wall",
    );
});

it("gives each home thing the home press tolerance as placed and as a fade returns it, so the one faced wins either way", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const home = await buildHome(made);
    //  The home has no roof, so the table stands as a save restores it.
    const table = mustStand(made, HomePiece.CraftingTable, at(77, 0, 71));
    const pressed = [home.chest, home.kiln, home.door, table];
    const targets = table.get(InteractTrait)?.targets;
    for (const piece of pressed)
        expect(piece.get(InteractTrait)?.distanceTolerance).toBe(
            homePressTolerance,
        );
    runAuthoritativeSystemForTest(made, (step) => {
        for (const piece of pressed) takePiece(step, piece);
    });
    runAuthoritativeSystemForTest(made, (step) => {
        for (const piece of pressed) returnPiece(step, piece);
    });
    for (const piece of pressed)
        expect(piece.get(InteractTrait)?.distanceTolerance).toBe(
            homePressTolerance,
        );
    expect(table.get(InteractTrait)?.targets).toEqual(targets);
});

describe("work of a standing sweep", () => {
    it("returns a gone piece relinked after the sweep's rules in the same step", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const wall = spawnPiece(made, HomePiece.Wall, {
            x: site.x + 4,
            lantern: made.lantern,
        });
        const neighbour = spawnTestLantern(made.world, {
            position: [site.x - 60, groundY, site.z],
            level: 3,
            planter: "cy",
        });
        ring(made);
        const now = pass(
            made,
            start,
            homeFadeAfterSeconds + homeFadeSeconds + 0.5,
        );
        expect(wall.has(HomeGoneTrait)).toBe(true);
        setUnixSeconds(made.world, now + 0.1);
        runAuthoritativeSystemForTest(made, (step) =>
            setTrait(step, wall, LanternPieceTrait, { lantern: neighbour }),
        );
        expect(wall.has(HomeGoneTrait)).toBe(false);
    });

    it("returns a gone piece whose lantern link is removed after the sweep's rules", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const wall = spawnPiece(made, HomePiece.Wall, {
            x: site.x + 4,
            lantern: made.lantern,
        });
        ring(made);
        const now = pass(
            made,
            start,
            homeFadeAfterSeconds + homeFadeSeconds + 0.5,
        );
        expect(wall.has(HomeGoneTrait)).toBe(true);
        setUnixSeconds(made.world, now + 0.1);
        runAuthoritativeSystemForTest(made, (step) =>
            removeTrait(step, wall, LanternPieceTrait),
        );
        expect(wall.has(HomeGoneTrait)).toBe(false);
    });

    it("takes a returned piece again if its sweep still holds its place", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const wall = spawnPiece(made, HomePiece.Wall, {
            x: site.x + 4,
            lantern: made.lantern,
        });
        ring(made);
        const now = pass(
            made,
            start,
            homeFadeAfterSeconds + homeFadeSeconds + 0.5,
        );
        expect(wall.has(HomeGoneTrait)).toBe(true);
        setUnixSeconds(made.world, now + 0.1);
        runAuthoritativeSystemForTest(made, (step) => returnPiece(step, wall));
        expect(wall.has(HomeGoneTrait)).toBe(false);
        pass(made, now + 0.1, 0.1);
        expect(wall.has(HomeGoneTrait)).toBe(true);
    });

    it("keeps home pieces fixed for sweep invalidation by refusing a system move", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
        const before = floor.get(TransformTrait)?.position.clone();
        expect(before).toBeDefined();
        const result = runAuthoritativeSystemForTest(made, (step) =>
            movePiece(step, floor, { cell: blockCell(1, 0) }),
        );
        expect(result).toMatchObject({
            refusal: BuildRefusal.Invalid,
            detail: "A piece stays where it stands",
        });
        expect(floor.get(TransformTrait)?.position).toEqual(before);
    });

    it("takes a system's swap of a gone wall on the step it lands", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const { wall } = await buildHome(made);
        const siege = ring(made);
        const now = pass(
            made,
            start,
            homeFadeAfterSeconds + homeFadeSeconds + 0.5,
        );
        expect(wall.has(HomeGoneTrait)).toBe(true);
        setUnixSeconds(made.world, now + 0.1);
        const result = runAuthoritativeSystemForTest(made, (step) =>
            replacePiece(step, wall, homePieces[HomePiece.Doorway], {
                variant: Facing.Wood,
            }),
        );
        expect(result).not.toHaveProperty("refusal");
        const replacement = result.entity;
        if (!replacement) throw new Error("The wall swap was refused.");
        expect(wall.isAlive()).toBe(false);
        expect(replacement.get(LanternPieceTrait)?.lantern).toBe(made.lantern);
        expect(replacement.has(HomeGoneTrait)).toBe(true);
        runAuthoritativeSystemForTest(made, (step) =>
            endSiege(step, siege, SiegeStage.Held),
        );
        pass(made, now + 0.1, columnLeaveSeconds + 0.2);
        expect(replacement.isAlive()).toBe(true);
        expect(replacement.has(HomeGoneTrait)).toBe(false);
    });

    it("returns a piece taken outside the edge after the sweep's rules", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const wall = spawnPiece(made, HomePiece.Wall, {
            x: site.x + 50,
            lantern: made.lantern,
        });
        ring(made);
        const now = pass(
            made,
            start,
            homeFadeAfterSeconds + homeFadeSeconds + 0.5,
        );
        expect(wall.has(HomeGoneTrait)).toBe(false);
        setUnixSeconds(made.world, now + 0.1);
        runAuthoritativeSystemForTest(made, (step) => takePiece(step, wall));
        expect(wall.has(HomeGoneTrait)).toBe(false);
    });

    it("keeps the step and walk order of takes and returns through a whole sweep", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const pieces = [9, 1, 14, 9, 30].map((distance, index) =>
            spawnPiece(made, HomePiece.Wall, {
                x: site.x - 1 + distance,
                z: site.z + (index === 3 ? 0.5 : 0),
                lantern: made.lantern,
            }),
        );
        const siege = ring(made);
        let previous = new Set<Entity>();
        const returned: number[] = [];
        const trace: string[] = [];
        const stop = onTraitRemove(made.world, HomeGoneTrait, (piece) => {
            const index = pieces.indexOf(piece);
            if (index >= 0) returned.push(index);
        });
        try {
            for (let step = 1; step <= 28; step++) {
                setUnixSeconds(made.world, start + step / 2);
                if (step === 17)
                    runAuthoritativeSystemForTest(made, (system) =>
                        endSiege(system, siege, SiegeStage.Held),
                    );
                else made.step();
                const gone = made.world.query(HomeGoneTrait);
                const known = previous;
                const taken = gone.filter((piece) => !known.has(piece));
                if (taken.length || returned.length)
                    trace.push(
                        `${step}: +${taken.map((piece) => pieces.indexOf(piece)).join(",")} -${returned.join(",")}`,
                    );
                previous = new Set(gone);
                returned.length = 0;
            }
        } finally {
            stop();
        }
        expect(previous.size).toBe(0);
        expect(trace).toEqual([
            "8: +1 -",
            "9: +0,3 -",
            "10: +2 -",
            "11: +4 -",
            "19: + -4",
            "20: + -2",
            "21: + -0,3",
            "22: + -1",
        ]);
    });

    it.for([false, true])(
        "returns a held chest as its keeper leaves one step after the sweep ends (another sweep: %s)",
        (hasSecondSweep, { createTestWorld }) => {
            const made = makeSite(createTestWorld, { level: 3 });
            widenGround(made);
            const chest = spawnPiece(made, HomePiece.Chest, {
                x: site.x + 4,
                lantern: made.lantern,
            });
            const siege = ring(made, false, [keeper]);
            if (hasSecondSweep) {
                const neighbour = spawnTestLantern(made.world, {
                    position: [site.x - 60, groundY, site.z],
                    level: 3,
                    planter: "cy",
                });
                runAuthoritativeSystemForTest(made, (step) => {
                    const light = readLanternLights(step.world).find(
                        (light) => light.entity === neighbour,
                    );
                    if (!light) throw new Error("No neighbour lantern.");
                    callSiege(step, light, {
                        night: 1,
                        level: light.level + 1,
                        stake: {},
                        staker: "fixture",
                        list: readStartList(step.world, light, ""),
                        isOpen: true,
                        firstDusk: false,
                    });
                });
            }
            const now = start + homeFadeAfterSeconds + homeFadeSeconds + 0.5;
            setUnixSeconds(made.world, now);
            made.step();
            expect(chest.has(HomeGoneTrait)).toBe(true);
            const transform = chest.get(TransformTrait);
            if (!transform) throw new Error("The chest has no transform.");
            const chestAt = transform.position.clone();
            const chestTurn = transform.rotation.clone();
            const walls: [HomeCollider, Vector3][] = [
                [readCrate([1.2, 1.6, 0.8]), new Vector3(0, 0, 0.95)],
                [readCrate([1.2, 1.6, 0.8]), new Vector3(0, 0, -0.95)],
                [readCrate([0.8, 1.6, 0.8]), new Vector3(1.15, 0, 0)],
                [readCrate([0.8, 1.6, 0.8]), new Vector3(-1.15, 0, 0)],
                [readCrate([3, 0.2, 3], 1.6), new Vector3(0, 0, 0)],
            ];
            for (const [collider, offset] of walls) {
                const position = offset.applyQuaternion(chestTurn).add(chestAt);
                spawn(requireAuthority(made.world), {
                    position: [position.x, position.y, position.z],
                    rotation: chestTurn,
                    collider,
                });
            }
            const bo = spawnBareCharacter(made.world, {
                position: chestAt,
                facing: 0,
                health: { current: 100, maximum: 100 },
            });
            addPlayer(made.world, {
                name: "Bo",
                account: keeper,
                controlled: bo,
            });
            made.step();
            runAuthoritativeSystemForTest(made, (step) =>
                endSiege(step, siege, SiegeStage.Lost),
            );
            setUnixSeconds(made.world, now + columnLeaveSeconds + 0.5);
            made.step();
            expect(made.world.query(HomeFadeTrait)).toHaveLength(
                hasSecondSweep ? 1 : 0,
            );
            expect(
                isEvery(
                    { world: made.world, tick: readWorldTick(made.world) },
                    1,
                ),
            ).toBe(false);
            expect(chest.has(HomeHeldTrait)).toBe(true);
            runAuthoritativeSystemForTest(made, (step) =>
                teleport(step, bo, {
                    position: {
                        x: chestAt.x + 6,
                        y: chestAt.y,
                        z: chestAt.z + 6,
                    },
                    keepVelocity: false,
                }),
            );
            expect(chest.has(HomeGoneTrait)).toBe(false);
            expect(chest.has(HomeHeldTrait)).toBe(false);
        },
    );
});
