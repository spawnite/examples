import {
    addTrait,
    ChaseMode,
    ChaseTrait,
    cosine,
    createQuery,
    defineTrait,
    destroy,
    findCharacter,
    HealthTrait,
    DisconnectReason,
    pauseDayClock,
    readCommands,
    readConditionsHold,
    readPlayerId,
    Reach,
    readEach,
    resumeDayClock,
    setTimeOfDay,
    spawn,
    TargetableTrait,
    sine,
    teleport,
    type AuthoritativeStep,
    type Entity,
    type PlayerDisconnectContext,
    type PlayerEntity,
    type PlayerLeaveContext,
} from "@spawnite/engine/core";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import { Quaternion, Vector3 } from "three";
import { Band } from "../gathering/bands";
import {
    DeepShadeTrait,
    readDeepCell,
    spawnDeepShade,
} from "../deep/population";
import { readGroundHeight } from "../night/ground";
import {
    bandHealth,
    createShadeTraits,
    readShadeScale,
    ShadeKind,
} from "../night/shades";
import { ashenSpeeds } from "../night/table";
import {
    GunCheckStage,
    gunFamilies,
    listFamily,
    readFamily,
    readRoundItem,
    roundKinds,
    WeaponId,
    weaponIds,
    GunRefusal,
} from "./arms";
import { arms } from "./arms.plugin";

//  The play check's world, which the game's creator stands from the
//  devtools: the woodsman put where a step of the check plays, the hour
//  held, both guns and their rounds in the bag, and still stand-ins of
//  each band's creatures at the distances the step reads. A creator's
//  command, so no player's page can send it.

/** Marks a stand-in the check stood, which the next stage clears. */
export const StandInTrait = defineTrait(
    "gunCheckStandIn",
    {
        /** The player id of the creator who stood it, whose page's drop
         *  clears it. */
        by: "",
    },
    //  No page learns who holds the creator claim.
    { reach: Reach.Authority },
);

/** Marks the stand check whose hour holds the game's clock, by the player
 *  id of the creator who stood it: that page's drop runs the clock again,
 *  whatever became of the stand-ins. */
const CheckClockTrait = defineTrait(
    "gunCheckClock",
    { by: "" },
    { reach: Reach.Authority },
);

/** The counted rounds the check's bag holds: 12 revolver and 6 rifle
 *  rounds of each crafted tier, so the check can step the kinds. The
 *  guns' plain rounds never run out. */
export const checkRounds: Record<string, number> = {
    "revolver-charcoal-rounds": 12,
    "revolver-heart-charcoal-rounds": 12,
    "rifle-charcoal-rounds": 6,
    "rifle-heart-charcoal-rounds": 6,
};

/** One stand-in: its kind, metres ahead of the woodsman and to his right,
 *  its health, and whether it comes at him, or hunts him as the Deep's
 *  creatures do, from its notice to its blow. */
export interface StandIn {
    kind: ShadeKind;
    ahead: number;
    right: number;
    health: number;
    isComing?: boolean;
    isHunting?: boolean;
}

/** Where a stage stands the woodsman, the way he faces in degrees as the
 *  camera's yaw reads it, the hour it holds, its stand-ins, and the
 *  refits it arms, each in its family's first gun's place. */
export interface Stage {
    at: { x: number; z: number };
    yawDegrees: number;
    hour: number;
    standIns: readonly StandIn[];
    refits?: readonly WeaponId[];
}

/** Where every stage stands the woodsman on the valley: on the plaza's
 *  grass 45 m south of the Pine, 8 m out from the line of the fort's
 *  south-east wall and past its corner, facing along it with the fort on
 *  his left. `test/pine/fortWays.test.ts` casts every stand-in's lane
 *  through the plaza's colliders. */
const plazaRim = { x: 2.12, z: 44.55 };
/** Along the south-east wall, toward the north-east. */
const alongWall = -45;
/** The valley's dusk, 18:36: the sun down behind the ridge and the sky's
 *  last light, as the plaza's stages read it on 2026-11-05. */
const valleyDusk = 18.6;

