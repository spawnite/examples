import { Sound } from "@spawnite/engine";
import { useCallback, useState, type ReactNode } from "react";
import type { Vector3Tuple } from "three";

/** How a one-shot plays: heard everywhere at its volume, or from a point
 *  or its entity as loud as the camera's work distance and silent past the map. */
const volume = 0.5;
const fullVolumeDistance = 16;
const silentDistance = 55;

interface Played {
    count: number;
    position?: Vector3Tuple;
}

/** A `play(url, position?)` that plays a file once, and the elements to
 *  render for it. Inside an `Entity`, `position` is from the entity. Each file has one slot, so a quick run of one file
 *  restarts it rather than stacking, as Juice Island's chain sounds do. */
// ponytail: a keyed Sound per play; an engine one-shot with a pitch, as
// Unity's PlayOneShot and Godot's pitch_scale give, lifts it.
export function useOneShots(): [
    (url: string, position?: Vector3Tuple) => void,
    ReactNode,
] {
    const [plays, setPlays] = useState<Record<string, Played>>({});
    const play = useCallback(
        (url: string, position?: Vector3Tuple) =>
            setPlays((played) => ({
                ...played,
                [url]: { count: (played[url]?.count ?? 0) + 1, position },
            })),
        [],
    );
    const sounds = Object.entries(plays).map(([url, { count, position }]) => (
        <Sound
            key={`${url}#${count}`}
            url={url}
            volume={volume}
            //  Inside an Entity a Sound with no position plays from the
            //  entity, so the distances go with every play; a Sound heard
            //  everywhere ignores them.
            minDistance={fullVolumeDistance}
            maxDistance={silentDistance}
            {...(position && { position })}
        />
    ));
    return [play, sounds];
}
