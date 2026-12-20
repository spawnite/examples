import { requireHeightfieldMap } from "@spawnite/engine";
import {
    ControlledTrait,
    cosine,
    createGroundSurface,
    createQuery,
    createSeededRandom,
    findController,
    findEntity,
    GroundTrait,
    HealthTrait,
    measureLength,
    readEach,
    readField,
    readPlayerName,
    readUnixSeconds,
    sine,
    TransformTrait,
    type BotPoint,
    type CharacterBotTurn,
    type Entity,
    type GroundPosition,
    type GroundSurface,
    type World,
} from "@spawnite/engine/core";
import { deepCellSize, refillClearance, wakeReach } from "../deep/population";
import {
    Band,
    bandStarts,
    readBand,
    readDepthPastLine,
    type DeepBand,
} from "../gathering/bands";
import {
    isClearOfBorder,
    lineRadius,
    mapHalfSize,
    mapRadius,
    pinePosition,
} from "../lantern/claims";
import { borderWidth, gameMap } from "../lantern/valley";
import { interestRadius } from "../room";
import { readGroundHeight } from "./ground";
import { ShadeKind, ShadeTrait } from "./shades";
import { SiegeShadeTrait } from "./siege";

//  The bench's hunter: a bot that walks the Deep from camp to camp, as a
//  player who hunts it does, so the bench's encounter rates read a
//  hunter's rather than a bot's that stands at a home of its own. It goes
//  after the nearest Deep shade it sees that no other character stands
//  nearer, so a room's hunters spread over the camps as players hunting
//  alone or in twos do, rather than crowd one in a pack of the whole room.
//  With none in sight it walks to a point in bands 1 to 3 past the refill's
//  clearance, so it leaves the camps it cleared free to stand again. In
//  parties, the party's lead walks so, and its members walk a few metres
//  off the lead and fight the lead's camp beside it, as friends who hunt
//  together do, so the crowd at a camp's last kill is the party's. A room
//  whose `BENCH_FOLLOW` names a player puts every hunter in that player's
//  party, the player's character its lead, so one person playing alone has
//  a companion.

/** Metres within which a hunter goes after a Deep shade it sees: a camp
 *  it wakes has its middle within the Deep's wake reach, and its shades
 *  stand within half a cell of that (est.). */
const huntReach = wakeReach + deepCellSize / 2;
/** Metres from where it stands a hunter's next point lies: past the
 *  refill's clearance, and near enough to walk in about a minute (est.). */
const nearestPoint = refillClearance + 10;
const farthestPoint = 200;
/** Metres inside the map's edge, or a round map's border, a point lies. */
const edgeMargin = 10;
/** Metres from its point at which a hunter has arrived. */
const arriveReach = 5;
/** Seconds a hunter walks to one point, or goes after one shade, before
 *  it gives up on it, as on a point it cannot reach or a shade on a rock;
 *  and the seconds it then leaves that shade alone (est.). */
const pointSeconds = 90;
const quarrySeconds = 30;
const passedSeconds = 120;
/** Metres from its lead's feet within which a party's member goes after
 *  a shade: half a cell, so the lead's camp (est.). */
const partyReach = deepCellSize / 2;
/** Metres off its lead's feet a member walks, each on its own bearing
 *  (est.). */
const partySpread = 3;
/** Metres past the line the farthest point a walk may take lies: a
 *  round map's circle inside its border, or a square map's farthest
 *  corner. The deepest a walk in band 4 draws. */
const farthestDepth =
    mapRadius === undefined
        ? Math.max(
              ...[-1, 1].flatMap((signX) =>
                  [-1, 1].map((signZ) =>
                      readDepthPastLine(
                          signX * mapHalfSize,
                          signZ * mapHalfSize,
                      ),
                  ),
              ),
          )
        : readDepthPastLine(
              pinePosition.x + mapRadius - borderWidth - edgeMargin,
              pinePosition.z,
          );
/** Points a hunter draws before it takes the nearest of them past the
 *  clearance: one far from the Deep, such as at the valley's spawn, draws
 *  none within `farthestPoint`. */