export const stages: Record<
    Exclude<GunCheckStage, GunCheckStage.Clear>,
    Stage
> = {
    [GunCheckStage.NightRim]: {
        at: plazaRim,
        yawDegrees: alongWall,
        hour: 19.7143,
        refits: [WeaponId.Rifle],
        standIns: [
            {
                kind: ShadeKind.Caster,
                ahead: 20,
                right: 4,
                health: bandHealth[3].caster,
            },
            {
                kind: ShadeKind.Breaker,
                ahead: 40,
                right: -4,
                health: bandHealth[3].breaker,
                isComing: true,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 30,
                right: -3,
                health: bandHealth[3].shade,
                isComing: true,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 33,
                right: 3,
                health: bandHealth[3].shade,
                isComing: true,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 36,
                right: 0,
                health: bandHealth[3].shade,
                isComing: true,
            },
        ],
    },
    [GunCheckStage.StartRim]: {
        at: plazaRim,
        yawDegrees: alongWall,
        hour: valleyDusk,
        standIns: [
            {
                kind: ShadeKind.Shade,
                ahead: 10,
                right: -2,
                health: bandHealth[1].shade,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 15,
                right: 2,
                health: bandHealth[1].shade,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 20,
                right: 0,
                health: bandHealth[1].shade,
            },
            {
                kind: ShadeKind.Caster,
                ahead: 18,
                right: 4,
                health: bandHealth[1].caster,
            },
        ],
    },
    //  Band 3's, the magazine refit's matched band.
    [GunCheckStage.RifleRange]: {
        at: plazaRim,
        yawDegrees: alongWall,
        hour: 12.8,
        refits: [WeaponId.Rifle],
        standIns: [
            {
                kind: ShadeKind.Shade,
                ahead: 15,
                right: 0,
                health: bandHealth[3].shade,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 30,
                right: -2,
                health: bandHealth[3].shade,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 55,
                right: 5,
                health: bandHealth[3].shade,
            },
            {
                kind: ShadeKind.Caster,
                ahead: 25,
                right: 5,
                health: bandHealth[3].caster,
            },
        ],
    },
    //  The engine's strike stage builds the stage for every creature. This
    //  one serves the common's lunge.
    [GunCheckStage.ShadeStrike]: {
        at: { x: 21.9, z: 80 },
        yawDegrees: -137,
        hour: 14.1429,
        standIns: [
            {
                //  Off the woodsman's line, so the shoulder camera sees
                //  it past him as it comes.
                kind: ShadeKind.Shade,
                ahead: 4,
                right: 2.5,
                health: bandHealth[3].shade,
                isHunting: true,
            },
        ],
    },
    //  Band 2's shades, the double action's matched band.
    [GunCheckStage.RevolverRim]: {
        at: plazaRim,
        yawDegrees: alongWall,
        hour: valleyDusk,
        refits: [WeaponId.DoubleActionRevolver],
        standIns: [
            {
                kind: ShadeKind.Shade,
                ahead: 8,
                right: -1.5,
                health: bandHealth[2].shade,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 10,
                right: 1.5,
                health: bandHealth[2].shade,
            },
            {
                kind: ShadeKind.Shade,
                ahead: 12,
                right: 0,
                health: bandHealth[2].shade,
            },
        ],
    },
};

/** Where `standIn` stands on the ground for `stage`: its metres ahead
 *  along the way the woodsman faces, and to his right. */
export function placeStandIn(stage: Stage, standIn: StandIn) {
    const yaw = (stage.yawDegrees * Math.PI) / 180;
    //  A yaw turns the engine's forward, -z, about the upright.
    const aheadX = -sine(yaw);
    const aheadZ = -cosine(yaw);
    return {
        x: stage.at.x + aheadX * standIn.ahead - aheadZ * standIn.right,
        z: stage.at.z + aheadZ * standIn.ahead + aheadX * standIn.right,
    };
}

const standIns = createQuery(StandInTrait);
const checkClocks = createQuery(CheckClockTrait);
//  Written in place by each read that destroys what it found, since the
//  clock's read runs on every step.
const found: Entity[] = [];
/** Metres from the woodsman a coming stand-in stops. */
const comingReach = 2;
//  Written in place for each stand-in.
const up = new Vector3(0, 1, 0);
const facing = new Quaternion();

