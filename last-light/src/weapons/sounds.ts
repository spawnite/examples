import {
    defineSoundConcurrency,
    HitMark,
    playSound,
    preloadSound,
    SoundConcurrencyRule,
    type SoundConcurrency,
} from "@spawnite/engine";
import {
    boltClose,
    boltLock,
    boltOpen,
    dryFire,
    emberBurst,
    gunBoom1,
    gunBoom2,
    gunBoom3,
    gunshotFar,
    revolverClose,
    revolverCock1,
    revolverCock2,
    revolverCock3,
    revolverDry1,
    revolverDry2,
    revolverDry3,
    revolverEject,
    revolverOpen,
    revolverReport1,
    revolverReport2,
    revolverReport3,
    revolverReport4,
    revolverRound1,
    revolverRound2,
    revolverRound3,
    rifleReport1,
    rifleReport2,
    rifleReport3,
    roundIn,
    tailForest1,
    tailForest2,
    tailForest3,
    tailOpen1,
    tailOpen2,
    tailOpen3,
} from "@spawnite/assets/sounds";
import type { Vector3Like } from "three";
import {
    GunFamily,
    isGunId,
    keyByWeapon,
    LoadKind,
    weaponData,
    WeaponId,
} from "./arms";
import { bolt, readReloadBoltLockLead, revolverCasesSeconds } from "./gunParts";
import { GunAction, gunClip, readCyclePlay, readReloadPlay } from "./gunClips";
import { ShotAcoustics } from "../sound/acoustics";
import { gunMarks } from "./GunLooks";

//  The guns' sounds, the library's weapons pack, each played once through
//  the engine's one-shot on the effects bus, which carries the player's
//  volume. A shot plays in layers, each drawn from its own takes: a close
//  report, a boom under it and a tail the place answers with, as Infinity
//  Ward splits a gun into its attack, its low end and its tails. The hits
//  play through the engine's hit marker, in the looks `GunLooks.tsx` gives
//  it. A burst is kept from piling up by the engine's sound concurrency, as
//  Unreal's Sound Concurrency keeps one: a count, a cooldown and a rank.

/** A sound of the guns. */
export enum GunSound {
    /** Another player's shot, far off: its report gone, its echo left. */
    FarShot = "far-shot",
    /** The rifle's bolt lifted and drawn back, and run home and turned
     *  down. */
    BoltOpen = "bolt-open",
    BoltClose = "bolt-close",
    /** The bolt's lock alone, as a reload's clip runs it home. */
    BoltLock = "bolt-lock",
    /** The revolver's top-break opening, and snapping shut. */
    HingeOpen = "hinge-open",
    HingeClose = "hinge-close",
    /** The top-break's extractor throwing the spent cases out. */
    Eject = "eject",
    /** A round going in. */
    Round = "round",
    /** A round going into the revolver's cylinder. */
    RevolverRound = "revolver-round",
    /** An empty gun's hammer falling on nothing. */
    Dry = "dry",
    /** The revolver's hammer falling on an empty chamber. */
    RevolverDry = "revolver-dry",
    /** A single action's hammer drawn back to full cock by the thumb. */
    HammerCock = "hammer-cock",
    /** The player's own kill: a creature bursting into embers. */
    Kill = "kill",
}

/** A sound's file or its takes, its volume and its pitch, and the
 *  concurrency that keeps its rest. */
interface GunSoundRecipe {
    /** The file, or the takes a play draws one of, never the last. */
    url: string | readonly string[];
    volume: number;
    pitch: number;
    /** How far each play's pitch strays from `pitch`, either way. */
    spread: number;
    /** The concurrency whose cooldown keeps a burst from piling up; the
     *  file's own, 8 at once, where left out. */
    concurrency?: SoundConcurrency;
}

/** Each play's pitch strays this far either way, so a run of shots never
 *  repeats one sample. */
const pitchSpread = 0.04;

/** A sound's own concurrency, named for it, which plays nothing inside
 *  `cooldownSeconds` of its last play, so a burst never piles up. */
function defineRest(
    name: string,
    cooldownSeconds: number,
    priority?: number,
): SoundConcurrency {
    return defineSoundConcurrency({
        name: `gun ${name}`,
        cooldownSeconds,
        ...(priority !== undefined && { priority }),
    });
}

