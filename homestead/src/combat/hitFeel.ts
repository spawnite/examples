//  Every number that makes a hit land, in one place, so the devtools' Hit
//  feel panel tunes them live: the research's section 2 values, mirrored
//  from Hades (the rhythm and the knock-away), Dead Cells (the kill's beat)
//  and Nuclear Throne (the layers: flash, pause, sound, spark, kick). The
//  panel writes these objects in place, and the steps and views read them
//  each time, so a change lands on the next hit.

/** How long each hit holds the swinger and the struck still, in seconds,
 *  and how far and how fast it knocks the struck away, in metres and
 *  seconds. */
export const hitFeel = {
    /** Seconds a light cut's hit holds: one frame, as Nuclear
     *  Throne's 10 to 20 ms. Pauses are whole
     *  steps at the world's 60 a second. */
    lightPauseSeconds: 1 / 60,
    /** Seconds a heavy cut's hit holds: three frames. */
    heavyPauseSeconds: 3 / 60,
    /** Seconds a killing hit holds, as Dead Cells holds a critical. */
    killPauseSeconds: 6 / 60,
    /** Seconds a blow on the player holds the player and the blow. */
    hurtPauseSeconds: 3 / 60,
    /** Metres a light hit knocks a monster along the swing's aim. */
    lightKnockback: 0.2,
    /** Seconds the light knockback takes. */
    lightKnockbackSeconds: 0.1,
    /** Metres a heavy cut knocks a monster along its aim, as Hades'
     *  knock-away. */
    heavyKnockback: 0.6,
    /** Seconds a heavy cut's knockback takes. */
    heavyKnockbackSeconds: 0.16,
    /** Seconds the struck body shows white: two frames, as Nuclear
     *  Throne's one white frame at 30 fps. */
    flashSeconds: 2 / 60,
    /** Shares of a hit's sparks, chips and dust and of its white flash
     *  that a staff's shot keeps, since its own drawn impact leads: Hades'
     *  and Dead Cells' spell hits burst in their own art over the struck
     *  (from memory). The sword's keep the whole. */
    staffParticleShare: 0.3,
    staffFlashShare: 0.5,
    /** The struck body's flash colour: white for the sword, and a dim
     *  violet under a staff's shot, below its drawn impact's white. */
    flashColor: "#ffffff",
    staffFlashColor: "#a596d4",
    /** The camera's kick on a heavy cut, 0 to 1 of a whole shake, which the
     *  camera squares: 0.5 moves a quarter of its 4 texels. */
    heavyShake: 0.5,
    /** The camera's kick on a kill, 0 to 1 of a whole shake. */
    killShake: 0.7,
    /** The camera's kick on a light cut's hit, under
     *  `hitEffects.lightShake`: 0.35 moves half a texel. */
    lightShake: 0.35,
    /** Shake the camera loses a second: 5 settles a heavy cut's half shake
     *  in 100 ms, where the engine's 1.5 takes a third of a second. */
    shakeRecovery: 5,
    /** Seconds the slash's crescent shows after contact. */
    slashSeconds: 0.12,
    /** How bright the slash's leading edge draws, over 1 so the bloom
     *  takes it. */
    slashGlow: 1.6,
    /** Seconds a heavy cut's crescent shows, and how bright it draws:
     *  the finisher's slash outlasts and outshines the first two. Reduce
     *  effects draws it at `slashGlow`. */
    heavySlashSeconds: 0.22,
    heavySlashGlow: 2.6,
    /** How much brighter each swing after a string's first draws its
     *  slash, for up to `slashGrowthPlaces` swings: brighter, not larger,
     *  so every slash stays on the blade. */
    slashGrowthGlow: 0.06,
    slashGrowthPlaces: 4,
    /** Seconds between two swings' starts that keep them one string. */
    slashStringSeconds: 0.7,
    /** How much brighter a slash draws once it lands, and the brightest
     *  any slash draws, so a landed finisher late in a string never washes
     *  out what it struck. */
    hitSlashGlow: 1.25,
    maxSlashGlow: 3,
    /** Metres the waiting Gate Root keeps its reach while another attacks:
     *  about two of its bodies off the attacker. */
    waitReach: 2.9,
};