const pointDraws = 64;

/** One hunter's walk: its own draws, its clock as its moves sum it, the
 *  point it walks to and since when, the shade it goes after and since
 *  when, and each shade it gave up on, with the second it may go after it
 *  again. In a party, a member's last sight of its lead, and a lead's of
 *  each member by its bot's number. */
interface Hunt {
    random: () => number;
    seconds: number;
    point: BotPoint | undefined;
    pointSeconds: number;
    quarry: Entity | undefined;
    quarrySeconds: number;
    passed: Map<Entity, number>;
    lead: Sighting | undefined;
    members: Map<number, Sighting>;
}

/** Where a hunter last saw another of its party's feet, and the second of
 *  its clock it did. A room's page holds only the characters within the
 *  game's interest reach, so a member that falls far behind and its lead
 *  lose sight of each other: each walks back to where it last saw the
 *  other, for as long as a hunter keeps to a point. */
interface Sighting {
    point: BotPoint;
    seconds: number;
}

//  Each hunter's walk, by its player, by world: an entity is a number, so
//  the world is the weak key.
const hunts = new WeakMap<World, Map<Entity, Hunt>>();
const shades = createQuery(ShadeTrait, HealthTrait, TransformTrait);
const grounds = createQuery(GroundTrait);
const characters = createQuery(ControlledTrait, TransformTrait);
//  The characters of the party whose walk is read, its lead first, and
//  their bots' numbers: scratch, cleared each read.
const party: Entity[] = [];
const partyNumbers: number[] = [];
//  Each party's lead, by the party's number, as `countPartyApart` reads
//  it: scratch, cleared each read; and its last count by world.
const leads = new Map<number, { number: number; x: number; z: number }>();
const apartCounts = new WeakMap<World, { second: number; count: number }>();
//  The game map's ground, for a world that holds none, as a room bot's,
//  which mounts no scene: read once, as the first hunter needs it, since
//  the room refuses a walk to a point off its ground.
let mapGround: GroundSurface | undefined;

/** The share of a bench room's bots that hunt the Deep, as the room's
 *  `BENCH_HUNTERS` names it for the room and its bots alike: above 0 and
 *  up to 1, 0 where it names none. Refused in a bots process whose room
 *  spreads its bots, since the spread's walk to a home of its own would
 *  replace the hunter's. A page runs no bot, so it reads none. */
export function readHunterShare(): number {
    if (typeof process === "undefined") return 0;
    const text = process.env.BENCH_HUNTERS;
    if (text === undefined) return 0;
    const share = text.trim() === "" ? NaN : Number(text);
    if (!Number.isFinite(share) || share <= 0 || share > 1)
        throw new Error(
            `BENCH_HUNTERS=${text} hunts no share of the bots: give one above 0 and up to 1, such as BENCH_HUNTERS=0.25, or leave it out.`,
        );
    if (process.env.BOT_SPREAD)
        throw new Error(
            `BENCH_HUNTERS=${text}: the room's spread walks every bot to a home of its own over the hunter's walk, so drop the room's spread.`,
        );
    return share;
}

/** How many hunters a party of the bench's holds, as the room's
 *  `BENCH_PARTY` names it: a whole number from 1, 1 where it names none,
 *  so each hunts alone. Refused in a room that names no hunters. */
export function readPartySize(): number {
    if (typeof process === "undefined") return 1;
    const text = process.env.BENCH_PARTY;
    if (text === undefined) return 1;
    const size = text.trim() === "" ? NaN : Number(text);
    if (!Number.isSafeInteger(size) || size < 1)
        throw new Error(
            `BENCH_PARTY=${text} names no party size: give a whole number from 1, such as BENCH_PARTY=3, or leave it out.`,
        );
    if (!process.env.BENCH_HUNTERS)
        throw new Error(
            `BENCH_PARTY=${text} groups no hunters: name a share with BENCH_HUNTERS too, such as BENCH_HUNTERS=1.`,
        );
    return size;
}

