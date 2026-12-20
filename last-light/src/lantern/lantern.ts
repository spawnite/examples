import {
    createQuery,
    defineTrait,
    findCharacter,
    measureLength,
    readEach,
    readPlayerId,
    readUnixSeconds,
    setTrait,
    TransformTrait,
    type Authority,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type TickSource,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait, isGroupMember } from "../group/group";
import { ladder } from "./ladder";
import { firstLightRadius, reservationRadius, topLightRadius } from "./land";

export { firstLightRadius, reservationRadius, topLightRadius };

//  A lantern: the light a player plants, whose circle is the player's
//  land. This file is the lantern's one public face for the game's other
//  parts, the night among them: the trait, its values and the read of its
//  light. It imports no view, so a room and a test read it alone.

/** The highest level a lantern reaches, one level per night held. */
export const topLevel = 12;

/** A lantern's level: a whole number from 1 to `topLevel`, typed so a
 *  level past either end fails to compile rather than clamps. */
export type LanternLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** Every level, from 1 to the top. */
export const lanternLevels: readonly LanternLevel[] = [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
];

/** Whether `value` is a lantern's level, for a value from outside the
 *  game's own code, such as a saved record. */
export function isLanternLevel(value: number): value is LanternLevel {
    return Number.isInteger(value) && value >= 1 && value <= topLevel;
}

/** The light's radius in metres: 16 m at level 1 and 20 m at 8, a
 *  straight line between. At 16 m a first
 *  home of 4 by 4 floors and a porch row stands round the lantern in
 *  several layouts wherever the floors' grid falls under it, so a player
 *  never hunts for the spot (`test/home/firstHomeRoom.test.ts`). */
const lightSteps: readonly (readonly [LanternLevel, number])[] = [
    [1, firstLightRadius],
    [8, topLightRadius],
];

/** The light's radius at `level`: 16 m at level 1, about 0.57 m more a
 *  level, and 20 m from 8. */
export function readLightRadius(level: LanternLevel): number {
    for (let index = 1; index < lightSteps.length; index++) {
        const [toLevel, toRadius] = lightSteps[index];
        if (level > toLevel) continue;
        const [fromLevel, fromRadius] = lightSteps[index - 1];
        return (
            fromRadius +
            ((level - fromLevel) * (toRadius - fromRadius)) /
                (toLevel - fromLevel)
        );
    }
    return topLightRadius;
}

/** Seconds of light one ember gives at every level: twelve real hours. */
export const emberSeconds = 12 * 3_600;

/** Hours of light a full tank holds. Level 1 through 6 hold 72 h, then
 *  capacity rises from 96 h to 168 h. */
// The ladder covers every LanternLevel, which fromEntries cannot infer.
export const tankHours = Object.fromEntries(
    ladder.map((row) => [row.level, row.tankHours]),
) as Readonly<Record<LanternLevel, number>>;

/** Seconds of light a home's full tank holds at `level`, from
 *  `tankHours`. */
export function readTankSeconds(level: LanternLevel): number {
    return tankHours[level] * 3_600;
}

/** Seconds of room under which a tank counts as full and takes no ember:
 *  a minute, so a second press just after a feed spends nothing. */
export const fullTankSlackSeconds = 60;

/** The embers that fill a tank of `tank` seconds with `left` seconds in
 *  it, the last one topping it up to full: none where its room is less than
 *  `fullTankSlackSeconds`. */
export function readFillEmbers(tank: number, left: number): number {
    const room = tank - left;
    return room < fullTankSlackSeconds ? 0 : Math.ceil(room / emberSeconds);
}

/** The share of the tank under which the first warning comes and the
 *  light dims (N14-03). Its circle never shrinks: only the light's
 *  strength falls. */
export const lowFuelShare = 0.25;

/** Seconds ahead of the tank's end that the second warning comes, where
 *  a quarter of the tank is more (N14-03): 12 h, from level 4. */
export const lastWarningSeconds = 12 * 3_600;

/** The share of its full strength a lantern burns at from the first
 *  warning: the dimmed light that says its fuel is running out. */
export const lowLightShare = 0.3;

/** The share it burns at from the second warning, dimmer again. */
export const lastLightShare = 0.08;

/** Which warning a lantern's fuel stands at. */
export enum FuelWarning {
    None = "none",
    /** Under a quarter of the tank left. */
    Quarter = "quarter",
    /** Under `lastWarningSeconds` left, where a quarter is more. */
    Last = "last",
}

