import {
    addTrait,
    castRay,
    CharacterTrait,
    createQuery,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    editTrait,
    emitEvent,
    Faction,
    measureLength,
    Phase,
    readEach,
    RigidBodyType,
    TargetableTrait,
    TransformTrait,
    type Entity,
    type EntityAuthority,
    type PredictedEntity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { Vector3 } from "three";
import {
    burns,
    igniteBody,
    markSkill,
    measureSkillDamage,
    SkillName,
    strikeArea,
    strikeBody,
    type Burn,
} from "./skillHits";
import {
    isInSwingArea,
    SwingShape,
    SwordTrait,
    swordplay,
    type SwordState,
} from "./swordplay";

//  Every shot this game flies: the staff's bolts and orbs, and the sword's
//  wave and Skyfall, so one system flies them all. The engine's
//  projectile weapon spawns an entity a shot, draws a model, deals through
//  its own damage event past the Gate Root's blow, and hits only the first
//  target; this one keeps a pool on each shooter and strikes through the
//  skills' own hit, so the numbers, the hit feel and the combo read it.
//  ponytail: a game-side pooled projectile; a pool, a pierce and a hit
//  callback on the engine's projectile kinds would lift it.

/** Bodies a shot remembers striking, so a piercing one strikes each once. */
const struckMemory = 8;

/** Each kind of projectile, by name. */
export enum ProjectileName {
    /** The staff's bolt of energy, on the left button. */
    Bolt = "bolt",
    /** The rhythm's third bolt, larger, which pierces one body. */
    GreatBolt = "great-bolt",
    /** The staff's orb on the right button, bursting where it lands. */
    Orb = "orb",
    /** The orb charged by a held right button: larger, wider, harder. */
    ChargedOrb = "charged-orb",
    /** The blade Skyfall drops from above, landing where it was called. */
    Skyfall = "skyfall",
    /** The staff's fire bolt, a skill on the bar, which sets its body
     *  burning. */
    FireBolt = "fire-bolt",
}

/** How a projectile's flight ended. */
export enum ProjectileEnd {
    /** It struck a body and had no pierce left, or burst on one. */
    Body = "body",
    /** It met a prop's or a wall's face. */
    Surface = "surface",
    /** It ran its range out. */
    Range = "range",
}

/** One kind of projectile: its flight, its hit and its look's name. A new
 *  kind is one more row. */
export interface ProjectileKind {
    name: ProjectileName;
    /** The skill its hits and marks go out as, which the numbers, the hit
     *  feel and the marks' table read. */
    skill: SkillName;
    /** Metres a second. */
    speed: number;
    /** Metres it flies before it ends. */
    range: number;
    /** Metres round its middle that meet a body. */
    radius: number;
    /** Metres above the shooter's feet it flies at. */
    height: number;
    /** Bodies it passes through after the first it strikes: 0 stops at
     *  the first. */
    pierce: number;
    /** Health a hit takes before the combo's stacks add theirs. */
    damage: number;
    /** Metres a hit knocks a body along the flight. */
    knock: number;
    /** Seconds a hit holds a struck body still. */
    pauseSeconds: number;
    /** Metres round its end it strikes every body, where it ends on a body
     *  or a face; 0 for none, when it strikes only what it meets. */
    burstRadius: number;
    /** Whether its range's end lands it, bursting and marking there, as
     *  a lobbed orb does, rather than fading in the air as a bolt does. */
    isLandedAtRange: boolean;
    /** Whether it flies over every body and face and meets only where it
     *  lands, as a blade dropped from above does. */
    isOverhead: boolean;
    /** The burn a hit sets on the body it strikes; left out, none. */
    burn?: Burn;
}

//  Diablo IV's fire bolt hits once and burns on (from memory): most of
//  its harm is the burn's. Here about half is, so a hit still reads.
/** The fire bolt's numbers, which its skill row tunes live. */
export const fireBoltTuning = {
    cooldownSeconds: 1.5,
    /** Health its hit takes before the combo's stacks add theirs. */
    damage: 2,
    /** Seconds the struck body burns, the seconds between its ticks and
     *  the health each takes: three ticks of 1, as a tick takes no less. */
    burnSeconds: 3,
    burnTickSeconds: 1,
    burnDamage: 1,
};

/** The shared kinds, by name. */
export const projectileKinds: Readonly<Record<ProjectileName, ProjectileKind>> =
    {
        //  A bolt does less than a sword's swing, about two thirds
        //  of its damage a second over the rhythm, as a ranged
        //  weapon pays for its reach in Hades and Children of Morta.
        [ProjectileName.Bolt]: {
            name: ProjectileName.Bolt,
            skill: SkillName.StaffBolt,
            speed: 22,
            range: 9,
            radius: 0.2,
            height: 0.6,
            pierce: 0,
            damage: 1,
            knock: 0.15,
            pauseSeconds: 1 / 60,
            burstRadius: 0,
            isLandedAtRange: false,
            isOverhead: false,
        },
        [ProjectileName.GreatBolt]: {
            name: ProjectileName.GreatBolt,
            skill: SkillName.StaffBolt,
            speed: 24,
            range: 10,
            radius: 0.3,
            height: 0.6,
            pierce: 1,
            damage: 2,
            knock: 0.35,
            pauseSeconds: 2 / 60,
            burstRadius: 0,
            isLandedAtRange: false,
            isOverhead: false,
        },
        [ProjectileName.Orb]: {
            name: ProjectileName.Orb,
            skill: SkillName.StaffOrb,
            speed: 12,
            range: 7,
            radius: 0.35,
            height: 0.6,
            pierce: 0,
            damage: 3,
            knock: 0.5,
            pauseSeconds: 3 / 60,
            burstRadius: 1.6,
            isLandedAtRange: true,
            isOverhead: false,
        },
        [ProjectileName.ChargedOrb]: {
            name: ProjectileName.ChargedOrb,
            skill: SkillName.StaffOrb,
            speed: 14,
            range: 8,
            radius: 0.45,
            height: 0.6,
            pierce: 0,
            damage: 6,
            knock: 0.9,
            pauseSeconds: 5 / 60,
            burstRadius: 2.4,
            isLandedAtRange: true,
            isOverhead: false,
        },
        //  Skyfall's launch sets its range to the point it was called on
        //  and its speed to land there after the tell, whatever the range.
        [ProjectileName.Skyfall]: {
            name: ProjectileName.Skyfall,
            skill: SkillName.Skyfall,
            speed: 15,
            range: 4.5,
            radius: 0.3,
            height: 0,
            pierce: 0,
            damage: 4,
            knock: 0.6,
            pauseSeconds: 4 / 60,
            burstRadius: 1.6,
            isLandedAtRange: true,
            isOverhead: true,
        },
        [ProjectileName.FireBolt]: {
            name: ProjectileName.FireBolt,
            skill: SkillName.FireBolt,
            speed: 18,
            range: 9,
            radius: 0.375,
            height: 0.6,
            pierce: 0,
            damage: fireBoltTuning.damage,
            knock: 0.3,
            pauseSeconds: 2 / 60,
            burstRadius: 0,
            isLandedAtRange: false,
            isOverhead: false,
            burn: fireBoltTuning,
        },
    };

/** One shot in flight, or a slot waiting for one. */
export interface Shot {
    isLive: boolean;
    kind: ProjectileKind;
    /** Its serial among the shooter's shots, 1 up, so a view plays each
     *  launch once. */
    serial: number;
    /** Its middle. */
    x: number;
    y: number;
    z: number;
    aimX: number;
    aimZ: number;
    /** The way the shooter's body faced as it let the shot go, which
     *  can differ from the aim where the aim was taken again at the
     *  release: a view leaves the shot from that body's pose. */
    launchAimX: number;
    launchAimZ: number;
    /** Metres a second, and the metres it flies before it ends. */
    speed: number;
    range: number;
    /** Metres flown. */
    travelled: number;
    /** Health a hit takes, before the combo's bonus at the hit. */
    damage: number;
    /** The combo's level it was fired at, which its numbers' colour
     *  reads; 0 for none. */
    level: number;
    /** Metres round its end it strikes every body; 0 for none. */
    burstRadius: number;
    /** How it ended, once it has. */
    end: ProjectileEnd;
    /** The bodies it struck, the first `struckCount` of them. */
    struck: (Entity | 0)[];
    struckCount: number;
}

/** Shots a shooter keeps in flight at once; the next takes the oldest. */
export const projectilePoolSize = 32;

const makeShot = (): Shot => ({
    isLive: false,
    kind: projectileKinds[ProjectileName.Bolt],
    serial: 0,
    x: 0,
    y: 0,
    z: 0,
    aimX: 0,
    aimZ: -1,
    launchAimX: 0,
    launchAimZ: -1,
    speed: 0,
    range: 0,
    travelled: 0,
    damage: 0,
    level: 0,
    burstRadius: 0,
    end: ProjectileEnd.Range,
    struck: Array.from({ length: struckMemory }, () => 0 as const),
    struckCount: 0,
});

/** A shooter's shots, made once and written in place, and how many it
 *  has fired. A class, so the engine hands it as itself, with no copy a
 *  read. */
export class ShotPool {
    readonly shots: readonly Shot[] = Array.from(
        { length: projectilePoolSize },
        makeShot,
    );
    fired = 0;
}

/** A shooter's pool of shots. */
//  ponytail: written in place on the one step a game with no room runs;
//  a room would need the pool predicted and rolled back with the step.
export const ProjectilesTrait = defineTrait(
    "projectiles",
    { pool: () => new ShotPool() },
    { predicted: true },
);

/** A shot's flight ended: its kind, where, its flight's way and how. Its
 *  burst and sound read it. */
export const ProjectileEndedEvent = defineEvent("projectileEnded", () => ({
    kind: ProjectileName.Bolt as ProjectileName,
    x: 0,
    y: 0,
    z: 0,
    aimX: 0,
    aimZ: -1,
    end: ProjectileEnd.Range as ProjectileEnd,
    level: 0,
    /** Metres round its end it struck every body; 0 for none. */
    burstRadius: 0,
}));

/** What `fireProjectile` takes: the kind, the shooter's feet it leaves
 *  from, the unit way it flies on the ground, and its speed, range,
 *  damage, combo level and burst where they differ from the kind's. */
export interface ProjectileLaunch {
    kind: ProjectileKind;
    from: { x: number; y: number; z: number };
    aimX: number;
    aimZ: number;
    /** The way the body faced as it let the shot go, the aim where left
     *  out. */
    launchAim?: { x: number; z: number };
    speed?: number;
    range?: number;
    damage?: number;
    level?: number;
    burstRadius?: number;
}

/** Fires a shot from `shooter`'s pool, taking its oldest slot, and
 *  answers it. The shot flies from the projectile system's next run, on
 *  this step where the caller's system runs before it. */
export function fireProjectile(
    writer: PredictedStep | EntityAuthority,
    shooter: PredictedEntity,
    launch: ProjectileLaunch,
): Shot {
    if (!shooter.has(ProjectilesTrait))
        throw new Error(
            "fireProjectile: the shooter has no ProjectilesTrait. List projectiles() among the game's plugins, which gives every character one.",
        );
    const { pool } = editTrait(writer, shooter, ProjectilesTrait);
    pool.fired += 1;
    const shot = pool.shots[(pool.fired - 1) % pool.shots.length];
    shot.isLive = true;
    shot.kind = launch.kind;
    shot.serial = pool.fired;
    shot.x = launch.from.x;
    shot.y = launch.from.y + launch.kind.height;
    shot.z = launch.from.z;
    shot.aimX = launch.aimX;
    shot.aimZ = launch.aimZ;
    shot.launchAimX = launch.launchAim?.x ?? launch.aimX;
    shot.launchAimZ = launch.launchAim?.z ?? launch.aimZ;
    shot.speed = launch.speed ?? launch.kind.speed;
    shot.range = launch.range ?? launch.kind.range;
    shot.travelled = 0;
    shot.damage = launch.damage ?? launch.kind.damage;
    shot.level = launch.level ?? 0;
    shot.burstRadius = launch.burstRadius ?? launch.kind.burstRadius;
    shot.struckCount = 0;
    return shot;
}

const shooters = createQuery(ProjectilesTrait, SwordTrait);
const targets = createQuery(TargetableTrait, TransformTrait);
const fixedBodies = [RigidBodyType.Fixed];
const rayFrom = new Vector3();
const rayWay = new Vector3();
const aimed = { x: 0, z: 0 };
const offset = { x: 0, z: 0 };
const feet = { x: 0, y: 0, z: 0 };
const stretch = {
    shape: SwingShape.Line,
    reach: 0,
    width: 0,
    arcRadians: 0,
};
const burst = {
    shape: SwingShape.Arc,
    reach: 0,
    width: 0,
    arcRadians: 2 * Math.PI,
};
const faceLine = {
    shape: SwingShape.Line,
    reach: 0.8,
    width: 0.4,
    arcRadians: 0,
};
//  The metres before a face its mark's line starts.
const faceLead = 0.5;

const hasStruck = (shot: Shot, entity: Entity) => {
    for (let index = 0; index < shot.struckCount; index += 1)
        if (shot.struck[index] === entity) return true;
    return false;
};

/** Metres along `shot`'s stretch of `length` to the first prop's or
 *  wall's face, or Infinity. A body is the fight's own and no surface. */
function findFace(
    step: PredictedStep,
    shooter: Entity,
    shot: Shot,
    length: number,
) {
    rayFrom.set(shot.x, shot.y, shot.z);
    rayWay.set(shot.aimX, 0, shot.aimZ);
    return castToFace(step, shooter, length);
}

/** What `isLaunchBlocked` takes: the kind and the feet a launch leaves,
 *  and the point it was moved to. */
export interface LaunchPath extends Pick<ProjectileLaunch, "kind" | "from"> {
    to: ProjectileLaunch["from"];
}

/** Whether a prop's or wall's face stands on the ground between `from`
 *  and `to` at `kind`'s height over `from`: a shot launched off its
 *  shooter's body, as the staff's from its gem, crosses it unseen. */
export function isLaunchBlocked(
    step: PredictedStep,
    shooter: Entity,
    launch: LaunchPath,
) {
    const { from, to, kind } = launch;
    const length = measureLength(to.x - from.x, to.z - from.z);
    if (length < 1e-3) return false;
    rayFrom.set(from.x, from.y + kind.height, from.z);
    rayWay.set((to.x - from.x) / length, 0, (to.z - from.z) / length);
    return castToFace(step, shooter, length) < Infinity;
}

/** Metres along the ray `rayFrom` and `rayWay` hold to the first prop's
 *  or wall's face within `length`, or Infinity. */
function castToFace(step: PredictedStep, shooter: Entity, length: number) {
    const hit = castRay(step.world, {
        from: rayFrom,
        direction: rayWay,
        maxDistance: length,
        ignore: [shooter],
        bodyTypes: fixedBodies,
    });
    if (!hit) return Infinity;
    if (hit.entity.has(TargetableTrait) || hit.entity.has(CharacterTrait))
        return Infinity;
    return hit.distance;
}

let nearest: Entity | 0 = 0;
let nearestAlong = Infinity;

/** The nearest standing hostile body `shot` has not struck within its
 *  stretch of `length`, short of `limit`, into `nearest`. */
function findBody(
    step: PredictedStep,
    shot: Shot,
    length: number,
    limit: number,
) {
    nearest = 0;
    nearestAlong = Infinity;
    aimed.x = shot.aimX;
    aimed.z = shot.aimZ;
    stretch.reach = length;
    stretch.width = 2 * shot.kind.radius;
    readEach(step.world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        if (hasStruck(shot, entity)) return;
        offset.x = transform.position.x - shot.x;
        offset.z = transform.position.z - shot.z;
        if (!isInSwingArea(stretch, aimed, offset)) return;
        const along = Math.max(0, offset.x * aimed.x + offset.z * aimed.z);
        if (along > limit || along >= nearestAlong) return;
        nearest = entity;
        nearestAlong = along;
    });
}