const recipes: Record<GunSound, GunSoundRecipe> = {
    [GunSound.FarShot]: createGunSoundRecipe(gunshotFar, 0.6, {
        concurrency: defineRest("far shot", 0.12),
    }),
    [GunSound.BoltOpen]: createGunSoundRecipe(boltOpen, 0.25),
    [GunSound.BoltClose]: createGunSoundRecipe(boltClose, 0.32),
    [GunSound.BoltLock]: createGunSoundRecipe(boltLock, 0.25),
    //  The revolver's mechanics sit at the bolt's loudness over 100 ms, each
    //  carrying some weight under 1 kHz as the bolt's does.
    [GunSound.HingeOpen]: createGunSoundRecipe(revolverOpen, 0.42),
    [GunSound.HingeClose]: createGunSoundRecipe(revolverClose, 0.45),
    [GunSound.Eject]: createGunSoundRecipe(revolverEject, 0.15),
    [GunSound.Round]: createGunSoundRecipe(roundIn, 0.4, {
        concurrency: defineRest("round", 0.05),
    }),
    [GunSound.RevolverRound]: createGunSoundRecipe(
        [revolverRound1, revolverRound2, revolverRound3],
        0.35,
        { concurrency: defineRest("revolver round", 0.05) },
    ),
    [GunSound.Dry]: createGunSoundRecipe(dryFire, 0.6, {
        concurrency: defineRest("dry", 0.1),
    }),
    [GunSound.RevolverDry]: createGunSoundRecipe(
        [revolverDry1, revolverDry2, revolverDry3],
        0.4,
        { concurrency: defineRest("revolver dry", 0.1) },
    ),
    //  A click the hand makes, over the report's tail: Hunt's hammer sits
    //  3.5 to 5 dB under its report and 6 to 15 dB over the tail in gameplay
    //  video. This one's peak, 0.35 s after the shot,
    //  sits 4 dB under the report's. A starting value for the play check.
    [GunSound.HammerCock]: createGunSoundRecipe(
        [revolverCock1, revolverCock2, revolverCock3],
        0.5,
    ),
    //  At one pitch, near enough, so the kill always reads the same, and
    //  kept over the page's other one-shots where its ceiling is full.
    [GunSound.Kill]: createGunSoundRecipe(emberBurst, 0.74, {
        concurrency: defineRest("kill", 0.2, 2),
        spread: 0.015,
    }),
};

/** `url` at `volume`, its pitch strayed by the common spread, and the
 *  file's own concurrency unless `options` give one. */
function createGunSoundRecipe(
    url: string | readonly string[],
    volume: number,
    options: Partial<Omit<GunSoundRecipe, "url" | "volume">> = {},
): GunSoundRecipe {
    return {
        url,
        volume,
        pitch: 1,
        spread: pitchSpread,
        ...options,
    };
}

/** A shot's three layers' concurrencies, in the order a shot plays them:
 *  its report, its boom and its tail. Each layer keeps its own, since a
 *  cooldown shared by the three would hold back the boom and the tail that
 *  start with the report. */
type LayerConcurrencies = readonly [
    SoundConcurrency,
    SoundConcurrency,
    SoundConcurrency,
];

/** The player's own shot's `layer`: every one let through, which the
 *  gun's cycle spaces, the oldest cut first, and ranked over every other
 *  player's, so a crowd never takes the player's own gun's voice. */
function defineOwnLayer(layer: string) {
    return defineSoundConcurrency({
        name: `own shot ${layer}`,
        resolutionRule: SoundConcurrencyRule.StopOldest,
        priority: 2,
    });
}

/** Other players' close shots' `layer`: six voices and one each 0.05 s,
 *  across both guns, the farthest cut first, so a crowd's volley stays a
 *  few voices. */
function defineHeardLayer(layer: string) {
    return defineSoundConcurrency({
        name: `heard shot ${layer}`,
        maxCount: 6,
        cooldownSeconds: 0.05,
    });
}

