import { cylinder, Entity, useWorldRead, Views } from "@spawnite/engine";
import { useEffect, useMemo } from "react";
import { Matrix4 } from "three";
import { bookBuildings } from "../farm/buildings";
import {
    mergeByTexture,
    type TexturedPart,
} from "../kits/diorama-village/meshes";
import { DecorParts } from "./ChristmasDecor";
import {
    readMapGround,
    readSeasonHouses,
    scatterSeasonPines,
    seasonPlans,
    SeasonPiece,
    type GroundSpot,
    type PlacedPiece,
    type SeasonMap,
    type SeasonPlan,
} from "./placements";
import { useIsChristmas, useIsSharedChristmas } from "./season";
import {
    shapeHouseDecor,
    shapePresents,
    shapeSmallPine,
    shapeSquareTree,
} from "./shapes";

/** The square tree's trunk, which a character walks round: a tree of
 *  its height in the map would carry one. */
const squareTreeTrunk = { radius: 0.45, height: 3 };

/** A small pine's body against its height: its boughs sweep the ground
 *  about 0.45 of its height out, so a character stopped at this keeps
 *  its shoulder at their tips rather than inside them. */
const pineBodyShare = { radius: 0.3, height: 0.5 };

/** A heap of presents' body at its own scale: round its middle, which
 *  stands behind the heap's origin, as wide and as tall as the boxes. */
const presentsBody = { radius: 0.55, height: 0.7, behind: 0.24 };

/** The solid body a piece stands, which a character walks round: a
 *  cylinder of its radius and height, raised onto the ground and moved
 *  `behind` metres along its own turn. */
export function measurePieceBody({ piece, size }: PlacedPiece) {
    switch (piece) {
        case SeasonPiece.SquareTree:
            return { ...squareTreeTrunk, behind: 0 };
        case SeasonPiece.Pine:
            return {
                radius: pineBodyShare.radius * size,
                height: pineBodyShare.height * size,
                behind: 0,
            };
        case SeasonPiece.Presents:
            return {
                radius: presentsBody.radius * size,
                height: presentsBody.height * size,
                behind: presentsBody.behind * size,
            };
    }
}

/** The names a piece's body takes in a dump. */
const pieceNames: Record<SeasonPiece, string> = {
    [SeasonPiece.SquareTree]: "Christmas tree",
    [SeasonPiece.Pine]: "Christmas pine",
    [SeasonPiece.Presents]: "Christmas presents",
};

/** What `SeasonDecor` takes: the map it dresses, and whether players
 *  share it in a room. */
export interface SeasonDecorProps {
    map: SeasonMap;
    /** Whether a room steps the map for several players, as the town:
     *  then the room's clock sets the season, for every page alike.
     *  @defaultValue `false` */
    isShared?: boolean;
}

/** `map`'s season from the first of December to Twelfth Night, or while
 *  the devtools hold it on: every house dressed, a repaired one once it
 *  stands, its hand-placed pieces and its scattered pines, all of it a
 *  draw per texture. A shared map's season is the room's date alone. */
export function SeasonDecor({ map, isShared = false }: SeasonDecorProps) {
    return isShared ? <SharedSeason map={map} /> : <OwnSeason map={map} />;
}

/** What a season by one clock takes: the map it dresses. */
type SeasonByClockProps = Pick<SeasonDecorProps, "map">;

/** A map one player's page steps alone, by that page's own date. */
function OwnSeason({ map }: SeasonByClockProps) {
    return <SeasonOn map={map} isOn={useIsChristmas()} />;
}

/** A map a room steps, by the room's clock. */
function SharedSeason({ map }: SeasonByClockProps) {
    return <SeasonOn map={map} isOn={useIsSharedChristmas()} />;
}

/** What `SeasonOn` takes: the map, and whether its season is on. */
interface SeasonOnProps extends SeasonByClockProps {
    isOn: boolean;
}

