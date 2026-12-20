// @vitest-environment node
import { describe, expect, it } from "vitest";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { it as worldIt } from "@spawnite/engine/testing";
import {
    aimPiece,
    isTerrainHit,
    pickTakeDownHit,
    type TakeDownReads,
} from "../../src/home/aim";
import {
    AimStep,
    foldPlace,
    foldStamp,
    frontedPieces,
    isPlayClick,
    keepRoomAnswer,
    observeRoom,
    readAimStep,
    readArrow,
    readIntentKey,
    readPendingKey,
    readPreviewLine,
    readRefusalSeconds,
    readStandingRefusal,
    readStandingRefusalOf,
    readTurnedHand,
    readTurnIntentKey,
    isTurnReadFresh,
    readTurnsToward,
    roomRefusalSeconds,
    type RoomRefusals,
} from "../../src/home/HomeTool";
import { isTurnable, readTurnLabel } from "../../src/home/turn";
import { homes } from "../../src/home/home.plugin";
import {
    listFootprintCells,
    PieceKind,
    pieceShapes,
    readPlacedSpan,
} from "../../src/home/layout";
import { palette } from "../../src/home/palette";
import { HomePiece } from "../../src/home/pieces";
import { HammerMode, takePiece, useHammer } from "../../src/home/toolStore";

//  The hammer's preview: the line over it says what a press does, or why
//  it may not, in words that read apart without its colour, and a press
//  of the turn key turns every piece a turn changes.

//  A torch stands the same every way, and a wall and its kin read the
//  same from both faces, so a turn changes none of them; a door's and a
//  gate's turn picks the hinge.
const unturned = new Set<HomePiece>([
    HomePiece.Torch,
    HomePiece.Wall,
    HomePiece.LowWall,
    HomePiece.Doorway,
    HomePiece.Window,
    HomePiece.GableEnd,
    HomePiece.Fence,
]);

describe("the line over the preview", () => {
    const base = {
        mode: HammerMode.Build,
        piece: HomePiece.Wall,
        refusalLine: null,
        isPending: false,
        isAimed: true,
        isLoading: false,
    };

    it("says the hammer is loading, and acts on nothing, till its preview lands", () => {
        for (const isAimed of [true, false])
            expect(
                readPreviewLine({ ...base, isAimed, isLoading: true }),
            ).toEqual({
                text: "Hammer loading",
                isRefused: false,
                canAct: false,
            });
    });

    it("says nothing where a click acts, since the strip names the click", () => {
        expect(readPreviewLine(base)).toEqual({
            text: "",
            isRefused: false,
            canAct: true,
        });
        expect(readPreviewLine({ ...base, mode: HammerMode.Remove })).toEqual({
            text: "",
            isRefused: false,
            canAct: true,
        });
    });

    it("says it can't, and why, where the piece may not stand", () => {
        expect(
            readPreviewLine({
                ...base,
                refusalLine: "Build inside your lantern's light",
            }),
        ).toEqual({
            text: "Can't place: Build inside your lantern's light",
            isRefused: true,
            canAct: false,
        });
        expect(
            readPreviewLine({
                ...base,
                mode: HammerMode.Remove,
                refusalLine: "Only this home's members take it down",
            }).text,
        ).toBe("Can't take down: Only this home's members take it down");
    });

    it("waits while the room answers", () => {
        expect(readPreviewLine({ ...base, isPending: true }).text).toBe("...");
    });

    it("says where to build while the aim meets nothing, and says nothing in take-down", () => {
        expect(readPreviewLine({ ...base, isAimed: false })).toEqual({
            text: "Aim at the ground in your light",
            isRefused: false,
            canAct: false,
        });
        expect(
            readPreviewLine({
                ...base,
                isAimed: false,
                mode: HammerMode.Remove,
            }),
        ).toEqual({ text: "", isRefused: false, canAct: false });
    });

    it("says where a door goes while the aim meets no doorway", () => {
        expect(
            readPreviewLine({
                ...base,
                piece: HomePiece.Door,
                isAimed: false,
            }).text,
        ).toBe("A door fits a doorway");
    });
});

