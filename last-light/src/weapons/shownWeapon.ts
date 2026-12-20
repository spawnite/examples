import { ItemInHandTrait } from "@spawnite/engine/core";
import { useFrame } from "@react-three/fiber";
import { useState } from "react";
import {
    ClipSlot,
    readCurrentClip,
    useCharacter,
    useClipMark,
    useTrait,
    type Entity,
} from "@spawnite/engine";
import { useIsHandInUse } from "../woodsman/handUse";
import { useIsToolInRightHand } from "../woodsman/toolInHand";
import { isGunId, type WeaponId } from "./arms";
import { readDrawTravelShare, type DrawTravel } from "./gunActions";
import {
    drawSeconds,
    GunAction,
    gunClip,
    stowedMark,
    stowSeconds,
} from "./gunClips";
import { GunPoseTrait } from "./gunPoses";
import { useGunPage } from "./gunStore";
import { readPageSeconds } from "./pageGuns";
import { readRightHand, RightHand } from "./rightHand";

/** The weapon a keeper's hands carry, its way between the holster and
 *  the hold, and, through a stow, whether the body's stow clip has reached
 *  its mark and whether the room's record of the pose has named the
 *  weapon since it was put away. */
export interface ShownWeapon {
    gun: WeaponId | null;
    travel: DrawTravel;
    isMarkHeard: boolean;
    isPoseSeen: boolean;
}

/** Seconds past the hands' own way to the holster a page waits for the
 *  body's stowed mark before it lets the weapon go anyway, as for a body no
 *  frame animates. On the page's clock, which a held or a hidden page
 *  stops. */
const stowWaitSeconds = 0.6;

/** What `changeCarry` reads: the weapon now in hand, the one before it,
 *  whether the hatchet took the hand, and the page's seconds. */
export interface CarryChangeOptions {
    inHand: WeaponId | null;
    before: WeaponId | null;
    isToolInHand: boolean;
    now: number;
}

/** What the hands carry once the weapon in hand changes from `before` to
 *  `inHand`: a new weapon drawn from its holster, the one being put away
 *  drawn again from where it stands, a weapon put away from where its draw
 *  stands, and nothing at once where the hatchet takes the hand. */
export function changeCarry(
    carry: ShownWeapon,
    { inHand, before, isToolInHand, now }: CarryChangeOptions,
): ShownWeapon {
    const share = readDrawTravelShare(carry.travel, now);
    if (inHand !== null) {
        const isDrawnAgain = carry.gun === inHand && carry.travel.isStowing;
        return {
            gun: inHand,
            travel: {
                from: isDrawnAgain ? share : 0,
                at: now,
                isStowing: false,
            },
            isMarkHeard: false,
            isPoseSeen: false,
        };
    }
    if (before !== null && !isToolInHand)
        return {
            gun: before,
            travel: {
                from: carry.gun === before ? share : 1,
                at: now,
                isStowing: true,
            },
            isMarkHeard: false,
            isPoseSeen: false,
        };
    return {
        gun: null,
        travel: { from: 0, at: now, isStowing: false },
        isMarkHeard: false,
        isPoseSeen: false,
    };
}

/** What the hands carry once something else takes the hand, the hatchet,
 *  a heal's clip or a flare: a weapon on its way to the holster is put
 *  away there and then, so the hand holds one thing and the weapon never
 *  comes back once that item goes. */
export function readShownCarry(
    carry: ShownWeapon,
    isHandTaken: boolean,
    now: number,
): ShownWeapon {
    if (!isHandTaken || !carry.travel.isStowing) return carry;
    return {
        gun: null,
        travel: { from: 0, at: now, isStowing: false },
        isMarkHeard: false,
        isPoseSeen: false,
    };
}

/** What a page holds of a keeper's carry between renders: what his
 *  hands carry, the weapon in hand as last rendered, whether the page had
 *  another player's hand record yet, and whether the carry waits for his
 *  first pose to say how far its draw or its stow stands. */
export interface CarryState {
    carry: ShownWeapon;
    seen: WeaponId | null;
    hasRecord: boolean;
    isPhasePending: boolean;
}