/** What `clearStandIns` takes. */
interface ClearStandInsOptions {
    /** Only the stand-ins this creator's player id stood; every one where
     *  left out. */
    by?: string;
}

/** Removes the stand-ins the check stood, each with a hunter's den. */
function clearStandIns(
    step: AuthoritativeStep,
    { by }: ClearStandInsOptions = {},
) {
    found.length = 0;
    readEach(step.world, standIns, ([standIn], entity) => {
        if (by === undefined || standIn.by === by) found.push(entity);
    });
    for (const entity of found) {
        const den = entity.get(DeepShadeTrait)?.den;
        if (den?.isAlive()) destroy(step, den);
        destroy(step, entity);
    }
}

/** The one gun of each family `stage` arms: its named refit, or the
 *  family's first gun. A family's key draws one gun of it. */
function listArmed(stage: Stage) {
    return gunFamilies.map(
        (family) =>
            stage.refits?.find((gun) => readFamily(gun) === family) ??
            listFamily(family)[0],
    );
}

/** What `armGun` takes. */
export interface ArmGunOptions {
    gun: WeaponId;
}

/** Puts `gun` in `character`'s bag in place of its family's other gun,
 *  and tops its counted rounds of each kind up to the check's, as far as the bag has room: a
 *  full bag takes fewer rounds, or none. */
export function armGun(
    step: AuthoritativeStep,
    character: Entity,
    { gun }: ArmGunOptions,
) {
    //  The family's other gun goes first, freeing its weapon slot.
    const family = readFamily(gun);
    for (const other of weaponIds) {
        const held = countItem(character, other);
        if (other !== gun && readFamily(other) === family && held > 0)
            removeItem(step, character, { item: other, count: held });
    }
    if (countItem(character, gun) === 0)
        addItem(step, character, { item: gun, count: 1 });
    for (const kind of roundKinds) {
        const item = readRoundItem(gun, kind);
        if (item === null) continue;
        const short = (checkRounds[item] ?? 0) - countItem(character, item);
        if (short > 0) addItem(step, character, { item, count: short });
    }
}

/** Arms `character` with one gun of each family `stage` names and the
 *  check's rounds, in place of every other gun. */
function armForCheck(step: AuthoritativeStep, character: Entity, stage: Stage) {
    for (const gun of listArmed(stage)) armGun(step, character, { gun });
}

/** What `standStage` takes: the stage, and the player id of the creator
 *  who stands it. */
interface StandStageOptions {
    stage: Stage;
    by: string;
}

/** Stands `stage` for `character`. */
function standStage(
    step: AuthoritativeStep,
    character: Entity,
    { stage, by }: StandStageOptions,
) {
    const world = step.world;
    const yaw = (stage.yawDegrees * Math.PI) / 180;
    const { x, z } = stage.at;
    teleport(step, character, {
        position: { x, y: readGroundHeight(world, x, z), z },
        rotation: facing.setFromAxisAngle(up, yaw),
        keepVelocity: false,
    });
    setTimeOfDay(step, stage.hour);
    pauseDayClock(step);
    //  Each faces the woodsman, its front toward him.
    const toward = facing.setFromAxisAngle(up, yaw + Math.PI);
    for (const standIn of stage.standIns) {
        const { x: standX, z: standZ } = placeStandIn(stage, standIn);
        if (standIn.isHunting) {
            //  The Deep's own common, its den on its spot, so the Deep's
            //  hunt notices, chases and strikes the player.
            const common = spawnDeepShade(step, {
                kind: ShadeKind.Shade,
                band: Band.Third,
                cell: readDeepCell(standX, standZ),
                at: {
                    x: standX,
                    y: readGroundHeight(world, standX, standZ),
                    z: standZ,
                },
            });
            addTrait(step, common, StandInTrait, { by });
            continue;
        }
        spawn(step, {
            position: [standX, readGroundHeight(world, standX, standZ), standZ],
            rotation: toward,
            scale: readShadeScale(standIn.kind),
            traits: [
                ...createShadeTraits(standIn.kind, null),
                HealthTrait({
                    current: standIn.health,
                    maximum: standIn.health,
                }),
                TargetableTrait,
                StandInTrait({ by }),
                //  One that comes chases the woodsman round the trunks at a
                //  shade's pace and stops a stride from him.
                ...(standIn.isComing
                    ? [
                          ChaseTrait({
                              speed: ashenSpeeds.common,
                              reach: comingReach,
                              target: character,
                              mode: ChaseMode.Route,
                              orientToMovement: true,
                          }),
                      ]
                    : []),
            ],
        });
    }
}