const ownLayers: LayerConcurrencies = [
    defineOwnLayer("report"),
    defineOwnLayer("boom"),
    defineOwnLayer("tail"),
];
const heardLayers: LayerConcurrencies = [
    defineHeardLayer("report"),
    defineHeardLayer("boom"),
    defineHeardLayer("tail"),
];

/** One layer of a shot: its takes, a play drawing one never the last,
 *  and the level and pitch round which each play is drawn. */
interface ShotLayer {
    takes: readonly string[];
    volume: number;
    pitch: number;
}

/** A gun's shot: the close report, the boom under it and a tail for each
 *  place. */
interface ShotLayers {
    report: ShotLayer;
    boom: ShotLayer;
    tails: Record<ShotAcoustics, ShotLayer>;
}

/** Each layer's level strays this far either way in decibels, and its
 *  pitch this share, drawn apart for each layer, so a run of shots never
 *  repeats one mix of its takes. */
const layerDecibels = 1;
const layerPitchSpread = 0.03;

const revolverReports = [
    revolverReport1,
    revolverReport2,
    revolverReport3,
    revolverReport4,
];
const rifleReports = [rifleReport1, rifleReport2, rifleReport3];
const booms = [gunBoom1, gunBoom2, gunBoom3];
const openTails = [tailOpen1, tailOpen2, tailOpen3];
const forestTails = [tailForest1, tailForest2, tailForest3];

/** The tails of a gun whose tail plays at `volume` and `pitch`. */
function createTails(volume: number, pitch: number) {
    return {
        [ShotAcoustics.Open]: { takes: openTails, volume, pitch },
        [ShotAcoustics.Forest]: { takes: forestTails, volume, pitch },
    };
}

//  Mixed against Hunt: Showdown's revolvers and Arc Raiders' Anvil from
//  gameplay video. The boom holds the report within
//  5 dB for its first 100 ms, and the tail falls 20 dB by about 1.2 s.
//  The revolver's report is a crack over a body, which rises in 3 ms and
//  stays its shot's loudest moment over the boom; its shot sits under 1 dB
//  quieter than the rifle's and carries 1 dB more under 200 Hz.
//  Starting values for the play check.
const shotLayers = keyByWeapon<ShotLayers>({
    [GunFamily.Revolver]: {
        report: { takes: revolverReports, volume: 0.85, pitch: 1 },
        boom: { takes: booms, volume: 0.21, pitch: 1 },
        tails: createTails(0.13, 0.96),
    },
    //  Lower and longer than the revolver: its boom and tail slowed.
    [GunFamily.Rifle]: {
        report: { takes: rifleReports, volume: 0.5, pitch: 1 },
        boom: { takes: booms, volume: 0.19, pitch: 0.95 },
        tails: createTails(0.14, 0.92),
    },
});

/** The layers `gun`'s shot plays where the zones name `acoustics`: its
 *  report, its boom and its tail, the open country's where they name none
 *  it has a tail for. */
function readLayers(
    gun: WeaponId,
    acoustics: string | null,
): readonly [ShotLayer, ShotLayer, ShotLayer] {
    const { report, boom, tails } = shotLayers[gun];
    const tail =
        acoustics === ShotAcoustics.Forest
            ? tails[ShotAcoustics.Forest]
            : tails[ShotAcoustics.Open];
    return [report, boom, tail];
}

/** `layer` played once, its level and pitch drawn round its own, in
 *  `concurrency`. */
function playLayer(
    layer: ShotLayer,
    concurrency: SoundConcurrency,
    play: GunSoundPlayOptions = {},
) {
    const volume = layer.volume * (play.volume ?? 1);
    const pitch = layer.pitch * (play.pitch ?? 1);
    const spread = 10 ** (layerDecibels / 20);
    playSound(layer.takes, {
        volume: [volume / spread, volume * spread],
        pitch: [pitch * (1 - layerPitchSpread), pitch * (1 + layerPitchSpread)],
        concurrency,
        ...(play.position && {
            position: play.position,
            minDistance: play.minDistance,
            maxDistance: play.maxDistance,
        }),
    });
}

/** Plays the player's own shot of `gun`, heard the same everywhere, its
 *  tail the one for `acoustics`, what `findAcoustics` reads where the
 *  player stands. Silent before the player's first input. */
