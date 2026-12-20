import {
    createQuery,
    DownedTrait,
    HealthTrait,
    measureLength,
    readEach,
    readPlayerId,
    ReadOnly,
    readSecondsSince,
    TransformTrait,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { CastingTrait } from "@spawnite/engine/abilities";
import { PieceTrait } from "@spawnite/engine/building";
import { countItem } from "@spawnite/engine/inventory";
import { isInHealingLight } from "../deep/healing";
import { isInBankLight } from "../gathering/banking";
import { readEmbers } from "../gathering/materials";
import { readBanked } from "../gathering/purse";
import type { GroupRecord } from "../group/group";
import { HomePiece } from "../home/pieces";
import { kilnRecipes, KilnInput } from "../home/kiln";
import { readLanternLights } from "../lantern/lantern";
import { isGuardedSite, readLandmarkSites } from "../landmarks/sites";
import { EmberDropTrait } from "../night/embers";
import { ShadeKind, ShadeTrait } from "../night/shades";
import {
    isFuelPausedByNight,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    type SiegeRecord,
} from "../night/siege";
import {
    isBiterDueWithin,
    readStreamPace,
    type BiterForecastOptions,
    type StreamForecastRecord,
} from "../night/stream";
import { startingKnobs, type NightRow } from "../night/table";
import { readCombatMarkSeconds } from "../pvp/combatMark";
import { isInClaimLightAt } from "../pvp/light";
import { readRoundItem, RoundKind, type WeaponId } from "../weapons/arms";
import { readCharacterLesson } from "../quickUse/healLesson";
import { LanternPieceTrait } from "../lantern/save";
import { Lesson } from "./lessons";

//  Each lesson's moment: whether it stands now for the page's player.

/** Metres from the player a hunter's wind-up counts as its tell at them. */
const tellReach = 4;
/** Metres from a guarded site's middle a player nears it within: outside
 *  a camp's own notice, so the crouch comes before the fight. */
const siteReach = 60;
/** Metres past a lit lantern's light within which a hurt player is near
 *  enough to walk into it. */
const lightNearReach = 30;

/** The page's guns as a moment reads them. */
export interface HeldGun {
    drawn: WeaponId | null;
    loaded: number | undefined;
}

/** What the moments read of the page. */
export interface LessonScene {
    /** The player, who carries the combat mark and the purse. */
    player: PlayerEntity | null;
    /** The player's character. */
    character: Entity | null;
    /** The player's group's record, or null with no group. */
    group: GroupRecord | null;
    /** The player's group's home lantern, or null before one stands. */
    home: Entity | null;
    /** The player's own night while it is fought, or null. */
    siege: Entity | null;
    gun: HeldGun;
}

/** Each kind the night's table counts apart from its waves' commons: every
 *  column of a row but those named here, which count no creature. */
export type CreatureCount = Exclude<
    keyof NightRow,
    | "level"
    | "waves"
    | "castersFrom"
    | "drop"
    | "pot"
    | "releaseScale"
    | "releaseScales"
    | "openings"
    | "alive"
>;

/** Each counted kind's line, told on the night it first comes, wherever
 *  the table puts it: a count the table gains fails the typecheck here
 *  until it has one. */
export type CountLessons = Readonly<Record<CreatureCount, Lesson>>;

const countLessons: CountLessons = {
    runners: Lesson.Runner,
    flameBiters: Lesson.FlameBiter,
    casters: Lesson.Caster,
    breakers: Lesson.Heavy,
};

/** The introductions: each a fact of the game a player meets once, a kind
 *  of the night's or the combat mark, as against a prompt to act now. The
 *  queue keeps one from its moment until it shows, after the prompts. */
export const introductions: ReadonlySet<Lesson> = new Set([
    ...Object.values(countLessons),
    Lesson.Mark,
]);

/** What a creature is to the lessons: a hunter, whose wind-up at the player
 *  is the tell, the table's count whose line it brings, or null for a kind
 *  chosen to bring neither. */
const hunter = "hunter";
export type CreatureRole = CreatureCount | typeof hunter | null;

/** Each shade kind's role, so a kind the game gains fails the typecheck
 *  here until its role is chosen. A runner is a hunter's body with its
 *  own count. */
export type KindRoles = Readonly<Record<ShadeKind, CreatureRole>>;

const kindRoles: KindRoles = {
    [ShadeKind.Shade]: hunter,
    [ShadeKind.Caster]: "casters",
    [ShadeKind.Breaker]: "breakers",
    //  Never on a home night: the lantern's edge by day, and the Pine's
    //  boss, which is its own fight.
    [ShadeKind.Watcher]: null,
    [ShadeKind.Guardian]: null,
    [ShadeKind.Warden]: null,
};

/** The role on its night of a creature of `kind`: a runner and a
 *  flame-biter are a hunter's body with their own counts. */
const readRole = (
    kind: ShadeKind,
    {
        isRunner,
        isFlameBiter,
    }: Pick<TraitRecord<typeof SiegeShadeTrait>, "isRunner" | "isFlameBiter">,
): CreatureRole =>
    isRunner ? "runners" : isFlameBiter ? "flameBiters" : kindRoles[kind];

const creatures = createQuery(
    ReadOnly(SiegeShadeTrait, ShadeTrait, TransformTrait),
);
const drops = createQuery(ReadOnly(EmberDropTrait));
const pieces = createQuery(ReadOnly(PieceTrait));

/** Seconds before a scheduled flame-biter spawns that its warning shows,
 *  long enough to read its words before the biter comes out. */
export const biterWarnLeadSeconds = 4;

/** Inputs for `isBiterIncoming`, sharing `stream.ts`'s forecast shape without
 *  its lead-seconds knob. */
export type BiterIncomingOptions = Omit<BiterForecastOptions, "leadSeconds">;

/** Whether `record`'s scheduled stream releases bring a flame-biter out within
 *  `biterWarnLeadSeconds` of `nowSeconds`, projecting through any intervening
 *  hunters at the wave's pace. Best-effort when the alive cap holds a release,
 *  a spawn later retries, or bodies stand outside the page's interest, and
 *  encountering a held flame-biter still warns if not already taught. */
export function isBiterIncoming(
    record: Pick<SiegeRecord, "stage"> & StreamForecastRecord,
    options: BiterIncomingOptions,
): boolean {
    if (record.stage !== SiegeStage.Wave || record.bitersLeft <= 0)
        return false;
    return isBiterDueWithin(record, {
        ...options,
        leadSeconds: biterWarnLeadSeconds,
    });
}

/** Whether a flame-biter comes in the wave `siege` fights or stands on
 *  its night: read apart from what the player was taught, so the warning
 *  on screen ends once its threat does. */
export function isBiterNear(world: World, siege: Entity | null): boolean {
    const record = siege?.get(SiegeTrait);
    if (!siege || !record) return false;
    if (record.stage === SiegeStage.Wave && record.bitersLeft > 0) return true;
    let isStanding = false;
    readEach(world, creatures, ([creature]) => {
        if (creature.siege === siege && creature.isFlameBiter)
            isStanding = true;
    });
    return isStanding;
}

/** The lessons of `siege`'s night whose moment stands for `character`. */
function readNightMoments(
    world: World,
    siege: Entity,
    character: Entity | null,
    add: (lesson: Lesson) => void,
) {
    const feet = character?.get(TransformTrait)?.position;
    const record = siege.get(SiegeTrait);
    const stage = record?.stage;
    if (stage === SiegeStage.Ready || stage === SiegeStage.Wave)
        add(Lesson.Shoot);
    //  Match `siege.ts`: every held siege body counts toward occupancy, split
    //  by the room's standing predicate so falling bodies held on this page
    //  still add on top of standing bodies outside the page's interest.
    let heldStanding = 0;
    let heldFalling = 0;
    let elites = 0;
    readEach(world, creatures, ([creature, { kind }, { position }], entity) => {
        if (creature.siege !== siege) return;
        if ((entity.get(HealthTrait)?.current ?? 0) > 0) heldStanding++;
        else heldFalling++;
        if (kind !== ShadeKind.Shade) elites++;
        const metres = feet
            ? measureLength(position.x - feet.x, position.z - feet.z)
            : Infinity;
        const role = readRole(kind, creature);
        if (role && role !== hunter) add(countLessons[role]);
        //  A runner and a flame-biter go for the lantern, never the player.
        if (creature.isRunner || creature.isFlameBiter) return;
        //  A thrower's brand or a heavy's blow is no hunter's bite.
        if (role === hunter && metres <= tellReach && entity.has(CastingTrait))
            add(Lesson.Tell);
    });
    //  Warn up to `biterWarnLeadSeconds` before a scheduled flame-biter spawns, on the replicated
    //  siege's own timeline (`readSecondsSince(siege, SiegeTrait, 0)`) so a
    //  predicted page ahead of the room does not warn early. Both
    //  `NightKnobsTrait` and `NightRecordTrait` are `Reach.Authority`, so the
    //  page forecasts on `startingKnobs` (normal room pace) and omits
    //  `isFirstNight` (`firstNightRow` eases only wave 1, which has no
    //  flame-biters). Unheld falling bodies, unheld elites or later spawn
    //  retries can still make the estimate early or late, and encountering a
    //  held biter triggers the warning if it has not already been taught.
    if (record) {
        const pace = readStreamPace(
            Math.max(record.defenders, 1),
            startingKnobs,
            record.level,
            { wave: Math.max(record.wave, 1) },
        );
        const living = Math.max(
            heldStanding + heldFalling,
            record.alive + heldFalling,
        );
        if (
            isBiterIncoming(record, {
                nowSeconds: readSecondsSince(siege, SiegeTrait, 0),
                living,
                elites,
                pace,
            })
        )
            add(Lesson.FlameBiter);
    }
    readEach(world, drops, ([drop]) => {
        if (drop.siege === siege) add(Lesson.Ember);
    });
}

/** The pieces that make a home's wall, any of which the night's sweep
 *  takes and the dawn returns. */
const wallPieces: ReadonlySet<string> = new Set([
    HomePiece.Wall,
    HomePiece.LowWall,
    HomePiece.Window,
    HomePiece.Doorway,
    HomePiece.Door,
]);

/** Whether a wall stands on the land of `home`, the group's lantern: the
 *  home owns its pieces, whoever placed them. */
function hasWall(world: World, home: Entity | null) {
    if (home === null) return false;
    let isFound = false;
    readEach(world, pieces, ([piece], entity) => {
        if (
            wallPieces.has(piece.piece) &&
            !piece.isStored &&
            entity.get(LanternPieceTrait)?.lantern === home
        )
            isFound = true;
    });
    return isFound;
}

/** The gun's other round in the bag, beside its plain one: the first
 *  of charcoal and heart-charcoal it holds, or null. */
export const readCraftedRound = (
    character: Entity,
    gun: WeaponId,
): RoundKind | null =>
    [RoundKind.Charcoal, RoundKind.HeartCharcoal].find((kind) => {
        const item = readRoundItem(gun, kind);
        return item !== null && countItem(character, item) > 0;
    }) ?? null;

/** Whether a hurt player at `feet` stands outside every lantern's light
 *  but near a lit one that heals, which they can walk into: a light whose
 *  night is fought heals nobody. */
function isNearLightOutside(world: World, feet: { x: number; z: number }) {
    return readLanternLights(world).some((light) => {
        if (!light.isLit || isFuelPausedByNight(world, light.entity))
            return false;
        const metres = measureLength(
            feet.x - light.position.x,
            feet.z - light.position.z,
        );
        return metres > light.radius && metres <= light.radius + lightNearReach;
    });
}

/** Whether `player` carries embers where they bank and has never banked
 *  one: a night's pay goes straight into the purse, so the banked total
 *  counts the player's own deposits alone. */
export function isBankAhead(
    world: World,
    player: PlayerEntity | null,
    feet: { x: number; z: number },
): boolean {
    if (!player || readBanked(player) > 0) return false;
    //  The bank refuses a marked player, so the line waits for the mark.
    return (
        readEmbers(world, player).carried > 0 &&
        readCombatMarkSeconds(world, player) <= 0 &&
        isInBankLight(world, readPlayerId(player), feet)
    );
}

/** The level lines, and the level each is told from. */
const levelLessons = [
    { lesson: Lesson.Iron, level: kilnRecipes[KilnInput.Ore].level },
    {
        lesson: Lesson.HeartCharcoal,
        level: kilnRecipes[KilnInput.Heartwood].level,
    },
] as const;

/** Whether `character` has less health than its most. */
export function isCharacterHurt(character: Entity): boolean {
    const health = character.get(HealthTrait);
    return !!health && health.current < health.maximum;
}

/** The lessons whose moment stands now, those the player was taught left
 *  out, in the order they are told where two come at once. */
export function readLessonMoments(
    world: World,
    scene: LessonScene,
    taught: ReadonlySet<string>,
): readonly Lesson[] {
    const moments: Lesson[] = [];
    const add = (lesson: Lesson) => {
        if (!taught.has(lesson) && !moments.includes(lesson))
            moments.push(lesson);
    };
    if (scene.siege) readNightMoments(world, scene.siege, scene.character, add);
    //  Before the knockout's guard: a first hit that knocks the player out
    //  marks them too.
    if (scene.player && readCombatMarkSeconds(world, scene.player) > 0)
        add(Lesson.Mark);
    readPlayerMoments(world, scene, taught, add);
    return moments;
}

/** The lessons of the player's own body, the gun, the light, the kiln and
 *  the level whose moment stands now. */
function readPlayerMoments(
    world: World,
    { player, character, home, group, siege, gun }: LessonScene,
    taught: ReadonlySet<string>,
    add: (lesson: Lesson) => void,
) {
    const feet = character?.get(TransformTrait)?.position;
    if (!character || !feet || character.has(DownedTrait)) return;

    const { drawn } = gun;
    const isHurt = isCharacterHurt(character);
    if (isHurt) {
        //  By day, outside the light and near one: a line that still sends
        //  the player somewhere.
        if (
            !siege &&
            !isInHealingLight(character) &&
            isNearLightOutside(world, feet)
        )
            add(Lesson.LightHeals);
        //  The quick key, with a heal in the bag and none in hand.
        if (readCharacterLesson(character) !== null) add(Lesson.Heal);
    }
    if (drawn && readCraftedRound(character, drawn) !== null)
        add(Lesson.Rounds);
    //  The first bell of the player's own home with walls: what the
    //  night takes returns. A night helped at another home teaches nothing
    //  of the helper's own.
    if (
        siege &&
        !taught.has(Lesson.HomeReturns) &&
        siege.get(SiegeTrait)?.lantern === home &&
        hasWall(world, home)
    )
        add(Lesson.HomeReturns);
    if (siege) return;

    //  By day, and between nights.
    //  A newcomer's first walk comes before the home's plant, as a player
    //  of the game had a home to come back to.
    if (!home) add(Lesson.Move);
    if (
        drawn &&
        !taught.has(Lesson.Crouch) &&
        readLandmarkSites(world).some(
            (site) =>
                isGuardedSite(site) &&
                measureLength(site.middle.x - feet.x, site.middle.z - feet.z) <=
                    siteReach,
        )
    )
        add(Lesson.Crouch);
    if (!taught.has(Lesson.Bank) && isBankAhead(world, player, feet))
        add(Lesson.Bank);
    if (!taught.has(Lesson.TakeDown) && hasWall(world, home))
        add(Lesson.TakeDown);
    const level = group?.level ?? 1;
    for (const each of levelLessons)
        if (
            level >= each.level &&
            !taught.has(each.lesson) &&
            isInClaimLightAt(world, feet.x, feet.z)
        )
            add(each.lesson);
}
