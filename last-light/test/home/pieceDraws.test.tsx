// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    WorldProvider,
    type ModelMaterial,
    type ModelViewProps,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    destroy,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    it,
    noteWorldChanged,
    setUnixSeconds,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { useLayoutEffect, useRef } from "react";
import {
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    type ColorRepresentation,
} from "three";
import { expect, vi } from "vitest";
import { blackwoodProp, readRoofProp } from "../../src/forest/propMaterials";
//  Import `kit` before `PieceViews` to match the module graph's entry order
//  (`PieceViews -> kiln -> chest -> kit -> PieceViews`).
import "../../src/home/kit";
import {
    ChestView,
    DoorLiveView,
    GateLiveView,
    KilnLiveView,
    LargeKilnLiveView,
    pieceModels,
    TorchLiveView,
} from "../../src/home/PieceViews";
import {
    readHomePieceDraws,
    type DrawTuple,
    type HomePieceDraw,
    type HomePieceRecord,
} from "../../src/home/pieceDraws";
import { listDrawnPlaces } from "../../src/home/PieceViews";
import { hammerModels } from "../../src/home/HomeTool";
import { HammerMode } from "../../src/home/toolStore";
import { gardenBedSize } from "../../src/home/GardenBedView";
import modelsManifest from "../../src/models.json";
import { DoorTrait } from "../../src/home/doors";
import { readWallDraw } from "../../src/home/draws";
import { roofLift, roofPitch, roofSink } from "../../src/home/layout";
import { readRoofColor, roofColors } from "../../src/home/look";
import { Facing, HomePiece, pieceRows } from "../../src/home/pieces";
import { tableModels, TableTier, tableTierLevels } from "../../src/home/table";
import { TableModels } from "../../src/home/TableView";
import { KilnInput, KilnTrait, RoofOwnerTrait } from "../../src/home/traits";
import type { LanternLevel } from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import { setTestGroup, spawnTestLantern } from "../group/fixtures";

//  Proves `pieceDraws.ts` and `PieceViews.tsx` match an independent baseline
//  of every kind's expected model names, material references, transforms,
//  batch count, and live-part split.

interface CapturedModel {
    readonly name: string;
    readonly material: ModelMaterial | undefined;
    readonly isStatic: boolean;
    readonly matrix: Matrix4;
}

const captured = vi.hoisted(() => {
    const models: CapturedModel[] = [];
    const blockedModels = new Set<string>();
    return {
        models,
        blockedModels,
        lights: 0,
        flames: 0,
    };
});

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        readModel: (name: Parameters<typeof engine.readModel>[0]) => {
            if (captured.blockedModels.has(name)) {
                throw new Error(`Model ${name} blocked in test`);
            }
            return engine.readModel(name);
        },
        ModelView: ({
            name,
            material,
            static: isStatic = true,
        }: ModelViewProps) => {
            const ref = useRef<Object3D>(null);
            useLayoutEffect(() => {
                const node = ref.current;
                if (!node) return;
                let root: Object3D = node;
                while (root.parent) root = root.parent;
                root.updateMatrixWorld(true);
                captured.models.push({
                    name,
                    material,
                    isStatic,
                    matrix: node.matrixWorld.clone(),
                });
            }, [name, material, isStatic]);
            return <group ref={ref} />;
        },
        PointLight: () => {
            captured.lights++;
            return null;
        },
    };
});

vi.mock("../../src/lantern/PaintedFlame", () => ({
    PaintedFlame: () => {
        captured.flames++;
        return null;
    },
    torchFlame: {},
}));

vi.mock("../../src/lantern/LampLight", () => ({
    LampLight: () => {
        captured.lights++;
        return null;
    },
}));

interface GroupTransform {
    readonly position?: DrawTuple;
    readonly rotation?: DrawTuple;
    readonly scale?: DrawTuple;
}

interface ExpectedDraw {
    readonly model: string;
    readonly material: ModelMaterial | undefined;
    readonly matrix: Matrix4;
}