/** Moves `shot` `distance` along its flight. */
function advance(shot: Shot, distance: number) {
    shot.x += shot.aimX * distance;
    shot.z += shot.aimZ * distance;
    shot.travelled += distance;
}

/** Ends `shot` where it stands: its burst, its mark where it met a face
 *  or landed, and the event its look reads. */
function endShot(
    step: PredictedStep,
    shooter: Entity,
    sword: SwordState,
    shot: Shot,
    end: ProjectileEnd,
    stopped?: Entity,
) {
    shot.isLive = false;
    shot.end = end;
    const { kind } = shot;
    const isLanded = end !== ProjectileEnd.Range || kind.isLandedAtRange;
    aimed.x = shot.aimX;
    aimed.z = shot.aimZ;
    feet.x = shot.x;
    feet.y = shot.y - kind.height;
    feet.z = shot.z;
    if (isLanded && shot.burstRadius > 0) {
        burst.reach = shot.burstRadius;
        strikeArea(step, shooter, {
            skill: kind.skill,
            area: burst,
            aim: aimed,
            from: feet,
            damage: shot.damage,
            knock: kind.knock,
            pauseSeconds: kind.pauseSeconds,
            level: shot.level,
            sword,
            stopped,
        });
        markSkill(step, shooter, {
            skill: kind.skill,
            area: burst,
            aim: aimed,
            from: feet,
        });
        return emitEnded(step, shooter, shot);
    }
    if (isLanded && end !== ProjectileEnd.Body) {
        //  A short line through where it ended, so the marks read the face
        //  it met and the ground under it.
        feet.x -= shot.aimX * faceLead;
        feet.z -= shot.aimZ * faceLead;
        markSkill(step, shooter, {
            skill: kind.skill,
            area: faceLine,
            aim: aimed,
            from: feet,
        });
    }
    emitEnded(step, shooter, shot);
}