/** `map`'s pieces while its season is on. */
function SeasonOn({ map, isOn }: SeasonOnProps) {
    const plan = seasonPlans[map];
    if (!isOn || !plan) return null;
    return <SeasonPieces map={map} plan={plan} />;
}

/** What `SeasonPieces` takes: the map and its plan. */
interface SeasonPiecesProps {
    map: SeasonMap;
    plan: SeasonPlan;
}

/** The season's pieces on a map whose season is on. */
function SeasonPieces({ map, plan }: SeasonPiecesProps) {
    const built = useWorldRead((world) =>
        plan.built
            .filter(
                ({ id }) =>
                    bookBuildings
                        .find((entry) => entry.id === id)
                        ?.readProgress(world).isBuilt,
            )
            .map(({ id }) => id)
            .join(" "),
    );
    const pieces = useMemo(
        () => [...plan.pieces, ...scatterSeasonPines(map)],
        [map, plan],
    );
    const parts = useMemo(
        () => shapeSeason(map, plan, pieces, new Set(built.split(" "))),
        [map, plan, pieces, built],
    );
    useEffect(
        () => () => {
            for (const { geometry } of parts) geometry.dispose();
        },
        [parts],
    );
    const ground = readMapGround(plan.file);
    return (
        <>
            <Views>
                <DecorParts parts={parts} />
            </Views>
            {pieces.map((piece) => {
                const { at, yawRadians } = piece;
                const { radius, height, behind } = measurePieceBody(piece);
                return (
                    <Entity
                        key={at.join()}
                        name={pieceNames[piece.piece]}
                        position={[at[0], ground(at)?.height ?? 0, at[1]]}
                        rotation={[0, yawRadians, 0]}
                        collider={{
                            shape: cylinder({ radius, height }),
                            offset: [0, height / 2, behind],
                        }}
                    />
                );
            })}
        </>
    );
}

/** Every piece of `map`'s season merged by texture: its houses, the
 *  repaired houses in `built`, and `pieces`, its hand-placed ones and its
 *  pines, each laid in its own metres and moved to its place. */
function shapeSeason(
    map: SeasonMap,
    plan: SeasonPlan,
    pieces: readonly PlacedPiece[],
    built: ReadonlySet<string>,
) {
    const ground = readMapGround(plan.file);
    const parts: TexturedPart[] = [];
    const place = (
        pieceParts: readonly TexturedPart[],
        at: GroundSpot,
        yawRadians: number,
        scale = 1,
    ) => {
        const matrix = new Matrix4()
            .makeTranslation(at[0], ground(at)?.height ?? 0, at[1])
            .multiply(new Matrix4().makeRotationY(yawRadians))
            .multiply(new Matrix4().makeScale(scale, scale, scale));
        for (const part of pieceParts) {
            part.geometry.applyMatrix4(matrix);
            parts.push(part);
        }
    };
    const houses = [
        ...readSeasonHouses(map),
        ...plan.built
            .filter(({ id }) => built.has(id))
            .map(({ house }) => house),
    ];
    for (const { fields, seed, at, yawRadians, dress } of houses)
        place(shapeHouseDecor(fields, seed, dress), at, yawRadians);
    for (const piece of pieces)
        place(shapePiece(piece), piece.at, piece.yawRadians, scaleOf(piece));
    return mergeByTexture(parts);
}

/** A piece's parts in its own metres. */
function shapePiece({ piece, seed, size }: PlacedPiece) {
    switch (piece) {
        case SeasonPiece.SquareTree:
            return shapeSquareTree(seed);
        case SeasonPiece.Pine:
            return shapeSmallPine(seed, size);
        case SeasonPiece.Presents:
            return shapePresents();
    }
}

/** A piece's scale: a heap's size, every other piece at its own. */
const scaleOf = ({ piece, size }: PlacedPiece) =>
    piece === SeasonPiece.Presents ? size : 1;
