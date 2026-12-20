// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import * as engineCore from "@spawnite/engine/core";
import * as homeLinks from "../../src/home/settle";
import {
    ColliderTrait,
    addTrait,
    box,
    createGroundSurface,
    definePrefab,
    destroy,
    GroundTrait,
    createHeadlessGame,
    defineGame,
    InteractTrait,
    readTrait,
    readTickRate,
    addOrSetTrait,
    requireAuthority,
    setTrait,
    spawn,
    stepSeconds,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type HeadlessGame,
    type SpawnOptions,
} from "@spawnite/engine/core";
import {
    buildingSaves,
    PieceTrait,
    readPieceCount,
} from "@spawnite/engine/building";
import { LootTrait, StorageTrait } from "@spawnite/engine/inventory";
import { addPlayer, setUnixSeconds } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { copyRoster, GroupRosterTrait } from "../../src/group/group";
import { groupSave, groupRosterSave } from "../../src/group/save";
import {
    readHomeCount,
    readValleyRoom,
    homePieceMost,
} from "../../src/home/allowance";
import { readSleepRoom } from "../../src/home/sleep";
import {
    sleepGraceSeconds,
    sleepStartRoom,
    sleepPiecesPerStep,
} from "../../src/home/room";
import { DoorTrait, doorPrompts, setDoorOpen } from "../../src/home/doors";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type PlacedPiece } from "../../src/home/layout";
import {
    Facing,
    HomePiece,
    Material,
    pieceRows,
    retiredPieceNames,
} from "../../src/home/pieces";
import { homeSaves } from "../../src/home/save";
import {
    countSleepingPieces,
    dormantHomeSave,
    DormantHomeTrait,
    findDormantHome,
    foldPieces,
    readDormantEntries,
    standPieces,
    type DormantPiece,
} from "../../src/home/dormant";
import {
    ChestTrait,
    KilnInput,
    KilnRecordTrait,
    KilnTrait,
    ReturnWait,
    SleepPassTrait,
} from "../../src/home/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import {
    LanternPieceTrait,
    lanternSave,
    listLanternPieces,
} from "../../src/lantern/save";
import { spawnTestLantern, readTestGroup } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { at, groundY, site } from "./site";

//  The proof the home that sleeps rests on: a home of every kind of piece,
//  saved and brought back as the room brings a world back at a restart,
//  comes back record for record. Its cells, turns and facings, a door
//  open and a gate shut, a chest's stacks, and each kiln's stacks, queue
//  and burn, as the world's record keeps them. The same home put to sleep
//  and stood again, with a restart between or none, comes back the same.

const worldGame = defineGame({
    name: "home-restore-proof",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        groups: groupSave,
        groupRosters: groupRosterSave,
        ...buildingSaves,
        ...homeSaves,
        dormantHomes: dormantHomeSave,
    },
});

const start = 1_800_000_000;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A world of the game with `world` loaded as its record. */
async function openWorld(world: unknown = null) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: worldGame,
    });
    games.push(room);
    setUnixSeconds(room.world, start);
    const record = openWorldRecord(room.world, world, { game: worldGame });
    return { ...room, leave: () => record.read() };
}

/** Whether `piece` takes a facing beside its own wood. */
const isFaced = (piece: HomePiece) =>
    Object.keys(pieceRows[piece].facings).length > 1;