export function playShot(gun: WeaponId, acoustics: string | null) {
    playLayers(readLayers(gun, acoustics), ownLayers);
}

/** Plays a shot's `layers`, each in its own of `concurrencies`. */
function playLayers(
    [report, boom, tail]: readonly [ShotLayer, ShotLayer, ShotLayer],
    concurrencies: LayerConcurrencies,
    play: GunSoundPlayOptions = {},
) {
    playLayer(report, concurrencies[0], play);
    playLayer(boom, concurrencies[1], play);
    playLayer(tail, concurrencies[2], play);
}

//  Loaded under the loading screen, so the first shot is not late.
for (const { url } of Object.values(recipes))
    preloadSound(url, { placed: true });
for (const { report, boom, tails } of Object.values(shotLayers))
    for (const layer of [report, boom, ...Object.values(tails)])
        preloadSound(layer.takes, { placed: true });

/** Seconds into `bolt-close.mp3` its bolt locks, the handle turned down:
 *  the file's last click. */
export const boltCloseLockSeconds = 0.3;

/** The rifle's rechamber, in seconds after the shot: the bolt opens as
 *  its stroke starts, and its lock lands as the stroke ends. */
export const rechamberSounds = [
    { sound: GunSound.BoltOpen, atSeconds: bolt.startSeconds },
    {
        sound: GunSound.BoltClose,
        atSeconds:
            bolt.startSeconds + bolt.strokeSeconds - boltCloseLockSeconds,
    },
] as const;

/** When a rifle reload's bolt locks, on the page's clock, as the drawn
 *  bolt locks home: `action` is the reload's clip, `endsAt` when its last
 *  round goes in, and `speed` the rate the tier plays the clip at. */
export function readBoltLockAt(action: string, endsAt: number, speed = 1) {
    return endsAt - readReloadBoltLockLead(action) / speed;
}

/** A gun's action at a reload: its open, its close, whether the close
 *  plays ahead of the reload's end, and the cases it throws out once open,
 *  which `readEjectSeconds` times. */
interface ReloadSounds {
    open: GunSound;
    close: GunSound;
    closesAhead: boolean;
    eject?: GunSound;
}

/** Each gun's action opening for a reload and closing after it: the
 *  revolver's top-break, which throws its cases out as it swings open and
 *  snaps shut as the reload ends, and the rifle's bolt, whose lock
 *  `closesAhead` of the reload's end, as its clip runs the bolt home. */
export const reloadSounds = keyByWeapon<ReloadSounds>({
    [GunFamily.Revolver]: {
        open: GunSound.HingeOpen,
        close: GunSound.HingeClose,
        closesAhead: false,
        eject: GunSound.Eject,
    },
    [GunFamily.Rifle]: {
        open: GunSound.BoltOpen,
        close: GunSound.BoltLock,
        closesAhead: true,
    },
});

/** Seconds after `gun`'s reload starts that its action throws the cases
 *  out, as its clip at `speed` throws the ones the page draws, or null
 *  for a gun that throws none. */
export function readEjectSeconds(gun: WeaponId, speed = 1) {
    return reloadSounds[gun].eject ? revolverCasesSeconds / speed : null;
}

/** The sound an empty gun's hammer makes as it falls. */
export const drySounds = keyByWeapon<GunSound>({
    [GunFamily.Revolver]: GunSound.RevolverDry,
    [GunFamily.Rifle]: GunSound.Dry,
});

/** The sound a round makes going into each gun. */
export const roundSounds = keyByWeapon<GunSound>({
    [GunFamily.Revolver]: GunSound.RevolverRound,
    [GunFamily.Rifle]: GunSound.Round,
});

/** A sound a shot or a reload sets going, seconds after it. */
export interface CycleSound {
    sound: GunSound;
    atSeconds: number;
}

/** What `gun`'s action sounds between one shot and the next: the rifle's
 *  bolt at the rate its tier plays the rechamber, none for the single
 *  shot, whose bolt works in its reload, and a single action's hammer as
 *  the thumb draws it back. */