/** The warning `fuelSeconds` left of a `tankSeconds` tank stands at:
 *  none while dry, since the dark says it. */
export function readFuelWarning(
    fuelSeconds: number,
    tankSeconds: number,
): FuelWarning {
    if (fuelSeconds <= 0) return FuelWarning.None;
    const quarter = tankSeconds * lowFuelShare;
    if (quarter > lastWarningSeconds && fuelSeconds < lastWarningSeconds)
        return FuelWarning.Last;
    return fuelSeconds < quarter ? FuelWarning.Quarter : FuelWarning.None;
}

/** One lantern: its group, who planted it and the moment its fuel runs
 *  out. Its level, its rise and its bell are its group's, in
 *  `GroupTrait`, so a new home keeps them. Fuel is a stamp, never an
 *  amount, so the clock runs while the room is closed with no write of its
 *  own. */
export const LanternTrait = defineTrait(
    "lantern",
    {
        /** The group whose lantern it is; null only on a page that has not
         *  received the group yet. */
        group: null as Entity | null,
        /** Unix seconds at which the tank is empty and the light goes out,
         *  while its clock runs: read it with `readEmptyAtSeconds`. */
        emptyAtSeconds: 0,
        /** Unix seconds a home night's bell stopped the tank's clock, until
         *  the night's end lets it run again; -1 while it runs. */
        pausedAtSeconds: -1,
        /** The planter's player id; empty for a fixture a scene placed. */
        planter: "",
    },
    {
        entities: ["group"],
        types: { emptyAtSeconds: "float64", pausedAtSeconds: "float64" },
    },
);

/** The level a scene sets for a fixture lantern, which no player plants:
 *  the room gives a lantern with no group a group of its own, nobody
 *  leading it, at this level. */
export const FixtureLevelTrait = defineTrait(
    "lanternFixtureLevel",
    () => ({ level: 1 as LanternLevel }),
    { types: { level: "uint8" } },
);

/** A lantern's record, as `LanternTrait` holds it. */
export type LanternRecord = DeepReadonly<TraitRecord<typeof LanternTrait>>;

/** A lantern's light at one moment: what the night, the claim map and the
 *  views read. */
export interface LanternLight {
    entity: Entity;
    /** The group whose lantern it is, whose level it burns at. */
    group: Entity;
    /** Where the lantern stands, its foot on the ground. */
    position: { x: number; y: number; z: number };
    /** The light's radius in metres, the level's whether lit or not. */
    radius: number;
    /** The land's radius in metres, held from planting. */
    landRadius: number;
    /** Its group's level. */
    level: LanternLevel;
    /** Whether it burns: the tank holds fuel. */
    isLit: boolean;
    /** Whether it burns below `lowFuelShare` of its tank, dimmed. */
    isLow: boolean;
    /** The warning its fuel stands at. */
    warning: FuelWarning;
    /** Seconds of fuel left. */
    fuelSeconds: number;
}

const lanterns = createQuery(LanternTrait, TransformTrait);

/** The fields a tank's fuel is read from. */
type FuelRecord = Pick<LanternRecord, "emptyAtSeconds" | "pausedAtSeconds">;

/** Unix seconds `record`'s tank runs dry, read at `nowSeconds`: its stamp,
 *  or while a home night pauses its clock, the fuel it had at the pause
 *  counted on from now. Every read of a lantern's fuel goes through it. */
export function readEmptyAtSeconds(
    record: FuelRecord,
    nowSeconds: number,
): number {
    const { emptyAtSeconds, pausedAtSeconds } = record;
    if (pausedAtSeconds < 0 || nowSeconds <= pausedAtSeconds)
        return emptyAtSeconds;
    return nowSeconds + Math.max(emptyAtSeconds - pausedAtSeconds, 0);
}

/** Seconds of fuel `record` has left at `nowSeconds`. */
export function readFuelSecondsAt(
    record: FuelRecord,
    nowSeconds: number,
): number {
    return Math.max(readEmptyAtSeconds(record, nowSeconds) - nowSeconds, 0);
}

/** The stamp that leaves `record` `fuelSeconds` of fuel at `nowSeconds`,
 *  counted from its pause while a night pauses its clock. */
