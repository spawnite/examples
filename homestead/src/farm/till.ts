import {
    createQuery,
    defineTrait,
    findEntity,
    type World,
} from "@spawnite/engine/core";

/** On a stall's till, where a keeper sells: the game second the next
 *  sale may come at. */
export const TillTrait = defineTrait("till", {
    readyAtSeconds: 0,
});

const tills = createQuery(TillTrait);

/** The produce stall's till, or undefined where none stands. */
export const findTill = (world: World) => findEntity(world, tills);
