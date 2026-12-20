import {
    addOrSetTrait,
    addSpeedModifier,
    CharacterTrait,
    ChaseTrait,
    core,
    createQuery,
    dealDamage,
    dealHealing,
    definePlugin,
    defineSystem,
    defineEvent,
    defineTargetRule,
    defineSpeedModifier,
    defineTrait,
    DiedEvent,
    DownedTrait,
    emitEvent,
    grantPredicted,
    HealthTrait,
    measureLength,
    Phase,
    playClip,
    PoseState,
    PoseTrait,
    readEach,
    readEvents,
    readTrait,
    removeTrait,
    RigidBodyType,
    castShape,
    sphere,
    setTrait,
    stopClip,
    teleport,
    TransformTrait,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { adventurerMovement } from "./adventurer";
import {
    cleaveFeel,
    countDown,
    hitEffects,
    hitFeel,
    readHitPause,
} from "./hitFeel";
import { CleaveStruckEvent } from "./rootcleaver";
import {
    isStaffShotSkill,
    SkillName,
    skillKnockSeconds,
    SkillStruckEvent,
} from "./skillHits";
import { readKnockbackScale } from "./combo";
import {
    hurtCharacter,
    HurtTrait,
    isInSwingArea,
    readLiftHeight,
    SwingShape,
    SwordStruckEvent,
    swings,
    type GroundPoint,
    type Attack,
} from "./swordplay";

//  Hades' Wretched Thug (its enemy and weapon data, read 2026-12-04):
//  it walks up slowly, plants, locks its aim and commits to one broad
//  club stroke, with a long opening after it. Here the stroke is low, so a
//  jump clears it, as Link's Awakening's Rolling Bones teaches the
//  Roc's Feather, and three sword hits kill it where the Thug takes seven.

/** What a Gate Root is doing. */
export enum GateRootAct {
    /** Walking up to the player, or standing where its leash ends. */
    Approach = "approach",
    /** Planted, its aim locked, the slab drawn back along the ground. */
    Tell = "tell",
    /** The slab's pass: the sweep strikes. */
    Sweep = "sweep",
    /** The follow-through and the long opening after it. */
    Recover = "recover",
    /** Reeling from a sword's hit. */
    Recoil = "recoil",
}

const degrees = Math.PI / 180;

//  Section 7 of the research: a 550 ms tell, 100 ms active and 750 ms
//  recovery, a 120 degree arc 1.6 m from its middle. The tell is 700 ms
//  here: at 550 a jump pressed in its last fifth could not clear it.
/** The Gate Root's one attack: a low sweep of its slab arm. */
export const gateRootSweep: Attack = {
    windupSeconds: 0.7,
    activeSeconds: 0.1,
    recoverySeconds: 0.75,
    shape: SwingShape.Arc,
    reach: 1.6,
    arcRadians: 120 * degrees,
    width: 0,
    lunge: 0,
    //  A quarter of the adventurer's health: four blows fell it.
    damage: 20,
    clip: "attack",
};

/** A Gate Root's slab began its sweep along its aim, which the world's
 *  marks read. */
export const GateRootSweptEvent = defineEvent("gateRootSwept", {
    aimX: 0,
    aimZ: 1,
});

//  Hades' enemies are thrown back on a hit in a reel pose that slides; a
//  sliding pose reads as skating in pixel art, so the knockback here is a
//  drawn hop, its feet off the ground, and a landing.
/** The knockback's stagger: the sheet's clip, its first frame the hop
 *  the knock carries and its second the landing, and the seconds into
 *  the clip the landing starts. */
export const gateRootStagger = { clip: "stagger", landStart: 0.16 };

/** The Gate Root's walk, which the devtools' Gate Root row tunes live. */
export const gateRootWalk = {
    /** Metres a second: half the adventurer's run, a plod it outpaces. */
    speed: adventurerMovement.speed * 0.5,
};

//  At 9 health and 3 a blow it stands at 6 and 3 before it falls, so one
//  stage at half shows on its second blow and a second at a quarter
//  would never show.
/** Where the Gate Root's hurt look starts, which the devtools' Gate Root
 *  hurt row tunes live. */
export const gateRootHurt = {
    /** The share of its health at and below which it shows cracked. */
    below: 0.5,
};

/** The Gate Root's numbers beside its sweep's. */
export const gateRootTuning = {
    /** Metres round its body: a squat one 1.3 times the adventurer's
     *  shoulders, which stand at a 0.3 m radius. */
    radius: 0.45,
    /** Metres a jump must lift the player's feet to clear the sweep: low,
     *  so feet plainly off the ground clear it, not only the hop's top. */
    clearHeight: 0.15,
    /** Metres from the player at which it plants and starts its tell,
     *  inside the sweep's reach so a player who stands is struck. */
    reach: 1.3,
    /** Health: three of the sword's light blows of 3 take it. */
    health: 9,
    /** Seconds a sword's hit makes it reel, ending a tell. */
    recoilSeconds: 0.3,
    /** Metres round its home within which it chases the player. */
    leash: 7,
    /** Seconds its chip pile lies before it grows back where it fell. */
    respawnSeconds: 20,
};

/** The kinds of Gate Root: the plain one Gatewick holds, and four grown
 *  apart, each told apart at a glance and fighting a little differently. */
export enum GateRootVariant {
    Plain = "plain",
    /** Moss-grown and slow, heavier to move, and a blow never breaks its
     *  tell. */
    Mossback = "mossback",
    /** Charred, with molten cracks: its blow hits harder and burns on. */
    Emberroot = "emberroot",
    /** Rimed in frost: its blow slows the player it strikes. */
    Frostroot = "frostroot",
    /** Small and quick, falling to one blow, and its pack attacks
     *  together rather than in turn. */
    Rootling = "rootling",
}

/** One kind's numbers beside the Gate Root's own. */
export interface GateRootKind {
    /** Its size against the Gate Root's: its sprite, body, reach and
     *  sweep. */
    scale: number;
    health: number;
    /** Health its sweep takes. */
    damage: number;
    /** Its walk as a share of the Gate Root's. */
    walkShare: number;
    /** The share of a blow's knockback it takes. */
    knockShare: number;
    /** Seconds its blow burns on, the seconds between the burn's ticks,
     *  and the health each tick takes; no burn at 0 seconds. */
    burnSeconds: number;
    burnTickSeconds: number;
    burnDamage: number;
    /** Its blow's slow, as the speed modifier's `more`, -0.5 for half
     *  speed, and its seconds; no slow at 0 seconds. */
    slowMore: number;
    slowSeconds: number;
    /** A blow breaks its tell into a reel. */
    flinches: boolean;
    /** It waits its turn to attack, as the Gate Roots do. */
    waits: boolean;
}

//  Hades' armoured and elite foes, Diablo's colour-coded affixes and
//  MapleStory's recoloured mob families (from memory): one body, read at
//  a glance by colour and size, each with one change to how it fights.
/** Each kind's numbers, which the devtools' rows tune live. */
export const gateRootVariants: Record<GateRootVariant, GateRootKind> = {
    [GateRootVariant.Plain]: {
        scale: 1,
        health: gateRootTuning.health,
        damage: gateRootSweep.damage,
        walkShare: 1,
        knockShare: 1,
        burnSeconds: 0,
        burnTickSeconds: 0.5,
        burnDamage: 0,
        slowMore: 0,
        slowSeconds: 0,
        flinches: true,
        waits: true,
    },
    //  Five blows to fell, a third of the knock, and a tell no blow ends:
    //  the player steps out or jumps rather than trading.
    [GateRootVariant.Mossback]: {
        scale: 1.1,
        health: 15,
        damage: gateRootSweep.damage,
        walkShare: 0.7,
        knockShare: 0.35,
        burnSeconds: 0,
        burnTickSeconds: 0.5,
        burnDamage: 0,
        slowMore: 0,
        slowSeconds: 0,
        flinches: false,
        waits: true,
    },
    //  24 and four ticks of 2 over 2 s: 32 a blow, against the plain
    //  one's 20, so three blows fell the adventurer where four did.
    [GateRootVariant.Emberroot]: {
        scale: 1,
        health: 9,
        damage: 24,
        walkShare: 1,
        knockShare: 1,
        burnSeconds: 2,
        burnTickSeconds: 0.5,
        burnDamage: 2,
        slowMore: 0,
        slowSeconds: 0,
        flinches: true,
        waits: true,
    },
    //  A lighter blow that halves the run for 2 s, so the next tell is
    //  hard to walk out of and a jump is the answer.
    [GateRootVariant.Frostroot]: {
        scale: 1,
        health: 10,
        damage: 16,
        walkShare: 1,
        knockShare: 0.8,
        burnSeconds: 0,
        burnTickSeconds: 0.5,
        burnDamage: 0,
        slowMore: -0.5,
        slowSeconds: 2,
        flinches: true,
        waits: true,
    },
    //  Six tenths the size, as quick as three quarters of the adventurer's
    //  run, one blow to fell and a light hit, as Hades' Numbskulls come
    //  in swarms (from memory).
    [GateRootVariant.Rootling]: {
        scale: 0.6,
        health: 3,
        damage: 8,
        walkShare: 1.5,
        knockShare: 1.4,
        burnSeconds: 0,
        burnTickSeconds: 0.5,
        burnDamage: 0,
        slowMore: 0,
        slowSeconds: 0,
        flinches: true,
        waits: false,
    },
};

/** A Gate Root's state: its kind, its act and the seconds in it, the aim it
 *  locked, whether this sweep struck, its home, how many hits, tells,
 *  sweeps, blows landed, deaths and stagger landings it has started, so a view starts
 *  each sound and dust once, and the hit pause and knockback a blow left
 *  it. */
const gateRootDefaults = {
    variant: GateRootVariant.Plain as GateRootVariant,
    act: GateRootAct.Approach as GateRootAct,
    seconds: 0,
    aimX: 0,
    aimZ: 1,
    isStruck: false,
    homeX: 0,
    homeZ: 0,
    hits: 0,
    tells: 0,
    sweeps: 0,
    //  Blows it landed, which its view marks on the player.
    strikes: 0,
    deaths: 0,
    //  Seconds it stands still in a hit pause, its own blow's or the
    //  sword's.
    pauseSeconds: 0,
    //  The knockback after the pause: metres a second along x and z, and
    //  the seconds it lasts.
    knockX: 0,
    knockZ: 0,
    knockSeconds: 0,
    //  Whether its last hit was a staff's shot, whose flash is shorter
    //  and dimmer.
    isStaffFlash: false,
    //  In the air on its stagger's hop, and folding once it lands, since
    //  the death it took mid-blow waits for the hop to land.
    isHopping: false,
    isDeathOwed: false,
    staggers: 0,
};

/** The fields of `GateRootTrait` a step writes. */
type GateRootState = typeof gateRootDefaults;

export const GateRootTrait = defineTrait("gateRoot", gateRootDefaults);

/** The kind `root`'s state names. */
const readKind = (root: Pick<GateRootState, "variant">) =>
    gateRootVariants[root.variant];

//  Diablo IV's burning and Path of Exile's ignite tick on a body for a
//  few seconds and hold it still for none (from memory).
/** An Emberroot's burn on the player it struck: seconds left, seconds to
 *  the next tick, the seconds between ticks and each tick's health. */
export const GateRootBurnTrait = defineTrait("gateRootBurn", {
    seconds: 0,
    tickSeconds: 0,
    everySeconds: 0.5,
    damage: 0,
});

/** A Frostroot's chill on the player it struck: seconds left and the
 *  speed modifier's `more` while it lasts, a predicted trait the player's
 *  page replays, as a lasting slow should be. */
export const ChillTrait = defineTrait(
    "chill",
    { seconds: 0, more: 0 },
    { predicted: true },
);

const chillSlow = defineSpeedModifier("frostrootChill");

/** Keeps a Gate Root on the player only while the player stands within
 *  its leash of its home, so each pack waits on its own ground. */
//  ponytail: a Gate Root that loses the player stands where it lost them,
//  since the chase has no home to walk back to; a return walk lifts it.
export const nearGateRootHome = defineTargetRule(
    "nearGateRootHome",
    (_world, chaser, candidate) => {
        const root = readTrait(chaser, GateRootTrait);
        const at = candidate.get(TransformTrait)?.position;
        return (
            !!root &&
            !!at &&
            measureLength(at.x - root.homeX, at.z - root.homeZ) <=
                gateRootTuning.leash
        );
    },
);

const roots = createQuery(GateRootTrait, ChaseTrait, TransformTrait);
const posedRoots = createQuery(GateRootTrait, CharacterTrait, PoseTrait);
const hurtables = createQuery(HurtTrait, TransformTrait);
const aim = { x: 0, z: 0 };
const struckFrom = { x: 0, z: 0 };
//  The state a step writes, copied into once a root.
const state: GateRootState = { ...gateRootDefaults };
const offset = { x: 0, z: 0 };
const facing = new Quaternion();
const way = new Vector3();
const negativeZ = new Vector3(0, 0, -1);

/** Whether a Gate Root's tell or sweep is under way: the one attack the
 *  pack allows at a time. */
const isAttacking = (act: GateRootAct) =>
    act === GateRootAct.Tell || act === GateRootAct.Sweep;

/** Writes `root`'s state, the chase speed its act allows, as it walks
 *  only while it approaches, and its reach: the wider waiting one while
 *  another Gate Root attacks. */
function writeRoot(
    step: AuthoritativeStep | Authority,
    root: Entity,
    state: GateRootState,
    isWaiting = false,
) {
    setTrait(step, root, GateRootTrait, state);
    //  ponytail: a chaser plants by a zero speed, since playClip's
    //  lockMovement holds only a steered character; the chase holding still
    //  through a clip lifts it.
    const kind = readKind(state);
    const speed =
        state.act === GateRootAct.Approach && state.pauseSeconds === 0
            ? gateRootWalk.speed * kind.walkShare
            : 0;
    //  The engine's approach slots stand every chaser of one reach on one
    //  ring, so the one that waits stands beside the attacker, both one
    //  shape from the camera. A wider reach puts it on a ring of its own,
    //  two bodies out, as Hades' crowds wait off the one that swings.
    const reach = isWaiting
        ? hitFeel.waitReach
        : gateRootTuning.reach * kind.scale;
    const chase = readTrait(root, ChaseTrait);
    if (chase?.speed !== speed || chase.reach !== reach)
        setTrait(step, root, ChaseTrait, { speed, reach });
}

/** Starts `root`'s tell at `target`: it plants, faces the target, locks
 *  that aim and draws the slab back. */
function startTell(
    step: AuthoritativeStep,
    root: Entity,
    state: GateRootState,
    from: GroundPoint,
    target: GroundPoint,
) {
    way.set(target.x - from.x, 0, target.z - from.z);
    if (way.lengthSq() === 0) way.set(0, 0, 1);
    way.normalize();
    state.act = GateRootAct.Tell;
    state.seconds = 0;
    state.aimX = way.x;
    state.aimZ = way.z;
    state.tells += 1;
    facing.setFromUnitVectors(negativeZ, way);
    //  ponytail: a chaser turns by teleport, since turnTo needs the steered
    //  character's TurnTrait; a turn for any body lifts it.
    teleport(step, root, { rotation: facing, keepVelocity: false });
    playClip(step, root, "tell", { hold: true });
}

/** Strikes each standing character in the sweep's arc whose feet a jump
 *  has not lifted clear of the slab, once a sweep. */
function sweep(
    step: AuthoritativeStep,
    root: Entity,
    state: GateRootState,
    from: GroundPoint,
) {
    aim.x = state.aimX;
    aim.z = state.aimZ;
    const kind = readKind(state);
    kindSweep.reach = gateRootSweep.reach * kind.scale;
    kindSweep.arcRadians = gateRootSweep.arcRadians;
    readEach(step.world, hurtables, ([, transform], character) => {
        if (state.isStruck || character.has(DownedTrait)) return;
        offset.x = transform.position.x - from.x;
        offset.z = transform.position.z - from.z;
        if (!isInSwingArea(kindSweep, aim, offset)) return;
        if (readLiftHeight(character) > gateRootTuning.clearHeight) return;
        struckFrom.x = from.x;
        struckFrom.z = from.z;
        if (!hurtCharacter(step, character, struckFrom)) return;
        state.isStruck = true;
        state.strikes += 1;
        if (hitEffects.pause) state.pauseSeconds = hitFeel.hurtPauseSeconds;
        dealDamage(step, character, { amount: kind.damage, source: root });
        if (kind.burnSeconds > 0)
            addOrSetTrait(step, character, GateRootBurnTrait, {
                seconds: kind.burnSeconds,
                tickSeconds: kind.burnTickSeconds,
                everySeconds: kind.burnTickSeconds,
                damage: kind.burnDamage,
            });
        if (kind.slowSeconds > 0)
            grantPredicted(step, character, ChillTrait, {
                seconds: kind.slowSeconds,
                more: kind.slowMore,
            });
    });
}

/** The sweep of the kind sweeping: the Gate Root's, at its size. */
const kindSweep: Attack = { ...gateRootSweep };

const burning = createQuery(GateRootBurnTrait, HealthTrait);
//  The burn a step writes, copied into once a body.
const burnState = { seconds: 0, tickSeconds: 0, everySeconds: 0, damage: 0 };

/** Ticks each Emberroot burn on the player: a tick's health as each comes
 *  due, and the burn out at its end or once the player is down. */
function tickBurns(step: AuthoritativeStep) {
    readEach(step.world, burning, ([burn], character) => {
        if (character.has(DownedTrait)) {
            removeTrait(step, character, GateRootBurnTrait);
            return;
        }
        const seconds = burn.seconds - step.deltaSeconds;
        let tickSeconds = burn.tickSeconds - step.deltaSeconds;
        if (tickSeconds <= 1e-6) {
            tickSeconds += burn.everySeconds;
            dealDamage(step, character, { amount: burn.damage });
        }
        if (seconds <= 1e-6) removeTrait(step, character, GateRootBurnTrait);
        else {
            Object.assign(burnState, burn);
            burnState.seconds = seconds;
            burnState.tickSeconds = tickSeconds;
            setTrait(step, character, GateRootBurnTrait, burnState);
        }
    });
}

const chilled = createQuery(ChillTrait);

/** Slows each chilled player while its chill lasts, on every step the
 *  player's page replays. */
function stepChills(step: PredictedStep) {
    step.updateEachPredicted(chilled, ([chill], character) => {
        if (chill.seconds <= 0) return;
        chill.seconds = Math.max(0, chill.seconds - step.deltaSeconds);
        addSpeedModifier(step, character, {
            key: chillSlow,
            more: chill.more,
            seconds: 2 * step.deltaSeconds,
        });
    });
}

/** A blow a Gate Root takes: its damage, the hit pause it holds, and the
 *  knockback after, in metres a second along x and z and its seconds. */
interface RootBlow {
    damage: number;
    pauseSeconds: number;
    knockX: number;
    knockZ: number;
    knockSeconds: number;
    isStaffFlash: boolean;
}

/** Takes `blow` on `root`: its damage, a flash, and a recoil that ends a
 *  tell, where its kind flinches, but never a committed sweep. */
function takeBlow(step: AuthoritativeStep, root: Entity, blow: RootBlow) {
    const held = readTrait(root, GateRootTrait);
    if (!held || root.has(DownedTrait)) return;
    dealDamage(step, root, { amount: blow.damage });
    Object.assign(state, held);
    state.hits += 1;
    state.isStaffFlash = blow.isStaffFlash;
    state.pauseSeconds = blow.pauseSeconds;
    const kind = readKind(state);
    state.knockX = blow.knockX * kind.knockShare;
    state.knockZ = blow.knockZ * kind.knockShare;
    //  A committed sweep holds its ground: its pose is planted. So does a
    //  tell that no blow breaks.
    const isHeld =
        state.act === GateRootAct.Sweep ||
        (state.act === GateRootAct.Tell && !kind.flinches);
    state.knockSeconds = isHeld ? 0 : blow.knockSeconds;
    if (!isHeld) {
        state.act = GateRootAct.Recoil;
        state.seconds = 0;
        playClip(step, root, "hurt", { hold: true });
    }
    writeRoot(step, root, state);
}

const blow: RootBlow = {
    damage: 1,
    pauseSeconds: 0,
    knockX: 0,
    knockZ: 0,
    knockSeconds: 0,
    isStaffFlash: false,
};

/** Takes a sword's hit on each Gate Root it struck: the blow's damage and
 *  the swing's pause and knockback, farther from an empowered finisher. */
function takeHits(step: AuthoritativeStep) {
    for (const struck of readEvents(step, SwordStruckEvent)) {
        if (!struck.entity) continue;
        const record = struck.record;
        const isHeavy = !!swings[record.swing - 1]?.isHeavy;
        const distance = isHeavy
            ? hitFeel.heavyKnockback
            : hitFeel.lightKnockback;
        const seconds = isHeavy
            ? hitFeel.heavyKnockbackSeconds
            : hitFeel.lightKnockbackSeconds;
        const speed = hitEffects.knockback
            ? (distance * readKnockbackScale(record.level)) / seconds
            : 0;
        blow.damage = record.damage;
        blow.pauseSeconds = readHitPause(isHeavy, record.isKill);
        blow.knockX = record.aimX * speed;
        blow.knockZ = record.aimZ * speed;
        blow.knockSeconds = hitEffects.knockback ? seconds : 0;
        blow.isStaffFlash = false;
        takeBlow(step, struck.entity, blow);
    }
}

/** Takes Rootcleaver's fissure on each Gate Root it crossed: two hits'
 *  worth, the heavy hit's pause, and a strong knock off the line to the
 *  side it stands on. */
function takeCleaves(step: AuthoritativeStep) {
    for (const struck of readEvents(step, CleaveStruckEvent)) {
        if (!struck.entity) continue;
        const record = struck.record;
        const speed = hitEffects.knockback
            ? cleaveFeel.knockback / cleaveFeel.knockbackSeconds
            : 0;
        blow.damage = record.damage;
        blow.pauseSeconds = record.isKill
            ? readHitPause(true, true)
            : hitEffects.pause
              ? cleaveFeel.rootPauseSeconds
              : 0;
        blow.knockX = record.sideX * speed;
        blow.knockZ = record.sideZ * speed;
        blow.knockSeconds = hitEffects.knockback
            ? cleaveFeel.knockbackSeconds
            : 0;
        blow.isStaffFlash = false;
        takeBlow(step, struck.entity, blow);
    }
}

/** Takes each skill's blow on each Gate Root it struck: its damage, the
 *  pause the skill holds it in, the kill's where it kills, and its knock. */
function takeSkillHits(step: AuthoritativeStep) {
    for (const struck of readEvents(step, SkillStruckEvent)) {
        if (!struck.entity) continue;
        const record = struck.record;
        //  A burn's tick hurts and breaks no act.
        if (record.skill === SkillName.Burn) {
            if (!struck.entity.has(DownedTrait))
                dealDamage(step, struck.entity, { amount: record.damage });
            continue;
        }
        const speed = hitEffects.knockback
            ? record.knock / skillKnockSeconds
            : 0;
        blow.damage = record.damage;
        blow.pauseSeconds = record.isKill
            ? readHitPause(true, true)
            : hitEffects.pause
              ? record.pauseSeconds
              : 0;
        blow.knockX = record.aimX * speed;
        blow.knockZ = record.aimZ * speed;
        blow.knockSeconds = hitEffects.knockback ? skillKnockSeconds : 0;
        blow.isStaffFlash = isStaffShotSkill(record.skill);
        takeBlow(step, struck.entity, blow);
    }
}

/** Folds each Gate Root that died into its chip pile, which lies until
 *  its respawn grows it back. */
function foldDead(step: AuthoritativeStep) {
    for (const died of readEvents(step, DiedEvent)) {
        const root = died.entity;
        const held = root && readTrait(root, GateRootTrait);
        if (!root || !held) continue;
        Object.assign(state, held);
        state.act = GateRootAct.Approach;
        state.seconds = 0;
        if (state.pauseSeconds > 0 || state.knockSeconds > 0)
            state.isDeathOwed = true;
        else fold(step, root, state);
        writeRoot(step, root, state);
    }
}

/** Plays `root`'s fold into its chip pile. */
function fold(step: AuthoritativeStep, root: Entity, state: GateRootState) {
    state.isDeathOwed = false;
    state.deaths += 1;
    playClip(step, root, "death", { hold: true });
}

/** Steps each standing Gate Root through its act. */
function stepRoots(step: AuthoritativeStep) {
    let attackers = 0;
    let lead: Entity | undefined;
    let leadTells = Infinity;
    //  ponytail: the first character a blow can hurt, the one player. A
    //  turn for each player once rooms come.
    let player: Entity | undefined;
    readEach(step.world, hurtables, (_, character) => {
        player ??= character;
    });
    const at = player?.get(TransformTrait)?.position;
    readEach(step.world, roots, ([root], entity) => {
        //  A pack that attacks together neither waits nor holds a turn.
        if (entity.has(DownedTrait) || !readKind(root).waits) return;
        if (isAttacking(root.act)) attackers += 1;
        //  The one that attacks leads until its recovery ends, so the next
        //  walks in only as it walks out.
        if (isAttacking(root.act) || root.act === GateRootAct.Recover) {
            lead = entity;
            leadTells = -1;
            return;
        }
        //  Hades' crowds take turns: the one that has swung least goes
        //  next, among those whose leash holds the player.
        const isOnLeash =
            !!at &&
            measureLength(at.x - root.homeX, at.z - root.homeZ) <=
                gateRootTuning.leash;
        if (isOnLeash && root.tells < leadTells) {
            lead = entity;
            leadTells = root.tells;
        }
    });
    readEach(step.world, roots, ([held, chase, transform], root) => {
        if (root.has(DownedTrait) || held.pauseSeconds > 0) return;
        const dt = step.deltaSeconds;
        Object.assign(state, held);
        state.seconds += dt;
        const from = transform.position;
        const reached = chase.reached?.get(TransformTrait)?.position;
        const kind = readKind(state);
        const isWaiting = kind.waits && lead !== undefined && lead !== root;
        //  Within its own reach, not the waiting ring's it may still hold.
        const isInReach =
            !!reached &&
            measureLength(reached.x - from.x, reached.z - from.z) <=
                gateRootTuning.reach * kind.scale + 0.05;
        const isTurn = !kind.waits || (attackers === 0 && !isWaiting);
        switch (state.act) {
            case GateRootAct.Approach:
                if (reached && isInReach && isTurn) {
                    startTell(step, root, state, from, reached);
                    if (kind.waits) attackers += 1;
                }
                break;
            case GateRootAct.Tell:
                if (state.seconds < gateRootSweep.windupSeconds) break;
                state.act = GateRootAct.Sweep;
                state.seconds = 0;
                state.isStruck = false;
                state.sweeps += 1;
                emitEvent(
                    step,
                    GateRootSweptEvent,
                    { aimX: state.aimX, aimZ: state.aimZ },
                    { entity: root },
                );
                playClip(step, root, gateRootSweep.clip, { hold: true });
                sweep(step, root, state, from);
                break;
            case GateRootAct.Sweep:
                if (state.seconds < gateRootSweep.activeSeconds) {
                    sweep(step, root, state, from);
                    break;
                }
                state.act = GateRootAct.Recover;
                state.seconds = 0;
                break;
            case GateRootAct.Recover:
                if (state.seconds < gateRootSweep.recoverySeconds) break;
                state.act = GateRootAct.Approach;
                state.seconds = 0;
                stopClip(step, root);
                break;
            case GateRootAct.Recoil:
                if (state.seconds < gateRootTuning.recoilSeconds) break;
                state.act = GateRootAct.Approach;
                state.seconds = 0;
                stopClip(step, root);
                break;
        }
        writeRoot(step, root, state, isWaiting);
    });
}

//  ponytail: each kind's body made once at its table's scale, so a scale
//  the devtools tune leaves the knock's wall test at the first; a shape
//  read per knock lifts it.
const knockShapes = Object.fromEntries(
    Object.values(GateRootVariant).map((variant) => [
        variant,
        sphere({
            radius: gateRootTuning.radius * gateRootVariants[variant].scale,
        }),
    ]),
) as Record<GateRootVariant, ReturnType<typeof sphere>>; // fromEntries types its keys as string
const fixedBodies = [RigidBodyType.Fixed];
const knockFrom = new Vector3();
const knockWay = new Vector3();

/** Counts down each Gate Root's hit pause, then hops it along its
 *  knockback, stopped short of a wall, a dead one's pile included, and
 *  lands it on the step after, folding it there if the blow killed it. */
//  ponytail: a game-side knockback by teleport with its own hop clip, as a
//  chaser takes no push; a push on the chase body that plays a drawn
//  stagger, in the engine's chaser, lifts it.
function stepKnocks(step: AuthoritativeStep) {
    readEach(step.world, roots, ([held, , transform], root) => {
        if (
            held.pauseSeconds === 0 &&
            held.knockSeconds === 0 &&
            !held.isHopping &&
            !held.isDeathOwed
        )
            return;
        Object.assign(state, held);
        const dt = step.deltaSeconds;
        if (state.pauseSeconds > 0) {
            state.pauseSeconds = countDown(state.pauseSeconds, dt);
            setTrait(step, root, GateRootTrait, state);
            return;
        }
        if (state.knockSeconds === 0) {
            if (state.isHopping) {
                state.isHopping = false;
                state.staggers += 1;
                if (!state.isDeathOwed)
                    playClip(step, root, gateRootStagger.clip, {
                        start: gateRootStagger.landStart,
                        hold: true,
                    });
            }
            if (state.isDeathOwed) fold(step, root, state);
            setTrait(step, root, GateRootTrait, state);
            return;
        }
        if (!state.isHopping) {
            state.isHopping = true;
            playClip(step, root, gateRootStagger.clip, {
                end: gateRootStagger.landStart,
                hold: true,
                speed: gateRootStagger.landStart / state.knockSeconds,
            });
        }
        const seconds = Math.min(dt, state.knockSeconds);
        state.knockSeconds = Math.max(0, state.knockSeconds - dt);
        const at = transform.position;
        const speed = measureLength(state.knockX, state.knockZ);
        let travel = speed * seconds;
        if (travel > 0) {
            knockWay.set(state.knockX / speed, 0, state.knockZ / speed);
            //  Its body's width, just clear of the ground, so a step as high
            //  as its knee stops it.
            const radius = gateRootTuning.radius * readKind(state).scale;
            knockFrom.set(at.x, at.y + radius + 0.05, at.z);
            const wall = castShape(step, {
                shape: knockShapes[state.variant],
                from: knockFrom,
                direction: knockWay,
                maxDistance: travel,
                ignore: [root],
                bodyTypes: fixedBodies,
            });
            if (wall) {
                travel = Math.max(0, wall.distance - 0.01);
                state.knockSeconds = 0;
            }
            teleport(step, root, {
                position: {
                    x: at.x + knockWay.x * travel,
                    y: at.y,
                    z: at.z + knockWay.z * travel,
                },
                keepVelocity: false,
            });
        }
        setTrait(step, root, GateRootTrait, state);
    });
}

/** Stands every Gate Root at its home, whole, at full health and
 *  approaching: a devtools action's reset, so a tester fights again. */
export function raiseGateRoots(authority: Authority, world: World) {
    readEach(world, roots, ([held, , transform], root) => {
        const health = readTrait(root, HealthTrait);
        if (health && health.current < health.maximum)
            dealHealing(authority, root, {
                amount: health.maximum - health.current,
            });
        removeTrait(authority, root, DownedTrait);
        teleport(authority, root, {
            position: {
                x: held.homeX,
                y: transform.position.y,
                z: held.homeZ,
            },
            keepVelocity: false,
        });
        Object.assign(state, held);
        state.act = GateRootAct.Approach;
        state.seconds = 0;
        state.pauseSeconds = 0;
        state.knockSeconds = 0;
        state.isHopping = false;
        state.isDeathOwed = false;
        writeRoot(authority, root, state);
        stopClip(authority, root);
    });
}

/** Metres a second its last move must cover for it to walk. */
const walkingSpeed = 0.05;

/** Writes each Gate Root's pose from the ground this tick's move covered:
 *  a `CharacterSprite` plays the walk only from a `Run` pose, and the
 *  engine resolves a pose only for a steered character, which a chaser
 *  is not. */
//  ponytail: a game-side pose over the engine's gap; a CharacterSprite that
//  picks its walk from the ground speed of an unposed mover lifts it.
function poseRoots(step: AuthoritativeStep) {
    readEach(step.world, posedRoots, ([, character, pose], root) => {
        const state =
            character.groundSpeed > walkingSpeed
                ? PoseState.Run
                : PoseState.Idle;
        if (pose.state !== state) setTrait(step, root, PoseTrait, { state });
    });
}

/** The Gate Roots: their hits taken, their deaths, and their tell,
 *  sweep and recovery, one attacking at a time. */
export const gateRoots = definePlugin(() => ({
    name: "gate-roots",
    systems: [
        defineSystem({ name: "hits", phase: Phase.Rules, run: takeHits }),
        defineSystem({
            name: "cleaves",
            phase: Phase.Rules,
            run: takeCleaves,
        }),
        defineSystem({
            name: "skillHits",
            phase: Phase.Rules,
            run: takeSkillHits,
        }),
        defineSystem({ name: "deaths", phase: Phase.Rules, run: foldDead }),
        defineSystem({ name: "acts", phase: Phase.Rules, run: stepRoots }),
        defineSystem({ name: "knocks", phase: Phase.Rules, run: stepKnocks }),
        defineSystem({ name: "burns", phase: Phase.Rules, run: tickBurns }),
        defineSystem({
            name: "chills",
            phase: Phase.Input,
            predicted: true,
            run: stepChills,
        }),
        defineSystem({
            name: "poses",
            phase: Phase.Physics,
            after: [core.systems.physics],
            run: poseRoots,
        }),
    ],
}));