/** What each kind of piece holds beside the building kit's record. */
function readOwnTraits(piece: HomePiece): NonNullable<SpawnOptions["traits"]> {
    switch (piece) {
        //  Hung shut, and opened by the door's own rule below, which
        //  turns its leaf to a trigger as a player's press does.
        case HomePiece.Door:
            return [
                DoorTrait({ isOpen: false, leaf: 3 }),
                InteractTrait({ prompt: doorPrompts.shut, radius: 2 }),
            ];
        case HomePiece.Gate:
            return [
                DoorTrait({ isOpen: false, leaf: 2 }),
                InteractTrait({ prompt: doorPrompts.shut, radius: 2 }),
            ];
        case HomePiece.Chest:
            return [
                ChestTrait({
                    stacks: [
                        { item: Material.Wood, count: 5 },
                        null,
                        { item: Material.Iron, count: 2 },
                    ],
                }),
            ];
        case HomePiece.Kiln: {
            const burn = {
                queue: [KilnInput.Wood, KilnInput.Wood, KilnInput.Ore],
                startedAtSeconds: start - 5,
            };
            return [
                KilnTrait(burn),
                KilnRecordTrait({
                    ...burn,
                    stacks: [{ item: "charcoal", count: 3 }],
                    laneOffsetsSeconds: [],
                    heldAtSeconds: 0,
                }),
            ];
        }
        case HomePiece.LargeKiln: {
            const burn = {
                queue: [KilnInput.Ore, KilnInput.Wood, KilnInput.Wood],
                startedAtSeconds: start - 7,
                laneOffsetsSeconds: [2, 4],
            };
            return [
                KilnTrait(burn),
                KilnRecordTrait({
                    ...burn,
                    stacks: [{ item: Material.Iron, count: 4 }, null],
                    heldAtSeconds: 0,
                }),
            ];
        }
        default:
            return [];
    }
}

/** Spawns one piece of each kind on `lantern`'s land, each on its own
 *  cell and turned by its place in the list, as the building kit leaves
 *  it. */
function standEveryKind(world: HeadlessGame["world"], lantern: Entity) {
    const writer = requireAuthority(world);
    return Object.values(HomePiece).map((piece, index) => {
        const placed: PlacedPiece = {
            piece,
            cell: [
                60 + (index % 6) * 4,
                index % 3,
                60 + Math.floor(index / 6) * 4,
            ],
            quarterTurns: index % 4,
        };
        const [x, y, z] = placed.cell;
        return spawn(writer, homePieces[piece], {
            position: readPieceCentre(placed),
            rotation: [0, (placed.quarterTurns * Math.PI) / 2, 0],
            traits: [
                PieceTrait({
                    piece,
                    x,
                    y,
                    z,
                    quarterTurns: placed.quarterTurns,
                    variant: isFaced(piece) ? Facing.Blackwood : "",
                    placedBy: "ada",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern }),
                ...readOwnTraits(piece),
            ],
        });
    });
}

/** Everything a restart must bring back of `piece`, as plain data, with
 *  its lantern named by `lanternName`. */
function readRecord(piece: Entity, lanternName: (lantern: Entity) => string) {
    const transform = piece.get(TransformTrait);
    const linked = piece.get(LanternPieceTrait)?.lantern;
    const copy = <Value>(value: Value) =>
        value === undefined ? null : structuredClone(value);
    return {
        piece: copy(piece.get(PieceTrait)),
        lantern: linked ? lanternName(linked) : null,
        position: transform && [
            transform.position.x,
            transform.position.y,
            transform.position.z,
        ],
        rotation: transform && [
            transform.rotation.x,
            transform.rotation.y,
            transform.rotation.z,
            transform.rotation.w,
        ],
        door: copy(piece.get(DoorTrait)),
        interact: copy(piece.get(InteractTrait)),
        colliders: copy(readTrait(piece, ColliderTrait)),
        chest: copy(piece.get(ChestTrait)),
        storage: copy(piece.get(StorageTrait)?.stacks),
        kiln: copy(piece.get(KilnTrait)),
        kilnRecord: copy(piece.get(KilnRecordTrait)),
    };
}

/** Each piece's record on `world`'s one lantern, keyed by kind. */
function readHome(world: HeadlessGame["world"]) {
    const [lantern] = world.query(LanternTrait);
    expect(lantern).toBeDefined();
    const named = (each: Entity) => (each === lantern ? "home" : "another");
    return Object.fromEntries(
        listLanternPieces(world, lantern).map((piece) => [
            piece.get(PieceTrait)?.piece,
            readRecord(piece, named),
        ]),
    );
}

