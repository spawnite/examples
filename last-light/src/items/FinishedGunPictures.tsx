import { useLayoutEffect } from "react";
import { useCharacter, type Entity } from "@spawnite/engine";
import { GunFinish, useGunFinish } from "../weapons/gunFinish";
import { dressGunPictures } from "./gunPictures";

/** Dresses every gun's picture on this page in the finish the local
 *  player's guns wear, from the shop or the Play tools.
 *  ponytail: the engine's item picture reads the item's registered icon
 *  alone, so a look the player wears re-registers each gun's item on the
 *  page; an item picture that follows its holder's look lifts it. */
export function FinishedGunPictures() {
    const character = useCharacter();
    return character ? <DressGunPictures character={character} /> : null;
}

function DressGunPictures({ character }: { character: Entity }) {
    const finish = useGunFinish(character);
    useLayoutEffect(
        () =>
            finish === GunFinish.Plain ? undefined : dressGunPictures(finish),
        [finish],
    );
    return null;
}
