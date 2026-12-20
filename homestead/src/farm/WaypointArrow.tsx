import { useWaypointLead, type Position } from "@spawnite/engine";
import { useMemo } from "react";
import { GoalArrow } from "../kits/diorama-village";

//  Genshin's Navigate and Palia's tracked marker lead along the ground to
//  a set waypoint as well as marking it: the guide's chevron, in the
//  waypoint's gold, glides along the walk to where the waypoint's marks
//  lead now, the road toward it where it stands in another map.

/** The waypoint's gold, as its pin and its world mark wear it. */
const waypointGold = "#ffd24a";

/** The chevron on the ground that leads the player to the waypoint. */
export function WaypointArrow() {
    const lead = useWaypointLead();
    const target = useMemo(
        (): Position | null => lead && [lead.x, lead.y, lead.z],
        [lead],
    );
    return <GoalArrow target={target} colour={waypointGold} />;
}