export function readCycleSounds(gun: WeaponId): readonly CycleSound[] {
    const { family, cock } = weaponData[gun];
    if (family === GunFamily.Rifle) {
        const cycle = readCyclePlay(gun);
        if (!cycle) return [];
        //  The open plays from the stroke's start; the lock's sample leads
        //  its lock by its own seconds, whatever the rate.
        return [
            {
                sound: GunSound.BoltOpen,
                atSeconds: bolt.startSeconds / cycle.speed,
            },
            {
                sound: GunSound.BoltClose,
                atSeconds:
                    (bolt.startSeconds + bolt.strokeSeconds) / cycle.speed -
                    boltCloseLockSeconds,
            },
        ];
    }
    if (cock)
        return [{ sound: GunSound.HammerCock, atSeconds: cock.startSeconds }];
    return [];
}

/** The file `sound` plays. */
export function readGunSoundUrl(sound: GunSound) {
    return recipes[sound].url;
}

/** How one play differs from its recipe. */
interface GunSoundPlayOptions {
    /** Times the recipe's volume. */
    volume?: number;
    /** Times the recipe's pitch. */
    pitch?: number;
    position?: Vector3Like;
    minDistance?: number;
    maxDistance?: number;
    /** Seconds before it starts, which the engine waits on the audio
     *  clock. */
    delaySeconds?: number;
}

/** Plays `sound` once, a little higher or lower each time so a run of
 *  shots never repeats one sample, inside its concurrency's rest. Silent
 *  before the player's first input, as the browser holds audio until
 *  then. */
export function playGunSound(sound: GunSound, play: GunSoundPlayOptions = {}) {
    const { url, volume, pitch, spread, concurrency } = recipes[sound];
    const centre = pitch * (play.pitch ?? 1);
    playSound(url, {
        pitch: [centre * (1 - spread), centre * (1 + spread)],
        volume: volume * (play.volume ?? 1),
        ...(concurrency && { concurrency }),
        ...(play.delaySeconds && { delaySeconds: play.delaySeconds }),
        ...(play.position && {
            position: play.position,
            minDistance: play.minDistance,
            maxDistance: play.maxDistance,
        }),
    });
}

/** How another player's shot carries: its layers close by, fading out
 *  by `nearMetres`, and its echo, which the engine raises over `echoRise`
 *  and silences at `reachMetres`. */
interface HeardShot {
    nearMetres: number;
    farPitch: number;
    reachMetres: number;
}

/** Metres within which a heard shot's layers play whole. */
const reportFullMetres = 3;
/** Metres over which a heard shot's echo rises, silent nearer, whole
 *  past. */
const echoRise: readonly [start: number, end: number] = [15, 60];

//  A gun is heard well past where it is seen, as in Hunt: Showdown and
//  Arc Raiders, whose guns carry hundreds of metres (from memory).
const heardShots = keyByWeapon<HeardShot>({
    [GunFamily.Revolver]: { nearMetres: 60, farPitch: 1.15, reachMetres: 400 },
    [GunFamily.Rifle]: { nearMetres: 90, farPitch: 0.92, reachMetres: 700 },
});

/** Plays another player's shot of `gun` from `muzzle`, as heard from
 *  `listener` where the zones name `acoustics`: its layers near, its echo
 *  rising with distance, and nothing past its reach. */
export function playHeardShot(
    gun: WeaponId,
    muzzle: Vector3Like,
    listener: Vector3Like,
    acoustics: string | null,
) {
    const heard = heardShots[gun];
    const metres = Math.hypot(
        muzzle.x - listener.x,
        muzzle.y - listener.y,
        muzzle.z - listener.z,
    );
    if (metres >= heard.reachMetres) return;
    const position = { x: muzzle.x, y: muzzle.y, z: muzzle.z };
    //  The panner fades the layers out by their distance.
    if (metres < heard.nearMetres)
        playLayers(readLayers(gun, acoustics), heardLayers, {
            position,
            minDistance: reportFullMetres,
            maxDistance: heard.nearMetres,
        });
    //  An echo the engine would silence takes no cooldown from a far one.
    if (metres <= echoRise[0]) return;
    const { url, volume, spread, concurrency } = recipes[GunSound.FarShot];
    const pitch = heard.farPitch;
    playSound(url, {
        position,
        minDistance: echoRise[1],
        maxDistance: heard.reachMetres,
        fadeInDistance: echoRise,
        volume,
        pitch: [pitch * (1 - spread), pitch * (1 + spread)],
        concurrency,
    });
}

