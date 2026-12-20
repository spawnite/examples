import { registerClip, type RegisterClipOptions } from "@spawnite/engine";

import {
    clipTimings,
    familyClipGun,
    gunFamilies,
    isBoltCycled,
    listFamily,
    LoadKind,
    readFamily,
    weaponData,
    type Gun,
    type WeaponId,
} from "./arms";

/** The hands a clip lets go of, as `registerClip` takes them. */
type ClipReleases = NonNullable<RegisterClipOptions["releases"]>;

//  The keeper's clips for each weapon, keyed on his rig by
//  scripts/woodsman/guns.py, which reads the poses in `gunHolds.json`:
//  the draw, whose last frame, the weapon at its low ready, the gun's held
//  pose holds between actions (`keeperHolds.ts`), the stow back to the holster, each gun's reload and
//  the rifle's rechamber. Each plays on the upper body, so the legs keep
//  the walk under it, as Unreal's montage slots and Unity's upper-body
//  layers play a reload over locomotion. A reload's and the rechamber's
//  lengths are the gun's own seconds, so the room's marks land on the
//  frame the gun is ready again.

/** What a clip shows the keeper doing with the weapon. */
export enum GunAction {
    /** From his side to the low ready, whose last frame the room holds
     *  between actions; the view raises the arms from it to the aim. */
    Draw = "draw",
    /** The revolver's rounds one at a time, or the rifle's stripper clip
     *  into an empty magazine. */
    Reload = "reload",
    /** The rifle's rounds one at a time, into a magazine that holds some. */
    TopUp = "top-up",
    /** The rifle's bolt, up, back, home and down after a shot. */
    Rechamber = "rechamber",
    /** From the low ready back to his side: the draw run backward. */
    Stow = "stow",
}

/** Seconds a draw takes, the weapons round's 0.4 s for the draw and the
 *  stow (options, "Draw and stow"); an estimate for the play check. */
export const drawSeconds = 0.4;
/** Seconds a stow takes, the same round's 0.4 s; an estimate for the
 *  play check. */
export const stowSeconds = 0.4;

/** The mark at a reload's end, as the last round goes in. */
export const loadedMark = "loaded";
/** The mark at the rechamber's end, as the bolt turns down on a round. */
export const chamberedMark = "chambered";
/** The mark at the stow's end, as the weapon rests at the holster. */
export const stowedMark = "stowed";
/** The marks between which the rifle's right hand leaves its grip to work
 *  the bolt and the rounds, and is back on it. */
export const boltOpenMark = "boltOpen";
export const boltClosedMark = "boltClosed";

/** Seconds into each rifle clip its right hand leaves the grip and is back
 *  on it, at the bolt's own times in `gunParts.ts` (`reloadBoltOpen`, and
 *  the rechamber's stroke from 0.3 s over 0.8 s). The reload's keying
 *  moves them with the bolt. */
const boltHandSeconds: Partial<Record<GunAction, readonly [number, number]>> = {
    [GunAction.Reload]: [0.15, 2.8],
    [GunAction.TopUp]: [0, 2.5],
    [GunAction.Rechamber]: [0.3, 1.1],
};

/** The clip `gun` plays for `action`, as `registerClip` names it, such as
 *  `revolver-reload`: its family's, so a refit plays its gun's clips. */
export const gunClip = (gun: WeaponId, action: GunAction) =>
    `${readFamily(gun)}-${action}`;

/** A clip of one family: its file's length and its marks. */
export interface GunClip {
    /** The weapon its clips are named for; they are keyed to
     *  `clipTimings`, and every other gun of the family plays them at its
     *  own seconds. */
    gun: WeaponId;
    action: GunAction;
    lengthSeconds: number;
    marks: Record<string, number>;
    /** The hands the clip lets go of, so the engine's hands stage never
     *  pulls a hand the clip moves back onto the gun. */
    releases?: ClipReleases;
}

/** Seconds one round takes at a time, the whole magazine's worth: a
 *  reload of fewer rounds plays the clip's tail. */
function measureByHand({ rounds }: Pick<Gun, "rounds">) {
    return rounds.roundSeconds * rounds.magazine;
}

/** `clip` with the bolt's marks and the right hand let go between them,
 *  for a rifle clip that works the bolt. */
function withBoltHand(clip: GunClip): GunClip {
    const span = boltHandSeconds[clip.action];
    if (!span) return clip;
    return {
        ...clip,
        marks: {
            ...clip.marks,
            [boltOpenMark]: span[0],
            [boltClosedMark]: span[1],
        },
        releases: [
            { hand: "right", from: boltOpenMark, until: boltClosedMark },
        ],
    };
}

