import {
    readTrait,
    useTrait,
    useWorldRead,
    type CharacterViewProps,
} from "@spawnite/engine";
import {
    PaintedCharacter,
    readLayerSheet,
    type PlayerAppearance,
} from "../kits/diorama-village";
import { playerAppearance } from "../adventurer";
import { hitEffects, hitFeel } from "../hitFeel";
import { HurtTrait } from "../swordplay";
import { WeaponName, WeaponTrait } from "../weapons";
import {
    HurtBlink,
    SwordEffects,
    playerDirections,
    playerSheet,
    readRunCadence,
    SwordLayer,
    swordCarryClips,
    swordLayerProps,
    type SwordCarryClip,
    WeaponRests,
} from "./Swordplay";
import { SpinChargeCue, WeaponCue } from "./Combo";
import { OverheadHealth } from "./OverheadHealth";
//  ponytail: the farm's hooks in the combat code, kept to this import,
//  the health bar's gate below, where a map with no enemy holds the bar
//  back, and the `player` look, which dresses the body in a worn outfit.
import { HudPiece, useIsHudPieceShown } from "../../farm/hudPieces";
import { BlinkHide } from "./Blink";
import {
    StaffLayer,
    staffCarryClips,
    staffLayer,
    type StaffCarryClip,
} from "./Staff";
import { use } from "react";
import { CharacterLightContext } from "../../views/characterLight";

//  Made at module scope, so the staff's sheet loads with the page.
const staffSheet = readLayerSheet(playerSheet, staffLayer);

//  One weapon shows at a time. The swap
//  turns `held` on one tick, so the old weapon goes on the frame the new
//  one appears.
/** The layers drawn over the body while `held` is the weapon, drawn
 *  or not: the sword's scabbard and the sword in the hand while the sword
 *  is held, the staff alone while the staff is. */
export const readShownLayers = (held: WeaponName, isDrawn: boolean) => ({
    rest: held === WeaponName.Sword,
    sword: held === WeaponName.Sword && isDrawn,
    staff: held === WeaponName.Staff,
});

/** The body's own rows for the weapon in hand, in place of its bare ones:
 *  the staff's while the staff is held, the sword's stand while the sword
 *  is drawn. */
export const readShownClips = (held: WeaponName, isDrawn: boolean) =>
    held === WeaponName.Staff
        ? staffCarryClips
        : isDrawn
          ? swordCarryClips
          : undefined;

/** Every character in its painted sheet, the player's the adventurer's,
 *  with its sword at its hip or drawn over it, marked at a combo level,
 *  the sword's slash and sounds, flashing white as a blow lands and
 *  blinking while it protects it, and the player's own health over its
 *  head. */
export function CharacterView({
    player = playerAppearance,
    ...props
}: CharacterViewProps & {
    /** The body's look: the adventurer's, or its own sheet dressed in an
     *  outfit, whose frames the weapon layers fit alike.
     *  @defaultValue `playerAppearance` */
    player?: PlayerAppearance;
}) {
    const hits = useTrait(props.entity, HurtTrait)?.count ?? 0;
    //  Read field by field, so the rest's ticking seconds draw nothing.
    const held = useWorldRead(
        () => readTrait(props.entity, WeaponTrait)?.held ?? WeaponName.Sword,
    );
    const isDrawn = useWorldRead(
        () => readTrait(props.entity, WeaponTrait)?.isDrawn ?? false,
    );
    const shown = readShownLayers(held, isDrawn);
    const isHealthShown = useIsHudPieceShown(HudPiece.HealthBar);
    const flash = hitEffects.flash
        ? {
              color: "#ffffff",
              durationSeconds: hitFeel.flashSeconds,
              plays: hits,
          }
        : undefined;
    return (
        <>
            <BlinkHide entity={props.entity}>
                <HurtBlink entity={props.entity}>
                    <PaintedCharacter<StaffCarryClip | SwordCarryClip>
                        {...props}
                        player={player}
                        lit={use(CharacterLightContext)}
                        flash={flash}
                        runCadence={readRunCadence}
                        clips={readShownClips(held, isDrawn)}
                    />
                    {shown.rest && <WeaponRests entity={props.entity} />}
                    {shown.sword && (
                        <>
                            <SwordLayer entity={props.entity} />
                            <WeaponCue
                                entity={props.entity}
                                layer={swordLayerProps}
                            />
                        </>
                    )}
                    {shown.staff && (
                        <StaffLayer
                            entity={props.entity}
                            sheet={staffSheet}
                            directions={playerDirections}
                        />
                    )}
                </HurtBlink>
            </BlinkHide>
            <SwordEffects entity={props.entity} />
            <SpinChargeCue entity={props.entity} />
            {isHealthShown && <OverheadHealth entity={props.entity} />}
        </>
    );
}
