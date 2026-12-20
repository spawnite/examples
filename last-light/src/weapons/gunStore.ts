import { create } from "zustand";
import { RoundKind, type WeaponId } from "./arms";

//  The guns on the player's page, for the HUD: the gun in hand, the rounds
//  loaded and in the bag, and whether it reloads or aims. The trigger
//  writes it; the rounds counter, the touch
//  buttons and the held gun read it. The crosshair takes its state from the
//  trigger's own writer, the engine's `useCrosshairWeapon`.

export interface GunPageState {
    drawn: WeaponId | null;
    /** Rounds loaded, by gun, from the first frame the page holds the
     *  room's count of the gun; no entry before, which the card draws as
     *  no count. */
    loaded: Partial<Record<WeaponId, number>>;
    /** Rounds in the bag for the gun in hand, of the kind loaded:
     *  `Infinity` for a plain round. */
    inBag: number;
    /** The kind of round the gun in hand holds. */
    kind: RoundKind;
    isReloading: boolean;
    isAiming: boolean;
}

export const useGunPage = create<GunPageState>(() => ({
    drawn: null,
    loaded: {},
    inBag: 0,
    kind: RoundKind.Plain,
    isReloading: false,
    isAiming: false,
}));