interface BaselineCase {
    readonly label: string;
    readonly piece: HomePiece;
    readonly record: HomePieceRecord;
    readonly roofOwner?: string;
    readonly tableTier?: TableTier;
    readonly expected: readonly ExpectedDraw[];
}

function composeDrawMatrix(draw: HomePieceDraw): Matrix4 {
    const node = new Object3D();
    if (draw.position) node.position.set(...draw.position);
    if (draw.rotation) node.rotation.set(...draw.rotation);
    if (draw.scale) node.scale.set(...draw.scale);
    node.updateMatrix();
    return node.matrix.clone();
}

function composeNestedGroups(groups: readonly GroupTransform[]): Matrix4 {
    const root = new Object3D();
    let current = root;
    for (const group of groups) {
        const next = new Object3D();
        if (group.position) next.position.set(...group.position);
        if (group.rotation) next.rotation.set(...group.rotation);
        if (group.scale) next.scale.set(...group.scale);
        current.add(next);
        current = next;
    }
    root.updateMatrixWorld(true);
    return current.matrixWorld.clone();
}

function expectMatricesClose(
    actual: Matrix4,
    expected: Matrix4,
    label: string,
) {
    for (let index = 0; index < 16; index++) {
        expect(
            Math.abs(actual.elements[index] - expected.elements[index]),
            `${label} element[${index}] mismatch (${actual.elements[index]} vs ${expected.elements[index]})`,
        ).toBeLessThan(1e-6);
    }
}

const identityMatrix = new Matrix4();
const halfTurnMatrix = composeNestedGroups([{ rotation: [0, Math.PI, 0] }]);
const floorMatrix = composeNestedGroups([{ position: [0, -0.25, 0] }]);
const gableRoofMatrix = composeNestedGroups([{ position: [0, -0.502, 0] }]);
const roofMatrix = composeNestedGroups([
    { position: [0, roofLift, 0], rotation: [-roofPitch, 0, 0] },
    { position: [0, -roofSink, 0] },
]);
const largeKilnMatrices: readonly Matrix4[] = [-1, 0, 1].map((side) =>
    composeNestedGroups([
        { position: [side * 1.3, 0, 0], scale: [0.9, 0.9, 0.9] },
    ]),
);

const wallSeeds: readonly string[] = [
    "home-wall",
    "home-wall-b",
    "home-wall-c",
];
const lowWallSeeds: readonly string[] = [
    "home-wall-low",
    "home-wall-low-b",
    "home-wall-low-c",
];

interface WallPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly quarterTurns: number;
}

/** Finds six wall places covering every (seed index 0..2, isTurned false/true)
 *  combination of `readWallDraw`. */
function findAllSixWallPlaces(): WallPlace[] {
    const picked = new Map<string, WallPlace>();
    for (let x = 0; x < 30 && picked.size < 6; x++) {
        for (let z = 0; z < 10 && picked.size < 6; z++) {
            const place: WallPlace = { x, y: 0, z, quarterTurns: x & 3 };
            const { index, isTurned } = readWallDraw(place, 3);
            const key = `${index}:${isTurned}`;
            if (!picked.has(key)) picked.set(key, place);
        }
    }
    expect(picked.size, "all 6 wall seed/turn combinations").toBe(6);
    return [...picked.values()];
}

function findOwnersForAllRoofColors(): string[] {
    const picked = new Map<ColorRepresentation, string>();
    for (
        let index = 0;
        index < 200 && picked.size < roofColors.length;
        index++
    ) {
        const owner = index === 0 ? "" : `owner-${index}`;
        const color = readRoofColor(owner);
        if (!picked.has(color)) picked.set(color, owner);
    }
    expect(picked.size, "all roof colours covered").toBe(roofColors.length);
    return [...picked.values()];
}

interface VariantExpectation {
    readonly variant: string;
    readonly material: ModelMaterial | undefined;
}

interface FacedKindSpec {
    readonly piece: HomePiece;
    readonly model: string;
    readonly matrix: Matrix4;
}

interface StaticKindSpec {
    readonly piece: HomePiece;
    readonly expected: readonly ExpectedDraw[];
}