/** When each gun's last shot left the page, on the clock the engine's hit
 *  marker reads, `performance.now()` in seconds; null for a shot sent
 *  alone, whose hit waits from the step's word rather than the send. */
const shotsLeft = new Map<WeaponId, number | null>();

/** Notes that the player's own shot of `gun` left the page at `sentAt`,
 *  in `performance.now()` seconds, or null alone, which `playKillCue`
 *  times the kill from. */
export function noteShotLeft(gun: WeaponId, sentAt: number | null) {
    shotsLeft.set(gun, sentAt);
}

/** Seconds the kill's burst follows its shot's hit, so the two land as
 *  two in the ear: `ember-hit` peaks 20 ms in and has fallen 18 dB by
 *  60 ms (ffmpeg, 10 ms windows), where the burst starts. The play check
 *  tunes it. */
export const killAfterHitSeconds = 0.06;

/** The clock a kill's cue keeps, `performance.now()` in seconds, which the
 *  engine's hit marker reads too. */
export function readCueSeconds() {
    return performance.now() / 1000;
}

/** When the player's own kill sounds, for a hit of `weapon`, on
 *  `readCueSeconds`' clock: a shot's after that shot's hit, as the
 *  engine's hit marker times it, a blow's at once, which no report rings
 *  under. The marker waits a gun's hit from the shot's send in a room, and
 *  from the word itself alone. A shot's kill is its gun's last shot's, as
 *  a page's round trip is shorter than a cycle, and a later send only
 *  waits it longer. */
export function readKillCueSeconds(weapon: string | null) {
    const now = readCueSeconds();
    if (weapon === null || !isGunId(weapon)) return now;
    const hitWait = gunMarks[HitMark.Kill].soundDelaySeconds;
    const sentAt = shotsLeft.get(weapon) ?? null;
    const hitAt =
        sentAt === null ? now + hitWait : Math.max(now, sentAt + hitWait);
    return hitAt + killAfterHitSeconds;
}

/** Plays the player's own kill once, for a hit of `weapon`, at
 *  `readKillCueSeconds`' moment, on the audio's own clock. The herd plays
 *  a kill it draws on the frame its ash bursts, with `playGunSound`, so
 *  the two land together; this is for a kill whose look starts at once. */
export function playKillCue(weapon: string | null) {
    const delaySeconds = readKillCueSeconds(weapon) - readCueSeconds();
    playGunSound(
        GunSound.Kill,
        delaySeconds > 0 ? { delaySeconds } : undefined,
    );
}

/** Seconds after a reload starts that each of `gun`'s rounds goes in,
 *  `rounds` of them with `loaded` already in, as the firer's hand puts them
 *  in: a speedloader's cylinder and a clip into an empty rifle at once,
 *  else one each `roundSeconds`. */
function readRoundSeconds(gun: WeaponId, loaded: number, rounds: number) {
    const kind = weaponData[gun].rounds;
    if (kind.load === LoadKind.Speedloader) return [kind.loaderSeconds];
    if (kind.load === LoadKind.Clip && loaded === 0) return [kind.clipSeconds];
    return Array.from(
        { length: rounds },
        (_, index) => kind.roundSeconds * (index + 1),
    );
}

/** What `gun`'s reload of `rounds` rounds, with `loaded` already in,
 *  sounds, seconds after it starts, as the firer's own trigger plays it:
 *  the action opening, the cases thrown out, each round going in, and the
 *  close, the top-break's as the last round goes in and the bolt's lock
 *  ahead of it as the clip runs it home. */
