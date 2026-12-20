import {
    box,
    Entity,
    Interact,
    InteractPrompt,
    useEntity,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { useMemo } from "react";
import {
    GlowcapPatchView,
    glowcapPatchFields,
    WallTorchView,
    wallTorchFields,
} from "../kits/diorama-village";
import {
    driftBridge,
    driftSpots,
    driftStream,
    mineInsideFloorHeight,
    readRoomPoint,
    readWallPlace,
    type MineSpot,
} from "../maps/mineInsidePlaces";
import {
    DriftBridgeEndTrait,
    driftGlowcaps,
    driftTorches,
    isGlowcapPicked,
    isTorchLit,
    MineGlowcapsTrait,
    MineTorchTrait,
} from "./mineInside";
import { BridgeMouths } from "./BridgeMouths";
import { MineRoom } from "./mineRooms";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";

//  The flooded drift's pieces the farm's rules change (call 8): the four
//  torches a press lights for good, the grotto's glowcap patches a press
//  picks each day, and the seals that keep the farmer off its stream.

const flatGround = () => 0;

/** A torch's height over the floor before it: the far shore's on its
 *  back wall and the west one on its wall, over the ledge before it, at
 *  the workings' torches' height, and each other on the face of a pillar
 *  a metre tall, its bracket below the pillar's top. */
const torchMounts = { wall: 2.1, pillar: 0.6 };

/** The torches set in a wall taller than a pillar. */
const wallTorches = new Set([driftSpots.farTorch.id, driftSpots.westTorch.id]);

/** The height `spot`'s torch hangs at. */
const readTorchMount = (spot: MineSpot) =>
    wallTorches.has(spot.id) ? torchMounts.wall : torchMounts.pillar;

/** Metres from a glowcap patch's middle the farmer picks it from: within
 *  the patch they walk through, so the grotto's cache, a cell from three
 *  patches, is the press its stance chooses, the farmer's girth counted. */
const glowcapReach = 0.6;

/** What a drift piece takes: its spot. */
interface DriftPieceProps {
    spot: MineSpot;
}

/** A torch's press while it stands out, and its look, lit or out. */
function TorchParts({ spot, seed }: DriftPieceProps & { seed: number }) {
    const world = useWorld();
    const isLit = useWorldRead(() => isTorchLit(world, spot.id));
    const fields = useMemo(
        () =>
            wallTorchFields.parse({
                lit: isLit,
                mountHeight: readTorchMount(spot),
            }),
        [isLit, spot],
    );
    return (
        <>
            {!isLit && (
                <>
                    <Interact prompt="Light" radius={kitPressReach} />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        promptHeight={readFarmPromptHeight(kitPressReach)}
                    />
                </>
            )}
            <Views>
                <WallTorchView
                    fields={fields}
                    seed={seed}
                    readGroundHeight={flatGround}
                />
            </Views>
        </>
    );
}

/** Where `spot`'s torch hangs: on the far shore's back wall facing its
 *  stance, and on its rock's south face, toward the camera, so it reads
 *  upright from the play camera whichever side it is lit from. */
function readTorchPlace(spot: MineSpot) {
    if (spot.id === driftSpots.farTorch.id) return readWallPlace(spot);
    const [x, y, z] = readRoomPoint(spot.room, spot.cell);
    return { position: [x, y, z + 0.5] as Position, yawRadians: 0 };
}

/** A torch set in the drift's rock on `spot`. */
function DriftTorch({ spot, seed }: DriftPieceProps & { seed: number }) {
    const { position, yawRadians } = readTorchPlace(spot);
    return (
        <Entity
            name="drift torch"
            position={position}
            rotation={[0, yawRadians, 0]}
            traits={[MineTorchTrait({ spot: spot.id })]}
        >
            <TorchParts spot={spot} seed={seed} />
        </Entity>
    );
}

/** A glowcap patch's look, picked today or glowing. */
function GlowcapsParts({ spot, seed }: DriftPieceProps & { seed: number }) {
    const world = useWorld();
    const patch = useTrait(useEntity(), MineGlowcapsTrait);
    const isPicked = useWorldRead(() => isGlowcapPicked(world, spot.id));
    const fields = useMemo(
        () =>
            glowcapPatchFields.parse({
                picked: isPicked,
                radius: 0.42,
                count: 5,
            }),
        [isPicked],
    );
    return (
        <>
            {patch && !isPicked && (
                <>
                    <Interact prompt="Pick" radius={glowcapReach} />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        promptHeight={readFarmPromptHeight(glowcapReach)}
                    />
                </>
            )}
            <Views>
                <GlowcapPatchView
                    fields={fields}
                    seed={seed}
                    readGroundHeight={flatGround}
                />
            </Views>
        </>
    );
}

/** A glowcap patch low on the grotto's floor, which the farmer walks
 *  through. */
function DriftGlowcaps({ spot, seed }: DriftPieceProps & { seed: number }) {
    return (
        <Entity
            name="drift glowcaps"
            position={readRoomPoint(spot.room, spot.cell)}
            traits={[MineGlowcapsTrait({ spot: spot.id })]}
        >
            <GlowcapsParts spot={spot} seed={seed} />
        </Entity>
    );
}

//  ponytail: a stream edge a character cannot walk off, with no bank
//  cell. The kit keeps a character out of water with a blocked bank cell
//  beside it, and the drift's decided layout lays its shores right at
//  the water, so a box over each run of the stream stands in, its bed a
//  metre down so the navmesh never routes into it. A second map that needs
//  one waits on the kit's own bank piece.
/** The boxes over the drift's stream, either side of its bridge. */
function StreamSeals() {
    const [firstRow, lastRow] = driftStream.rows;
    return driftStream.runs.map(([first, last]) => {
        const [west, , north] = readRoomPoint(MineRoom.Drift, [
            first,
            firstRow,
        ]);
        const [east, , south] = readRoomPoint(MineRoom.Drift, [last, lastRow]);
        const width = east - west + 1;
        const depth = south - north + 1;
        return (
            <Entity
                key={first}
                name="drift stream seal"
                position={[
                    (west + east) / 2,
                    mineInsideFloorHeight,
                    (north + south) / 2,
                ]}
                collider={{
                    shape: box({ size: [width, 2, depth] }),
                    offset: [0, 1, 0],
                }}
            />
        );
    });
}

/** The far shore's west wedge, beside the iron seam a metre off the
 *  middle, which leaves the shore 0.1 m of walk: any more rise there
 *  shuts the shore. */
const seamWedge = { reach: 0.4, rise: 0.04, back: 0.05, post: 0 };

/** The stream's banks either side of the bridge, along its column. */
const driftBridgeLine = (() => {
    const [firstRow, lastRow] = driftStream.rows;
    const [x, , north] = readRoomPoint(MineRoom.Drift, [
        driftBridge.column,
        firstRow,
    ]);
    const [, , south] = readRoomPoint(MineRoom.Drift, [
        driftBridge.column,
        lastRow,
    ]);
    return [
        [x, north - 0.5],
        [x, south + 0.5],
    ] as const;
})();

/** The bridge's two ends, on its column: the near bank's last row and
 *  the far shore's, each a point the guide marks and nothing presses. */
function BridgeEnds() {
    return [driftStream.rows[1] + 1, driftBridge.farRow].map((row) => (
        <Entity
            key={row}
            name="drift bridge end"
            position={readRoomPoint(MineRoom.Drift, [driftBridge.column, row])}
            traits={[
                DriftBridgeEndTrait({ isFar: row === driftBridge.farRow }),
            ]}
        />
    ));
}

/** The drift's torches, its grotto's glowcaps, its stream's seals and
 *  its bridge's ends. */
export function DriftPieces() {
    return (
        <>
            {driftTorches.map((spot, index) => (
                <DriftTorch key={spot.id} spot={spot} seed={891 + index} />
            ))}
            {driftGlowcaps.map((spot, index) => (
                <DriftGlowcaps key={spot.id} spot={spot} seed={895 + index} />
            ))}
            <StreamSeals />
            <BridgeMouths
                name="drift bridge mouth"
                line={driftBridgeLine}
                width={driftBridge.width}
                floor={mineInsideFloorHeight}
                corners={[{ end: 0, side: -1, wedge: seamWedge }]}
            />
            <BridgeEnds />
        </>
    );
}