export function readFuelStampAt(
    record: FuelRecord,
    fuelSeconds: number,
    nowSeconds: number,
): number {
    return (
        (record.pausedAtSeconds >= 0 ? record.pausedAtSeconds : nowSeconds) +
        fuelSeconds
    );
}

/** The stamp a night's end at `endSeconds` writes on `record`, its clock
 *  running again: later by the time it stood, at most `mostSeconds`, so
 *  time a stalled room ran past the night's cutoff runs on the tank. A
 *  tank dry at the pause stays dry. */
export function readResumedEmptyAt(
    record: FuelRecord,
    endSeconds: number,
    mostSeconds: number,
): number {
    const { emptyAtSeconds, pausedAtSeconds } = record;
    if (pausedAtSeconds < 0 || emptyAtSeconds <= pausedAtSeconds)
        return emptyAtSeconds;
    const stood = Math.max(endSeconds - pausedAtSeconds, 0);
    return emptyAtSeconds + Math.min(stood, mostSeconds);
}

/** The level `record`'s lantern burns at, its group's; null where the
 *  group is not held, as on a page the lantern reached first. */
export function readLanternLevel(
    record: Pick<LanternRecord, "group">,
): LanternLevel | null {
    return record.group?.get(GroupTrait)?.level ?? null;
}

/** `entity`'s light at the clock of `source`, or null for an entity that
 *  is no lantern, or one whose group this world does not hold yet. */
export function readLanternLight(
    source: TickSource,
    entity: Entity,
): LanternLight | null {
    const record = entity.get(LanternTrait);
    const transform = entity.get(TransformTrait);
    if (!record || !transform) return null;
    return describeLight(entity, record, transform.position, source);
}

/** Every lantern's light at the clock of `source`, each whose group this
 *  world holds: a page draws a lantern once its group arrives. */
export function readLanternLights(source: TickSource): LanternLight[] {
    const world = "tick" in source ? source.world : source;
    const lights: LanternLight[] = [];
    readEach(world, lanterns, ([record, transform], entity) => {
        const light = describeLight(entity, record, transform.position, source);
        if (light) lights.push(light);
    });
    return lights;
}

function describeLight(
    entity: Entity,
    record: LanternRecord,
    position: { x: number; y: number; z: number },
    source: TickSource,
): LanternLight | null {
    const level = readLanternLevel(record);
    if (!record.group || level === null) return null;
    const fuelSeconds = readFuelSecondsAt(record, readUnixSeconds(source));
    const warning = readFuelWarning(fuelSeconds, readTankSeconds(level));
    return {
        entity,
        group: record.group,
        position: { x: position.x, y: position.y, z: position.z },
        radius: readLightRadius(level),
        landRadius: reservationRadius,
        level,
        isLit: fuelSeconds > 0,
        isLow: warning !== FuelWarning.None,
        warning,
        fuelSeconds,
    };
}

/** The share of its full strength `light` burns at: none while dark,
 *  `lowLightShare` from the first warning, `lastLightShare` from the
 *  second, and whole otherwise. What a view scales the lantern's light
 *  and the glow round its claim by. */
export function readLightStrength(
    light: Pick<LanternLight, "isLit" | "warning">,
): number {
    if (!light.isLit) return 0;
    if (light.warning === FuelWarning.Last) return lastLightShare;
    return light.warning === FuelWarning.Quarter ? lowLightShare : 1;
}

/** Feeds `embers` to `lantern` at `nowSeconds`, Unix seconds such as a
 *  system reads with `readUnixSeconds(step)`, one at a time while its tank
 *  has room, the last topping it up to full, and answers how many it took:
 *  a dark lantern starts again from now, and a full one takes none. */
export function addFuel(
    writer: Authority,
    lantern: Entity,
    embers: number,
    nowSeconds: number,
): number {
    const record = lantern.get(LanternTrait);
    const level = record && readLanternLevel(record);
    if (!record || !level)
        throw new Error("addFuel: the entity holds no lantern of a group.");
    const now = nowSeconds;
    const left = readFuelSecondsAt(record, now);
    const tank = readTankSeconds(level);
    const taken = Math.max(
        Math.min(Math.floor(embers), readFillEmbers(tank, left)),
        0,
    );
    if (taken === 0) return 0;
    setTrait(writer, lantern, LanternTrait, {
        emptyAtSeconds: readFuelStampAt(
            record,
            Math.min(left + taken * emberSeconds, tank),
            now,
        ),
    });
    return taken;
}