/** Each effect on or off, so a recording shows the fight with one off and
 *  on. The light hits' shake starts off, as Hades shakes only its heavy
 *  hits (from memory). */
export const hitEffects = {
    pause: true,
    sound: true,
    flash: true,
    /** The flash under a staff's shot, off so its drawn impact leads. */
    staffFlash: false,
    knockback: true,
    slash: true,
    spark: true,
    shake: true,
    lightShake: false,
    damageNumbers: true,
};

/** The run's leg rate against its stride's, which the devtools' Run row
 *  tunes: 0.8 plays the run's cycle at 0.8 of the rate its drawn stride
 *  gives at the body's speed, so the feet carry 0.8 of the ground and
 *  slide over the rest. A tuning aid, off the player's path. */
export const runFeel = { cadence: 1 };

/** The pause a swing's hit takes: the kill's where it kills, else the
 *  heavy one or the light one, and none with the pause off. */
export function readHitPause(isHeavy: boolean, isKill: boolean): number {
    if (!hitEffects.pause) return 0;
    if (isKill) return hitFeel.killPauseSeconds;
    return isHeavy ? hitFeel.heavyPauseSeconds : hitFeel.lightPauseSeconds;
}

/** The dust puff's own count, which a staff's shot takes its share of. */
export const dustPuffCount = 6;

/** `count` of a hit's particles, a staff's shot its share. */
export const readStaffShare = (count: number, isStaffShot: boolean) =>
    isStaffShot ? Math.round(count * hitFeel.staffParticleShare) : count;

/** The sparks a hit throws: a heavy's or a kill's more, and a staff's
 *  shot its share. */
export const readSparkCount = (isHeavy: boolean, isStaffShot: boolean) =>
    readStaffShare(isHeavy ? 16 : 9, isStaffShot);

/** Whether the struck body flashes: the sword's hits, and a staff's shot
 *  only with its own switch on. */
export const isFlashShown = (isStaffShot: boolean) =>
    hitEffects.flash && (!isStaffShot || hitEffects.staffFlash);

/** The slash's looks, one drawn strip each. */
export const slashVariantCount = 3;

/** The look the `count`th swing's slash takes, in turn, so no two in a
 *  row look alike and a predicted swing and its re-run agree. */
export const readSlashVariant = (count: number) =>
    ((count % slashVariantCount) + slashVariantCount) % slashVariantCount;

/** A swing's place in its string: one on from the last swing's place
 *  where it started `sinceLastSeconds` after it, else 0, a new string. */
export const readSlashPlace = (place: number, sinceLastSeconds: number) =>
    sinceLastSeconds < hitFeel.slashStringSeconds ? place + 1 : 0;

/** How bright a slash draws at its string's `place`. */
export function readSlashGlow(place: number) {
    return (
        1 + Math.min(place, hitFeel.slashGrowthPlaces) * hitFeel.slashGrowthGlow
    );
}

/** Seconds the struck body flashes, a staff's shot its share. */
export const readFlashSeconds = (isStaffShot: boolean) =>
    hitFeel.flashSeconds * (isStaffShot ? hitFeel.staffFlashShare : 1);

/** The struck body's flash colour, a staff's shot's the dimmer. */
export const readFlashColor = (isStaffShot: boolean) =>
    isStaffShot ? hitFeel.staffFlashColor : hitFeel.flashColor;

/** `seconds` less a step's `deltaSeconds`, never below 0, and 0 where only
 *  the rounding of whole steps is left, so a pause of three steps takes
 *  three. */
export const countDown = (seconds: number, deltaSeconds: number) => {
    const left = seconds - deltaSeconds;
    return left < 1e-6 ? 0 : left;
};