/** The player the bench's hunters follow, as the room's `BENCH_FOLLOW`
 *  names it for its bots: a name, read whatever its case and spacing, or
 *  undefined for the first player no room bot plays, where it reads 1. */
export interface FollowTarget {
    name: string | undefined;
}

/** The player every hunter follows as its party's lead, as `BENCH_FOLLOW`
 *  names one; undefined where it names none. Refused in a room that names
 *  no hunters, and beside `BENCH_PARTY`, since the player leads every
 *  hunter. */
export function readFollowTarget(): FollowTarget | undefined {
    if (typeof process === "undefined") return undefined;
    const text = process.env.BENCH_FOLLOW;
    if (text === undefined) return undefined;
    const name = foldName(text);
    if (name === "")
        throw new Error(
            `BENCH_FOLLOW=${text} names no player: give a player's name, such as BENCH_FOLLOW=Ada, 1 for the first player no bot plays, or leave it out.`,
        );
    if (!process.env.BENCH_HUNTERS)
        throw new Error(
            `BENCH_FOLLOW=${text} leads no hunters: name a share with BENCH_HUNTERS too, such as BENCH_HUNTERS=1.`,
        );
    if (process.env.BENCH_PARTY !== undefined)
        throw new Error(
            `BENCH_FOLLOW=${text} puts every hunter in the player's party, so drop BENCH_PARTY.`,
        );
    return { name: name === "1" ? undefined : name };
}

/** `name` as a follow matches it: trimmed, each run of spaces one, and in
 *  lower case. */
