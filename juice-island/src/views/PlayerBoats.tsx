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

//  The players' own boats at anchor in the bay west of the dock, each a
//  product its player wears in the boat slot: half the trading boat's
//  size, so nobody takes one for the boat that brings an order.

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

export function PlayerBoats() {
    const boats = useWorldRead(listPlayerBoats);
    return boats.map((boat) => (
        <group
            key={boat.playerId}
            name="player-boat"
            //  The engine stands a model on its keel, so it is lowered by
            //  the keel's depth to float on its waterline.
            position={[
                boat.x,
                models[boat.model as keyof typeof models].bounds.min[1],
                boat.z,
            ]}
            rotation-y={readBoatYaw(boat)}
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
    ));
}