function buildBaselineCases(): BaselineCase[] {
    const cases: BaselineCase[] = [];
    const baseRecord: HomePieceRecord = {
        x: 0,
        y: 0,
        z: 0,
        quarterTurns: 0,
        variant: Facing.Wood,
        placedBy: "",
    };

    //  Seeded walls and low walls: all 6 (seed, turn) combos plus multi-axis,
    //  upper-storey, negative and turned placements across wood, blackwood,
    //  and an unknown variant that falls back to wood.
    const extraWallPlaces: readonly WallPlace[] = [
        { x: 2, y: 3, z: 0, quarterTurns: 1 },
        { x: -3, y: 6, z: 4, quarterTurns: 2 },
        { x: 5, y: -1, z: -2, quarterTurns: 3 },
    ];
    const wallPlaces = [...findAllSixWallPlaces(), ...extraWallPlaces];
    const wallVariants: readonly VariantExpectation[] = [
        { variant: Facing.Wood, material: undefined },
        { variant: Facing.Blackwood, material: blackwoodProp },
        { variant: "stone", material: undefined },
    ];
    for (const [piece, seeds] of [
        [HomePiece.Wall, wallSeeds],
        [HomePiece.LowWall, lowWallSeeds],
    ] as const) {
        for (const { variant, material } of wallVariants) {
            for (const place of wallPlaces) {
                const { index, isTurned } = readWallDraw(place, seeds.length);
                cases.push({
                    label: `${piece} ${variant || "wood"} (${place.x},${place.y},${place.z},t${place.quarterTurns})`,
                    piece,
                    record: { ...baseRecord, ...place, variant },
                    expected: [
                        {
                            model: seeds[index],
                            material,
                            matrix: isTurned ? halfTurnMatrix : identityMatrix,
                        },
                    ],
                });
            }
        }
    }

    //  Faced non-seeded pieces: wood, blackwood, and unknown variant fallback.
    const facedKinds: readonly FacedKindSpec[] = [
        { piece: HomePiece.Floor, model: "home-floor", matrix: floorMatrix },
        {
            piece: HomePiece.Doorway,
            model: "home-doorway",
            matrix: identityMatrix,
        },
        {
            piece: HomePiece.Window,
            model: "home-window",
            matrix: identityMatrix,
        },
    ];
    for (const { piece, model, matrix } of facedKinds) {
        for (const { variant, material } of wallVariants) {
            cases.push({
                label: `${piece} ${variant || "wood"}`,
                piece,
                record: { ...baseRecord, variant },
                expected: [{ model, material, matrix }],
            });
        }
    }

    //  Gable roof: RoofOwnerTrait's owner wins over a differently coloured
    //  placer, and empty or absent RoofOwnerTrait falls back to placedBy.
    const owners = findOwnersForAllRoofColors();
    for (let index = 0; index < owners.length; index++) {
        const owner = owners[index];
        const otherOwner = owners[(index + 1) % owners.length];
        expect(readRoofColor(owner)).not.toBe(readRoofColor(otherOwner));
        if (owner !== "") {
            cases.push({
                label: `${HomePiece.GableRoof} roofOwner=${owner} beats placedBy=${otherOwner}`,
                piece: HomePiece.GableRoof,
                record: { ...baseRecord, placedBy: otherOwner },
                roofOwner: owner,
                expected: [
                    {
                        model: "home-roof-gable",
                        material: readRoofProp(readRoofColor(owner)),
                        matrix: gableRoofMatrix,
                    },
                ],
            });
        }
        cases.push({
            label: `${HomePiece.GableRoof} empty roofOwner falls back to placedBy=${owner || "none"}`,
            piece: HomePiece.GableRoof,
            record: { ...baseRecord, placedBy: owner },
            roofOwner: "",
            expected: [
                {
                    model: "home-roof-gable",
                    material: readRoofProp(readRoofColor(owner)),
                    matrix: gableRoofMatrix,
                },
            ],
        });
        cases.push({
            label: `${HomePiece.GableRoof} absent roofOwner uses placedBy=${owner || "none"}`,
            piece: HomePiece.GableRoof,
            record: { ...baseRecord, placedBy: owner },
            expected: [
                {
                    model: "home-roof-gable",
                    material: readRoofProp(readRoofColor(owner)),
                    matrix: gableRoofMatrix,
                },
            ],
        });
    }

    //  Unfaced kinds: single and multi-draw static models.
    const staticKinds: readonly StaticKindSpec[] = [
        {
            piece: HomePiece.GableEnd,
            expected: [
                {
                    model: "home-gable-end",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Fence,
            expected: [
                {
                    model: "home-fence",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Chest,
            expected: [
                {
                    model: "home-chest",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Roof,
            expected: [
                {
                    model: "home-roof",
                    material: undefined,
                    matrix: roofMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Ramp,
            expected: [
                {
                    model: "home-stairs",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Door,
            expected: [
                {
                    model: "home-doorway",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Gate,
            expected: [
                {
                    model: "home-gate-posts",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Torch,
            expected: [
                {
                    model: "home-torch",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.Kiln,
            expected: [
                {
                    model: "home-kiln",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
        {
            piece: HomePiece.LargeKiln,
            expected: largeKilnMatrices.map((matrix) => ({
                model: "home-kiln",
                material: undefined,
                matrix,
            })),
        },
        {
            piece: HomePiece.GardenBed,
            expected: [
                {
                    model: "home-garden-bed",
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        },
    ];
    for (const { piece, expected } of staticKinds) {
        cases.push({
            label: `${piece} static`,
            piece,
            record: baseRecord,
            expected,
        });
    }

    //  Crafting table: all three tiers resolved from its home's lantern level.
    for (const tier of [TableTier.One, TableTier.Two, TableTier.Three]) {
        cases.push({
            label: `craftingTable tier=${tier}`,
            piece: HomePiece.CraftingTable,
            record: baseRecord,
            tableTier: tier,
            expected: [
                {
                    model: tableModels[tier],
                    material: undefined,
                    matrix: identityMatrix,
                },
            ],
        });
    }

    return cases;
}

async function mountPieceView(
    world: CreateTestWorldResult["world"],
    testCase: BaselineCase,
): Promise<CapturedModel[]> {
    const writer = requireAuthority(world);
    let lantern: Entity | null = null;
    if (testCase.tableTier !== undefined) {
        lantern = spawnTestLantern(world, {
            position: [0, 0, 0],
            level: tableTierLevels[testCase.tableTier] as LanternLevel,
        });
    }
    const entity = spawn(writer, {
        traits: [
            PieceTrait({
                piece: testCase.piece,
                ...testCase.record,
                isStored: false,
                storedBy: "",
            }),
            ...(lantern ? [LanternPieceTrait({ lantern })] : []),
            ...(testCase.piece === HomePiece.GableRoof &&
            testCase.roofOwner !== undefined
                ? [RoofOwnerTrait({ owner: testCase.roofOwner })]
                : []),
        ],
    });
    captured.models.length = 0;
    await readyRendererForTest();
    const View = pieceModels[testCase.piece];
    const renderer = await create(
        <WorldProvider world={world}>
            <View entity={entity} />
        </WorldProvider>,
    );
    const staticModels = captured.models.filter((model) => model.isStatic);
    await act(() => renderer.unmount());
    destroy(writer, entity);
    if (lantern) destroy(writer, lantern);
    return staticModels;
}

it("matches an independent baseline of model, material and local matrix for all 18 kinds", async ({
    createTestWorld,
}) => {
    const cases = buildBaselineCases();
    expect(new Set(cases.map((entry) => entry.piece))).toEqual(
        new Set(Object.values(HomePiece)),
    );
    const { world } = createTestWorld();

    for (const testCase of cases) {
        const draws = readHomePieceDraws(testCase.piece, {
            record: testCase.record,
            roofOwner: testCase.roofOwner,
            tableTier: testCase.tableTier,
        });
        const mounted = await mountPieceView(world, testCase);
        expect(draws.length, `${testCase.label} draw count`).toBe(
            testCase.expected.length,
        );
        expect(mounted.length, `${testCase.label} mounted count`).toBe(
            testCase.expected.length,
        );
        for (let index = 0; index < testCase.expected.length; index++) {
            const expected = testCase.expected[index];
            const draw = draws[index];
            const viewModel = mounted[index];
            expect(draw.model, `${testCase.label}[${index}] draw model`).toBe(
                expected.model,
            );
            expect(
                viewModel.name,
                `${testCase.label}[${index}] mounted model`,
            ).toBe(expected.model);
            expect(
                draw.material,
                `${testCase.label}[${index}] draw material`,
            ).toBe(expected.material);
            expect(
                viewModel.material,
                `${testCase.label}[${index}] mounted material`,
            ).toBe(expected.material);
            expectMatricesClose(
                composeDrawMatrix(draw),
                expected.matrix,
                `${testCase.label}[${index}] draw matrix`,
            );
            expectMatricesClose(
                viewModel.matrix,
                expected.matrix,
                `${testCase.label}[${index}] mounted matrix`,
            );
        }
    }
});

it("returns identical material references for equal inputs", () => {
    const cases = buildBaselineCases();
    for (const testCase of cases) {
        const first = readHomePieceDraws(testCase.piece, {
            record: testCase.record,
            roofOwner: testCase.roofOwner,
            tableTier: testCase.tableTier,
        });
        const second = readHomePieceDraws(testCase.piece, {
            record: { ...testCase.record },
            roofOwner: testCase.roofOwner,
            tableTier: testCase.tableTier,
        });
        expect(first.length, testCase.label).toBe(testCase.expected.length);
        expect(first.length, testCase.label).toBe(second.length);
        for (let index = 0; index < first.length; index++) {
            expect(
                Object.is(first[index].material, second[index].material),
                `${testCase.label}[${index}] material reference`,
            ).toBe(true);
        }
    }
    //  Distinct owners hashing to the same roof colour share one material.
    const seen = new Map<ColorRepresentation, ModelMaterial | undefined>();
    let sharedPairs = 0;
    for (let index = 1; index <= 60; index++) {
        const owner = `player-${index}`;
        const color = readRoofColor(owner);
        const [draw] = readHomePieceDraws(HomePiece.GableRoof, {
            roofOwner: owner,
        });
        if (seen.has(color)) {
            expect(Object.is(draw.material, seen.get(color))).toBe(true);
            sharedPairs++;
        } else {
            seen.set(color, draw.material);
        }
    }
    expect(sharedPairs).toBeGreaterThan(0);
});

interface DrawBatch {
    readonly model: string;
    readonly material: ModelMaterial | undefined;
}

it("keeps a fully mixed town at 33 distinct static batches", () => {
    const batches: DrawBatch[] = [];
    for (const testCase of buildBaselineCases()) {
        const validVariants: readonly string[] = Object.values(Facing).filter(
            (facing) => pieceRows[testCase.piece].facings[facing] !== undefined,
        );
        if (!validVariants.includes(testCase.record.variant)) continue;
        const draws = readHomePieceDraws(testCase.piece, {
            record: testCase.record,
            roofOwner: testCase.roofOwner,
            tableTier: testCase.tableTier,
        });
        for (const draw of draws) {
            const exists = batches.some(
                (batch) =>
                    batch.model === draw.model &&
                    Object.is(batch.material, draw.material),
            );
            if (!exists)
                batches.push({
                    model: draw.model,
                    material: draw.material,
                });
        }
    }
    expect(batches.length).toBe(33);
});

it("updates the table's models across lantern levels and preserves unregistered model fallbacks", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const lantern = spawnTestLantern(world, {
        position: [0, 0, 0],
        level: tableTierLevels[TableTier.One] as LanternLevel,
    });
    const table = spawn(writer, {
        traits: [
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 0,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
        ],
    });
    await readyRendererForTest();

    //  Live level transitions through tiers I -> II -> III -> I.
    captured.models.length = 0;
    const renderer = await create(
        <WorldProvider world={world}>
            <TableModels entity={table} />
        </WorldProvider>,
    );
    expect(captured.models.at(-1)?.name).toBe(tableModels[TableTier.One]);

    setTestGroup(world, lantern, {
        level: tableTierLevels[TableTier.Two] as LanternLevel,
    });
    await act(async () => noteWorldChanged(world));
    expect(captured.models.at(-1)?.name).toBe(tableModels[TableTier.Two]);

    setTestGroup(world, lantern, {
        level: tableTierLevels[TableTier.Three] as LanternLevel,
    });
    await act(async () => noteWorldChanged(world));
    expect(captured.models.at(-1)?.name).toBe(tableModels[TableTier.Three]);

    setTestGroup(world, lantern, {
        level: tableTierLevels[TableTier.One] as LanternLevel,
    });
    await act(async () => noteWorldChanged(world));
    expect(captured.models.at(-1)?.name).toBe(tableModels[TableTier.One]);
    await act(() => renderer.unmount());

    //  Tier III unregistered falls back to tier I model via readHomePieceDraws.
    try {
        setTestGroup(world, lantern, {
            level: tableTierLevels[TableTier.Three] as LanternLevel,
        });
        captured.blockedModels.add(tableModels[TableTier.Three]);
        captured.models.length = 0;
        const fallbackRenderer = await create(
            <WorldProvider world={world}>
                <TableModels entity={table} />
            </WorldProvider>,
        );
        expect(captured.models.map((model) => model.name)).toEqual([
            tableModels[TableTier.One],
        ]);
        await act(() => fallbackRenderer.unmount());

        //  No registered table model renders the 6-mesh TableBoards stand-in.
        captured.blockedModels.add(tableModels[TableTier.One]);
        captured.models.length = 0;
        const boardsRenderer = await create(
            <WorldProvider world={world}>
                <TableModels entity={table} />
            </WorldProvider>,
        );
        expect(captured.models).toEqual([]);
        let boardMeshes = 0;
        boardsRenderer.scene.instance.traverse((node) => {
            if (node instanceof Mesh) boardMeshes++;
        });
        expect(boardMeshes).toBe(6);
        await act(() => boardsRenderer.unmount());
    } finally {
        captured.blockedModels.clear();
    }
});

it("covers every distinct baseline (model, material) draw for each faced piece in listDrawnPlaces", () => {
    const cases = buildBaselineCases();
    const facedKinds: readonly HomePiece[] = [
        HomePiece.Floor,
        HomePiece.Wall,
        HomePiece.LowWall,
        HomePiece.Doorway,
        HomePiece.Window,
    ];
    for (const piece of facedKinds) {
        const expectedPairs: {
            model: string;
            material: ModelMaterial | undefined;
        }[] = [];
        for (const testCase of cases) {
            if (testCase.piece !== piece) continue;
            for (const entry of testCase.expected) {
                if (
                    !expectedPairs.some(
                        (seen) =>
                            seen.model === entry.model &&
                            seen.material === entry.material,
                    )
                ) {
                    expectedPairs.push({
                        model: entry.model,
                        material: entry.material,
                    });
                }
            }
        }
        const warmPairs: {
            model: string;
            material: ModelMaterial | undefined;
        }[] = [];
        for (const place of listDrawnPlaces(piece)) {
            expect(place).toBeDefined();
            if (!place) continue;
            for (const draw of readHomePieceDraws(piece, {
                record: { ...place, placedBy: "" },
            })) {
                if (
                    !warmPairs.some(
                        (seen) =>
                            seen.model === draw.model &&
                            seen.material === draw.material,
                    )
                ) {
                    warmPairs.push({
                        model: draw.model,
                        material: draw.material,
                    });
                }
            }
        }
        expect(warmPairs.length, `${piece} warm pair count`).toBe(
            expectedPairs.length,
        );
        for (const expected of expectedPairs) {
            expect(
                warmPairs.some(
                    (warm) =>
                        warm.model === expected.model &&
                        warm.material === expected.material,
                ),
                `${piece} missing warm pair for ${expected.model}`,
            ).toBe(true);
        }
    }
});

it("splits live views for Door, Gate, Torch, Kiln and LargeKiln with no static models", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    await readyRendererForTest();

    //  Door live view: only the swinging leaf, no static doorway.
    const door = spawn(writer, {
        traits: [DoorTrait({ isOpen: true, leaf: 3 })],
    });
    captured.models.length = 0;
    const doorRenderer = await create(
        <WorldProvider world={world}>
            <DoorLiveView entity={door} />
        </WorldProvider>,
    );
    expect(
        captured.models.map((model) => [model.name, model.isStatic]),
    ).toEqual([["home-door-leaf", false]]);
    await act(() => doorRenderer.unmount());

    //  Gate live view: only the swinging leaf, no static posts.
    const gate = spawn(writer, {
        traits: [DoorTrait({ isOpen: false, leaf: 2 })],
    });
    captured.models.length = 0;
    const gateRenderer = await create(
        <WorldProvider world={world}>
            <GateLiveView entity={gate} />
        </WorldProvider>,
    );
    expect(
        captured.models.map((model) => [model.name, model.isStatic]),
    ).toEqual([["home-gate-leaf", false]]);
    await act(() => gateRenderer.unmount());

    //  Torch live view: flame and light, no static post.
    captured.models.length = 0;
    captured.flames = 0;
    captured.lights = 0;
    const torchRenderer = await create(
        <WorldProvider world={world}>
            <TorchLiveView />
        </WorldProvider>,
    );
    expect(captured.models).toEqual([]);
    expect(captured.flames).toBe(1);
    expect(captured.lights).toBe(1);
    await act(() => torchRenderer.unmount());

    //  Kiln live view: mouth meshes and burning flame/light, no static body.
    setUnixSeconds(world, 1000);
    const kiln = spawn(writer, {
        traits: [
            KilnTrait({
                queue: [KilnInput.Wood],
                startedAtSeconds: 1000,
                lanes: 1,
            }),
        ],
    });
    captured.models.length = 0;
    captured.flames = 0;
    captured.lights = 0;
    const kilnRenderer = await create(
        <WorldProvider world={world}>
            <KilnLiveView entity={kiln} />
        </WorldProvider>,
    );
    expect(captured.models).toEqual([]);
    expect(captured.flames).toBe(1);
    expect(captured.lights).toBe(1);
    await act(() => kilnRenderer.unmount());

    //  LargeKiln live view: 2 burning lanes' flames and 1 light, no static bodies.
    const largeKiln = spawn(writer, {
        traits: [
            KilnTrait({
                queue: [KilnInput.Wood, KilnInput.Wood],
                startedAtSeconds: 1000,
                lanes: 3,
            }),
        ],
    });
    captured.models.length = 0;
    captured.flames = 0;
    captured.lights = 0;
    const largeKilnRenderer = await create(
        <WorldProvider world={world}>
            <LargeKilnLiveView entity={largeKiln} />
        </WorldProvider>,
    );
    expect(captured.models).toEqual([]);
    expect(captured.flames).toBe(2);
    expect(captured.lights).toBe(1);
    await act(() => largeKilnRenderer.unmount());
});

it("draws the door's ghost in hand as its leaf alone, and the whole door in take-down", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    await readyRendererForTest();
    const seeThrough = new MeshStandardMaterial();
    const preview = () => seeThrough;
    const readDrawn = async (isBuilding: boolean) => {
        captured.models.length = 0;
        const Ghost =
            hammerModels[isBuilding ? HammerMode.Build : HammerMode.Remove][
                HomePiece.Door
            ];
        const renderer = await create(
            <WorldProvider world={world}>
                <Ghost preview={preview} />
            </WorldProvider>,
        );
        const names = captured.models.map((model) => model.name);
        await act(() => renderer.unmount());
        return names;
    };
    //  The press hangs a door in a standing doorway, so the ghost is the
    //  leaf the press adds, not the wall it stands in.
    expect(await readDrawn(true)).toEqual(["home-door-leaf"]);
    expect(await readDrawn(false)).toEqual(
        expect.arrayContaining(["home-doorway", "home-door-leaf"]),
    );
    expect(hammerModels[HammerMode.Build][HomePiece.Wall]).toBe(
        pieceModels[HomePiece.Wall],
    );
    seeThrough.dispose();
});

it("renders ChestView cleanly on an entity without PieceTrait", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const crate = spawn(writer, { traits: [] });
    captured.models.length = 0;
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={world}>
            <ChestView entity={crate} />
        </WorldProvider>,
    );
    expect(captured.models.map((model) => model.name)).toEqual(["home-chest"]);
    await act(() => renderer.unmount());
});

it("places every large kiln preview mouth at the same transform as the placed kiln", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const writer = requireAuthority(world);
    const largeKiln = spawn(writer, { traits: [] });
    await readyRendererForTest();

    const readMeshMatrices = (root: Object3D): Matrix4[] => {
        root.updateMatrixWorld(true);
        const matrices: Matrix4[] = [];
        root.traverse((object) => {
            if (object instanceof Mesh) {
                matrices.push(object.matrixWorld.clone());
            }
        });
        return matrices;
    };

    const seeThrough = new MeshStandardMaterial();
    const preview = () => seeThrough;
    const PreviewModels = pieceModels[HomePiece.LargeKiln];
    const previewRenderer = await create(
        <WorldProvider world={world}>
            <PreviewModels preview={preview} />
        </WorldProvider>,
    );
    const previewMatrices = readMeshMatrices(previewRenderer.scene.instance);
    await act(() => previewRenderer.unmount());
    seeThrough.dispose();

    const placedRenderer = await create(
        <WorldProvider world={world}>
            <LargeKilnLiveView entity={largeKiln} />
        </WorldProvider>,
    );
    const placedMatrices = readMeshMatrices(placedRenderer.scene.instance);
    await act(() => placedRenderer.unmount());

    //  Three kiln mouths, each with one throat plane and seven coals.
    expect(previewMatrices.length).toBe(24);
    expect(placedMatrices.length).toBe(previewMatrices.length);
    for (let index = 0; index < previewMatrices.length; index++) {
        expectMatricesClose(
            previewMatrices[index],
            placedMatrices[index],
            `large kiln mouth mesh[${index}] preview vs placed`,
        );
    }
});

it("rises toward +Z after modelFrontTurn and keeps stairs and garden bed within their colliders", () => {
    const stairs = modelsManifest["home-stairs"];
    expect(stairs.bounds.min[0]).toBeGreaterThanOrEqual(-2.01);
    expect(stairs.bounds.max[0]).toBeLessThanOrEqual(2.01);
    expect(stairs.bounds.min[2]).toBeGreaterThanOrEqual(-2.01);
    expect(stairs.bounds.max[2]).toBeLessThanOrEqual(2.01);

    //  Every engine model draw rotates the glTF mesh by `modelFrontTurn`
    //  (Math.PI around +Y, sending (x, y, z) to (-x, y, -z)), so the
    //  drawn flight must rise toward +Z to match `kit.ts`'s `rampPitch`.
    let highEndMaxY = -Infinity;
    let lowEndMaxY = -Infinity;
    for (let index = 0; index < stairs.hullPoints.length; index += 3) {
        const y = stairs.hullPoints[index + 1];
        const drawnZ = -stairs.hullPoints[index + 2];
        if (drawnZ > 1.5) highEndMaxY = Math.max(highEndMaxY, y);
        if (drawnZ < -1.5) lowEndMaxY = Math.max(lowEndMaxY, y);
    }
    expect(highEndMaxY).toBeGreaterThanOrEqual(2.9);
    expect(lowEndMaxY).toBeGreaterThan(0);
    expect(lowEndMaxY).toBeLessThanOrEqual(0.6);

    const bed = modelsManifest["home-garden-bed"];
    const bedWidth = bed.bounds.max[0] - bed.bounds.min[0];
    const bedDepth = bed.bounds.max[2] - bed.bounds.min[2];
    expect(bedWidth).toBeGreaterThanOrEqual(gardenBedSize.side - 0.03);
    expect(bedDepth).toBeGreaterThanOrEqual(gardenBedSize.side - 0.03);
    expect(bedWidth).toBeLessThanOrEqual(2.0);
    expect(bedDepth).toBeLessThanOrEqual(2.0);
});
