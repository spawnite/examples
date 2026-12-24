import { useWorldRead, type World } from "@spawnite/engine";
import { listPlayerBoats } from "../cosmetics/playerBoats";
import { AnchoredBoat } from "../views/PlayerBoats";
import { boatScale, readBoatBerth } from "./layout";

/** The boats the crew bought and put on, each at its own berth. */
export function listMarketBoats(world: World) {
    return listPlayerBoats(world, readBoatBerth);
}

/** Broadside to the camera, a little off it so two boats never stand in
 * step. The sail reads best from the side. */
function readYaw(berth: number) {
    return Math.PI / 2 + 0.22 * Math.sin(berth * 2.3 + 1);
}

export function MarketBoats() {
    const boats = useWorldRead(listMarketBoats);
    return boats.map((boat) => (
        <AnchoredBoat
            key={boat.playerId}
            boat={boat}
            scale={boatScale}
            yawRadians={readYaw(boat.anchor)}
        />
    ));
}