describe("what take-down aims", () => {
    //  The ground stands 2.5 m up, but for a crest 3 m up at x 0 to 1. A
    //  hit's distance runs along the ray; the ray meets the terrain alone
    //  at `groundAt` metres, on the ground entity `land`.
    const readGround = (x: number) => (x >= 0 && x <= 1 ? 3 : 2.5);
    type Hit = {
        entity: string;
        isPiece: boolean;
        x: number;
        y: number;
        distance: number;
    };
    const aim: TakeDownReads<Hit, string> = {
        isPiece: (hit) => hit.isPiece,
        readPoint: (hit) => ({ ...hit, z: 0 }),
        readDistance: (hit) => hit.distance,
        readEntity: (hit) => hit.entity,
        readGround,
    };
    const hit = (
        isPiece: boolean,
        x: number,
        y: number,
        distance: number,
        entity = isPiece ? "piece" : "land",
    ): Hit => ({ entity, isPiece, x, y, distance });
    const groundAt = 5;
    const terrain = { distance: groundAt, ground: "land" };
    const ground = hit(false, 2, 2.5, groundAt);

    it.each([
        ["the piece the ray meets first", [hit(true, 2, 2.6, 4), ground], 0],
        [
            "a floor set a level down, just under the ground the ray met",
            [ground, hit(true, 2.2, 2.45, 5.3)],
            1,
        ],
        [
            "nothing deeper than the ground's skin",
            [ground, hit(true, 2.2, 2.1, 6)],
            -1,
        ],
        ["nothing where the ray meets no piece", [ground], -1],
        ["nothing where the ray meets nothing", [], -1],
        [
            "nothing behind a low rock, met 3 cm before the terrain",
            [hit(false, 1.9, 2.52, 4.97), hit(true, 2.2, 2.45, 5.3)],
            -1,
        ],
        [
            "nothing behind a rock of its own, met 1 cm from the terrain",
            [hit(false, 2, 2.5, 5.01, "rock"), hit(true, 2.2, 2.45, 5.3)],
            -1,
        ],
        [
            "nothing behind a second collider of the ground near the terrain",
            [ground, hit(false, 2, 2.5, 5.01), hit(true, 2.2, 2.45, 5.3)],
            -1,
        ],
        [
            "nothing behind scenery under the ground's skin",
            [ground, hit(false, 2.1, 2.47, 5.03), hit(true, 2.2, 2.4, 5.4)],
            -1,
        ],
        [
            "nothing barely over its own ground past a crest",
            [hit(false, 0.5, 3, groundAt), hit(true, 6, 2.53, 9)],
            -1,
        ],
        [
            "a floor under its own ground past a crest",
            [hit(false, 0.5, 3, groundAt), hit(true, 6, 2.4, 9)],
            1,
        ],
    ] as const)("takes %s", (_case, hits, index) => {
        expect(pickTakeDownHit(hits, aim, terrain)).toBe(index);
    });

    it("takes nothing under a non-piece where the ray meets no terrain", () => {
        expect(pickTakeDownHit([ground, hit(true, 2.2, 2.45, 5.3)], aim)).toBe(
            -1,
        );
    });

    it("reads a hit as the terrain only on the ground, where the ray meets it", () => {
        expect(isTerrainHit(5.01, "land", terrain)).toBe(true);
        expect(isTerrainHit(4.97, "land", terrain)).toBe(false);
        expect(isTerrainHit(5.01, "rock", terrain)).toBe(false);
        expect(isTerrainHit(5, "land", undefined)).toBe(false);
    });
});

describe("judging the aim", () => {
    const still = {
        hit: "ground",
        point: { x: 1, y: 0, z: 2 },
        normal: { x: 0, y: 1, z: 0 },
        piece: HomePiece.Chest,
        mode: HammerMode.Build,
        quarterTurns: 1,
        variant: "",
        from: { x: 0, y: 1.6, z: 0 },
        direction: { x: 0, y: 0, z: 1 },
    };
    const last = { ...still, atSeconds: 10 };

    it("keeps a still aim's judgement between judgements, so the frame builds nothing", () => {
        expect(readAimStep(last, still, 10.1)).toBe(AimStep.Keep);
    });

    it("judges a still aim again on its cadence, for what changed round it", () => {
        expect(readAimStep(last, still, 10.3)).toBe(AimStep.Judge);
        expect(readAimStep({ ...last, atSeconds: -Infinity }, still, 0)).toBe(
            AimStep.Judge,
        );
    });

    it("aims afresh when the aim, the piece, its turn, its facing or the mode changed", () => {
        for (const changed of [
            { hit: "wall" },
            { hit: null },
            { point: { x: 1.5, y: 0, z: 2 } },
            { normal: { x: 1, y: 0, z: 0 } },
            { piece: HomePiece.Kiln },
            { mode: HammerMode.Remove },
            { quarterTurns: 2 },
            { variant: "blackwood" },
        ])
            expect([
                changed,
                readAimStep(last, { ...still, ...changed }, 10.1),
            ]).toEqual([changed, AimStep.Aim]);
    });

    it("aims a door afresh when the ray moves and meets nothing, since a door snaps along it", () => {
        const empty = { ...still, hit: null, piece: HomePiece.Door };
        const moved = { ...empty, direction: { x: 0.6, y: 0, z: 0.8 } };
        const before = { ...empty, atSeconds: 10 };
        expect(readAimStep(before, empty, 10.1)).toBe(AimStep.Keep);
        expect(readAimStep(before, moved, 10.1)).toBe(AimStep.Aim);
        //  A piece that stands where the ray meets keeps an empty aim.
        expect(
            readAimStep(
                { ...before, piece: HomePiece.Chest },
                { ...moved, piece: HomePiece.Chest },
                10.1,
            ),
        ).toBe(AimStep.Keep);
    });
});

