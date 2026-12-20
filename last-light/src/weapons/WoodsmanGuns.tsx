import { useCharacter, type EntityViewProps } from "@spawnite/engine";
import { FinishedGunPictures } from "../items/FinishedGunPictures";
import { GunsHud } from "./GunsHud";
import { WarmHeldGuns } from "./WarmHeldGuns";
import { HeldGun } from "./HeldGun";
import { Trigger } from "./Trigger";
import { useIsToolInRightHand } from "../woodsman/toolInHand";
import { WarmCarriedModels } from "../woodsman/WarmCarriedModels";

/** A woodsman's weapons on a page, inside the canvas with his body: the
 *  weapon in his hand, and for the player's own woodsman the trigger, the
 *  crosshair, the rounds counter and the touch buttons, which read the
 *  camera each frame, every gun's picture in the player's finish, and the
 *  warm copies of what a hand and the pack draw. A plugin's component
 *  stands outside the canvas, so they mount here. */
export function WoodsmanGuns({ entity }: EntityViewProps) {
    //  Read as a hook, so the controls follow the player's character as it
    //  arrives or changes.
    const isLocal = useCharacter() === entity;
    //  A tool owns the right hand from its equip to its unequip.
    const isToolInHand = useIsToolInRightHand(entity);
    return (
        <>
            <HeldGun entity={entity} />
            {isLocal && (
                <>
                    <Trigger isHandBusy={isToolInHand} />
                    <GunsHud />
                    <FinishedGunPictures />
                    <WarmHeldGuns />
                    <WarmCarriedModels />
                </>
            )}
        </>
    );
}
