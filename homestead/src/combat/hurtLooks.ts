import { HealthTrait, readTrait, type Entity } from "@spawnite/engine";
import type { SpriteSheet } from "@spawnite/engine/2d";

//  Metal Slug's tanks and Monster Hunter's broken parts draw a wound on
//  the body that stays, where Dead Cells' and Hades' common enemies show
//  only a flash and a bar (from memory). So a monster's hurt is a sheet
//  of its own, every frame of the body's drawn wounded, which its view
//  shows in the body's place.
/** A look a monster's body takes as its health falls: `sheet`, the body's
 *  sheet drawn wounded with the same frames, shown from `below`, a share
 *  of its maximum health, and down. Chips fly in `chips`, a colour, as a
 *  blow takes it past. */
export interface HurtStage {
    readonly sheet: SpriteSheet;
    readonly below: number;
    readonly chips: string;
}

/** How deep into `stages`, ordered from the highest `below`, `monster`'s
 *  health has fallen: 0 whole, 1 the first stage's look, and so on. */
export function readHurtStage(
    monster: Entity,
    stages: readonly Pick<HurtStage, "below">[],
) {
    const health = readTrait(monster, HealthTrait);
    if (!health?.maximum) return 0;
    const share = health.current / health.maximum;
    let reached = 0;
    for (const stage of stages) if (share <= stage.below) reached += 1;
    return reached;
}