it("brings a home of every kind of piece back from the world's record exactly as it stood", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const stood = standEveryKind(first.world, lantern);
    const door = stood.find(
        (each) => each.get(PieceTrait)?.piece === HomePiece.Door,
    );
    setDoorOpen(
        requireAuthority(first.world) as unknown as AuthoritativeStep,
        door!,
        true,
    );
    //  One step, so each piece's own restore rules have run once, as a
    //  room that has played a while holds them.
    stepSeconds(first, 0.05);
    const before = readHome(first.world);
    expect(Object.keys(before).sort()).toEqual(
        Object.values(HomePiece).map(String).sort(),
    );
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.05);
    const after = readHome(next.world);
    //  Whole, so one run names every field that differs.
    expect(after).toEqual(before);
});

/** Stands a home of every kind, as the first case does, and answers its
 *  world, lantern and record before any sleep. */
async function openHome() {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const stood = standEveryKind(first.world, lantern);
    const door = stood.find(
        (each) => each.get(PieceTrait)?.piece === HomePiece.Door,
    );
    setDoorOpen(
        requireAuthority(first.world) as unknown as AuthoritativeStep,
        door!,
        true,
    );
    stepSeconds(first, 0.05);
    return { first, lantern, stood, before: readHome(first.world) };
}

it("sleeps a home of every kind of piece into one record, with nothing of it left standing, and stands it again exactly", async () => {
    const { first, lantern, stood, before } = await openHome();
    const writer = requireAuthority(first.world);
    foldPieces(writer, first.world, lantern, stood, start);
    expect(listLanternPieces(first.world, lantern)).toEqual([]);
    expect(first.world.query(PieceTrait)).toHaveLength(0);
    expect(countSleepingPieces(first.world)).toBe(stood.length);
    stepSeconds(first, 0.05);
    const record = findDormantHome(first.world, lantern)!;
    const order = record.get(DormantHomeTrait)!.pieces.map((_, index) => index);
    standPieces(writer, first.world, record, order);
    expect(record.isAlive()).toBe(false);
    stepSeconds(first, 0.05);
    expect(readHome(first.world)).toEqual(before);
});

it("keeps a sleeping home through a restart, a piece standing and the rest asleep, and stands the rest exactly", async () => {
    const { first, lantern, stood, before } = await openHome();
    //  Half asleep, as a restart in the middle of a wake finds it.
    const half = Math.floor(stood.length / 2);
    foldPieces(
        requireAuthority(first.world),
        first.world,
        lantern,
        stood.slice(half),
        start,
    );
    stepSeconds(first, 0.05);
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.05);
    const [restored] = next.world.query(LanternTrait);
    expect(listLanternPieces(next.world, restored)).toHaveLength(half);
    const record = findDormantHome(next.world, restored)!;
    const left = record.get(DormantHomeTrait)!.pieces;
    expect(left).toHaveLength(stood.length - half);
    //  A record is no prefab: nothing of a sleeping piece collides.
    expect(readTrait(record, ColliderTrait)).toBeUndefined();
    standPieces(
        requireAuthority(next.world),
        next.world,
        record,
        left.map((_, index) => index),
    );
    stepSeconds(next, 0.05);
    expect(readHome(next.world)).toEqual(before);
});