/** Stops `lantern`'s tank clock at `nowSeconds`, as a home night's bell
 *  does (M-5); one paused already keeps its moment. */
export function pauseFuelClock(
    writer: Authority,
    lantern: Entity,
    nowSeconds: number,
) {
    const record = lantern.get(LanternTrait);
    if (!record || record.pausedAtSeconds >= 0) return;
    setTrait(writer, lantern, LanternTrait, { pausedAtSeconds: nowSeconds });
}

/** Writes `fuelSeconds` of fuel on `lantern`'s tank at `nowSeconds`, as a
 *  refill does: counted from its pause while a night pauses its clock, so
 *  the night's end credits only the time the pause stood. */
export function writeTankFuel(
    writer: Authority,
    lantern: Entity,
    fuelSeconds: number,
    nowSeconds: number,
) {
    const record = lantern.get(LanternTrait);
    if (!record) return;
    setTrait(writer, lantern, LanternTrait, {
        emptyAtSeconds: readFuelStampAt(record, fuelSeconds, nowSeconds),
    });
}

/** Resumes `lantern`'s tank clock at a night's end, `endSeconds`,
 *  as `readResumedEmptyAt` moves its stamp. */
export function resumeFuelClock(
    writer: Authority,
    lantern: Entity,
    endSeconds: number,
    mostSeconds: number,
) {
    const record = lantern.get(LanternTrait);
    if (!record || record.pausedAtSeconds < 0) return;
    setTrait(writer, lantern, LanternTrait, {
        emptyAtSeconds: readResumedEmptyAt(record, endSeconds, mostSeconds),
        pausedAtSeconds: -1,
    });
}

/** Why a lantern takes no embers from a player. */
export enum FeedRefusal {
    /** The player stands in no light of a lantern the group may use. */
    NoLantern = "no-lantern",
    /** The player's purse holds no embers. */
    NoEmbers = "no-embers",
    /** The tank is full. */
    Full = "full",
    /** Its ward night is called: the tank's clock stands still from the
     *  bell to the night's end, so a feed waits for the end. */
    NightCalled = "night-called",
}

const homes = createQuery(LanternTrait);

/** What a lantern is called on the map's card and the plant tool's sign:
 *  by whose home it is, and by its group's leader's name while the leader
 *  is in the room. `isInSentence` lowers the first word but a name, for a
 *  line such as "Too near a home". */
export function readLanternTitle(
    { isReaders, ownerName }: { isReaders: boolean; ownerName: string | null },
    isInSentence = false,
): string {
    if (!isReaders && ownerName) return `${ownerName}'s home`;
    const title = isReaders ? "Your home" : "A home";
    return isInSentence ? title[0].toLowerCase() + title.slice(1) : title;
}

/** `group`'s home lantern, lit or dark, or null where it keeps none, such
 *  as once its land returned. */
export function findGroupHome(world: World, group: Entity): Entity | null {
    let home: Entity | null = null;
    readEach(world, homes, ([record], lantern) => {
        if (record.group === group) home = lantern;
    });
    return home;
}

/** Whether `playerId` may use `record`'s lantern: a member of its
 *  group. */
export function isLanternUser(
    record: Pick<LanternRecord, "group">,
    playerId: string,
) {
    return isGroupMember(record.group, playerId);
}

/** The nearest lantern of `player`'s group within whose light's radius
 *  the player's character stands, lit or dark, of those `isCounted`
 *  passes, or null: the bench and the feed a player reaches. */
export function findGroupLanternAround(
    world: World,
    player: PlayerEntity,
    isCounted: (light: LanternLight) => boolean = () => true,
): LanternLight | null {
    const feet = findCharacter(world, player)?.get(TransformTrait)?.position;
    if (!feet) return null;
    const playerId = readPlayerId(player);
    let nearest: LanternLight | null = null;
    let nearestDistance = Infinity;
    for (const light of readLanternLights(world)) {
        const record = light.entity.get(LanternTrait);
        if (!record || !isLanternUser(record, playerId) || !isCounted(light))
            continue;
        const distance = measureLength(
            feet.x - light.position.x,
            feet.y - light.position.y,
            feet.z - light.position.z,
        );
        if (distance <= light.radius && distance < nearestDistance) {
            nearest = light;
            nearestDistance = distance;
        }
    }
    return nearest;
}