//  Rootcleaver mirrors Lost Ark's first Strike Wave (Amazon Games' Warrior
//  preview, 2021-07-07): a fissure run forward from the strike. The
//  rules are the research's section 7. The staging is the brief's: the
//  game's flashiest beat, inside the comfort limits of its section 6.
/** Rootcleaver's rules and staging, in metres and seconds. */
export const cleaveFeel = {
    /** Seconds from the press to the strike: the blade lifts and gathers. */
    windupSeconds: 0.2,
    /** Metres the fissure runs from the feet, short of a wall or a drop. */
    laneLength: 4.5,
    /** Metres across the lane. */
    laneWidth: 1.4,
    /** Seconds the fissure's front takes down the whole lane. */
    frontSeconds: 0.16,
    /** Seconds from the press to the player's control, less the pause. */
    controlSeconds: 0.4,
    /** Seconds before the next, from the strike, a miss included. */
    cooldownSeconds: 4,
    /** Damage to each Gate Root crossed: two sword hits' worth. */
    damage: 6,
    /** Seconds before a swing's end or a landing a press is kept. */
    bufferSeconds: 0.1,
    /** Seconds the strike holds: eight frames, the longest in the game. */
    pauseSeconds: 8 / 60,
    /** Metres a Gate Root is knocked off the line, to its own side. */
    knockback: 1.1,
    /** Seconds the knock takes. */
    knockbackSeconds: 0.2,
    /** Seconds a struck Gate Root holds still before it is knocked. */
    rootPauseSeconds: 3 / 60,
    /** The camera's kick at the strike, 0 to 1 of a whole shake: under
     *  the kill's 0.7. */
    shake: 0.6,
    /** How bright the scene round the character dims at the gather's
     *  peak: 0 none, 1 black. */
    dim: 0.22,
    /** Metres round the character the dim reaches. */
    dimRadius: 4,
    /** The strike's flash, in candela, and its reach in metres: the
     *  brightest light in the game, reaching the bodies and props round
     *  the blade, never the whole screen. */
    flashIntensity: 45,
    flashDistance: 6,
    /** Seconds the flash holds at full, then fades over. */
    flashHoldSeconds: 0.04,
    flashSeconds: 0.14,
    /** How bright the blade's core flares at the strike, over 1 for the
     *  bloom, and its metres across. */
    coreGlow: 4,
    coreSize: 1.2,
    /** Metres the strike's ring runs out along the ground, and its
     *  seconds. */
    ringRadius: 3,
    ringSeconds: 0.25,
    /** The light that runs with the fissure's front, in candela. */
    frontLightIntensity: 18,
    frontLightDistance: 3.5,
    /** Metres across the front's bright head, and how bright it burns. */
    headSize: 1,
    headGlow: 4,
    /** Seconds the crack behind the front stays white-gold, then turns to
     *  ember, before it cools to dark. */
    hotSeconds: 0.06,
    emberSeconds: 0.5,
    /** Seconds the crack's glow cools from bright to dark. */
    coolSeconds: 1.8,
    /** How bright the crack glows at its hottest, over 1 for the bloom. */
    crackGlow: 3,
    /** Metres across the soft glow the crack throws on the ground. */
    bandWidth: 1.1,
    /** The glow band's brightest opacity, at the front's run. */
    bandGlow: 0.7,
    /** Metres slabs heave up along the fissure: their tops reach about
     *  half the adventurer's height. */
    slabHeave: 0.6,
    /** Seconds a slab takes to heave, tilt and fall back. */
    slabSeconds: 0.55,
    /** Seconds the slabs farthest off the line rise behind the front. */
    slabLag: 0.08,
    /** Metres round the seam the gather parts the grass, so its line
     *  shows in tall grass. */
    seamClearRadius: 0.35,
};

/** Each of Rootcleaver's effects on or off. */
export const cleaveEffects = {
    sound: true,
    glow: true,
    motes: true,
    dim: true,
    seam: true,
    seamClearing: true,
    flash: true,
    ring: true,
    sparks: true,
    kick: true,
    crack: true,
    head: true,
    slabs: true,
    debris: true,
    frontLight: true,
    embers: true,
};

/** Each of the marks' layer 7 effects on or off: the painted variants,
 *  the build-up's growth and shade, the fissure's lips, the stream's rings
 *  and the swath a fissure mows. */
export const markEffects = {
    variants: true,
    wear: true,
    lips: true,
    rings: true,
    swath: true,
};

/** The player's Reduce effects setting: off by default, and taken as on
 *  under the engine's Reduced motion. It takes the dim, the camera's kick,
 *  the travelling light and the sparks thrown up, and tones the strike's
 *  flash and core down. */
export const effectSettings = { isReduced: false };