it("wakes an entry kept at an older part version through that part's own steps, and drops one of a retired kind, as a restart restores them", async () => {
    const { first, lantern, stood, before } = await openHome();
    const writer = requireAuthority(first.world);
    foldPieces(writer, first.world, lantern, stood, start);
    const record = findDormantHome(first.world, lantern)!;
    const kept = record.get(DormantHomeTrait)!;
    const pieces = kept.pieces.map((entry) => {
        if (entry.piece !== HomePiece.Kiln) return entry;
        //  As a kiln slept before version 2 of its save: no lane offsets.
        const { laneOffsetsSeconds: _, ...older } = entry.parts.homeKilns
            .record as Record<string, unknown>;
        return {
            ...entry,
            parts: { ...entry.parts, homeKilns: { version: 1, record: older } },
        };
    });
    const kiln = kept.pieces.find((entry) => entry.piece === HomePiece.Kiln)!;
    //  A kind the home no longer builds, asleep beside the rest.
    pieces.push({
        ...kiln,
        id: kept.nextPieceId,
        piece: retiredPieceNames[0],
        parts: {
            pieces: {
                ...kiln.parts.pieces,
                record: {
                    ...(kiln.parts.pieces.record as Record<string, unknown>),
                    piece: retiredPieceNames[0],
                },
            },
        },
    });
    setTrait(writer, record, DormantHomeTrait, {
        ...kept,
        pieces,
        nextPieceId: kept.nextPieceId + 1,
        waits: [...kept.waits],
    });
    const { stood: stoodAgain } = standPieces(
        writer,
        first.world,
        record,
        pieces.map((_, index) => index),
    );
    expect(stoodAgain).toHaveLength(stood.length);
    expect(record.isAlive()).toBe(false);
    stepSeconds(first, 0.05);
    expect(readHome(first.world)).toEqual(before);
});

it("keeps every piece exactly once, standing or asleep, through a restart after each batch of a sleep and of a wake", async () => {
    const opened = await openHome();
    const { before } = opened;
    let room = opened.first;
    const total = Object.keys(before).length;
    const batch = 4;
    /** The world reopened from its record, its one lantern with it. */
    const restart = async () => {
        stepSeconds(room, 0.05);
        room = await openWorld(room.leave());
        stepSeconds(room, 0.05);
        const [lantern] = room.world.query(LanternTrait);
        const standing = listLanternPieces(room.world, lantern);
        const sleeping = countSleepingPieces(room.world);
        expect(standing.length + sleeping).toBe(total);
        expect(room.world.query(PieceTrait)).toHaveLength(standing.length);
        return { lantern, standing };
    };
    for (let at = await restart(); at.standing.length > 0; at = await restart())
        foldPieces(
            requireAuthority(room.world),
            room.world,
            at.lantern,
            at.standing.slice(0, batch),
            start,
        );
    for (let at = await restart(); ; at = await restart()) {
        const record = findDormantHome(room.world, at.lantern);
        if (!record) break;
        const left = record.get(DormantHomeTrait)!.pieces;
        standPieces(
            requireAuthority(room.world),
            room.world,
            record,
            left.slice(0, batch).map((_, index) => index),
        );
    }
    expect(readHome(room.world)).toEqual(before);
});

