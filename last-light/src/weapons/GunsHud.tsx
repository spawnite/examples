import {
    Hud,
    Tap,
    useCharacter,
    useCoarsePointer,
    useWorldRead,
} from "@spawnite/engine";
import { EquipmentHotbar } from "@spawnite/engine/inventory";
import { arms } from "./arms.plugin";
import { useGunPage } from "./gunStore";
import { useGunPictures } from "../items/gunPictures";
import { composeDrawnAmmo, hasSecondKind, WeaponBar } from "./WeaponBar";
import { useIsOwnToolInHand } from "../woodsman/toolInHand";
import { useIsDowned } from "../deep/isDowned";

//  The guns' HUD: the weapon bar at the bottom right, the engine's cells on
//  a touch screen with the drawn gun's rounds on a plate, and the touch
//  buttons, shown only where they can act. The crosshair is the
//  engine's default, with the player's rows on the Interface tab. No damage
//  numbers.

/** The touch buttons each shown only where it can act: Fire, Aim and
 *  Reload while a gun is drawn, and Fire while a tool is in hand, which
 *  swings it. The hotbar's row takes each gun in hand. */
function GunTaps() {
    const drawn = useGunPage((state) => state.drawn);
    const isToolInHand = useIsOwnToolInHand();
    return (
        <>
            {drawn === null &&
                [arms.actions.fire, arms.actions.aim, arms.actions.reload]
                    .filter(
                        (action) =>
                            !isToolInHand || action !== arms.actions.fire,
                    )
                    .map((action) => (
                        <Tap key={action.name} input={action} hidden />
                    ))}
        </>
    );
}

/** The engine's cells on a touch screen, with the drawn gun's rounds. */
function TouchBar() {
    const { drawn, loaded, inBag, isReloading, kind } = useGunPage();
    const character = useCharacter();
    const isKindNamed = useWorldRead(
        () => !!character && drawn !== null && hasSecondKind(character, drawn),
    );
    //  The engine's cells read a gun's picture as they draw, so a change of
    //  the guns' finish draws them again.
    useGunPictures((state) => state.finish);
    return (
        <EquipmentHotbar
            ammo={composeDrawnAmmo(
                {
                    drawn,
                    loaded: drawn === null ? undefined : loaded[drawn],
                    reserve: inBag,
                    isReloading,
                    kind,
                },
                isKindNamed,
            )}
        />
    );
}

export function GunsHud() {
    const isCoarse = useCoarsePointer();
    //  A knocked-out keeper fires nothing, and the knockout screen holds
    //  the screen's bottom, which a bar there would lift off a short one.
    const isDowned = useIsDowned();
    return (
        <Hud>
            {!isDowned && (isCoarse ? <TouchBar /> : <WeaponBar />)}
            <GunTaps />
        </Hud>
    );
}