/** What `stepRenderCarry` reads in a render: whether the keeper is the
 *  player's own, the weapon in his hand, the one the room's pose names,
 *  whether the page has his hand record, whether the hatchet or a heal's
 *  clip or a flare holds the hand, and the page's seconds. */
export interface RenderCarryInput {
    isLocal: boolean;
    inHand: WeaponId | null;
    roomGun: WeaponId | null | undefined;
    hasHandRecord: boolean;
    isToolInHand: boolean;
    isHandInUse: boolean;
    now: number;
}

/** What a page's carry becomes in one render, every input that changed
 *  read into one next state: another player's first hand record, else a
 *  change of the weapon in hand, else the room naming the weapon being put
 *  away; then a stow the hand was taken from, ended. The same state where
 *  nothing changed. */
export function stepRenderCarry(
    state: CarryState,
    input: RenderCarryInput,
): CarryState {
    const { isLocal, inHand, roomGun, isToolInHand, now } = input;
    const { carry } = state;
    let next = state;
    if (!isLocal && !state.hasRecord && input.hasHandRecord) {
        const joined = readJoinedCarry({ inHand, roomGun, isToolInHand, now });
        next = {
            carry: joined,
            seen: inHand,
            hasRecord: true,
            isPhasePending: joined.gun !== null,
        };
    } else if (inHand !== state.seen)
        next = {
            ...state,
            seen: inHand,
            carry: changeCarry(carry, {
                inHand,
                before: state.seen,
                isToolInHand,
                now,
            }),
            isPhasePending: false,
        };
    else if (
        carry.travel.isStowing &&
        !carry.isPoseSeen &&
        roomGun === carry.gun
    )
        next = { ...state, carry: { ...carry, isPoseSeen: true } };
    const shown = readShownCarry(
        next.carry,
        isToolInHand || input.isHandInUse,
        now,
    );
    return shown === next.carry
        ? next
        : { ...next, carry: shown, isPhasePending: false };
}

/** What `isStowDone` reads beside the carry: the page's seconds, the
 *  weapon the room's record of the pose names, and whether the keeper is
 *  the player's own. */
export interface StowDoneOptions {
    now: number;
    roomGun: WeaponId | null | undefined;
    isLocal: boolean;
}

/** Whether a weapon being put away is gone at `now`: once both the hands
 *  have carried it to the holster and the body's stow clip has reached its
 *  mark, since the player's own page runs ahead of the room's clip and
 *  another player's behind it; or, with no mark, once the page has waited
 *  past it. The player's own page draws the room's clip ahead of the room
 *  and may first see a stow already past its mark, so there the room
 *  letting the weapon go, after naming it, stands for the mark. */
export function isStowDone(
    { travel, isMarkHeard, isPoseSeen }: ShownWeapon,
    { now, roomGun, isLocal }: StowDoneOptions,
) {
    if (!travel.isStowing) return false;
    const isLetGo = isLocal && isPoseSeen && roomGun === null;
    return (
        ((isMarkHeard || isLetGo) && readDrawTravelShare(travel, now) <= 0) ||
        now - travel.at > travel.from * stowSeconds + stowWaitSeconds
    );
}

/** Where `entity`'s hands stand with `gun` at `now` by the clip its
 *  upper body plays: partway out while its draw plays, partway back while
 *  its stow plays, else drawn whole; or null before the body is first
 *  posed, when no clip says. */
export function readRoomTravel(
    current: { clip: string; timeSeconds: number } | undefined,
    gun: WeaponId,
    now: number,
): DrawTravel | null {
    if (!current) return null;
    if (current.clip === gunClip(gun, GunAction.Draw))
        return {
            from: Math.min(1, current.timeSeconds / drawSeconds),
            at: now,
            isStowing: false,
        };
    if (current.clip === gunClip(gun, GunAction.Stow))
        return {
            from: Math.max(0, 1 - current.timeSeconds / stowSeconds),
            at: now,
            isStowing: true,
        };
    return { from: 1, at: now, isStowing: false };
}

/** What `readJoinedCarry` reads: the weapon in the hand, the one the
 *  room's pose names, whether the hatchet holds the hand, and the page's
 *  seconds. */
export interface JoinedCarryOptions {
    inHand: WeaponId | null;
    roomGun: WeaponId | null | undefined;
    isToolInHand: boolean;
    now: number;
}