export function readReloadCues(
    gun: WeaponId,
    loaded: number,
    rounds: number,
): readonly CycleSound[] {
    const action = reloadSounds[gun];
    const play = readReloadPlay(gun, loaded, rounds);
    if (rounds <= 0) return [];
    const roundSeconds = readRoundSeconds(gun, loaded, rounds);
    const endsAt = roundSeconds[roundSeconds.length - 1] ?? 0;
    const isClip =
        weaponData[gun].rounds.load === LoadKind.Clip && loaded === 0;
    const eject = readEjectSeconds(gun, play.speed);
    const cues: CycleSound[] = [
        { sound: action.open, atSeconds: 0 },
        ...(action.eject && eject !== null
            ? [{ sound: action.eject, atSeconds: eject }]
            : []),
        ...roundSeconds.map((atSeconds) => ({
            sound: roundSounds[gun],
            atSeconds,
        })),
        {
            sound: action.close,
            atSeconds: action.closesAhead
                ? readBoltLockAt(
                      gunClip(gun, isClip ? GunAction.Reload : GunAction.TopUp),
                      endsAt,
                      play.speed,
                  )
                : endsAt,
        },
    ];
    return cues.sort((one, other) => one.atSeconds - other.atSeconds);
}

/** The rounds `gun` held as the room's `clip` of its reload started, as
 *  far as the clip tells: a top-up goes into a gun that holds a round, a
 *  clip into an empty one, and a hand reload's play needs no more. */
export function readClipLoaded(gun: WeaponId, clip: string) {
    return clip === gunClip(gun, GunAction.TopUp) ? 1 : 0;
}

/** Seconds since another player's reload of `gun` began on their page,
 *  `clipSeconds` into `clip`, the reload or top-up the room plays on
 *  their body, which loads `rounds`; null for a clip no reload plays. */
export function readReloadSeconds(
    gun: WeaponId,
    clip: string,
    clipSeconds: number,
    rounds: number,
) {
    const play = readReloadPlay(gun, readClipLoaded(gun, clip), rounds);
    if (play.clip !== clip) return null;
    return (clipSeconds - play.start) / (play.speed ?? 1);
}

/** What a page keeps between frames of another player's reload: the room's
 *  play it last heard, how far into it, and that play's cues. */
export interface ReloadListen {
    play: number | null;
    seconds: number;
    cues: readonly CycleSound[];
    cuesOf: number | null;
    /** The gun whose reload `cuesOf` is, which its clip's mark plays the
     *  end of even after a switch. */
    gun: WeaponId | null;
    /** The play's weight last frame, and whether it has begun to fade
     *  back, past which it sounds nothing. */
    weight: number;
    isFading: boolean;
}

export const createReloadListen = (): ReloadListen => ({
    play: null,
    seconds: 0,
    cues: [],
    cuesOf: null,
    gun: null,
    weight: 0,
    isFading: false,
});

/** A frame of a character's gun as a page draws it: whether it is the
 *  page's own player's, the gun, the clip its body plays on the upper
 *  slot and the room's play of it, null for none, the seconds into the
 *  clip, the rounds the room says the reload loads, the play's weight, and
 *  whether the gun is first placed this frame. */
export interface HeldReloadFrame {
    isLocal: boolean;
    gun: WeaponId;
    clip: string | null;
    play: number | null;
    clipSeconds: number;
    rounds: number;
    weight: number;
    isFirstFrame: boolean;
}

/** The cues of another player's reload their body crossed this frame, as
 *  their own trigger times them, short of those at its clip's end, which
 *  `hearReloadEnd` plays on the clip's mark; none for the page's own
 *  player, whose trigger plays them, nor outside a reload's play, nor once
 *  the play fades back, as a fire press or a put-away stops it, whose clock
 *  the body runs on through the fade. */
export function hearHeldReload(
    listen: ReloadListen,
    {
        isLocal,
        gun,
        clip,
        play,
        clipSeconds,
        rounds,
        weight,
        isFirstFrame,
    }: HeldReloadFrame,
): readonly CycleSound[] {
    if (isLocal || clip === null || play === null) return [];
    const seconds = readReloadSeconds(gun, clip, clipSeconds, rounds);
    if (seconds === null) return [];
    if (listen.cuesOf !== play) {
        listen.cuesOf = play;
        listen.gun = gun;
        listen.cues = readReloadCues(gun, readClipLoaded(gun, clip), rounds);
        listen.weight = 0;
        listen.isFading = false;
    }
    if (weight < listen.weight) listen.isFading = true;
    listen.weight = weight;
    const heard = hearReload(listen, listen.cues, {
        play,
        seconds,
        isFirstFrame,
    });
    if (listen.isFading) return [];
    const endsAt = readEndSeconds(listen.cues);
    return heard.filter(({ atSeconds }) => atSeconds < endsAt);
}

