import {
    hoofGround1,
    hoofGround2,
    hoofGround3,
    hoofStone1,
    hoofStone2,
    hoofStone3,
} from "@spawnite/assets/sounds";
import {
    playSoundIfReady,
    preloadSound,
    TransformTrait,
    useClipMark,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { findGroundMaterial } from "../combat/views/groundMaterial";
import { SurfaceMaterial } from "../combat/worldDamage";
import { hoofbeatMark } from "./horseSheets";

/** A hoof on dirt, grass or boards, and a hoof on cobbles. */
const hoofTakes = {
    ground: [hoofGround1, hoofGround2, hoofGround3],
    stone: [hoofStone1, hoofStone2, hoofStone3],
};

/** How a hoof plays: about 10 dB under the day's music, since a ride
 *  plays six a second, and heard full and past hearing at the watering
 *  can's distances. */
const hoofPlay = {
    volume: [0.45, 0.55],
    pitch: [0.95, 1.05],
    minDistance: 16,
    maxDistance: 55,
} as const;

/** Starts the hooves' files in play, at a call of the horse, so a player
 *  who never rides loads none. */
export const preloadHoofbeats = () =>
    preloadSound([...hoofTakes.ground, ...hoofTakes.stone], {
        afterLoadingScreen: true,
        placed: true,
    });

/** Plays a hoof on each beat of the canter drawn for `character`, by the
 *  ground it stands on. */
export function useHoofbeats(character: Entity) {
    const world = useWorld();
    useClipMark(character, hoofbeatMark, () => {
        const at = character.get(TransformTrait)?.position;
        const isStone =
            !!at && findGroundMaterial(world, at) === SurfaceMaterial.Stone;
        playSoundIfReady(isStone ? hoofTakes.stone : hoofTakes.ground, {
            ...hoofPlay,
            entity: character,
        });
    });
}