describe("what a press asks", () => {
    const sent = {
        mode: HammerMode.Build,
        piece: HomePiece.Chest,
        variant: "",
        cell: [4, 0, 6] as const,
        quarterTurns: 1,
        target: null,
    };

    it("is one intent for the same piece, facing, place and turn", () => {
        expect(readIntentKey({ ...sent, cell: [4, 0, 6] })).toBe(
            readIntentKey(sent),
        );
        for (const changed of [
            { piece: HomePiece.Kiln },
            { variant: "blackwood" },
            { mode: HammerMode.Remove },
            { cell: [4, 0, 8] as const },
            { quarterTurns: 2 },
        ])
            expect([
                changed,
                readIntentKey({ ...sent, ...changed }) === readIntentKey(sent),
            ]).toEqual([changed, false]);
        expect(readIntentKey({ ...sent, cell: null })).toBeNull();
    });

    it("is one intent for a removal of the same piece, whatever is set to build", () => {
        const removal = {
            ...sent,
            mode: HammerMode.Remove,
            cell: null,
            target: "a chest",
        };
        expect(
            readIntentKey({
                ...removal,
                piece: HomePiece.Wall,
                variant: "blackwood",
                quarterTurns: 3,
            }),
        ).toBe(readIntentKey(removal));
        expect(readIntentKey({ ...removal, target: "a kiln" })).not.toBe(
            readIntentKey(removal),
        );
    });
});