it.each([
    [1, false],
    [3, false],
    [Math.ceil(homePieceMost / sleepPiecesPerStep), true],
] as const)(
    "continues an open sleep pass after restart at batch %s (next home inside grace: %s)",
    async (batches, gap) => {
        // With the next home inside grace, the first home folds whole and the pass waits.
        const folded = gap
            ? Math.min(sleepPiecesPerStep * batches, homePieceMost)
            : sleepPiecesPerStep * batches;
        const first = await openWorld();
        const writer = requireAuthority(first.world);
        for (let home = 0; home < 2; home++) {
            const lantern = spawnTestLantern(first.world, {
                position: [150 + home * 30, 0, 150],
                level: 12,
                emptyAtSeconds: start + 86_400,
                planter: `absent-${home}`,
                isPrefab: true,
            });
            const group = readTestGroup(lantern);
            setTrait(writer, group, GroupRosterTrait, {
                ...copyRoster(group.get(GroupRosterTrait)!),
                disconnectAtSeconds:
                    gap && home === 1
                        ? start - sleepGraceSeconds + 30
                        : start - 3600 + home * 60,
            });
            for (let index = 0; index < homePieceMost; index++) {
                const cell = [
                    40 + 20 * home + (index % 15),
                    9,
                    40 + Math.floor(index / 15),
                ] as const;
                const [x, y, z] = cell;
                spawn(writer, {
                    position: readPieceCentre({
                        piece: HomePiece.Torch,
                        cell,
                        quarterTurns: 0,
                    }),
                    traits: [
                        PieceTrait({
                            piece: HomePiece.Torch,
                            x,
                            y,
                            z,
                            quarterTurns: 0,
                            variant: "",
                            placedBy: "",
                            isStored: false,
                            storedBy: "",
                        }),
                        LanternPieceTrait({ lantern }),
                    ],
                });
            }
        }
        const fill =
            readSleepRoom(readValleyRoom(first.world)) - sleepStartRoom + 1;
        for (let index = 0; index < fill; index++) {
            const x = 120 + (index % 40);
            const z = 120 + Math.floor(index / 40);
            spawn(writer, {
                traits: [
                    PieceTrait({
                        piece: HomePiece.Torch,
                        x,
                        y: 9,
                        z,
                        quarterTurns: 0,
                        variant: "",
                        placedBy: "",
                        isStored: false,
                        storedBy: "",
                    }),
                ],
            });
        }
        const count = readPieceCount(first.world);
        stepSeconds(first, batches / readTickRate(first.world));
        expect(countSleepingPieces(first.world)).toBe(folded);
        expect(readSleepRoom(readValleyRoom(first.world))).toBeGreaterThan(
            sleepStartRoom,
        );
        expect(first.world.get(SleepPassTrait)?.isOpen).toBe(true);
        if (gap) {
            stepSeconds(first, 1 / readTickRate(first.world));
            expect(first.world.get(SleepPassTrait)?.isOpen).toBe(true);
        }
        const next = await openWorld(first.leave());
        expect(next.world.get(SleepPassTrait)?.isOpen).toBe(true);
        if (gap) {
            stepSeconds(next, 1 / readTickRate(next.world));
            expect(countSleepingPieces(next.world)).toBe(folded);
            expect(next.world.get(SleepPassTrait)?.isOpen).toBe(true);
            setUnixSeconds(next.world, start + 31);
        }
        expect(
            readPieceCount(next.world) + countSleepingPieces(next.world),
        ).toBe(count);
        stepSeconds(next, 1 / readTickRate(next.world));
        expect(countSleepingPieces(next.world)).toBe(
            folded + sleepPiecesPerStep,
        );
    },
);

function standAbsentClaim(
    room: HeadlessGame,
    planter: string,
    x: number,
    away: number,
) {
    const lantern = spawnTestLantern(room.world, {
        position: [x, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter,
        isPrefab: true,
    });
    const group = readTestGroup(lantern);
    setTrait(requireAuthority(room.world), group, GroupRosterTrait, {
        ...copyRoster(group.get(GroupRosterTrait)!),
        disconnectAtSeconds: start - away,
    });
    return lantern;
}

function standClaimTorch(
    room: HeadlessGame,
    lantern: Entity,
    planter: string,
    x: number,
    linked: boolean,
) {
    const cell = [x, 0, 75] as const;
    return spawn(requireAuthority(room.world), homePieces[HomePiece.Torch], {
        position: readPieceCentre({
            piece: HomePiece.Torch,
            cell,
            quarterTurns: 0,
        }),
        traits: [
            PieceTrait({
                piece: HomePiece.Torch,
                x,
                y: 0,
                z: 75,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: planter,
                isStored: false,
                storedBy: "",
            }),
            ...(linked ? [LanternPieceTrait({ lantern })] : []),
        ],
    });
}

function startPressure(room: HeadlessGame) {
    const fill = readSleepRoom(readValleyRoom(room.world)) - sleepStartRoom + 1;
    const writer = requireAuthority(room.world);
    for (let index = 0; index < fill; index++) {
        spawn(writer, {
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x: 160 + (index % 40),
                    y: 0,
                    z: 160 + Math.floor(index / 40),
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "",
                    isStored: false,
                    storedBy: "",
                }),
            ],
        });
    }
}

