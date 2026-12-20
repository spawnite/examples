import {
    addSpeedModifier,
    addTrait,
    cosine,
    createQuery,
    defineSpeedModifier,
    definePlugin,
    defineSystem,
    defineTrait,
    GamepadStick,
    measureLength,
    playClip,
    Phase,
    readInput,
    readTrait,
    sine,
    TransformTrait,
    turnTo,
    vector2Input,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { ClipLoopMode, defineSpriteSheet } from "@spawnite/engine/2d";
import adventurerData from "@spawnite/assets/sprites/characters/character-adventurer.json";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { ComboTrait, comboTuning, readComboLevel } from "./combo";
import {
    fireBoltTuning,
    fireProjectile,
    isLaunchBlocked,
    ProjectileName,
    projectileKinds,
    projectiles,
} from "./projectiles";
import {
    type GroundPoint,
    HurtTrait,
    isAttackPressed,
    isHurtOrDown,
    readMoveWay,
    readPressAim,
    swordplay,
    type SwordState,
    SwordTrait,
} from "./swordplay";
import { readSkillPress, SkillName } from "./skillHits";
import { aimAtCursor, aimAtPicked, findPickedMonster } from "./mouseGuide";
import { WeaponName, WeaponTrait, weapons } from "./weapons";

//  The staff, the second weapon. Its left button is a bolt of energy in a
//  three-beat rhythm, two bolts and a larger one that pierces, as Hades
//  II's Witch's Staff weights its third strike and Enter the Gungeon's
//  Finished Gun its last shot (the staff research, 2026-12-06). Its right
//  button is an orb that bursts where it lands, tapped or held to charge,
//  as the Witch's Staff's Omega Special and Risk of Rain 2's Charged
//  Nano-Bomb are. Every cast aims itself at the nearest monster in its
//  range, in any direction, as Vampire Survivors' wands and Brotato's
//  ranged weapons pick their target (from memory); with none in range it
//  goes the way the adventurer moves or faces, as the sword does.

/** Each cast of the staff, by name. */
export enum CastName {
    Bolt = "bolt",
    GreatBolt = "great-bolt",
    Orb = "orb",
    ChargedOrb = "charged-orb",
    FireBolt = "fire-bolt",
}

/** One cast: its projectile and its phases. */
export interface StaffCast {
    name: CastName;
    projectile: ProjectileName;
    /** From the press to the release at the drawn pace: the cast pose. */
    windupSeconds: number;
    /** From the release until the next cast may start: the recoil. */
    recoverySeconds: number;
    /** The combo's finisher: its level at 5, 10 and 15 stacks grows its
     *  burst and colours it, as the sword's heavy moves are. */
    isFinisher?: boolean;
    /** Its skill's numbers, whose damage stands for the projectile's. */
    tuning?: { damage: number };
    /** The body's row it plays, the way the body faces, whose release
     *  frame starts at the wind-up. */
    clip: StaffClip;
}

/** The body's cast rows, by clip: the upright cast, the staff's butt on
 *  the ground through the gather and its head thrown toward the aim. */
export enum StaffClip {
    Bolt = "staff-bolt",
    GreatBolt = "staff-great-bolt",
    Orb = "staff-orb",
    ChargedOrb = "staff-charged-orb",
    FireBolt = "staff-fire-bolt",
}

//  Two bolts and a larger one at about 0.25 s a cast, the research's
//  suggestion; the larger one winds up and recoils longer. The orb's
//  wind-up and recovery are a heavy swing's. Every row holds the one
//  upright cast at its own times.
/** Every cast, in `StaffTrait.cast`'s order, 1 up. */
export const staffCasts: readonly StaffCast[] = [
    {
        name: CastName.Bolt,
        projectile: ProjectileName.Bolt,
        windupSeconds: 0.06,
        recoverySeconds: 0.16,
        clip: StaffClip.Bolt,
    },
    {
        name: CastName.GreatBolt,
        projectile: ProjectileName.GreatBolt,
        windupSeconds: 0.1,
        recoverySeconds: 0.24,
        clip: StaffClip.GreatBolt,
    },
    {
        name: CastName.Orb,
        projectile: ProjectileName.Orb,
        windupSeconds: 0.12,
        recoverySeconds: 0.3,
        isFinisher: true,
        clip: StaffClip.Orb,
    },
    {
        name: CastName.ChargedOrb,
        projectile: ProjectileName.ChargedOrb,
        windupSeconds: 0.08,
        recoverySeconds: 0.34,
        isFinisher: true,
        clip: StaffClip.ChargedOrb,
    },
    //  The fire bolt gathers flame at the gem for 0.36 s at half pace, as
    //  a skill's cast in Hades and Diablo IV reads before it leaves (from
    //  memory); its row gathers that long too.
    {
        name: CastName.FireBolt,
        projectile: ProjectileName.FireBolt,
        windupSeconds: 0.18,
        recoverySeconds: 0.3,
        tuning: fireBoltTuning,
        clip: StaffClip.FireBolt,
    },
];

/** The body's row each bolt plays, the way the body faces. */
export const staffBoltClip = StaffClip.Bolt;

/** The mark on a cast row's frame where the bolt leaves the staff. */
export const staffReleaseMark = "release";

/** The ways a cast row is drawn. */
const castWays = ["right", "down", "up", "left"] as const;
type CastWay = (typeof castWays)[number];

/** The frame each cast row's bolt leaves on: the gather is the frames
 *  before it, the recoil the frames after. */
const releaseFrame = 2;

/** `clip`'s row facing `way`, right unless given, whose timing every
 *  way's row shares. */
const readCastRow = (clip: StaffClip, way: CastWay = "right") => {
    const frames = Object.keys(adventurerData.frames).filter((name) =>
        name.startsWith(`${clip}-${way}-`),
    );
    return {
        frames,
        durationSeconds: frames.map(
            (name) =>
                adventurerData.frames[
                    name as keyof typeof adventurerData.frames
                ].duration / 1000,
        ),
        loop: ClipLoopMode.Once,
        marks: { [staffReleaseMark]: releaseFrame },
    };
};

/** The cast rows' timing and release marks, read off the right rows, so
 *  a room reads the marks with no image: each clip by its plain name and
 *  by each way's row, such as `staff-orb-right`. */
export const staffBoltSheet = defineSpriteSheet({
    image: adventurerData.meta.image,
    data: adventurerData,
    pixelsPerMetre: 58,
    //  Never drawn: its image is the data's bare file name, which no page
    //  serves.
    preload: false,
    clips: Object.fromEntries(
        Object.values(StaffClip).flatMap((clip) => [
            [clip, readCastRow(clip)],
            ...castWays.map((way) => [
                `${clip}-${way}`,
                readCastRow(clip, way),
            ]),
        ]),
    ),
});

//  ponytail: one point a facing, the gem's pixels on the held idle;
//  the run rows would name the head's pixel per frame.
/** Where the staff's head sits off the feet, in metres, by the way the
 *  body faces: across the screen, and up. */
export const staffHeads = {
    down: { x: -0.35, y: 1.58 },
    up: { x: 0.45, y: 1.62 },
    right: { x: 0.41, y: 1.46 },
    left: { x: -0.4, y: 1.46 },
};

/** Where the staff's gem sits off the feet in each frame of every cast
 *  row, which share the bolt row's grips, in metres, by the way the body
 *  faces: the grip table's gem, which the glow test holds to it. */
export const staffBoltHeads = {
    right: [
        { x: 0.31, y: 1.48 },
        { x: 0.29, y: 1.48 },
        { x: 0.9, y: 1.62 },
        { x: 0.47, y: 1.54 },
        { x: 0.41, y: 1.56 },
    ],
    down: [
        { x: -0.18, y: 1.48 },
        { x: -0.2, y: 1.48 },
        { x: -0.28, y: 1.4 },
        { x: -0.22, y: 1.48 },
        { x: -0.29, y: 1.55 },
    ],
    up: [
        { x: 0.37, y: 1.48 },
        { x: 0.37, y: 1.48 },
        { x: 0.51, y: 1.53 },
        { x: 0.4, y: 1.48 },
        { x: 0.46, y: 1.58 },
    ],
    left: [
        { x: -0.31, y: 1.48 },
        { x: -0.27, y: 1.48 },
        { x: -0.9, y: 1.62 },
        { x: -0.47, y: 1.54 },
        { x: -0.41, y: 1.56 },
    ],
};

//  ponytail: a cast plays the row this picks by name; between casts an
//  exact diagonal reads as right or left here, where the held sprite may
//  keep the cardinal it drew last. The engine's row pick, read in the
//  step, would lift it.
/** The row a body facing (`aimX`, `aimZ`) is drawn in, -z away from
 *  the camera. */
const readRowWay = (aimX: number, aimZ: number) =>
    Math.abs(aimX) >= Math.abs(aimZ)
        ? aimX >= 0
            ? "right"
            : "left"
        : aimZ > 0
          ? "down"
          : "up";

/** The staff's head off the feet of a body facing (aimX, aimZ), with -z
 *  away from the camera, into `out`: in `clip`'s frame where
 *  `boltSeconds` into it, a cast's seconds at the row's own pace, and on
 *  the idle's gem otherwise. */
export function readStaffHead(
    aimX: number,
    aimZ: number,
    out: { x: number; y: number },
    boltSeconds?: number,
    clip: StaffClip = staffBoltClip,
) {
    const way = readRowWay(aimX, aimZ);
    let head = staffHeads[way];
    if (boltSeconds !== undefined) {
        const frames = staffBoltSheet.clips[clip].frames;
        let pose = 0;
        //  The release's own slack: a wind-up summed from ticks can fall
        //  just short of its frame's start.
        while (
            pose + 1 < frames.length &&
            frames[pose + 1].startSeconds <= boltSeconds + 1e-6
        )
            pose += 1;
        head = staffBoltHeads[way][pose];
    }
    out.x = head.x;
    out.y = head.y;
    return out;
}

/** Writes into `out` the way `character`'s cast row is drawn: `rowAim`,
 *  the row a playing cast keeps; else the way a held move walks it, as a
 *  drawn body plays an act the way it walks; else the way it faces. */
export function readCastWay(
    character: Entity,
    out: GroundPoint,
    rowAim?: GroundPoint,
) {
    if (rowAim) {
        out.x = rowAim.x;
        out.z = rowAim.z;
        return out;
    }
    if (readMoveWay(character, out)) return out;
    return readPressAim(character, out);
}

/** Every row of `clip` a cast plays, one a way. */
export const readCastClips = (clip: StaffClip) =>
    castWays.map((way) => `${clip}-${way}`);

/** The row of `clip` a body drawn facing `rowAim` plays, such as
 *  `staff-orb-right`. A cast names its row, so the body's sprite draws the
 *  one row its gather and its shot read, rather than picking its own. */
export const readCastClip = (clip: StaffClip, rowAim: GroundPoint) =>
    `${clip}-${readRowWay(rowAim.x, rowAim.z)}`;

const castWay = { x: 0, z: -1 };

/** Writes into `out` the staff's gem on a cast row's release frame,
 *  the body drawn as `readCastWay` reads it: where what a cast shoots
 *  leaves, and where its build-up gathers, so the two are one point.
 *  Answers undefined for a body with no
 *  place. */
export function readCastOrigin(
    character: Entity,
    out: { x: number; y: number; z: number },
    rowAim?: GroundPoint,
) {
    const at = character.get(TransformTrait)?.position;
    if (!at) return undefined;
    readCastWay(character, castWay, rowAim);
    const gem = staffBoltHeads[readRowWay(castWay.x, castWay.z)][releaseFrame];
    out.x = at.x + gem.x;
    out.y = at.y + gem.y;
    out.z = at.z;
    return out;
}

/** The gem's height off the feet on a cast row's release frame, the body
 *  drawn facing `way`. */
export const readCastGemHeight = (way: GroundPoint) =>
    staffBoltHeads[readRowWay(way.x, way.z)][releaseFrame].y;

/** Plays `clip`, a cast's row, at the staff's tempo, walking or standing, so a
 *  cast shows its motion on the move. A play
 *  shows from the tick after its step, so it starts a tick in, on the
 *  cast's own clock, and the release frame, drawn to start on the
 *  wind-up, shows as the bolt leaves. */
function playCastRow(step: PredictedStep, character: Entity, clip: string) {
    playClip(step, character, clip, {
        start: step.deltaSeconds * staffTuning.tempo,
        speed: staffTuning.tempo,
    });
}

/** The cooldown the fire bolt starts as it is cast. */
export const fireBoltCooldown = defineCooldown("fireBolt");

/** The left button's rhythm: the cast each press or each beat of a held
 *  button plays, round again after the last. */
export const boltRhythm: readonly CastName[] = [
    CastName.Bolt,
    CastName.Bolt,
    CastName.GreatBolt,
];

/** The staff's numbers, which the devtools' Staff row tunes live. */
export const staffTuning = {
    /** The share of its drawn pace every staff attack plays at, its
     *  release and its recoil with it; 1 is the drawn pace. Each cast's
     *  seconds are at the drawn pace. Half, so the gather reads. */
    tempo: 0.5,
    /** Every cast's damage over its own number. */
    damageScale: 2,
    /** Seconds after a cast's recovery within which the next bolt goes on
     *  with the rhythm; a later one starts it over. */
    rhythmWindowSeconds: 0.45,
    /** Seconds a press made in a cast's recovery is kept for the next. */
    bufferSeconds: 0.12,
    /** Seconds the right button is held to charge the orb. */
    chargeSeconds: 0.45,
    /** The share of the walk's speed left while it charges. */
    chargeSpeedShare: 0.45,
    /** The share of the walk's speed left while a cast plays, as Hades
     *  II's staff slows its caster rather than rooting it. */
    castSpeedShare: 0.5,
    /** Metres each combo level adds to the orb's burst. */
    burstPerLevel: 0.35,
};

/** The staff's switches, which the devtools' Staff row turns. */
export const staffSwitches = {
    /** Aim every press at the mouse's point on the ground, rather than
     *  the way the adventurer moves or faces. Off: the sword's rule. */
    aimAtPointer: false,
};

/** The cast named `name`. */
export const findCast = (name: CastName) =>
    staffCasts.find((cast) => cast.name === name) ?? staffCasts[0];

const numberOf = (name: CastName) =>
    staffCasts.findIndex((cast) => cast.name === name) + 1;

export const staffDefaults = {
    /** The cast playing, 1 up in `staffCasts`, 0 for none. */
    cast: 0,
    seconds: 0,
    aimX: 0,
    aimZ: -1,
    /** Whether the cast aims at the nearest monster rather than by hand,
     *  though none stood in range at the press: it takes its aim again
     *  on the release. */
    isAimedAtNearest: false,
    /** The aim the cast started along, which its row keeps drawing though
     *  the release takes its aim again. */
    rowAimX: 0,
    rowAimZ: -1,
    isReleased: false,
    /** The next beat of the left button's rhythm. */
    beat: 0,
    /** Seconds since the last cast ended. */
    sinceSeconds: 99,
    isHeld: false,
    isHeavyHeld: false,
    isBuffered: false,
    isBufferHeavy: false,
    isCharging: false,
    heldSeconds: 0,
    /** Whether the charge has readied the orb: its tell shows. */
    isOrbReady: false,
    /** Whether this cast holds the sword's lock, so a skill waits. */
    isLocking: false,
    /** Casts started and released, so a view plays each beat once. */
    casts: 0,
    releases: 0,
    /** The combo's level the last orb was released at. */
    level: 0,
    //  The fire bolt's press, kept while a cast holds the hands, its age
    //  and its aim.
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** The fields of `StaffTrait` a step writes. */
export type StaffState = typeof staffDefaults;

/** The adventurer's staff: the cast it plays, its rhythm and its charge. */
export const StaffTrait = defineTrait("staff", staffDefaults, {
    predicted: true,
});

const casters = createQuery(StaffTrait, SwordTrait, HurtTrait, WeaponTrait);
const facingPoint = { x: 0, y: 0, z: 0 };
const aimed = { x: 0, z: 0 };
const chargeSlow = defineSpeedModifier("staffCharge");
const castSlow = defineSpeedModifier("staffCast");

/** The way a cast of `range` metres goes, into `out`: the right stick
 *  where it is moved, read in the camera's heading; else the pointer's
 *  aim where the devtools switch it on; else straight at the monster the
 *  mouse's guide picks in range; else toward the cursor while the mouse
 *  guides; else the way the body moves or faces. Answers
 *  whether no hand aims it, so the release looks for a monster again. */
export function readStaffAim(
    step: PredictedStep,
    character: Entity,
    out: GroundPoint,
    range: number,
) {
    const stick = readInput(character, staff.inputs.aim);
    if (stick.x !== 0 || stick.y !== 0) {
        const heading = readInput(character, characters.inputs.heading);
        const cos = cosine(heading);
        const sin = sine(heading);
        const length = measureLength(stick.x, stick.y);
        out.x = (stick.x * cos - stick.y * sin) / length;
        out.z = (-stick.x * sin - stick.y * cos) / length;
        return false;
    }
    readPressAim(character, out);
    const pointer = readInput(character, swordplay.inputs.aim);
    if (pointer.x !== 0 || pointer.y !== 0) return false;
    if (!aimAtPicked(step, character, range, out)) aimAtCursor(character, out);
    return true;
}

/** Ends the cast: no cast, no charge and the sword's lock let go. */
function dropCast(staff: StaffState, sword: SwordState) {
    if (staff.isLocking) sword.isLocked = false;
    staff.isLocking = false;
    staff.cast = 0;
    staff.isBuffered = false;
    staff.isCharging = false;
    staff.isOrbReady = false;
}

/** Starts `name` along the cast's aim, at the nearest monster its
 *  projectile reaches where one stands: the body turns to it, and the
 *  sword's lock holds every skill until the release. */
function startCast(
    step: PredictedStep,
    character: Entity,
    staff: StaffState,
    sword: SwordState,
    name: CastName,
) {
    const cast = findCast(name);
    staff.isAimedAtNearest = readStaffAim(
        step,
        character,
        aimed,
        projectileKinds[cast.projectile].range,
    );
    staff.cast = numberOf(name);
    staff.seconds = 0;
    staff.aimX = aimed.x;
    staff.aimZ = aimed.z;
    //  The row faces the aim whichever way the body walks, as Enter the
    //  Gungeon's and Nuclear Throne's bodies face the cursor (from memory).
    rowAim.x = aimed.x;
    rowAim.z = aimed.z;
    staff.rowAimX = rowAim.x;
    staff.rowAimZ = rowAim.z;
    staff.isReleased = false;
    staff.isBuffered = false;
    staff.isCharging = false;
    staff.isOrbReady = false;
    staff.isLocking = true;
    staff.casts += 1;
    sword.isLocked = true;
    playCastRow(step, character, readCastClip(cast.clip, rowAim));
    faceAimed(step, character);
}

/** Turns `character` at once to face `aimed`. */
function faceAimed(step: PredictedStep, character: Entity) {
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    facingPoint.x = at.x + aimed.x;
    facingPoint.y = at.y;
    facingPoint.z = at.z + aimed.z;
    turnTo(step, character, facingPoint, { seconds: 0 });
}

const origin = { x: 0, y: 0, z: 0 };
const rowAim = { x: 0, z: -1 };

/** Releases the playing cast's projectile from the gem along its aim:
 *  a finisher at the combo's level, its burst grown and its damage
 *  raised as the sword's heavy moves are. */
function releaseCast(
    step: PredictedStep,
    character: PredictedEntity,
    staff: StaffState,
) {
    const cast = staffCasts[staff.cast - 1];
    const kind = projectileKinds[cast.projectile];
    const at = character.get(TransformTrait)?.position;
    staff.isReleased = true;
    staff.releases += 1;
    if (!at) return;
    rowAim.x = staff.rowAimX;
    rowAim.z = staff.rowAimZ;
    readCastOrigin(character, origin, rowAim);
    //  The shot flies at its kind's height over the ground under the gem,
    //  the one path its hits and the faces it meets read; the view draws it
    //  down to that path from the gem.
    origin.y = at.y;
    //  A prop or a wall between the body and the gem takes the shot, as it
    //  did from the feet: the shot leaves from them to meet its face.
    if (isLaunchBlocked(step, character, { kind, from: at, to: origin })) {
        origin.x = at.x;
        origin.z = at.z;
    }
    //  A monster walks through the wind-up, so the shot leaves at where it
    //  stands now, as Vampire Survivors' wands fire at the target's place
    //  on the shot (from memory), aimed from the gem so it meets it.
    const body = staff.isAimedAtNearest
        ? findPickedMonster(step.world, character, {
              range: kind.range,
          })?.get(TransformTrait)?.position
        : undefined;
    if (body) {
        const length = measureLength(body.x - origin.x, body.z - origin.z) || 1;
        staff.aimX = (body.x - origin.x) / length;
        staff.aimZ = (body.z - origin.z) / length;
    } else if (
        staff.isAimedAtNearest &&
        aimAtCursor(character, aimed, origin)
    ) {
        //  The cursor names a point, so the shot flies from the gem to it.
        staff.aimX = aimed.x;
        staff.aimZ = aimed.z;
    }
    const stacks = readTrait(character, ComboTrait)?.stacks ?? 0;
    const level = cast.isFinisher ? readComboLevel(stacks) : 0;
    staff.level = level;
    fireProjectile(step, character, {
        kind,
        from: origin,
        aimX: staff.aimX,
        aimZ: staff.aimZ,
        launchAim: castWay,
        level,
        damage: Math.round(
            (cast.tuning?.damage ?? kind.damage) *
                staffTuning.damageScale *
                (1 + level * comboTuning.finisherDamagePerLevel),
        ),
        burstRadius: kind.burstRadius + level * staffTuning.burstPerLevel,
    });
}

/** The bolt the left button plays next: its rhythm's beat, or the first
 *  where the last cast ended longer ago than the window. */
function chooseBolt(staff: StaffState) {
    if (staff.sinceSeconds > staffTuning.rhythmWindowSeconds + 1e-6)
        staff.beat = 0;
    const name = boltRhythm[staff.beat % boltRhythm.length];
    staff.beat = (staff.beat + 1) % boltRhythm.length;
    return name;
}

/** Steps each character's staff on the player's presses while it holds
 *  the staff. */
function stepStaffs(step: PredictedStep) {
    step.updateEachPredicted(
        casters,
        ([staff, sword, hurt, weapon], character) => {
            const isLightDown = readInput(character, swordplay.inputs.attack);
            const isHeavyDown = readInput(character, swordplay.inputs.heavy);
            const isLightPressed = isAttackPressed(
                step,
                character,
                staff.isHeld,
            );
            const isHeavyPressed = isHeavyDown && !staff.isHeavyHeld;
            const isHeavyReleased = !isHeavyDown && staff.isHeavyHeld;
            const dt = step.deltaSeconds;
            staff.isHeld = isLightDown;
            staff.isHeavyHeld = isHeavyDown;
            if (weapon.held !== WeaponName.Staff) {
                if (staff.cast > 0 || staff.isCharging) dropCast(staff, sword);
                return;
            }
            //  A blow taken, a fall, or a skill that took the sword's lock,
            //  such as the dash, ends the cast.
            const isHurt = isHurtOrDown(character, hurt);
            //  The fire bolt waits out a cast's wind-up and cuts its
            //  recoil, as a skill cuts a swing's recovery.
            const isFiring = readSkillPress(step, character, {
                skill: SkillName.FireBolt,
                kept: staff,
                input: weapons.inputs.skill,
                namedInput: weapons.inputs.fireBolt,
                cooldown: fireBoltCooldown,
                sword,
                isHurt,
            });
            if (isFiring) {
                dropCast(staff, sword);
                staff.isKept = false;
                startCast(step, character, staff, sword, CastName.FireBolt);
                startCooldown(step, character, {
                    key: fireBoltCooldown,
                    seconds: fireBoltTuning.cooldownSeconds,
                });
                return;
            }
            if (isHurt || (sword.isLocked && !staff.isLocking)) {
                if (staff.cast > 0 || staff.isCharging) dropCast(staff, sword);
                return;
            }
            if (staff.cast > 0) {
                const cast = staffCasts[staff.cast - 1];
                staff.seconds += dt * staffTuning.tempo;
                addSpeedModifier(step, character, {
                    key: castSlow,
                    more: staffTuning.castSpeedShare - 1,
                    seconds: 2 * dt,
                });
                const endAt = cast.windupSeconds + cast.recoverySeconds;
                if (
                    (isLightPressed || isHeavyPressed) &&
                    staff.seconds >= endAt - staffTuning.bufferSeconds
                ) {
                    staff.isBuffered = true;
                    staff.isBufferHeavy = isHeavyPressed;
                }
                if (
                    !staff.isReleased &&
                    staff.seconds >= cast.windupSeconds - 1e-6
                ) {
                    releaseCast(step, character, staff);
                    //  Free once it is away: a skill or the dash may cut
                    //  the recoil, as one cuts a swing's recovery.
                    sword.isLocked = false;
                    staff.isLocking = false;
                }
                if (staff.seconds < endAt - 1e-6) return;
                staff.cast = 0;
                staff.sinceSeconds = 0;
                //  A held left button beats on; a kept press plays next.
                const isHeavyNext = staff.isBuffered && staff.isBufferHeavy;
                const isLightNext =
                    !isHeavyNext && (isLightDown || staff.isBuffered);
                staff.isBuffered = false;
                if (isHeavyNext && isHeavyDown) {
                    staff.isCharging = true;
                    staff.heldSeconds = 0;
                } else if (isHeavyNext)
                    startCast(step, character, staff, sword, CastName.Orb);
                else if (isLightNext)
                    startCast(step, character, staff, sword, chooseBolt(staff));
                return;
            }
            staff.sinceSeconds += dt;
            if (isHeavyPressed && !staff.isCharging) {
                staff.isCharging = true;
                staff.heldSeconds = 0;
            }
            if (staff.isCharging) {
                if (isHeavyReleased) {
                    const isCharged =
                        staff.heldSeconds >= staffTuning.chargeSeconds;
                    startCast(
                        step,
                        character,
                        staff,
                        sword,
                        isCharged ? CastName.ChargedOrb : CastName.Orb,
                    );
                    return;
                }
                staff.heldSeconds += dt;
                //  The hold faces the aim, as the cast it readies will.
                readStaffAim(
                    step,
                    character,
                    aimed,
                    projectileKinds[findCast(CastName.ChargedOrb).projectile]
                        .range,
                );
                faceAimed(step, character);
                staff.isOrbReady =
                    staff.heldSeconds >= staffTuning.chargeSeconds;
                addSpeedModifier(step, character, {
                    key: chargeSlow,
                    more: staffTuning.chargeSpeedShare - 1,
                    seconds: 2 * dt,
                });
                return;
            }
            if (isLightDown || isLightPressed)
                startCast(step, character, staff, sword, chooseBolt(staff));
        },
    );
}

/** The staff: bolts on the left button, the orb on the right, and the
 *  right stick's aim, while the weapon table's staff is held. */
export const staff = definePlugin(() => ({
    name: "staff",
    requires: [characters, swordplay, projectiles, weapons, cooldowns],
    inputs: {
        //  The right stick aims a cast where it is moved, as Hyper Light
        //  Drifter's and twin-stick games' do; at rest the move aims.
        aim: vector2Input({ gamepad: GamepadStick.Right }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, StaffTrait);
    },
    systems: [
        defineSystem({
            name: "cast",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing, weapons.systems.swap],
            before: [projectiles.systems.fly],
            run: stepStaffs,
        }),
    ],
}));