describe("turning a piece", () => {
    /** A hit on flat ground at `x`, `z`, between the lattice's lines. */
    const ground = (x: number, z: number) => ({
        point: { x, y: 0, z },
        normal: { x: 0, y: 1, z: 0 },
        deck: null,
    });

    it("turns every piece a turn changes, and leaves a torch and a wall and its kin unturned", () => {
        for (const piece of palette) {
            const still = aimPiece(piece, ground(5.3, 6.6), 0);
            const turned = aimPiece(piece, ground(5.3, 6.6), 1);
            expect([piece, isTurnable(piece)]).toEqual([
                piece,
                !unturned.has(piece),
            ]);
            if (isTurnable(piece))
                expect([piece, turned]).not.toEqual([piece, still]);
        }
    });

    it("names the turn key for a door and a gate as the hinge's", () => {
        expect(readTurnLabel(HomePiece.Door)).toBe("Turn the hinge");
        expect(readTurnLabel(HomePiece.Gate)).toBe("Turn the hinge");
        expect(readTurnLabel(HomePiece.Chest)).toBe("Rotate");
    });

    it("names the phone's turn button as the strip names the key", () => {
        expect(homes.actions.rotate.touch).toMatchObject({
            label: readTurnLabel(HomePiece.Chest),
        });
        expect(homes.actions.turnHinge.touch).toMatchObject({
            label: readTurnLabel(HomePiece.Door),
        });
    });

    it("leaves a wall and a door in hand as they stand on a turn, and moves a gate's hinge to its other end on the same edge", () => {
        const hand = (piece: HomePiece, mode = HammerMode.Build) => ({
            piece,
            mode,
            quarterTurns: 0,
        });
        expect(readTurnedHand(hand(HomePiece.Wall))).toBe(0);
        expect(readTurnedHand(hand(HomePiece.Door, HammerMode.Remove))).toBe(0);
        //  A door takes the turn of the doorway it goes into.
        expect(readTurnedHand(hand(HomePiece.Door))).toBe(0);
        for (const piece of [HomePiece.Gate]) {
            const turns = readTurnedHand(hand(piece));
            expect(turns).toBe(1);
            const still = aimPiece(piece, ground(5.3, 6.1), 0);
            const turned = aimPiece(piece, ground(5.3, 6.1), turns);
            const span = (aim: typeof still) =>
                readPlacedSpan({ piece, ...aim });
            //  The same edge, faced the other way: the hinge's end swaps.
            expect(span(turned)).toEqual(span(still));
            expect((turned.quarterTurns - still.quarterTurns) & 3).toBe(2);
        }
    });

    it("stands a fronted piece's front toward the player, whichever side the player stands", () => {
        //  A turn of q quarters faces the piece's +z toward (sin, cos) of
        //  q quarters: +z, +x, -z, -x.
        const piece = { x: 10, z: 10 };
        expect(readTurnsToward({ x: 10, z: 20 }, piece)).toBe(0);
        expect(readTurnsToward({ x: 20, z: 11 }, piece)).toBe(1);
        expect(readTurnsToward({ x: 9, z: 0 }, piece)).toBe(2);
        expect(readTurnsToward({ x: 0, z: 10 }, piece)).toBe(3);
    });

    it("starts a piece taken in hand unturned, so a chest faces the player whatever turned before it", () => {
        useHammer.setState({ quarterTurns: 2, mode: HammerMode.Remove });
        takePiece(HomePiece.Chest);
        expect(useHammer.getState()).toMatchObject({
            piece: HomePiece.Chest,
            quarterTurns: 0,
            mode: HammerMode.Build,
        });
        useHammer.setState({ piece: palette[0], quarterTurns: 0 });
    });

    it("keeps the cells a piece covers where it was aimed, whichever way it turns", () => {
        for (const piece of palette) {
            const shape = pieceShapes[piece];
            if (shape.kind === PieceKind.Wall || shape.isOnBlock) continue;
            const covered = [0, 1, 2, 3].map((turns) => {
                const aim = aimPiece(piece, ground(5.3, 6.6), turns);
                return listFootprintCells(
                    shape.footprint,
                    aim.cell,
                    aim.quarterTurns,
                )
                    .map((cell) => cell.join())
                    .sort();
            });
            for (const cells of covered)
                expect([piece, cells]).toEqual([piece, covered[0]]);
        }
    });

    it("marks the front of the chest, the kilns and the crafting table", () => {
        expect([...frontedPieces].sort()).toEqual(
            [
                HomePiece.Chest,
                HomePiece.Kiln,
                HomePiece.LargeKiln,
                HomePiece.CraftingTable,
            ].sort(),
        );
    });

    it("marks the face a wall's flip turns out, so the turn key shows on it", () => {
        const box = { size: [3, 3, 0.2] as const };
        for (const piece of [
            HomePiece.Wall,
            HomePiece.Doorway,
            HomePiece.Window,
            HomePiece.GableEnd,
            HomePiece.Fence,
        ])
            expect([piece, readArrow(piece, box)]).toEqual([
                piece,
                { x: 0, z: 0.2, turns: 0 },
            ]);
        expect(readArrow(HomePiece.Door, box)?.turns).toBe(1);
        expect(readArrow(HomePiece.Floor, box)).toBeNull();
    });
});

describe("clicks that do not wait on another cell", () => {
    const place = {
        mode: HammerMode.Build,
        piece: HomePiece.Wall,
        variant: "",
        cell: [4, 0, 6] as [number, number, number],
        quarterTurns: 0,
        target: null,
    };

    it("waits a press on its own cell, whatever piece or turn it asks for", () => {
        expect(readPendingKey(place)).toBe(
            readPendingKey({
                ...place,
                piece: HomePiece.Door,
                quarterTurns: 2,
            }),
        );
    });

    it("sends a press on another cell at once, so a row of walls goes down at the clicks' speed", () => {
        const keys = [0, 2, 4, 6].map((x) =>
            readPendingKey({ ...place, cell: [x, 0, 6] }),
        );
        expect(new Set(keys).size).toBe(4);
    });

    it("waits a take-down on the piece it takes, and never mixes it with a placement", () => {
        const removal = {
            ...place,
            mode: HammerMode.Remove,
            cell: null,
            target: "wall 7",
        };
        expect(readPendingKey(removal)).toBe(
            readPendingKey({ ...removal, piece: HomePiece.Floor }),
        );
        expect(readPendingKey(removal)).not.toBe(
            readPendingKey({ ...removal, target: "wall 8" }),
        );
        expect(readPendingKey(removal)).not.toBe(readPendingKey(place));
        expect(readPendingKey({ ...place, cell: null })).toBeNull();
        expect(readPendingKey({ ...removal, target: null })).toBeNull();
    });
});