it.each([false, true])(
    "folds legacy ownership before the younger home after restart, mixed: %s",
    async (mixed) => {
        const first = await openWorld();
        const old = standAbsentClaim(first, "ada", 150, 3_600);
        const young = standAbsentClaim(first, "bo", 250, 2_400);
        standClaimTorch(first, old, "ada", 77, false);
        if (mixed) standClaimTorch(first, old, "ada", 78, true);
        standClaimTorch(first, young, "bo", 127, true);
        startPressure(first);

        const next = await openWorld(first.leave());
        const homes = next.world.query(LanternTrait);
        const oldest = homes.find(
            (home) => home.get(LanternTrait)?.planter === "ada",
        )!;
        const younger = homes.find(
            (home) => home.get(LanternTrait)?.planter === "bo",
        )!;
        stepSeconds(next, 1 / readTickRate(next.world));
        expect(
            findDormantHome(next.world, oldest)?.get(DormantHomeTrait)?.pieces,
        ).toHaveLength(mixed ? 2 : 1);
        expect(readHomeCount(next.world, oldest)).toBe(0);
        expect(readHomeCount(next.world, younger)).toBe(1);
        stepSeconds(next, 1 / readTickRate(next.world));
        expect(
            findDormantHome(next.world, younger)?.get(DormantHomeTrait)?.pieces,
        ).toHaveLength(1);
    },
);

it.each([null, { broken: true }])(
    "keeps a malformed %j container unchanged while a neighbour folds after restart",
    async (broken) => {
        const first = await openWorld();
        const unreadable = standAbsentClaim(first, "ada", 150, 3_600);
        const ready = standAbsentClaim(first, "bo", 250, 2_400);
        const writer = requireAuthority(first.world);
        const seed = standClaimTorch(first, unreadable, "ada", 77, true);
        const dormant = foldPieces(
            writer,
            first.world,
            unreadable,
            [seed],
            start,
        );
        const saved = dormant.get(DormantHomeTrait)!;
        setTrait(writer, dormant, DormantHomeTrait, {
            ...saved,
            waits: [...saved.waits],
            pieces: broken as unknown as DormantPiece[],
        });
        standClaimTorch(first, ready, "bo", 127, true);
        startPressure(first);

        const next = await openWorld(first.leave());
        const [malformed] = next.world.query(DormantHomeTrait);
        const before = JSON.stringify(malformed.get(DormantHomeTrait));
        const report = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        try {
            stepSeconds(next, 2 / readTickRate(next.world));
            expect(countSleepingPieces(next.world)).toBe(1);
            expect(JSON.stringify(malformed.get(DormantHomeTrait))).toBe(
                before,
            );
            expect(
                report.mock.calls.filter(([line]) =>
                    String(line).includes("unreadable:"),
                ),
            ).toHaveLength(1);
        } finally {
            report.mockRestore();
        }
    },
);

it.each([
    {
        label: "null payload",
        part: { version: 2, record: null },
        expected: /homeKilns.*version 2/i,
    },
    { label: "missing part", part: null, expected: /missing.*homeKilns/i },
    {
        label: "unknown newer version",
        part: { version: 99, record: {} },
        expected: /homeKilns.*version 99/i,
    },
])(
    "identifies a kiln's $label in its unreadable report",
    async ({ part, expected }) => {
        const { first, lantern, stood } = await openHome();
        const kiln = stood.find(
            (piece) => piece.get(PieceTrait)?.piece === HomePiece.Kiln,
        )!;
        const writer = requireAuthority(first.world);
        const record = foldPieces(writer, first.world, lantern, [kiln], start);
        const saved = record.get(DormantHomeTrait)!;
        const { homeKilns: _discarded, ...otherParts } = saved.pieces[0].parts;
        setTrait(writer, record, DormantHomeTrait, {
            ...saved,
            waits: [...saved.waits],
            pieces: [
                {
                    ...saved.pieces[0],
                    parts:
                        part === null
                            ? otherParts
                            : { ...otherParts, homeKilns: part },
                } as unknown as DormantPiece,
            ],
        });
        const before = JSON.stringify(record.get(DormantHomeTrait));
        const report = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        try {
            expect(readDormantEntries(first.world, record)).toBeNull();
            expect(report).toHaveBeenCalledWith(
                expect.stringMatching(expected),
            );
            expect(JSON.stringify(record.get(DormantHomeTrait))).toBe(before);
        } finally {
            report.mockRestore();
        }
    },
);