/** Every family's clips, read from the seconds they were keyed to. */
export const gunClips: readonly GunClip[] = gunFamilies.flatMap((family) => {
    if (listFamily(family).length === 0) return [];
    const gun = familyClipGun[family];
    const keyed = clipTimings[family];
    const { rounds, cycleSeconds } = keyed;
    const clips: GunClip[] = [
        { gun, action: GunAction.Draw, lengthSeconds: drawSeconds, marks: {} },
        {
            gun,
            action: GunAction.Stow,
            lengthSeconds: stowSeconds,
            marks: { [stowedMark]: stowSeconds },
        },
    ];
    if (rounds.load === LoadKind.ByHand) {
        const seconds = measureByHand(keyed);
        //  The free left hand loads each round: let go over the whole
        //  clip, so a support socket a raised revolver gains never pulls it
        //  back.
        clips.push({
            gun,
            action: GunAction.Reload,
            lengthSeconds: seconds,
            marks: { [loadedMark]: seconds },
            releases: [{ hand: "left" }],
        });
    }
    if (rounds.load === LoadKind.Clip) {
        clips.push(
            withBoltHand({
                gun,
                action: GunAction.Reload,
                lengthSeconds: rounds.clipSeconds,
                marks: { [loadedMark]: rounds.clipSeconds },
            }),
            withBoltHand({
                gun,
                action: GunAction.TopUp,
                lengthSeconds: measureByHand(keyed),
                marks: { [loadedMark]: measureByHand(keyed) },
            }),
            withBoltHand({
                gun,
                action: GunAction.Rechamber,
                lengthSeconds: cycleSeconds,
                marks: { [chamberedMark]: cycleSeconds },
            }),
        );
    }
    return clips;
});

/** Where the file of `gun`'s clip for `action` is served from. */
export const gunClipUrl = (gun: WeaponId, action: GunAction) =>
    `assets/forest/keeper-${gunClip(gun, action)}.vrma`;

for (const { gun, action, lengthSeconds, marks, releases } of gunClips)
    registerClip(gunClip(gun, action), gunClipUrl(gun, action), {
        lengthSeconds,
        marks,
        releases,
    });

/** A reload's play: the clip, the seconds into it the play starts, and
 *  its rate where it is not 1. */
export interface ReloadPlay {
    clip: string;
    start: number;
    speed?: number;
}

/** The rate at which `gun` plays a clip keyed for `keyed` seconds in its
 *  own `own`, left out where they match. */
function readSpeed(keyed: number, own: number) {
    return Math.abs(keyed - own) < 1e-9 ? {} : { speed: keyed / own };
}

/** The play of `gun`'s reload of `rounds` with `loaded` in it: a clip into
 *  an empty rifle whole, a speedloader as the family's hand reload whole,
 *  else the last `rounds` rounds of the clip that loads them one at a
 *  time, so its `loaded` mark lands as the last goes in. A long gun loaded
 *  by hand, the single shot, plays the top-up's tail. Each plays at the
 *  rate that lands its marks at the gun's own seconds. */
export function readReloadPlay(
    gun: WeaponId,
    loaded: number,
    rounds: number,
): ReloadPlay {
    const { rounds: kind } = weaponData[gun];
    const timing = clipTimings[readFamily(gun)];
    //  ponytail: the hand reload's clip at twice its rate stands in for a
    //  speedloader's own hand until its clip is keyed.
    if (kind.load === LoadKind.Speedloader)
        return {
            clip: gunClip(gun, GunAction.Reload),
            start: 0,
            speed: measureByHand(timing) / kind.loaderSeconds,
        };
    const { rounds: keyed } = timing;
    if (kind.load === LoadKind.Clip && loaded === 0)
        return {
            clip: gunClip(gun, GunAction.Reload),
            start: 0,
            ...readSpeed(
                keyed.load === LoadKind.Clip ? keyed.clipSeconds : 0,
                kind.clipSeconds,
            ),
        };
    const action =
        keyed.load === LoadKind.Clip ? GunAction.TopUp : GunAction.Reload;
    const count = Math.min(Math.max(1, rounds), kind.magazine);
    return {
        clip: gunClip(gun, action),
        start: keyed.roundSeconds * (keyed.magazine - count),
        ...readSpeed(keyed.roundSeconds, kind.roundSeconds),
    };
}

/** The bolt's play after a shot of `gun`: the rechamber, at the rate its
 *  own cycle needs, or null for a gun that works no bolt between shots. */
export function readCyclePlay(gun: WeaponId) {
    if (!isBoltCycled(gun)) return null;
    const keyed = clipTimings[readFamily(gun)].cycleSeconds;
    return {
        clip: gunClip(gun, GunAction.Rechamber),
        speed: keyed / weaponData[gun].cycleSeconds,
    };
}
