import { Entity, Views } from "@spawnite/engine";
import { BreakableKindsTrait, WorldMarksTrait } from "../worldDamage";
import { WorldMarks } from "../views/WorldMarks";

/** What `WorldDamage` takes. */
export interface WorldDamageProps {
    /** The block map the marks read the ground from, as its `Landscape`
     *  names it. */
    map: string;
    /** The kinds of map object a blow can break here, where the scene's
     *  kit draws only those broken.
     *  @defaultValue every kind with a break rule */
    breakableKinds?: readonly string[];
}

/** The world's marks and every surface's answer to the fight: one in a
 *  scene. */
export function WorldDamage({ map, breakableKinds }: WorldDamageProps) {
    return (
        <Entity
            name="WorldMarks"
            traits={[
                WorldMarksTrait({ map }),
                ...(breakableKinds
                    ? [BreakableKindsTrait({ kinds: breakableKinds })]
                    : []),
            ]}
        >
            <Views>
                <WorldMarks />
            </Views>
        </Entity>
    );
}
