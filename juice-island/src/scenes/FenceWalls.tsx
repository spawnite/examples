import { box, Entity } from "@spawnite/engine";
import { isPlotOpen } from "../juice/chain";
import { fencePost, listFenceWalls, plateau, plots } from "../land/layout";
import { useJuicery } from "../views/ChainViews";

//  Walls under the plots' fences, which the island draws with no collider:
//  a character stops at a fence as at any wall, and the navmesh walls
//  them off, so every route goes in and out through a walled plot's gate.
//  A plot for sale has no fence, so its walls stand once it is bought.

const walls = plots.map((plot) => ({ plot, walls: listFenceWalls(plot) }));

export function FenceWalls() {
    const juicery = useJuicery();
    return walls.flatMap(({ plot, walls }) =>
        isPlotOpen(juicery, plot)
            ? walls.map(({ centre: [x, z], size: [width, depth] }) => (
                  <Entity
                      key={`${x},${z}`}
                      position={[x, plateau + fencePost.height / 2, z]}
                      collider={{
                          shape: box({
                              size: [width, fencePost.height, depth],
                          }),
                      }}
                  />
              ))
            : [],
    );
}
