import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import {
    playSound,
    TransformTrait,
    useParticles,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { gatherChips } from "./chips";
import { readNodeMotion, takeLanding } from "./motion";
import { treeFallSeconds } from "./resources";
import { treeFallImpact, treeFallReach } from "./treeFallSounds";

//  The landing of a felled trunk this page saw fall, for every kind of
//  tree: the thud from its foot and the dust along its length, once, as
//  the fall's 2.2 s run out. A tree already down when the page met it lands
//  nothing, and a landing plays once, however often the view mounts again.

/** Seconds past its landing a fall still lands for a view that mounts
 *  late; past it, the landing is spent unplayed. */
const lateLandingSeconds = 0.5;
/** Metres along the fall the dust rises at. */
const dustAlong = [3, 8, 13];

//  Written in place for each landing.
const dust = new Vector3();

/** Plays `node`'s landing once its fall, which this page heard, lands. */
export function FallLanding({ node }: { node: Entity }) {
    const world = useWorld();
    const particles = useParticles();
    useFrame(({ clock }) => {
        const motion = readNodeMotion(world, node);
        if (!motion || motion.felledAtSeconds < 0 || motion.isLanded) return;
        const landsAtSeconds = motion.felledAtSeconds + treeFallSeconds;
        if (clock.elapsedTime < landsAtSeconds) return;
        //  A landing no view of the tree saw on time, out of sight then, is
        //  spent unplayed: a thud for a tree that fell long ago is noise.
        if (clock.elapsedTime > landsAtSeconds + lateLandingSeconds) {
            takeLanding(world, node);
            return;
        }
        const foot = node.get(TransformTrait)?.position;
        if (!foot || !takeLanding(world, node)) return;
        for (const along of dustAlong) {
            dust.set(
                foot.x + motion.fallX * along,
                foot.y + 0.3,
                foot.z + motion.fallZ * along,
            );
            particles.spawn(gatherChips, {
                at: dust,
                count: 12,
                color: "#7a6a52",
            });
        }
        playSound(treeFallImpact, {
            position: [foot.x, foot.y + 1, foot.z],
            ...treeFallReach,
        });
    });
    return null;
}