/** Tells the views `shot` ended, on the step that decides outcomes. */
function emitEnded(step: PredictedStep, shooter: Entity, shot: Shot) {
    if (!step.authoritative) return;
    emitEvent(
        step,
        ProjectileEndedEvent,
        {
            kind: shot.kind.name,
            x: shot.x,
            y: shot.y,
            z: shot.z,
            aimX: shot.aimX,
            aimZ: shot.aimZ,
            end: shot.end,
            level: shot.level,
            burstRadius: shot.burstRadius,
        },
        { entity: shooter },
    );
}

/** Flies `shot` one step: strikes each body it meets, piercing as its
 *  kind allows, and ends it at a body, a face or its range. */
function flyShot(
    step: PredictedStep,
    shooter: PredictedEntity,
    sword: SwordState,
    shot: Shot,
) {
    const { kind } = shot;
    const length = Math.min(
        shot.speed * step.deltaSeconds,
        shot.range - shot.travelled,
    );
    if (kind.isOverhead) {
        advance(shot, length);
        if (shot.travelled >= shot.range - 1e-6)
            endShot(step, shooter, sword, shot, ProjectileEnd.Range);
        return;
    }
    const face = findFace(step, shooter, shot, length);
    const limit = Math.min(length, face);
    let flown = 0;
    let isLanded = false;
    for (;;) {
        //  The search starts where the shot now stands, so it reads only
        //  what is left of the step.
        findBody(step, shot, length - flown, limit - flown);
        const entity = nearest;
        if (entity === 0) break;
        advance(shot, nearestAlong);
        flown += nearestAlong;
        if (shot.burstRadius > 0) {
            endShot(step, shooter, sword, shot, ProjectileEnd.Body, entity);
            return;
        }
        if (shot.struckCount < struckMemory)
            shot.struck[shot.struckCount] = entity;
        shot.struckCount += 1;
        aimed.x = shot.aimX;
        aimed.z = shot.aimZ;
        const isStruck = strikeBody(step, entity, {
            skill: kind.skill,
            by: shooter,
            aim: aimed,
            damage: measureSkillDamage(shooter, shot.damage),
            knock: kind.knock,
            pauseSeconds: kind.pauseSeconds,
            level: shot.level,
        });
        //  A guarded body stops the shot as a struck one does.
        if (isStruck) {
            if (kind.burn) igniteBody(step, shooter, entity, kind.burn);
            isLanded = true;
        }
        if (shot.struckCount > kind.pierce) break;
    }
    if (isLanded) sword.landed += 1;
    if (shot.struckCount > kind.pierce) {
        endShot(step, shooter, sword, shot, ProjectileEnd.Body);
        return;
    }
    advance(shot, limit - flown);
    if (face <= length)
        endShot(step, shooter, sword, shot, ProjectileEnd.Surface);
    else if (shot.travelled >= shot.range - 1e-6)
        endShot(step, shooter, sword, shot, ProjectileEnd.Range);
}

/** Flies every shooter's shots one step. */
function flyShots(step: PredictedStep) {
    step.updateEachPredicted(shooters, ([held, sword], shooter) => {
        for (const shot of held.pool.shots)
            if (shot.isLive) flyShot(step, shooter, sword, shot);
    });
}

/** The pooled projectiles every character fires, flown after the
 *  character's attacks on each step. */
export const projectiles = definePlugin(() => ({
    name: "projectiles",
    requires: [characters, swordplay, burns],
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, ProjectilesTrait);
    },
    systems: [
        defineSystem({
            name: "fly",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: flyShots,
        }),
    ],
}));