/** Runs the game's clock again where a check `by` stood holds it, or any
 *  check with `by` left out. A hold on the hour leaves the game's clock as
 *  it stands, so under one the check's mark stays, owned by nobody, until
 *  `resumeLeftCheckClock` finds the hold gone. */
function letCheckClockGo(step: AuthoritativeStep, by?: string) {
    found.length = 0;
    readEach(step.world, checkClocks, ([clock], entity) => {
        if (by === undefined || clock.by === by) found.push(entity);
    });
    if (found.length === 0) return;
    for (const entity of found) destroy(step, entity);
    if (readConditionsHold(step.world)?.startHour !== undefined)
        spawn(step, { traits: [CheckClockTrait({ by: "" })] });
    else resumeDayClock(step);
}

/** Runs the game's clock again for a check whose creator went or cleared
 *  it under a hold on the hour, once that hold is gone. */
export function resumeLeftCheckClock(step: AuthoritativeStep) {
    if (readConditionsHold(step.world)?.startHour !== undefined) return;
    found.length = 0;
    readEach(step.world, checkClocks, ([clock], entity) => {
        if (clock.by === "") found.push(entity);
    });
    if (found.length === 0) return;
    for (const entity of found) destroy(step, entity);
    resumeDayClock(step);
}

/** Clears what `player`'s page stood as it drops, and runs the clock again
 *  where its stand check holds it: a creator's stand check lasts the
 *  page's life, so a hard refresh rejoins on the game's clock. Another
 *  creator's check stands on. A restart on an edit keeps it. */
export function clearDroppedCheck({
    step,
    player,
    reason,
}: PlayerDisconnectContext) {
    if (reason === DisconnectReason.Dropped) clearPlayerCheck(step, player);
}

/** Clears what `player` stood as the player leaves, whether the page
 *  dropped first or left on purpose. */
export function clearLeavingCheck({ step, player }: PlayerLeaveContext) {
    clearPlayerCheck(step, player);
}

/** Clears the stand-ins `player` stood, and runs the clock again where
 *  `player`'s check holds it. */
function clearPlayerCheck(step: AuthoritativeStep, player: PlayerEntity) {
    const by = readPlayerId(player);
    clearStandIns(step, { by });
    letCheckClockGo(step, by);
}

/** Answers each check command: clears the last stage's stand-ins, then
 *  stands the one asked for. */
export function takeCheckOrders(step: AuthoritativeStep) {
    resumeLeftCheckClock(step);
    for (const order of readCommands(step, arms.commands.standCheck)) {
        const character = findCharacter(step.world, order.player);
        if (!character) {
            order.refuse(GunRefusal.NoCharacter);
            continue;
        }
        clearStandIns(step);
        const { stage } = order.payload;
        //  Clear lets the held hour run again, so the night comes.
        if (stage === GunCheckStage.Clear) {
            letCheckClockGo(step);
            resumeDayClock(step);
        } else {
            //  The new stage pauses the clock anew.
            found.length = 0;
            readEach(step.world, checkClocks, (_, entity) =>
                found.push(entity),
            );
            for (const entity of found) destroy(step, entity);
            const by = readPlayerId(order.player);
            armForCheck(step, character, stages[stage]);
            standStage(step, character, { stage: stages[stage], by });
            spawn(step, { traits: [CheckClockTrait({ by })] });
        }
        order.accept();
    }
}
