import {
    addTrait,
    CharacterTrait,
    createQuery,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    editTrait,
    emitEvent,
    Phase,
    measureLength,
    Faction,
    readEach,
    readInput,
    readTrait,
    TargetableTrait,
    TransformTrait,
    type Entity,
    type EntityAuthority,
    type InputHandle,
    type PredictedEntity,
    type PredictedStep,
    WhenAbsent,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { isCoolingDown, type CooldownKey } from "@spawnite/engine/cooldowns";
import { ComboTrait, measureComboDamage } from "./combo";
import { guardBlow } from "./guards";
import {
    aimAtTarget,
    isInSwingArea,
    isKillingBlow,
    readPressAim,
    readSwordAim,
    SwingShape,
    dashSwitch,
    skillsSwitch,
    swings,
    SwordTrait,
    type Attack,
    type GroundPoint,
    type SwordState,
    type AimTargetOptions,
} from "./swordplay";
import { isSkillShown, WeaponName, WeaponTrait } from "./weapons";

//  What every skill's hit shares, so the Gate Roots, the damage numbers,
//  the hit feel, the combo and the marks read one event whatever the skill.

/** Each skill on the bar, by name. */
export enum SkillName {
    DashCut = "dash-cut",
    Rootcleaver = "rootcleaver",
    /** The multi slash, under the id saves hold. */
    TripleSlash = "triple-slash",
    /** The sword's spin, charged on R. */
    Spin = "spin",
    Skyfall = "skyfall",
    ComboBurst = "combo-burst",
    /** The sword's hop and downward cut on the bar. */
    HopStrike = "hop-strike",
    /** The staff's bolt of energy on the left button. */
    StaffBolt = "staff-bolt",
    /** The staff's orb on the right button, which bursts where it lands. */
    StaffOrb = "staff-orb",
    /** The staff's fire bolt on the bar. */
    FireBolt = "fire-bolt",
    /** The staff's blink on Shift, whose rune bursts where it left. */
    Blink = "blink",
    /** The staff's rune circle on R, held to channel. */
    RuneCircle = "rune-circle",
    /** The staff's chain bolt on E, which jumps from body to body. */
    ChainBolt = "chain-bolt",
    /** A burn's tick, which hurts and holds no body still. */
    Burn = "burn",
}

/** Whether `skill` is one of the staff's shots, whose drawn impact
 *  leads its hit. */
export const isStaffShotSkill = (skill: SkillName) =>
    skill === SkillName.StaffBolt ||
    skill === SkillName.StaffOrb ||
    skill === SkillName.FireBolt;

/** A skill's blow landed on `entity`: the skill, the way it knocks the
 *  body (a unit vector) and how far, the seconds it holds the body still,
 *  the damage, whether it kills, the body's feet, the hit's place in a
 *  multi-hit skill, 0 up, the burst's level, 0 elsewhere, and the
 *  character `by` whose skill it was. */
export const SkillStruckEvent = defineEvent(
    "skillStruck",
    () => ({
        skill: SkillName.DashCut as SkillName,
        aimX: 0,
        aimZ: -1,
        knock: 0,
        pauseSeconds: 0,
        isKill: false,
        damage: 0,
        hit: 0,
        level: 0,
        x: 0,
        y: 0,
        z: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A skill's blade passed through an area from (`fromX`, `fromZ`) along
 *  the aim, struck or not, which the world's marks read: a line `reach`
 *  long and `width` across, an arc `arcRadians` across, or a ring
 *  `reach` round. */
export const SkillSwungEvent = defineEvent("skillSwung", () => ({
    skill: SkillName.DashCut as SkillName,
    shape: SwingShape.Line as SwingShape,
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    aimX: 0,
    aimZ: -1,
    reach: 0,
    width: 0,
    arcRadians: 0,
    hit: 0,
}));

/** What `strikeArea` takes: the area, the skill's numbers, and where the
 *  area starts, the character's feet where left out. */
export interface StrikeAreaOptions {
    skill: SkillName;
    area: Pick<Attack, "shape" | "reach" | "arcRadians" | "width">;
    aim: GroundPoint;
    from?: { x: number; y: number; z: number };
    damage: number;
    knock: number;
    pauseSeconds: number;
    hit?: number;
    level?: number;
    /** Whether a body is skipped, such as one a dash already cut. */
    isSkipped?: (entity: Entity) => boolean;
    /** The body a shot met head-on, whose guard judges it against the
     *  aim it flew along rather than from the burst at its middle. */
    stopped?: Entity;
    /** The swinger's sword, whose landed blows the combo counts: a hit
     *  adds a stack as any blow does. Left out, it adds none, as the
     *  burst's spend does. */
    sword?: SwordState;
}

const targets = createQuery(TargetableTrait, TransformTrait);
const offset = { x: 0, z: 0 };
const knockWay = { x: 0, z: 0 };
//  Each body's blow, written in place.
const bodyBlow: StrikeBodyOptions = {
    skill: SkillName.DashCut,
    aim: knockWay,
    damage: 0,
    knock: 0,
    pauseSeconds: 0,
    by: null,
};

/** Seconds the knock a skill's blow throws takes. */
export const skillKnockSeconds = 0.16;

/** A skill's `damage` with `character`'s combo bonus on it, in whole
 *  points, so health stays whole. */
export function measureSkillDamage(character: Entity, damage: number) {
    const stacks = readTrait(character, ComboTrait)?.stacks ?? 0;
    return measureComboDamage(damage, stacks);
}

/** What `strikeBody` takes: the skill's numbers, its damage with the
 *  combo's bonus already on it, the unit way the blow knocks, and the
 *  character that struck. */
export interface StrikeBodyOptions extends Pick<
    StrikeAreaOptions,
    | "skill"
    | "aim"
    | "damage"
    | "knock"
    | "pauseSeconds"
    | "hit"
    | "level"
    | "from"
> {
    /** The character that struck, null only on a scratch blow before
     *  its first strike fills it. */
    by: Entity | null;
}

/** Strikes the body `entity` once: one event on the step that decides
 *  outcomes. A guard judges the blow from `from`, or against its aim where
 *  it has none, and a burn from no side. The caller counts the landed
 *  blow. Answers whether it landed: false where a guard turned it. */
export function strikeBody(
    step: PredictedStep,
    entity: Entity,
    options: StrikeBodyOptions,
): boolean {
    const at = entity.get(TransformTrait)?.position;
    if (at && options.skill !== SkillName.Burn) {
        towardStriker.x = options.from ? options.from.x - at.x : -options.aim.x;
        towardStriker.z = options.from ? options.from.z - at.z : -options.aim.z;
        if (guardBlow(step, entity, towardStriker)) return false;
    }
    const isKill = isKillingBlow(entity, options.damage);
    if (!step.authoritative || !at) return true;
    emitEvent(
        step,
        SkillStruckEvent,
        {
            skill: options.skill,
            aimX: options.aim.x,
            aimZ: options.aim.z,
            knock: options.knock,
            pauseSeconds: options.pauseSeconds,
            isKill,
            damage: options.damage,
            hit: options.hit ?? 0,
            level: options.level ?? 0,
            x: at.x,
            y: at.y,
            z: at.z,
            by: options.by,
        },
        { entity },
    );
    return true;
}

//  The way from a struck body back to its striker, which its guard reads.
const towardStriker = { x: 0, z: 0 };

/** Strikes every standing hostile body in `area` along `aim`: the
 *  combo's bonus on the damage, one event a body on the step that decides
 *  outcomes, and one combo stack where any landed. A body knocks along the
 *  aim for a line or an arc, and out from the middle for a ring. Answers
 *  the bodies struck. */
export function strikeArea(
    step: PredictedStep,
    character: Entity,
    options: StrikeAreaOptions,
): number {
    const from = options.from ?? character.get(TransformTrait)?.position;
    if (!from) return 0;
    const damage = measureSkillDamage(character, options.damage);
    const isRing =
        options.area.shape === SwingShape.Arc &&
        options.area.arcRadians >= 2 * Math.PI;
    let struck = 0;
    readEach(step.world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        if (options.isSkipped?.(entity)) return;
        offset.x = transform.position.x - from.x;
        offset.z = transform.position.z - from.z;
        if (!isInSwingArea(options.area, options.aim, offset)) return;
        const length = measureLength(offset.x, offset.z);
        knockWay.x = isRing && length > 0 ? offset.x / length : options.aim.x;
        knockWay.z = isRing && length > 0 ? offset.z / length : options.aim.z;
        bodyBlow.skill = options.skill;
        bodyBlow.damage = damage;
        bodyBlow.knock = options.knock;
        bodyBlow.pauseSeconds = options.pauseSeconds;
        bodyBlow.hit = options.hit;
        bodyBlow.level = options.level;
        bodyBlow.from = entity === options.stopped ? undefined : from;
        bodyBlow.by = character;
        if (strikeBody(step, entity, bodyBlow)) struck += 1;
    });
    if (struck > 0 && options.sword) options.sword.landed += 1;
    return struck;
}

/** Tells the world's marks a skill's blade passed `area` from `from`
 *  along `aim`, on the step that decides outcomes. */
export function markSkill(
    step: PredictedStep,
    character: Entity,
    options: Pick<StrikeAreaOptions, "skill" | "area" | "aim" | "from" | "hit">,
) {
    const from = options.from ?? character.get(TransformTrait)?.position;
    if (!step.authoritative || !from) return;
    emitEvent(
        step,
        SkillSwungEvent,
        {
            skill: options.skill,
            shape: options.area.shape,
            fromX: from.x,
            fromY: from.y,
            fromZ: from.z,
            aimX: options.aim.x,
            aimZ: options.aim.z,
            reach: options.area.reach,
            width: options.area.width,
            arcRadians: options.area.arcRadians,
            hit: options.hit ?? 0,
        },
        { entity: character },
    );
}

/** What `findNearestMonster` takes: where to look from, how far, and a
 *  body to pass over, such as one a chain already struck. */
export interface NearestMonsterOptions {
    from: { x: number; z: number };
    range: number;
    isSkipped?: (entity: Entity) => boolean;
}

/** The nearest standing hostile body within `range` of `from`, on the
 *  ground in any direction, or undefined. */
export function findNearestMonster(
    step: PredictedStep,
    options: NearestMonsterOptions,
): Entity | undefined {
    let best = options.range;
    let found: Entity | undefined;
    readEach(step.world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        if (options.isSkipped?.(entity)) return;
        const distance = measureLength(
            transform.position.x - options.from.x,
            transform.position.z - options.from.z,
        );
        if (distance > best) return;
        best = distance;
        found = entity;
    });
    return found;
}

/** Seconds a skill's press is kept while no swing holds it, such as in
 *  the air or under another skill, before it is dropped. */
export const skillBufferSeconds = 0.2;

/** A skill's press kept until the sword is free, and the aim it was made
 *  along. */
export interface KeptPress {
    isKept: boolean;
    keptSeconds: number;
    keptAimX: number;
    keptAimZ: number;
}

/** What `readSkillPress` reads. */
export interface SkillPressOptions {
    /** The skill pressed: the weapon table refuses it while a weapon
     *  that does not carry it is held. */
    skill: SkillName;
    kept: KeptPress;
    input: InputHandle<boolean>;
    /** The skill's own input where `input` is a key two weapons share,
     *  which the bar and the wheel press so a pick casts no other skill. */
    namedInput?: InputHandle<boolean>;
    cooldown: CooldownKey;
    sword: SwordState;
    isHurt: boolean;
    /** Metres to a body's middle within which a touch press turns the
     *  skill to one, as `aimAtTarget` picks it; none keeps the press's
     *  own aim. */
    reach?: number;
}

/** Whether the sword lets a skill start: no other skill holds it, and no
 *  swing or one past its contact and its hit pause. */
export function isSwordFree(
    sword: Pick<SwordState, "swing" | "seconds" | "pauseSeconds" | "isLocked">,
) {
    if (sword.isLocked) return false;
    if (sword.swing === 0) return true;
    const swing = swings[sword.swing - 1];
    return (
        sword.pauseSeconds === 0 &&
        sword.seconds >= swing.windupSeconds + swing.activeSeconds - 1e-6
    );
}

const pressAim = { x: 0, z: 0 };
const skillLean = { x: 0, z: 0 };
const skillFrom = { x: 0, z: 0 };
const skillPick: AimTargetOptions = {
    from: skillFrom,
    reach: 0,
    lean: skillLean,
    isString: false,
};

/** Reads an idle skill's press on `step`: keeps a press made off cooldown
 *  along its aim through a swing and for `skillBufferSeconds` else, and
 *  answers whether the kept press starts the skill now, on the ground
 *  with the sword free. A hurt body, or a weapon in hand that does not
 *  carry the skill, drops it. */
export function readSkillPress(
    step: PredictedStep,
    character: PredictedEntity,
    options: SkillPressOptions,
): boolean {
    const { kept } = options;
    //  A press made in a swing waits for its recovery however long the
    //  swing's wind-up, so a skill chains out of the string.
    const isInSwing = options.sword.swing > 0 && !options.sword.isLocked;
    if (kept.isKept && !isInSwing) {
        kept.keptSeconds += step.deltaSeconds;
        if (kept.keptSeconds > skillBufferSeconds + 1e-6) kept.isKept = false;
    }
    const held = readTrait(character, WeaponTrait)?.held ?? WeaponName.Sword;
    const isSwitchedOn =
        skillsSwitch.isOn(step.world, options.skill) ||
        (options.skill === SkillName.DashCut && dashSwitch.isOn(step.world));
    if (!isSwitchedOn || options.isHurt || !isSkillShown(options.skill, held)) {
        kept.isKept = false;
        return false;
    }
    if (
        (readInput(character, options.input) ||
            (options.namedInput !== undefined &&
                readInput(character, options.namedInput))) &&
        !isCoolingDown(character, options.cooldown)
    ) {
        //  A sword skill goes where the mouse guides; the dash and the staff's
        //  skills keep the move's way. On a touch screen a skill with a
        //  reach turns to its target.
        if (held === WeaponName.Sword && options.skill !== SkillName.DashCut)
            readSwordAim(step, character, pressAim);
        else readPressAim(character, pressAim);
        const at = character.get(TransformTrait)?.position;
        if (options.reach !== undefined && at) {
            skillFrom.x = at.x;
            skillFrom.z = at.z;
            skillLean.x = pressAim.x;
            skillLean.z = pressAim.z;
            skillPick.reach = options.reach;
            aimAtTarget(step, character, skillPick, pressAim);
        }
        kept.isKept = true;
        kept.keptSeconds = 0;
        kept.keptAimX = pressAim.x;
        kept.keptAimZ = pressAim.z;
    }
    const isGrounded = character.get(CharacterTrait)?.isGrounded ?? true;
    return kept.isKept && isGrounded && isSwordFree(options.sword);
}

//  Diablo IV's and Path of Exile's ignite burn on a body for a few
//  seconds and hold it still for none (from memory): a tick here hurts
//  and shows its number, and plays no recoil and no hit pause.
/** A burn a blow sets on a body: its seconds, the seconds between its
 *  ticks, and the health each tick takes. */
export interface Burn {
    burnSeconds: number;
    burnTickSeconds: number;
    burnDamage: number;
}

/** One body burning, or a slot waiting for one. */
export interface BurnSlot {
    /** The body, 0 for none. */
    entity: Entity | 0;
    /** Seconds it burns on. */
    seconds: number;
    /** Seconds to its next tick. */
    tickSeconds: number;
    /** Seconds between its ticks, and the health each takes. */
    everySeconds: number;
    damage: number;
}

/** Bodies one burner keeps alight at once; the next takes the one
 *  nearest going out. */
export const burnPoolSize = 8;

/** A burner's burns, made once and written in place. A class, so the
 *  engine hands it as itself. */
export class BurnPool {
    readonly burns: readonly BurnSlot[] = Array.from(
        { length: burnPoolSize },
        () => ({
            entity: 0 as const,
            seconds: 0,
            tickSeconds: 0,
            everySeconds: 0,
            damage: 0,
        }),
    );
}

/** The burns a character's blows have set, which tick on its step. */
//  ponytail: kept on the burner, as the shots are, so a monster needs no
//  trait of its own; a burn on the body would let a monster's own blows
//  set one.
export const BurnsTrait = defineTrait(
    "burns",
    { pool: () => new BurnPool() },
    { predicted: true },
);

/** Sets `burn` alight on `entity`, from `burner`'s blow: a body already
 *  burning starts its burn over, without its next tick moved. */
export function igniteBody(
    writer: PredictedStep | EntityAuthority,
    burner: PredictedEntity,
    entity: Entity,
    burn: Burn,
) {
    const { pool } = editTrait(writer, burner, BurnsTrait);
    let slot = pool.burns.find((held) => held.entity === entity);
    if (slot) {
        slot.seconds = burn.burnSeconds;
        return slot;
    }
    slot = pool.burns[0];
    for (const held of pool.burns) {
        if (held.entity === 0) {
            slot = held;
            break;
        }
        if (held.seconds < slot.seconds) slot = held;
    }
    slot.entity = entity;
    slot.seconds = burn.burnSeconds;
    slot.tickSeconds = burn.burnTickSeconds;
    slot.everySeconds = burn.burnTickSeconds;
    slot.damage = burn.burnDamage;
    return slot;
}

const burners = createQuery(BurnsTrait, SwordTrait);
const still = { x: 0, z: 0 };
const tickBlow: StrikeBodyOptions = {
    skill: SkillName.Burn,
    aim: still,
    damage: 0,
    knock: 0,
    pauseSeconds: 0,
    by: null,
};

/** Ticks each burner's burns one step: a tick's blow as each comes due,
 *  and a burn out at its end or once its body is down. */
function tickBurns(step: PredictedStep) {
    step.updateEachPredicted(burners, ([held], burner) => {
        for (const burn of held.pool.burns) {
            const entity = burn.entity;
            if (entity === 0) continue;
            if (entity.has(DownedTrait) || !entity.has(TransformTrait)) {
                burn.entity = 0;
                continue;
            }
            burn.seconds -= step.deltaSeconds;
            burn.tickSeconds -= step.deltaSeconds;
            if (burn.tickSeconds <= 1e-6) {
                burn.tickSeconds += burn.everySeconds;
                tickBlow.damage = burn.damage;
                tickBlow.by = burner;
                strikeBody(step, entity, tickBlow);
            }
            if (burn.seconds <= 1e-6) burn.entity = 0;
        }
    });
}

/** The burns every character's blows can set, ticked on each step. */
export const burns = definePlugin(() => ({
    name: "burns",
    requires: [characters],
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, BurnsTrait);
    },
    systems: [
        defineSystem({
            name: "tick",
            phase: Phase.Input,
            predicted: true,
            run: tickBurns,
        }),
    ],
}));