describe("a refusal the room gave", () => {
    const at = {
        mode: HammerMode.Build,
        piece: HomePiece.Wall,
        variant: "",
        cell: [4, 0, 6] as [number, number, number],
        quarterTurns: 0,
        target: null,
    };
    const elsewhere = { ...at, cell: [6, 0, 6] as [number, number, number] };
    const full = {
        line: "Your home is full",
        atSeconds: 10,
        seconds: roomRefusalSeconds,
    };
    /** Refusals observed at stamp 7. */
    const fresh = (): RoomRefusals => ({
        stamp: 7,
        generation: 1,
        entries: new Map(),
    });
    /** Refuses `request`, sent and answered in the current generation. */
    const refuse = (
        refusals: RoomRefusals,
        request: typeof at,
        line = full.line,
    ) =>
        keepRoomAnswer(refusals, readIntentKey(request), refusals.generation, {
            ...full,
            line,
        });

    it("stands on the whole intent it answered while the room's state stands", () => {
        const refusals = fresh();
        refuse(refusals, at);
        expect(observeRoom(refusals, 7)).toBe(false);
        expect(readStandingRefusal(refusals, at, 11)).toBe(full.line);
        expect(
            readStandingRefusal(refusals, { ...at, quarterTurns: 1 }, 11),
        ).toBeNull();
        expect(readStandingRefusal(refusals, elsewhere, 11)).toBeNull();
    });

    //  An entity handle is a number at run time, as the spawned one here.
    worldIt(
        "keeps a turn's refusal apart from the take-down of the same piece",
        ({ createTestWorld }) => {
            const { world } = createTestWorld();
            const target = spawn(requireAuthority(world), {});
            const refusals = fresh();
            keepRoomAnswer(
                refusals,
                readTurnIntentKey(target),
                refusals.generation,
                full,
            );
            const removal = {
                ...at,
                mode: HammerMode.Remove,
                cell: null,
                target,
            };
            expect(readStandingRefusal(refusals, removal, 11)).toBeNull();
            expect(
                readStandingRefusalOf(refusals, readTurnIntentKey(target), 11),
            ).toBe(full.line);
            //  The take-down's own refusal stands apart from the turn's.
            keepRoomAnswer(
                refusals,
                readIntentKey(removal),
                refusals.generation,
                { ...full, line: "Empty it first" },
            );
            expect(readStandingRefusal(refusals, removal, 11)).toBe(
                "Empty it first",
            );
            expect(
                readStandingRefusalOf(refusals, readTurnIntentKey(target), 11),
            ).toBe(full.line);
            const other = spawn(requireAuthority(world), {});
            expect(readTurnIntentKey(other)).not.toBe(
                readTurnIntentKey(target),
            );
        },
    );

    it("still stands after the aim goes elsewhere and comes back", () => {
        const refusals = fresh();
        refuse(refusals, at);
        readStandingRefusal(refusals, elsewhere, 11);
        expect(readStandingRefusal(refusals, at, 11.5)).toBe(full.line);
    });

    it("keeps each intent's answer apart, whatever order they come in", () => {
        const refusals = fresh();
        refuse(refusals, elsewhere, "Too far away");
        refuse(refusals, at);
        expect(readStandingRefusal(refusals, at, 11)).toBe(full.line);
        expect(readStandingRefusal(refusals, elsewhere, 11)).toBe(
            "Too far away",
        );
        //  A later answer that takes the press clears its intent alone.
        keepRoomAnswer(refusals, readIntentKey(at), refusals.generation, null);
        expect(readStandingRefusal(refusals, at, 11)).toBeNull();
        expect(readStandingRefusal(refusals, elsewhere, 11)).toBe(
            "Too far away",
        );
    });

    //  Each row: the stamps observed after the refusal was kept, and
    //  whether it still stands. A change that changes back is still a
    //  change, and a step of a millimetre is one.
    it.each([
        { observed: [], stands: true },
        { observed: [7], stands: true },
        { observed: [8], stands: false },
        { observed: [8, 7], stands: false },
    ])(
        "stands after the room's state reads $observed: $stands",
        ({ observed, stands }) => {
            const refusals = fresh();
            refuse(refusals, at);
            refuse(refusals, elsewhere);
            for (const stamp of observed) observeRoom(refusals, stamp);
            expect(readStandingRefusal(refusals, at, 11) !== null).toBe(stands);
            expect(readStandingRefusal(refusals, elsewhere, 11) !== null).toBe(
                stands,
            );
        },
    );

    //  Each row: the stamps observed while the answer was on its way, and
    //  whether its refusal is kept when it comes.
    it.each([
        { observed: [], kept: true },
        { observed: [7], kept: true },
        { observed: [8], kept: false },
        { observed: [8, 7], kept: false },
    ])(
        "keeps an answer after $observed on its way: $kept",
        ({ observed, kept }) => {
            const refusals = fresh();
            const sentGeneration = refusals.generation;
            for (const stamp of observed) observeRoom(refusals, stamp);
            keepRoomAnswer(refusals, readIntentKey(at), sentGeneration, full);
            expect(readStandingRefusal(refusals, at, 11) !== null).toBe(kept);
        },
    );

    it("lifts a refusal of the reach at the character's first step, within one metre", () => {
        //  The character at x 11.9 m, then 11.4 m, with z 3.5 m: out of a
        //  12 m reach from a piece at the origin, then in it.
        const stampAt = (x: number) => foldPlace(1, { x, y: 0, z: 3.5 });
        const refusals: RoomRefusals = {
            stamp: stampAt(11.9),
            generation: 1,
            entries: new Map(),
        };
        refuse(refusals, at, "Too far away");
        expect(observeRoom(refusals, stampAt(11.4))).toBe(true);
        expect(readStandingRefusal(refusals, at, 11)).toBeNull();
    });

    it("lasts a moment for a refusal of the command, and a few seconds for one of the piece", () => {
        expect(readRefusalSeconds("too-fast")).toBeLessThan(roomRefusalSeconds);
        expect(readRefusalSeconds("occupied")).toBe(roomRefusalSeconds);
        const refusals = fresh();
        keepRoomAnswer(refusals, readIntentKey(at), refusals.generation, {
            ...full,
            seconds: readRefusalSeconds("too-fast"),
        });
        expect(readStandingRefusal(refusals, at, 10.5)).not.toBeNull();
        expect(readStandingRefusal(refusals, at, 11.2)).toBeNull();
        refuse(refusals, at);
        expect(
            readStandingRefusal(refusals, at, 10 + roomRefusalSeconds),
        ).toBeNull();
        expect(refusals.entries.size).toBe(0);
    });

    it("folds the room's state into a number that changes with any part of it", () => {
        const stamp = (values: number[]) => values.reduce(foldStamp, 1);
        const base = stamp([3, 12, 0, 0, 2]);
        expect(stamp([3, 12, 0, 0, 2])).toBe(base);
        for (const changed of [
            [4, 12, 0, 0, 2],
            [3, 11, 0, 0, 2],
            [3, 12, 1, 0, 2],
            [3, 12, 0, 0, 3],
        ])
            expect(stamp(changed)).not.toBe(base);
    });
});

