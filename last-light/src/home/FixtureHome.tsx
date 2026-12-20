import { Quaternion, Vector3 } from "three";
import { Entity, Relevance } from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import { homePieces } from "./kit";
import { readPieceCentre, type PlacedPiece } from "./layout";
import { Facing } from "./pieces";

export interface FixtureHomeProps {
    /** The pieces where they stand on the lattice. */
    pieces: readonly PlacedPiece[];
}

/** A home a scene places, built from the kit's pieces where they stand on
 *  the lattice: a fixture for a scene where nobody has built yet, as
 *  `FixtureLantern` is the lantern's. Each piece is the kit's own entity,
 *  with the building kit's record, so the hammer, the night and the views
 *  meet it as a placed piece; it was placed by no player. Each is a scene
 *  entity keyed by its piece, cell and turn, so a world that keeps its
 *  pieces brings each back in its place rather than beside a new one. */
export function FixtureHome({ pieces }: FixtureHomeProps) {
    return (
        <>
            {pieces.map((placed) => {
                const [x, y, z] = placed.cell;
                return (
                    <Entity
                        key={`${placed.piece}:${x},${y},${z}:${placed.quarterTurns & 3}`}
                        prefab={homePieces[placed.piece]}
                        position={readPieceCentre(placed)}
                        rotation={turns[placed.quarterTurns & 3]}
                        relevance={Relevance.Nearby}
                        traits={[
                            PieceTrait({
                                piece: placed.piece,
                                x,
                                y,
                                z,
                                quarterTurns: placed.quarterTurns,
                                variant: Facing.Wood,
                                placedBy: "",
                                isStored: false,
                                storedBy: "",
                            }),
                        ]}
                    />
                );
            })}
        </>
    );
}

const up = new Vector3(0, 1, 0);
/** A piece's turn by its quarter turns, made once, so a render hands each
 *  Entity the rotation it spawned with. */
const turns = [0, 1, 2, 3].map((quarter) =>
    new Quaternion().setFromAxisAngle(up, quarter * (Math.PI / 2)),
);