it("leaves a whole record untouched when a migration throws and reads it again on a later start", async () => {
    const { first, lantern, stood } = await openHome();
    const writer = requireAuthority(first.world);
    const record = foldPieces(writer, first.world, lantern, stood, start);
    const kept = record.get(DormantHomeTrait)!;
    const pieces = kept.pieces.map((entry) => {
        if (entry.piece !== HomePiece.Kiln) return entry;
        const { laneOffsetsSeconds: _, ...older } =
            entry.parts.homeKilns.record;
        return {
            ...entry,
            parts: { ...entry.parts, homeKilns: { version: 1, record: older } },
        };
    });
    setTrait(writer, record, DormantHomeTrait, {
        ...kept,
        pieces,
        waits: [...kept.waits],
    });
    const before = JSON.stringify(record.get(DormantHomeTrait));
    const upgrade = vi
        .spyOn(homeSaves.homeKilns.migrations!, 2)
        .mockImplementation(() => {
            throw new Error("fixture migration fails");
        });
    const report = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    try {
        for (let attempt = 0; attempt < 2; attempt++) {
            expect(
                standPieces(
                    writer,
                    first.world,
                    record,
                    pieces.map((_, index) => index),
                ).isUnreadable,
            ).toBe(true);
            expect(JSON.stringify(record.get(DormantHomeTrait))).toBe(before);
        }
        expect(
            report.mock.calls.filter(([message]) =>
                String(message).includes("unreadable:"),
            ),
        ).toHaveLength(1);
        expect(report).toHaveBeenCalledWith(
            expect.stringMatching(/migration.*homeKilns.*version 1/i),
        );
    } finally {
        upgrade.mockRestore();
        report.mockRestore();
    }
    const next = await openWorld(first.leave());
    const [restored] = next.world.query(DormantHomeTrait);
    const result = standPieces(
        requireAuthority(next.world),
        next.world,
        restored,
        pieces.map((_, index) => index),
    );
    expect(result.stood).toHaveLength(stood.length);
    expect(restored.isAlive()).toBe(false);
});

const proofGround = definePrefab("sleepProofGround", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

function standProofGround(room: HeadlessGame) {
    const writer = requireAuthority(room.world);
    const ground = spawn(writer, proofGround, {
        position: [site.x, groundY - 0.5, site.z],
    });
    addTrait(writer, ground, GroundTrait, { surface: createGroundSurface() });
}

it("logs a piece that waited before a restart when it finally returns", async () => {
    const first = await openWorld();
    standProofGround(first);
    const writer = requireAuthority(first.world);
    const lantern = spawnTestLantern(first.world, {
        position: [site.x, groundY, site.z],
        level: 12,
        planter: "ada",
        isPrefab: true,
    });
    const cell = at(78, 0, 74);
    const [x, y, z] = cell;
    const stand = () =>
        spawn(writer, homePieces[HomePiece.Torch], {
            position: readPieceCentre({
                piece: HomePiece.Torch,
                cell,
                quarterTurns: 0,
            }),
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x,
                    y,
                    z,
                    quarterTurns: 0,
                    variant: "",
                    placedBy: "ada",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern }),
            ],
        });
    const original = stand();
    const record = foldPieces(writer, first.world, lantern, [original], start);
    stand();
    addPlayer(first.world, { name: "ada" });
    stepSeconds(first, 0.05);
    expect(record.get(DormantHomeTrait)?.waits).toEqual([
        { pieceId: 0, reason: ReturnWait.InTheWay },
    ]);
    const next = await openWorld(first.leave());
    standProofGround(next);
    const [blocker] = next.world.query(PieceTrait);
    destroy(requireAuthority(next.world), blocker);
    addPlayer(next.world, { name: "ada" });
    const report = vi
        .spyOn(console, "info")
        .mockImplementation(() => undefined);
    try {
        stepSeconds(next, 0.1);
        expect(countSleepingPieces(next.world)).toBe(0);
        expect(report).toHaveBeenCalledWith(
            expect.stringMatching(/pieces waited: 1 for a body or a piece/),
        );
    } finally {
        report.mockRestore();
    }
});

