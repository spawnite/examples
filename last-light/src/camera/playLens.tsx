import {
    Camera,
    readDrawnSeconds,
    useCharacter,
    useHas,
    useWorldRead,
    type CameraProps,
} from "@spawnite/engine";
import {
    DownedTrait,
    OneShotClipTrait,
    type TraitRecord,
} from "@spawnite/engine/core";
import { getUpClip } from "../deep/knockout";
import {
    createFixedDistanceProps,
    playLens,
    type PlayLens,
} from "../scenes/forestEdgeCamera";

/** How far back the eye stands over a knocked-out keeper, as a share of
 *  the lens's own distance. The engine's camera drops its aim onto the
 *  lying body; at the stand's distance his boots, about a metre behind
 *  where he fell, sit under the frame's bottom edge, and at 1.55 times it
 *  the whole body shows at 16:9 and 21:9 with the lens's 8 degree tilt.
 *  Fortnite's and Apex's downed cameras pull back over the body too (from
 *  memory). A provisional value for the play check. */
export const downedDistanceShare = 1.55;

/** The camera's lens and fixed distance for `lens`, stood back by
 *  `downedDistanceShare` while the keeper lies knocked out. */
export function readPlayLensCamera(
    { fieldOfView, distance }: PlayLens,
    isDown = false,
) {
    return {
        ...createFixedDistanceProps(
            isDown ? distance * downedDistanceShare : distance,
        ),
        fieldOfView,
    };
}

/** Seconds of a get-up the eye stays at the downed distance: through the
 *  push and the crawl to the half kneel, about 1.08 s into the clip, so the
 *  rising body stays whole in the frame. */
export const lowGetUpSeconds = 1;

/** Whether `play`, a body's full-body clip, is a get-up still in its low
 *  part at `drawnSeconds`, the moment the page draws the body. */
export function isLowGetUp(
    play:
        | Pick<TraitRecord<typeof OneShotClipTrait>, "name" | "atSeconds">
        | undefined,
    drawnSeconds: number,
) {
    return (
        play?.name === getUpClip &&
        drawnSeconds - play.atSeconds < lowGetUpSeconds
    );
}

/** The engine's camera on the play lens, stood back while the
 *  keeper lies knocked out and through the low part of his get-up, read
 *  from the get-up's own play time, so a paused or stepped page holds it.
 *  The eye cuts to each distance, as the engine cuts a fixed distance
 *  whose stops change.
 *  ponytail: a cut, until the engine eases a change of its stops. */
export function PlayCamera(props: CameraProps) {
    const character = useCharacter();
    const isDown = useHas(character, DownedTrait);
    const isRising = useWorldRead(
        (world) =>
            character !== undefined &&
            isLowGetUp(
                character.get(OneShotClipTrait),
                readDrawnSeconds(world, character),
            ),
    );
    return (
        <Camera
            {...props}
            {...readPlayLensCamera(playLens, isDown || isRising)}
        />
    );
}