/** Seconds into a reload its clip ends: its last cue's. */
function readEndSeconds(cues: readonly CycleSound[]) {
    return cues[cues.length - 1]?.atSeconds ?? 0;
}

/** The cues at the end of another player's reload, `clip`, which loads
 *  `rounds`: its last round and the top-break's close, played as the clip
 *  reaches its `loaded` mark, which the engine raises only for a play that
 *  ran to it, a fire press's cut never. None for the page's own player,
 *  nor for a clip no reload of `gun` plays. */
export function hearReloadEnd({
    isLocal,
    gun,
    clip,
    rounds,
}: {
    isLocal: boolean;
    gun: WeaponId;
    clip: string;
    rounds: number;
}): readonly CycleSound[] {
    if (isLocal) return [];
    const loaded = readClipLoaded(gun, clip);
    if (readReloadPlay(gun, loaded, rounds).clip !== clip) return [];
    const cues = readReloadCues(gun, loaded, rounds);
    const endsAt = readEndSeconds(cues);
    return cues.filter(({ atSeconds }) => atSeconds >= endsAt);
}

/** Seconds a cue may be late and still play, as the engine still starts a
 *  wait that ends under a quarter of a second late. */
const heardLateSeconds = 0.25;

/** The cues of another player's reload `play` that its body crossed since
 *  the last frame, now `seconds` into it: a new play's from its start, or
 *  from a quarter of a second back where the page first sees it late, and
 *  none it passed on the first frame the gun is placed. */
export function hearReload(
    listen: ReloadListen,
    cues: readonly CycleSound[],
    {
        play,
        seconds,
        isFirstFrame,
    }: { play: number; seconds: number; isFirstFrame: boolean },
) {
    let from = listen.seconds;
    if (play !== listen.play)
        from = isFirstFrame ? seconds : seconds - heardLateSeconds;
    listen.play = play;
    listen.seconds = seconds;
    return cues.filter(
        ({ atSeconds }) => atSeconds > from && atSeconds <= seconds,
    );
}

//  Hunt: Showdown's reloads and bolts carry some 20 to 30 m to a listener
//  who knows to listen, and Arc Raiders' reload a little less (from
//  memory): a mechanism is heard across a clearing, never across a valley
//  as a shot is. An estimate for the play check.
/** Metres within which another player's mechanism plays whole, and past
 *  which it is silent. */
export const heardMechanismMetres = { whole: 2, silent: 25 } as const;

/** Plays another player's mechanism `sound` once from `at`, their gun,
 *  `delaySeconds` from now. */
export function playHeardMechanism(
    sound: GunSound,
    at: Vector3Like,
    delaySeconds = 0,
) {
    playGunSound(sound, {
        position: { x: at.x, y: at.y, z: at.z },
        minDistance: heardMechanismMetres.whole,
        maxDistance: heardMechanismMetres.silent,
        delaySeconds,
    });
}

/** Plays another player's `gun` cycling after their shot from `at`: the
 *  rifle's bolt and a single action's hammer, as the firer hears them. */
export function playHeardCycle(gun: WeaponId, at: Vector3Like) {
    for (const { sound, atSeconds } of readCycleSounds(gun))
        playHeardMechanism(sound, at, atSeconds);
}

/** The end of another player's reload `play` of `clip`, as its clip's
 *  `loaded` mark reaches the page: that of the gun the play was heard for,
 *  whatever the page shows now, `shown` where it heard none, loading
 *  `rounds` or a full magazine where the room named none. */
export function hearReloadMark(
    listen: ReloadListen,
    {
        isLocal,
        shown,
        clip,
        play,
        rounds,
    }: {
        isLocal: boolean;
        shown: WeaponId | null;
        clip: string;
        play: number;
        rounds: number | undefined;
    },
): readonly CycleSound[] {
    const gun = listen.cuesOf === play ? listen.gun : shown;
    if (gun === null) return [];
    return hearReloadEnd({
        isLocal,
        gun,
        clip,
        rounds: rounds ?? weaponData[gun].rounds.magazine,
    });
}
