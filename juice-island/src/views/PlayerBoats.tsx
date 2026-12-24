import {
    defineIdleMotion,
    IdleMotion,
    IdleMotionKind,
    ModelView,
    useWorldRead,
    type IdleMotionHandle,
} from "@spawnite/engine";
import { createLobbySailboatMaterial } from "../lobby/LobbySailboat";
import models from "../models.json";
import { listPlayerBoats, type PlayerBoat } from "../cosmetics/playerBoats";

//  The players' own boats at anchor, each a product its player wears in the
//  boat slot. In the tap game they lie in the bay west of the dock, half
//  the trading boat's size, so nobody takes one for the boat that brings
//  an order. In the market they lie off the beach by the pier.

/** Each boat's turn at anchor, bow to the sea and a little off it by its
 *  anchor's place, so a row of boats does not stand in step. */
function readBoatYaw({ x }: PlayerBoat) {
    return Math.sin(x * 1.7) * 0.35;
}

const swells = new Map<number, IdleMotionHandle>();

/** The sway of the boat at `anchor`, the trading boat's slow roll on a
 *  seed of its own, so each boat rolls out of step with the next. One
 *  handle an anchor, as a handle draws one motion at a time. */
function readSwell(anchor: number) {
    let swell = swells.get(anchor);
    if (!swell) {
        swell = defineIdleMotion({
            kind: IdleMotionKind.Float,
            periodSeconds: 3.6,
            height: 0,
            rollRadians: 0.06,
            pitchRadians: 0.02,
            pivot: [0, 0.3, 0],
            seed: 11 + anchor,
        });
        swells.set(anchor, swell);
    }
    return swell;
}

export interface AnchoredBoatProps {
    boat: PlayerBoat;
    yawRadians: number;
    scale?: number;
}

/** One player's boat, rolling at its anchor. */
export function AnchoredBoat({
    boat,
    yawRadians,
    scale = 1,
}: AnchoredBoatProps) {
    return (
        <group
            name="player-boat"
            //  The engine stands a model on its keel, so it is lowered by
            //  the keel's depth to float on its waterline.
            position={[
                boat.x,
                scale * models[boat.model as keyof typeof models].bounds.min[1],
                boat.z,
            ]}
            rotation-y={yawRadians}
            scale={scale}
        >
            <IdleMotion motion={readSwell(boat.anchor)}>
                {/*  The lobby's material, whose sail glows a little so
                     it reads white on its shaded side. */}
                <ModelView
                    name={boat.model}
                    material={createLobbySailboatMaterial}
                />
            </IdleMotion>
        </group>
    );
}

export function PlayerBoats() {
    const boats = useWorldRead((world) => listPlayerBoats(world));
    return boats.map((boat) => (
        <AnchoredBoat
            key={boat.playerId}
            boat={boat}
            yawRadians={readBoatYaw(boat)}
        />
    ));
}