describe("a click of play's own", () => {
    const press = { x: 100, y: 100, button: 0, opens: 3 };
    const shut = { isOpen: false, opens: 3 };

    it("acts on a still press and release with no picker opened between", () => {
        expect(isPlayClick(press, { x: 102, y: 101 }, shut)).toBe(true);
        expect(isPlayClick(press, { x: 140, y: 100 }, shut)).toBe(false);
        expect(isPlayClick(null, { x: 100, y: 100 }, shut)).toBe(false);
    });

    it("acts on nothing when the wheel opened and shut while the button was held", () => {
        expect(
            isPlayClick(press, { x: 100, y: 100 }, { isOpen: false, opens: 4 }),
        ).toBe(false);
    });

    it("acts on nothing while a picker is open", () => {
        expect(
            isPlayClick(press, { x: 100, y: 100 }, { isOpen: true, opens: 3 }),
        ).toBe(false);
    });
});

//  The turn R offers is read with the room's judge, which solves the
//  home's support: at most once a cadence for one aimed piece, and afresh
//  for a new piece or a press.
describe("when the turn R offers is read again", () => {
    const target = {};
    const read = { target, atSeconds: 10 };
    it.each([
        { now: { target, seconds: 10.1 }, isFresh: true },
        { now: { target, seconds: 10.3 }, isFresh: false },
        { now: { target: {}, seconds: 10.1 }, isFresh: false },
    ])("reads it again: $isFresh is fresh", ({ now, isFresh }) => {
        expect(isTurnReadFresh(read, now)).toBe(isFresh);
    });
});
