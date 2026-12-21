import { measureLength } from "@spawnite/engine/core";
import models from "../models.json";

/** A young spruce's crown keeps `trackClear` metres off the track's
 *  middle, so a player on the track walks past young growth and never
 *  through it. Only saplings carry boughs low, sparse and off the paths,
 *  as PUBG's and Rust's undergrowth keeps off their trails. */
export const youngClearance = { trackClear: 2 };

/** The young spruce models, short to tall: the two fuller shapes. A bare
 *  stick of a young spruce reads as a pole, not a tree, so none is drawn. */
export const youngModels = ["spruce-young-b-v2", "spruce-young-c-v2"] as const;
export type YoungModel = (typeof youngModels)[number];

/** Metres under which a young tree draws either young model by its seeded
 *  `pick`, scaled down to its height, so the short growth keeps full boughs
 *  and neither shape clumps. */
const shortYoungHeight = 2;

/** The young spruce model a young tree `height` metres tall draws: the
 *  nearest in height from 2 m, so its sprays keep a young shoot's size,
 *  and under it either by the tree's seeded `pick`, from 0 to 1. */
export const readYoungModel = (height: number, pick: number): YoungModel =>
    height < shortYoungHeight
        ? youngModels[Math.min(Math.floor(pick * 2), 1)]
        : height < 3.4
          ? youngModels[0]
          : youngModels[1];

/** How far a model's crown reaches from its axis as a share of its height:
 *  the farthest corner of its bounds across x and z, which encloses every
 *  bough at any turn, as the map's props are checked. Its baked capsule
 *  is fitted inside the crown and reaches short of its farthest needles. */
export function readCrownReachShare(name: keyof typeof models) {
    const { min, max } = models[name].bounds;
    const reach = Math.max(
        ...[min[0], max[0]].flatMap((x) =>
            [min[2], max[2]].map((z) => measureLength(x, z)),
        ),
    );
    return reach / max[1];
}

/** The share of its height a young tree `height` metres tall may reach
 *  with its crown: the widest of the young models its height may draw. */
export const readYoungReachShare = (height: number) =>
    height < shortYoungHeight
        ? Math.max(...youngModels.map(readCrownReachShare))
        : readCrownReachShare(readYoungModel(height, 0));

/** Whether a young spruce `height` metres tall, `distance` metres from the
 *  track's middle, keeps its crown off the track, its crown reaching
 *  `crownShare` of its height: by default the widest reach of the young
 *  models a tree of its height may draw. */
export const isYoungClearOfTrack = (
    distance: number,
    height: number,
    crownShare = readYoungReachShare(height),
) => distance - crownShare * height > youngClearance.trackClear;
