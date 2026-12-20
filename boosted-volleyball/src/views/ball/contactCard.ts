import type { Texture } from "three";
import { createGlowCard } from "../effects/effectLook";

/** A hidden glow card on `map` for a hit's contact, its core or its halo,
 *  drawn over the car's roof and the sand as bloom would be, since either
 *  would cut the soft card along a hard line. Among the hit's glow
 *  cards. */
export function createContactCard(map: Texture) {
    const card = createGlowCard(map, { renderOrder: 3 });
    card.material.depthTest = false;
    return card;
}