/** What another player's hands carry as a page first learns of them, out
 *  or on its way back before the page drew him: the weapon in his hand,
 *  drawn, else the one the room's pose still names while he stows it,
 *  stowing; his first pose then says how far either stands. */
export function readJoinedCarry({
    inHand,
    roomGun,
    isToolInHand,
    now,
}: JoinedCarryOptions): ShownWeapon {
    const stowing =
        inHand === null && !isToolInHand && roomGun ? roomGun : null;
    return {
        gun: inHand ?? stowing,
        travel: { from: 1, at: now, isStowing: stowing !== null },
        isMarkHeard: false,
        isPoseSeen: false,
    };
}

/** The weapon `entity`'s hands show: the player's own draw at once,
 *  another player's as the room streams it, and none while the hatchet,
 *  a heal or a flare holds the right hand. A weapon put away stays shown
 *  through its stow, so the hands carry it to the holster before it goes. */
export function useShownWeapon(entity: Entity): ShownWeapon {
    const isLocal = useCharacter() === entity;
    const localGun = useGunPage((state) => state.drawn);
    const handTrait = useTrait(entity, ItemInHandTrait);
    const sharedItem = handTrait?.right;
    const sharedGun = sharedItem && isGunId(sharedItem) ? sharedItem : null;
    const isToolInHand = useIsToolInRightHand(entity);
    const isHandInUse = useIsHandInUse(entity);
    const roomGun = useTrait(entity, GunPoseTrait)?.gun;
    const drawn = isLocal ? localGun : sharedGun;
    const inHand =
        readRightHand({ isToolInHand, gun: drawn }) === RightHand.Weapon
            ? drawn
            : null;
    const [state, setState] = useState<CarryState>(() => {
        const now = readPageSeconds();
        //  A weapon already out as the page first draws it is drawn.
        const carry: ShownWeapon = isLocal
            ? {
                  gun: inHand,
                  travel: { from: 1, at: now, isStowing: false },
                  isMarkHeard: false,
                  isPoseSeen: false,
              }
            : readJoinedCarry({ inHand, roomGun, isToolInHand, now });
        return {
            carry,
            seen: inHand,
            //  What the first record a page gets shows was there before
            //  it joined.
            hasRecord: handTrait !== undefined,
            isPhasePending: !isLocal && carry.gun !== null,
        };
    });
    //  Set in the render that sees the change, so no frame drops the gun.
    const next = stepRenderCarry(state, {
        isLocal,
        inHand,
        roomGun,
        hasHandRecord: handTrait !== undefined,
        isToolInHand,
        isHandInUse,
        now: readPageSeconds(),
    });
    if (next !== state) setState(next);
    const { carry, isPhasePending } = next;
    /** Writes `change` over the carry this render drew, unless a later
     *  render has moved it on. */
    const moveCarry = (change: ShownWeapon, isStillPending?: boolean) =>
        setState((current) =>
            current.carry === carry
                ? {
                      ...current,
                      carry: change,
                      isPhasePending: isStillPending ?? current.isPhasePending,
                  }
                : current,
        );
    useClipMark(entity, stowedMark, ({ clip }) => {
        if (
            carry.travel.isStowing &&
            carry.gun !== null &&
            clip === gunClip(carry.gun, GunAction.Stow)
        )
            moveCarry({ ...carry, isMarkHeard: true });
    });
    useFrame(() => {
        const now = readPageSeconds();
        //  A stow that ends goes first, one a page joined during too, even
        //  before a pose says how far it stood.
        if (
            carry.travel.isStowing &&
            isStowDone(carry, { now, roomGun, isLocal })
        ) {
            moveCarry(
                {
                    gun: null,
                    travel: { from: 0, at: now, isStowing: false },
                    isMarkHeard: false,
                    isPoseSeen: false,
                },
                false,
            );
            return;
        }
        if (!isPhasePending || carry.gun === null) return;
        const travel = readRoomTravel(
            readCurrentClip(entity, { slot: ClipSlot.UpperBody }),
            carry.gun,
            now,
        );
        if (travel) moveCarry({ ...carry, travel }, false);
    });
    return carry;
}