function foldName(name: string) {
    return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The number in a bot's player's name, `Bot 4`'s 4, or 1 where it has
 *  none. */
export function readBotNumber(player: Entity): number {
    return Number(/\d+/.exec(readPlayerName(player))?.[0] ?? 1);
}

/** The number of the room bot that plays as `player`, `Bot 4`'s 4, or
 *  undefined for a player no room bot plays, whatever digits the name
 *  holds. */
export function findBotNumber(player: Entity): number | undefined {
    const match = /^Bot (\d+)$/.exec(readPlayerName(player));
    return match ? Number(match[1]) : undefined;
}

/** The party members that stand farther from their lead than a page
 *  sees, `interestRadius`: 0 where the hunters hunt alone. For the
 *  bench's timeline, on the room's world, which holds every character.
 *  Read once a second of the room's clock, since the timeline reads every
 *  step. */
export function countPartyApart(
    world: World,
    readAssignedParty?: () => HuntParty | undefined,
): number {
    const second = Math.floor(readUnixSeconds(world));
    const kept = apartCounts.get(world);
    if (kept?.second === second) return kept.count;
    const count = countApart(world, readPartyGrouping(readAssignedParty?.()));
    apartCounts.set(world, { second, count });
    return count;
}

/** `countPartyApart`'s count, read now. */
function countApart(world: World, grouping: PartyGrouping) {
    if (grouping.size === 1) return 0;
    leads.clear();
    readEach(world, characters, ([, { position }], character) => {
        const number = findPartyHunter(world, character, grouping);
        if (number === undefined) return;
        const own = readPartyNumber(number, grouping);
        const lead = leads.get(own);
        if (!lead || number < lead.number)
            leads.set(own, { number, x: position.x, z: position.z });
    });
    let count = 0;
    readEach(world, characters, ([, { position }], character) => {
        const number = findPartyHunter(world, character, grouping);
        if (number === undefined) return;
        const lead = leads.get(readPartyNumber(number, grouping));
        if (
            lead &&
            measureLength(position.x - lead.x, position.z - lead.z) >
                interestRadius
        )
            count++;
    });
    return count;
}

/** The number of the hunter whose bot plays `character` in this cohort. */
function findPartyHunter(
    world: World,
    character: Entity,
    { first, pastLast, share }: PartyGrouping,
) {
    const player = findController(world, character);
    const number = player ? findBotNumber(player) : undefined;
    return number !== undefined &&
        number >= first &&
        number < pastLast &&
        isHunter(number, share)
        ? number
        : undefined;
}

/** Whether bot `number`, as its player's name numbers it, hunts at
 *  `share`: a quarter takes bots 4, 8, 12 and on, and 1 takes every bot. */
export function isHunter(number: number, share: number): boolean {
    return Math.floor(number * share) > Math.floor((number - 1) * share);
}

const botWalkOverrides = ["BOT_SPREAD", "BOT_BUILD", "BOT_PLACES"] as const;

/** The room setting that would replace a scene bot's destination. */
export function findBotWalkOverride() {
    if (typeof process === "undefined") return undefined;
    return botWalkOverrides.find((name) => process.env[name]);
}

/** A numbered cohort of Deep bots in consecutive parties. */
export interface HuntParty {
    first: number;
    count: number;
    size: number;
}

interface PartyGrouping {
    first: number;
    pastLast: number;
    share: number;
    size: number;
}

function readPartyGrouping(assigned?: HuntParty): PartyGrouping {
    if (assigned)
        return {
            first: assigned.first,
            pastLast: assigned.first + assigned.count,
            share: 1,
            size: assigned.size,
        };
    const size = readPartySize();
    return {
        first: 1,
        pastLast: Infinity,
        share: size > 1 ? readHunterShare() : 0,
        size,
    };
}

/** What a hunter's walk takes beside its turn. */
export interface HuntOptions {
    /** The one band its points lie in, band 4 out to the map's farthest
     *  corner; bands 1 to 3, the hunter's, where left out. */
    band?: DeepBand;
    /** Whether it travels rather than hunts: it walks point to point and
     *  goes after no shade, as a player crossing the dark does, so the
     *  camps it wakes stand full behind it. False where left out. */
    travel?: boolean;
    /** The numbered cohort, or the room's hunter share where omitted. */
    party?: HuntParty;
}

/** Where the hunter whose bot is number `number` walks this move: to the
 *  nearest living Deep shade within `huntReach` unless it travels, or to
 *  its point in the
 *  Deep, drawn anew once it arrives or gave up on it. A party's member
 *  walks beside its lead instead, as `readMemberDestination` says.
 *  Undefined where it has no place yet, or no point in the map lies past
 *  the clearance. */
export function readHuntDestination(
    { world, player, character, moveSeconds }: CharacterBotTurn,
    number: number,
    { band, travel = false, party: assignedParty }: HuntOptions = {},
): BotPoint | undefined {
    const feet = character.get(TransformTrait)?.position;
    if (!feet || !player) return undefined;
    let byPlayer = hunts.get(world);
    if (!byPlayer) hunts.set(world, (byPlayer = new Map()));
    let hunt = byPlayer.get(player);
    if (!hunt) {
        hunt = {
            random: createSeededRandom(number),
            seconds: 0,
            point: undefined,
            pointSeconds: 0,
            quarry: undefined,
            quarrySeconds: 0,
            passed: new Map(),
            lead: undefined,
            members: new Map(),
        };
        byPlayer.set(player, hunt);
    } else hunt.seconds += moveSeconds;
    const slot = readParty(world, { character, number, assignedParty });
    if (slot > 0) {
        hunt.lead = sight(party[0], hunt.seconds);
        hunt.members.clear();
        return readMemberDestination(world, { slot, travel });
    }
    const regroup = findRegroupPoint(feet, hunt);
    if (regroup) return regroup;
    const quarry = travel ? undefined : findQuarry(world, feet, hunt);
    if (quarry) {
        const at = quarry.get(TransformTrait)?.position;
        if (at) return [at.x, at.y, at.z];
    }
    const { point } = hunt;
    if (
        !point ||
        measureLength(point[0] - feet.x, point[2] - feet.z) <= arriveReach ||
        hunt.seconds - hunt.pointSeconds >= pointSeconds
    ) {
        const readHeight = findHeightReader(world);
        const depths = readDepths(band);
        hunt.point =
            (band !== undefined &&
                (drawPointNear(feet, hunt.random, readHeight, band) ??
                    scanPointNear(feet, hunt.random, readHeight, band))) ||
            drawPoint(feet, hunt.random, readHeight, depths, band) ||
            (band === undefined
                ? undefined
                : scanNearestPoint(feet, readHeight, band));
        hunt.pointSeconds = hunt.seconds;
        for (const [shade, until] of hunt.passed)
            if (until <= hunt.seconds) hunt.passed.delete(shade);
    }
    return hunt.point;
}

interface PartyWalk {
    character: Entity;
    number: number;
    assignedParty?: HuntParty;
}

/** Reads into `party` the characters of the party of `character`, whose
 *  bot is number `number`, its lead first: the member with the lowest
 *  number that has a character. Only `character` where it hunts alone. A
 *  room's bots play in processes of ten, each in a world of its own, so a
 *  member reads its party from the characters its own world holds: those
 *  within the game's interest reach. Returns its slot: the members it sees
 *  with lower numbers, 0 for the lead. */
function readParty(
    world: World,
    { character, number, assignedParty }: PartyWalk,
) {
    party.length = 0;
    partyNumbers.length = 0;
    party.push(character);
    partyNumbers.push(number);
    const follow = assignedParty ? undefined : readFollowTarget();
    if (follow) return readFollowParty(world, character, number, follow);
    const grouping = readPartyGrouping(assignedParty);
    if (grouping.size === 1) return 0;
    const own = readPartyNumber(number, grouping);
    let slot = 0;
    let leadNumber = number;
    for (const other of world.query(characters)) {
        if (other === character) continue;
        const otherNumber = findPartyHunter(world, other, grouping);
        if (
            otherNumber === undefined ||
            otherNumber === number ||
            readPartyNumber(otherNumber, grouping) !== own
        )
            continue;
        if (otherNumber > number) {
            party.push(other);
            partyNumbers.push(otherNumber);
            continue;
        }
        slot++;
        if (otherNumber < leadNumber) {
            leadNumber = otherNumber;
            party.unshift(other);
            partyNumbers.unshift(otherNumber);
        } else {
            party.push(other);
            partyNumbers.push(otherNumber);
        }
    }
    return slot;
}

/** Reads into `party` the party of the hunter `character`, bot number
 *  `number`, where the hunters follow `follow`: the followed player's
 *  character first, then each hunter the world holds. Read on every move,
 *  so a player who joins, leaves or stands anew is followed from the next
 *  move. Only `character`, as a hunter alone, where the world holds no
 *  such player's character, as before the player joins or once they are
 *  out of view. Returns its slot: 1, and one more for each hunter it sees
 *  with a lower number; 0 alone. */
function readFollowParty(
    world: World,
    character: Entity,
    number: number,
    follow: FollowTarget,
) {
    const share = readHunterShare();
    let lead: Entity | undefined;
    let slot = 1;
    for (const other of world.query(characters)) {
        if (other === character) continue;
        const player = findController(world, other);
        if (!player) continue;
        const otherNumber = findBotNumber(player);
        //  A name matches whatever player bears it, one named as a room
        //  bot is included; 1 takes only a player no room bot plays.
        const isFollowed =
            follow.name === undefined
                ? otherNumber === undefined
                : foldName(readPlayerName(player)) === follow.name;
        if (isFollowed && !lead) {
            lead = other;
            continue;
        }
        if (otherNumber === undefined || !isHunter(otherNumber, share))
            continue;
        party.push(other);
        partyNumbers.push(otherNumber);
        if (otherNumber < number) slot++;
    }
    if (!lead) {
        party.length = 1;
        partyNumbers.length = 1;
        return 0;
    }
    party.unshift(lead);
    //  The lead is no bot: no member's sighting is kept by its number.
    partyNumbers.unshift(0);
    return slot;
}

/** Where `character`'s feet stand at second `seconds`, as a sighting. */
function sight(character: Entity, seconds: number): Sighting | undefined {
    const at = character.get(TransformTrait)?.position;
    return at && { point: [at.x, at.y, at.z], seconds };
}

/** Where a hunter at `feet` that reads no lead in `party` walks to regroup:
 *  as a member that lost sight of its lead, where it last saw the lead; as
 *  a lead, where it last saw a member it no longer sees. Each for at most
 *  `pointSeconds` since, and a lead's only until it arrives, after which
 *  the hunter walks alone until the other comes back into view. A member
 *  that joins out of its lead's view, or never stood beside it, has
 *  nothing to regroup to. */
function findRegroupPoint(
    feet: GroundPosition,
    hunt: Hunt,
): BotPoint | undefined {
    if (hunt.lead && hunt.seconds - hunt.lead.seconds < pointSeconds)
        return hunt.lead.point;
    hunt.lead = undefined;
    for (let index = 1; index < party.length; index++) {
        const seen = sight(party[index], hunt.seconds);
        if (seen) hunt.members.set(partyNumbers[index], seen);
    }
    let regroup: BotPoint | undefined;
    for (const [number, { point, seconds }] of hunt.members) {
        //  Seen on this read.
        if (seconds === hunt.seconds) continue;
        if (
            hunt.seconds - seconds >= pointSeconds ||
            measureLength(point[0] - feet.x, point[2] - feet.z) <= arriveReach
        )
            hunt.members.delete(number);
        else regroup ??= point;
    }
    return regroup;
}

/** The party of hunter `number` at `share`, in parties of `size`: the
 *  hunters in turn, so the first `size` hunters are party 0. */
function readPartyNumber(
    number: number,
    { first, share, size }: PartyGrouping,
) {
    return Math.floor((Math.floor((number - first + 1) * share) - 1) / size);
}

interface MemberWalk {
    slot: number;
    travel: boolean;
}

/** Where the member of `party` in slot `slot` walks: after the nearest
 *  living Deep shade within `partyReach` of its lead's feet that no
 *  character outside the party stands nearer, so it fights the lead's
 *  camp, else to its own place `partySpread` off the lead's feet, on a
 *  bearing its slot gives. A member far behind, as one that lagged or
 *  stood anew, walks there too. */
function readMemberDestination(
    world: World,
    { slot, travel }: MemberWalk,
): BotPoint | undefined {
    const lead = party[0].get(TransformTrait)?.position;
    if (!lead) return undefined;
    const shade = travel
        ? undefined
        : findNearestDeepShade(world, { from: lead, reach: partyReach });
    const at = shade?.get(TransformTrait)?.position;
    if (at) return [at.x, at.y, at.z];
    const bearing = (slot / party.length) * Math.PI * 2;
    const x = lead.x + cosine(bearing) * partySpread;
    const z = lead.z + sine(bearing) * partySpread;
    return [x, findHeightReader(world)(x, z), z];
}

/** The shade `hunt` goes after from `feet`: the nearest it may, once it
 *  gave up on each it went after for `quarrySeconds`. */
function findQuarry(world: World, feet: GroundPosition, hunt: Hunt) {
    for (;;) {
        const nearest = findNearestDeepShade(world, {
            from: feet,
            reach: huntReach,
            hunt,
        });
        if (nearest !== hunt.quarry) {
            hunt.quarry = nearest;
            hunt.quarrySeconds = hunt.seconds;
            return nearest;
        }
        if (!nearest || hunt.seconds - hunt.quarrySeconds < quarrySeconds)
            return nearest;
        hunt.passed.set(nearest, hunt.seconds + passedSeconds);
    }
}

/** A search for a shade: the point it measures from, how far it sees, and
 *  the hunt whose given-up shades it passes, a lead's; a member keeps
 *  none. */
interface ShadeSearchOptions {
    from: GroundPosition;
    reach: number;
    hunt?: Hunt;
}

/** The nearest living Deep shade within `reach` of `from` that `hunt` has
 *  not given up on and no character outside `party` stands nearer:
 *  neither a watcher nor a siege's creature. */
function findNearestDeepShade(
    world: World,
    { from, reach, hunt }: ShadeSearchOptions,
) {
    let nearest: Entity | undefined;
    let nearestMetres = reach;
    readEach(world, shades, ([{ kind }, health, { position }], shade) => {
        if (
            kind === ShadeKind.Watcher ||
            health.current <= 0 ||
            shade.has(SiegeShadeTrait) ||
            (hunt && (hunt.passed.get(shade) ?? -Infinity) > hunt.seconds)
        )
            return;
        const metres = measureLength(position.x - from.x, position.z - from.z);
        if (metres > nearestMetres) return;
        if (isNearerOther(world, position, metres)) return;
        nearest = shade;
        nearestMetres = metres;
    });
    return nearest;
}

/** Whether a character outside `party` stands within `metres` of `at`
 *  along the ground. */
function isNearerOther(world: World, at: GroundPosition, metres: number) {
    for (const other of world.query(characters)) {
        if (party.includes(other)) continue;
        const feet = other.get(TransformTrait)?.position;
        if (feet && measureLength(feet.x - at.x, feet.z - at.z) < metres)
            return true;
    }
    return false;
}

/** The metres past the line a walk in `band` draws its points between:
 *  bands 1 to 3 where none is given. */
function readDepths(band: DeepBand | undefined): [number, number] {
    switch (band) {
        case Band.First:
            return [0, bandStarts[Band.Second]];
        case Band.Second:
            return [bandStarts[Band.Second], bandStarts[Band.Third]];
        case Band.Third:
            return [bandStarts[Band.Third], bandStarts[Band.Fourth]];
        case Band.Fourth:
            return [bandStarts[Band.Fourth], farthestDepth];
        default:
            return [0, bandStarts[Band.Fourth]];
    }
}

/** A point between `depths` metres past the line, inside the map, of
 *  `band` where a walk keeps to one, and past the refill's clearance from
 *  `feet`: the first drawn within `farthestPoint` of it, else the nearest
 *  drawn. Undefined where none drawn lies past the clearance. */
function drawPoint(
    feet: GroundPosition,
    random: () => number,
    readHeight: (x: number, z: number) => number,
    [shallowest, deepest]: [number, number],
    band: DeepBand | undefined,
): BotPoint | undefined {
    let nearest: GroundPosition | undefined;
    let nearestMetres = Infinity;
    for (let draw = 0; draw < pointDraws; draw++) {
        const bearing = random() * Math.PI * 2;
        const out = lineRadius + shallowest + random() * (deepest - shallowest);
        const x = pinePosition.x + cosine(bearing) * out;
        const z = pinePosition.z + sine(bearing) * out;
        if (!isClearOfBorder(x, z, edgeMargin)) continue;
        //  A draw on the line itself lies in the woods.
        const drawn = readBand(x, z);
        if (band === undefined ? drawn === Band.Woods : drawn !== band)
            continue;
        const metres = measureLength(x - feet.x, z - feet.z);
        if (metres <= nearestPoint) continue;
        if (metres <= farthestPoint) return [x, readHeight(x, z), z];
        if (metres < nearestMetres) {
            nearest = { x, z };
            nearestMetres = metres;
        }
    }
    return nearest && [nearest.x, readHeight(nearest.x, nearest.z), nearest.z];
}

/** A point of `band` inside the map, a walk from `feet` past the
 *  refill's clearance and within `farthestPoint`: drawn round `feet`
 *  rather than round the Pine, so a band whose ground inside the map is a
 *  small corner, as band 4's on the forest edge, still yields one.
 *  Undefined where none drawn does. */
function drawPointNear(
    feet: GroundPosition,
    random: () => number,
    readHeight: (x: number, z: number) => number,
    band: DeepBand,
): BotPoint | undefined {
    for (let draw = 0; draw < pointDraws; draw++) {
        const bearing = random() * Math.PI * 2;
        const metres = nearestPoint + random() * (farthestPoint - nearestPoint);
        const x = feet.x + cosine(bearing) * metres;
        const z = feet.z + sine(bearing) * metres;
        if (!isClearOfBorder(x, z, edgeMargin)) continue;
        if (readBand(x, z) === band) return [x, readHeight(x, z), z];
    }
    return undefined;
}

/** Metres between the points of the grid a walk in one band scans round
 *  its feet once its draws find none. */
const scanStep = 10;

/** A point of `band`, inside the map, a walk from `feet` past the
 *  refill's clearance and within `farthestPoint`: one of those on a grid
 *  round `feet`, picked by `random`, for a band whose ground the draws
 *  missed, such as band 4's corner of about 170 by 150 m on the forest
 *  edge. Undefined where the grid holds none, with `random` unread, so
 *  the draws round the Pine that follow are the ones a walk drew before. */
function scanPointNear(
    feet: GroundPosition,
    random: () => number,
    readHeight: (x: number, z: number) => number,
    band: DeepBand,
): BotPoint | undefined {
    const found: { x: number; z: number }[] = [];
    for (let dx = -farthestPoint; dx <= farthestPoint; dx += scanStep)
        for (let dz = -farthestPoint; dz <= farthestPoint; dz += scanStep) {
            const metres = measureLength(dx, dz);
            if (metres <= nearestPoint || metres > farthestPoint) continue;
            const x = feet.x + dx;
            const z = feet.z + dz;
            if (!isClearOfBorder(x, z, edgeMargin)) continue;
            if (readBand(x, z) === band) found.push({ x, z });
        }
    if (found.length === 0) return undefined;
    const { x, z } = found[Math.floor(random() * found.length)];
    return [x, readHeight(x, z), z];
}

/** The point of `band` on a grid over the whole map nearest `feet` past
 *  the refill's clearance, inside the map: for a walk whose band's ground
 *  within `farthestPoint` is a sliver between the grid's points, and
 *  whose draws round the Pine missed it too, as the draws round the Pine
 *  take the nearest they drew past `farthestPoint`. Undefined where the
 *  band has no ground on the map. */
function scanNearestPoint(
    feet: GroundPosition,
    readHeight: (x: number, z: number) => number,
    band: DeepBand,
): BotPoint | undefined {
    const reach = mapHalfSize - edgeMargin;
    let nearest: { x: number; z: number } | undefined;
    let nearestMetres = Infinity;
    for (let x = -reach; x <= reach; x += scanStep)
        for (let z = -reach; z <= reach; z += scanStep) {
            const metres = measureLength(x - feet.x, z - feet.z);
            if (metres <= nearestPoint || metres >= nearestMetres) continue;
            if (!isClearOfBorder(x, z, edgeMargin)) continue;
            if (readBand(x, z) !== band) continue;
            nearest = { x, z };
            nearestMetres = metres;
        }
    return nearest && [nearest.x, readHeight(nearest.x, nearest.z), nearest.z];
}

/** What reads the ground's height at a point for `world`: its own ground,
 *  or the game map's, read from its file on the first call. */
export function findHeightReader(
    world: World,
): (x: number, z: number) => number {
    if (findEntity(world, grounds))
        return (x, z) => readGroundHeight(world, x, z);
    const ground = findBenchGround(world);
    return (x, z) => ground.readHeightAt({ x, z });
}

/** The terrain in the world, or the game map's on a streamed bot world. */
export function findBenchGround(
    world: World,
): Pick<GroundSurface, "readHeightAt" | "isUnderWaterAt" | "readSlopeAt"> {
    const ground = findEntity(world, grounds);
    return (
        (ground && readField(ground, GroundTrait, "surface")) ??
        (mapGround ??= readMapGround())
    );
}

/** The game map's ground, from its file under `src/maps` in the game's
 *  folder, where a room's bots run, as the room's spread reads its map.
 *  Read through Node's own `fs` rather than the game's lazy map import,
 *  which a `--dev` bench's module runner refuses once the scene has
 *  loaded. */
function readMapGround() {
    const { readFileSync } = process.getBuiltinModule("node:fs");
    //  JSON.parse is untyped; requireHeightfieldMap and the surface parse
    //  the map.
    const map = JSON.parse(
        readFileSync(`src/maps/${gameMap}.json`, "utf8"),
    ) as Parameters<typeof requireHeightfieldMap>[0];
    return createGroundSurface(requireHeightfieldMap(map, gameMap));
}
