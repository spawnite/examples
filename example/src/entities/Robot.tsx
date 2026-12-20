import { CharacterSpawn, type CharacterSpawnProps } from "@spawnite/engine";
import "../models";

/** The player's character, as the visor robot: its rigged model playing its
 *  idle, walk, run and jump. */
export function Robot(props: Omit<CharacterSpawnProps, "model">) {
    //  The short legs cover about 1.24 m per run cycle. At 3 m/s the
    //  robot takes just under five steps a second.
    return (
        <CharacterSpawn model="visor-bot" movement={{ speed: 3 }} {...props} />
    );
}
