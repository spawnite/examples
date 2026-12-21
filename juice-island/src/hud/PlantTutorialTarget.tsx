import { useWorldRead } from "@spawnite/engine";
import { IslandTutorialTarget } from "./IslandTutorialTarget";
import { plateau, PlotCrop, plotsMiddle, sockets } from "../land/layout";
import { socketTapReach } from "../controls/tap";
import { plantTutorial } from "../controls/tutorials";
import { IslandPicture } from "./IslandPicture";
import { findNearestEmptySocket } from "../juice/chain";

/** The planting tutorial's first tap: the nearest empty lime plot, the one
 *  the opening guide marks, with the lime tree it grows beside it. */
export function PlantTutorialTarget() {
    const socket = useWorldRead((world) =>
        findNearestEmptySocket(world, {
            from: plotsMiddle,
            fruit: PlotCrop.Lime,
        }),
    );
    if (socket === null) return null;
    const [x, z] = sockets[socket].spot;
    return (
        <IslandTutorialTarget
            tutorial={plantTutorial}
            position={[x, plateau, z]}
            radius={socketTapReach}
            cue={
                <IslandPicture
                    picture="lime-tree"
                    label=""
                    className="size-12"
                />
            }
        />
    );
}