it("keeps the record and removes every materialized piece if a restore hook fails", async () => {
    const { first, lantern, stood } = await openHome();
    const writer = requireAuthority(first.world);
    const record = foldPieces(writer, first.world, lantern, stood, start);
    const pieces = record.get(DormantHomeTrait)!.pieces;
    const chestAt = pieces.findIndex(({ piece }) => piece === HomePiece.Chest);
    expect(chestAt).toBeGreaterThanOrEqual(0);
    const before = JSON.stringify(record.get(DormantHomeTrait));
    const report = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const hook = vi.spyOn(engineCore, "setCollider").mockImplementation(() => {
        throw new Error("fixture restore hook fails");
    });
    try {
        const result = standPieces(
            writer,
            first.world,
            record,
            [chestAt, ...pieces.keys()].filter(
                (index, at) => at === 0 || index !== chestAt,
            ),
        );
        expect(result.isUnreadable).toBe(true);
        expect(result.stood).toHaveLength(0);
        expect(readPieceCount(first.world)).toBe(0);
        expect(JSON.stringify(record.get(DormantHomeTrait))).toBe(before);
        stepSeconds(first, 1 / readTickRate(first.world));
        expect(first.world.query(LootTrait)).toHaveLength(0);
        expect(report).toHaveBeenCalledWith(
            expect.stringMatching(/restore hook.*homeDoors.*version 1/i),
        );
    } finally {
        report.mockRestore();
        hook.mockRestore();
    }
});

it("defers land inference during save load until the room has restored every piece link", async () => {
    const { first, stood } = await openHome();
    const saved = first.leave();
    const infer = vi.spyOn(homeLinks, "findPieceLantern");
    try {
        const next = await openWorld(saved);
        expect(infer.mock.calls.length).toBe(0);
        const [lantern] = next.world.query(LanternTrait);
        stepSeconds(next, 1 / readTickRate(next.world));
        expect(readHomeCount(next.world, lantern)).toBe(stood.length);
    } finally {
        infer.mockRestore();
    }
});

it("reads the sleep pass as closed from a world saved before the pass was kept", async () => {
    const first = await openWorld();
    addOrSetTrait(requireAuthority(first.world), first.world, SleepPassTrait, {
        isOpen: true,
    });
    const saved = first.leave() as unknown as Record<string, unknown>;
    /** Takes the plugin's `homes.sleepPass` key out wherever the record
     *  keeps it. */
    const dropPass = (value: unknown): boolean => {
        if (typeof value !== "object" || value === null) return false;
        const keyed = value as Record<string, unknown>;
        if (Object.hasOwn(keyed, "homes.sleepPass")) {
            delete keyed["homes.sleepPass"];
            return true;
        }
        return Object.values(keyed).some(dropPass);
    };
    expect(dropPass(saved)).toBe(true);
    const next = await openWorld(saved);
    expect(next.world.get(SleepPassTrait)?.isOpen ?? false).toBe(false);
});
