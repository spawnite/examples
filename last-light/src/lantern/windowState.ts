import { readNextNightLine, readNextRepeatLine } from "../night/nextNight";
import {
    findCharacter,
    measureLength,
    readLocalPlayer,
    readPlayerId,
    readPlayerName,
    readPlayers,
    readUnixSeconds,
    TransformTrait,
    type DeepReadonly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { formatClock } from "../hud/clock";
import {
    Material,
    materialNames,
    readRiseCost,
    type Materials,
} from "../gathering/resources";
import { readMaterials } from "../gathering/materials";
import { GroupTrait, isFixtureGroup, type GroupRecord } from "../group/group";
import { findGroupPositions, GroupPositionsTrait } from "../group/positions";
import { readLocalGroupView } from "../group/view";
import { readLadderRows, type LadderGive } from "./ladderRows";
import {
    difficultyOrder,
    isDifficultyOpen,
    NightDifficulty,
    readHardestHeld,
} from "../night/difficulty";
import {
    addEmbers,
    readDue,
    shareReturn,
    sumPuts,
    type LanternPut,
} from "../night/deposit";
import {
    readStakeBack,
    isRestingLevel,
    readGroupRestLeft,
} from "../night/rest";
import {
    isEarlyNight,
    readFirstPick,
    readPaidPot,
    readPickedCall,
    type BellGroup,
    type NightPick,
} from "../night/ringing";
import { readHelperPay } from "../night/record";
import {
    HelperBillTrait,
    NightBillTrait,
    readPickBoostBill,
    type BillHelper,
    type BillSpot,
} from "../night/setup";
import {
    boostNames,
    boostSteps,
    isBoostOpen,
    readBoostEffects,
    readBoostHeadPrice,
    BoostStep,
} from "../night/boost";
import {
    bellOfferSeconds,
    composeNight,
    readNightPot,
    readNightRow,
} from "../night/table";
import {
    findRunningSiege,
    isNightSettling,
    readBellWait,
} from "../night/homeNight";
import { isBellGated } from "./bell";
import { LanternTrait, readLanternLight, topLevel } from "./lantern";
import { needCardSources } from "./needSources";
import { findSparkFor, readSparkBand } from "./sparks";

//  The lantern's window as plain data, for one reader: what the next level
//  needs and holds, each player's spot, the night set up and what it pays or
//  returns, and what Start waits on. `LanternWindow.tsx` draws it, and the
//  room judges every press again.

/** What the window reads of the world. */
export interface WindowFacts {
    nowSeconds: number;
    group: BellGroup & Pick<GroupRecord, "restEndsAtSeconds">;
    /** The reader's account. */
    account: string;
    bill: DeepReadonly<{
        home: string;
        spots: BillSpot[];
        helpers: BillHelper[];
        puts: LanternPut[];
    }> &
        NightPick;
    /** Each member's name, by account. */
    names: Readonly<Record<string, string>>;
    /** Metres from the lantern to each member in the world, by account. */
    metres: Readonly<Record<string, number>>;
    /** What the reader can put in: the purse's embers and the bag's
     *  materials. */
    held: Materials;
    isLit: boolean;
    /** Whether the home's night is fought now. */
    isFought: boolean;
    /** Whether its last night has not settled yet. */
    isSettling: boolean;
    /** Whether the group's first bell waits for the reader's bandages. */
    isGated: boolean;
    /** The home's place in the room's queue, or null. */
    wait: {
        ahead: number;
        offeredSeconds: number;
        isMissed: boolean;
        /** Whether the Pine's fight holds every bell until its end. */
        isPineHeld?: boolean;
    } | null;
    /** Whether the reader helps the home's night from its card rather than
     *  being of the home: their bill is the host's. */
    isHelper?: boolean;
}

/** One thing the next level needs. */
export interface WindowNeed {
    /** A material, the next level's spark, or the picked boost's embers. */
    key: Material | "spark" | "boost";
    name: string;
    need: number;
    /** What counts toward it now. */
    count: number;
    short: number;
    /** Where it comes from, or what a boost for more than one player
     *  multiplies. */
    source: string;
}

/** One player's spot. */
export interface WindowSpot {
    account: string;
    name: string;
    isYou: boolean;
    /** Inside the ring, so what they put in counts. */
    isIn: boolean;
    /** Metres from the lantern, for one outside the ring in the world. */
    metres: number | null;
    puts: Materials;
    /** A helper on the home's card, whose spot holds embers alone. */
    isHelper: boolean;
}

/** One difficulty's card. */
export interface DifficultyCard {
    difficulty: NightDifficulty;
    isChosen: boolean;
    waves: number;
    /** How many more creatures than standard the night sends the list a
     *  start would fix, every kind counted. */
    moreCreatures: number;
    /** What a hold pays each member. */
    pot: number;
    /** What opens it, or null where it is open. */
    lockedBy: string | null;
}

/** One step of the boost's slider. */
export interface BoostCard {
    step: BoostStep;
    isChosen: boolean;
    /** Its embers a head. */
    price: number;
    /** What it adds, one line a share, such as "+20% flame": none for no
     *  boost. */
    effects: readonly string[];
}

/** What Start shows. */
export type StartState =
    | { kind: "ready" }
    /** A place held for the home: start within `seconds`. */
    | { kind: "offered"; seconds: number }
    /** In the room's queue, at `place`, from 1, whether its last turn
     *  passed with no start, and whether the Pine's fight holds it. */
    | {
          kind: "waiting";
          place: number;
          isMissed: boolean;
          isPineHeld?: boolean;
      }
    /** The night is fought. */
    | { kind: "fought" }
    /** What it lacks, in the order they clear, at most two. */
    | {
          kind: "locked";
          needs: readonly [string] | readonly [string, string];
          /** What is still to put in, where the last of `needs` says it. */
          short?: Materials;
          /** Seconds left on the offer while the reader meets the needs. */
          seconds?: number;
      };

/** The whole window. */
export interface LanternWindowState {
    /** Whether the reader helps the night: their spot and the bag's embers
     *  alone, with the night read and not set. */
    isHelper: boolean;
    level: number;
    /** The level a held rise raises to, or null at the top. */
    nextLevel: number | null;
    pick: NightPick;
    /** Whether the home has both a rise and a replay to choose between. */
    hasChoice: boolean;
    needs: readonly WindowNeed[];
    /** What is still due of each material. */
    due: Materials;
    spots: readonly WindowSpot[];
    gives: readonly LadderGive[];
    difficulties: readonly DifficultyCard[];
    hardestHeld: NightDifficulty | undefined;
    /** The night's level, which its table row fights. */
    nightLevel: number;
    waves: number;
    /** What a hold pays: each member the pot, and each helper on the list its
     *  part. */
    hold: {
        level: number | null;
        pot: number;
        helperPot: number;
    };
    /** The helpers on the card, whether a start now would list them, and
     *  whether they stand inside the ring. */
    helpers: readonly BillHelper[];
    boost: {
        /** Whether the night offers the boost: from the night to level 4,
         *  the nights before it teaching the bell with a plain card. */
        isOpen: boolean;
        /** The players a step is priced for: those a start would list. */
        heads: number;
        cards: readonly BoostCard[];
        /** The chosen step's embers for the list. */
        embers: number;
    };
    lose: {
        /** What a loss takes, of the stake and the picked boost whole, what
         *  it returns in all, and of that the reader's. */
        taken: Materials;
        back: Materials;
        yours: Materials | null;
        isResting: boolean;
    };
    start: StartState;
}

/** Whether the home picked its replay where a rise waits too: the night
 *  takes nothing, and the rise's needs wait for a later night. */
export function isReplayPicked({
    pick,
    nextLevel,
}: Pick<LanternWindowState, "pick" | "nextLevel">) {
    return !pick.isRise && nextLevel !== null;
}

/** `materials` in words, such as "20 embers and 6 blackwood". */
export function readAmountWords(amounts: Readonly<Materials>): string {
    const parts = (Object.entries(amounts) as [Material, number][])
        .filter(([, count]) => count > 0)
        .map(
            ([material, count]) =>
                `${count} ${readMaterialWord(material, count)}`,
        );
    if (parts.length <= 1) return parts[0] ?? "";
    return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** `material`'s word for `count` of it: embers alone count as one. */
export function readMaterialWord(material: Material, count: number) {
    const word = materialNames[material].displayName.toLowerCase();
    return material === Material.Ember && count !== 1 ? `${word}s` : word;
}

/** `place` as a player reads it: 1st, 2nd, 3rd, 11th. */
export function formatPlace(place: number) {
    const teen = place % 100 >= 11 && place % 100 <= 13;
    const ending = teen
        ? "th"
        : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[
              place % 10
          ] ?? "th");
    return `${place}${ending}`;
}

/** The waiting line shown until the home holds an offer. While the
 *  Pine's fight holds the bells, it names the fight, since no turn comes
 *  before the event ends. */
export function formatBellWaitLine(
    place: number,
    {
        isHelper = false,
        isMissed = false,
        isPineHeld = false,
    }: { isHelper?: boolean; isMissed?: boolean; isPineHeld?: boolean } = {},
) {
    if (isPineHeld)
        return `The Pine's fight holds the bells. ${formatPlace(place)} in line after.`;
    const position = `${formatPlace(place)} in line.`;
    if (isHelper)
        return `${position} Then a member has ${bellOfferSeconds} s to start.`;
    const missed = isMissed ? "Your turn passed. " : "";
    return `${missed}${position} Then ${bellOfferSeconds} s to start.`;
}

const capitalize = (words: string) =>
    words.charAt(0).toUpperCase() + words.slice(1);

/** The bill of a lantern nobody is a member of, a fixture's, as its window
 *  shows it to whoever stands there. */
const readFixtureBill = (
    group: BellGroup,
    account: string,
): WindowFacts["bill"] & { wait: null } => ({
    ...readFirstPick(group),
    home: "",
    spots: [{ account, isIn: true }],
    helpers: [],
    puts: [],
    wait: null,
});

/** The members of `bill` in the ring. */
const listMembersIn = (bill: Pick<WindowFacts["bill"], "spots">) =>
    bill.spots.flatMap((spot) => (spot.isIn ? [spot.account] : []));

/** The players of `bill` whose puts count: the members in the ring and the
 *  helpers a start would list, as the room counts them. */
const listCounted = (
    bill: Pick<WindowFacts["bill"], "spots"> &
        Partial<Pick<WindowFacts["bill"], "helpers">>,
) => [
    ...listMembersIn(bill),
    ...(bill.helpers ?? []).flatMap((helper) =>
        helper.isIn ? [helper.account] : [],
    ),
];

/** What the players of `bill` inside the ring have put in, by material:
 *  what counts toward the next level. */
export const readCountedPuts = (
    bill: Pick<WindowFacts["bill"], "spots" | "puts"> &
        Partial<Pick<WindowFacts["bill"], "helpers">>,
): Materials => sumPuts(bill.puts, listCounted(bill));

/** `bill` as Start reads it once the player of `account` stands in the
 *  ring: what a page away from the home plans from, the reader's own puts
 *  counted and every other player's as the room counts them now. */
export const placeReaderInRing = <
    Bill extends Pick<WindowFacts["bill"], "spots">,
>(
    bill: Bill,
    account: string,
): Bill => ({
    ...bill,
    spots: bill.spots.map((spot) =>
        spot.account === account ? { ...spot, isIn: true } : spot,
    ),
});

/** What the rise from `group`'s level asks: nothing at the top. */
const readCost = (group: Pick<BellGroup, "level">): Materials =>
    group.level < topLevel ? readRiseCost(group.level + 1) : {};

/** The players a start would list from `bill`: those in the ring, at
 *  least the one who starts, and the helpers it would take. */
const countHeads = (bill: Pick<WindowFacts["bill"], "spots" | "helpers">) =>
    Math.max(listMembersIn(bill).length, 1) +
    bill.helpers.filter(({ isIn }) => isIn).length;

/** What a start of `pick` at `group` takes from the puts, as the room
 *  bills it: a rise's stake, and the boost's embers a head for `heads`. */
function readNightBill(
    group: Pick<BellGroup, "level">,
    pick: NightPick,
    heads: number,
): Materials {
    return addEmbers(
        pick.isRise ? readCost(group) : {},
        readPickBoostBill(group, pick, heads),
    );
}

/** Whether `account` may open `group`'s window: a member, or anyone at a
 *  fixture's. */
export const isHomeOf = (
    group: Pick<GroupRecord, "id" | "members">,
    account: string,
) => isFixtureGroup(group) || group.members.includes(account);

/** A member's `bill`, where the room wrote it for `group`: a player who
 *  just moved homes carries the last home's until the room writes the new
 *  one. */
export const readHomeBill = <Bill extends { home: string }>(
    bill: Bill | undefined,
    group: Pick<GroupRecord, "id">,
): Bill | null => (bill && bill.home === group.id ? bill : null);

/** Whether the local player of `world` helps `group`'s night from its
 *  card: the room wrote them the host's bill. */
export const isHelperOf = (
    world: World,
    group: Pick<GroupRecord, "id" | "members">,
) => {
    const player = readLocalPlayer(world);
    const bill = player?.get(HelperBillTrait);
    return (
        !!player &&
        !isHomeOf(group, readPlayerId(player)) &&
        readHomeBill(bill, group) !== null
    );
};

/** The window's facts of the home `lantern` for the local player, or null
 *  before the page holds them. A helper on its card reads
 *  the host's bill the room wrote them. */
export function readWindowFacts(
    world: World,
    lantern: Entity,
): WindowFacts | null {
    const record = lantern.get(LanternTrait);
    const group = record?.group?.get(GroupTrait);
    const player = readLocalPlayer(world);
    if (!record || !group || !player) return null;
    const account = readPlayerId(player);
    //  The player's bill is the bill of the one home the player is of, or
    //  of the home whose night they help.
    const isHelper = !isHomeOf(group, account);
    if (isHelper && !isHelperOf(world, group)) return null;
    const nowSeconds = readUnixSeconds(world);
    const character = findCharacter(world, player);
    const bill = isFixtureGroup(group)
        ? readFixtureBill(group, account)
        : readHomeBill(
              player.get(isHelper ? HelperBillTrait : NightBillTrait),
              group,
          );
    if (!bill) return null;
    return {
        nowSeconds,
        group,
        account,
        bill,
        names: readMemberNames(world),
        metres: readMemberMetres(world, lantern, group.id),
        held: readMaterials(world, player),
        isLit: readLanternLight(world, lantern)?.isLit ?? false,
        isFought: findRunningSiege(world, lantern) !== undefined,
        isSettling: isNightSettling(world, lantern),
        isGated: character !== null && isBellGated(group, character),
        wait: readBellWait(world, lantern, bill.wait),
        isHelper,
    };
}

/** The name of each player in the world and each member of the reader's
 *  group, by account. */
function readMemberNames(world: World) {
    const names: Record<string, string> = {};
    for (const member of readLocalGroupView(world)?.members ?? [])
        if (member.name) names[member.player] = member.name;
    //  A player in the world names itself, though the group's view has not
    //  come yet.
    for (const player of readPlayers(world))
        names[readPlayerId(player)] = readPlayerName(player);
    return names;
}

/** Metres from `lantern` to each member of the group `groupId` in the
 *  world, as the group's positions tell its members, by account. */
function readMemberMetres(world: World, lantern: Entity, groupId: string) {
    const metres: Record<string, number> = {};
    const at = lantern.get(TransformTrait)?.position;
    const shown = findGroupPositions(world, groupId)?.get(GroupPositionsTrait);
    if (!at || !shown) return metres;
    for (const [index, account] of shown.players.entries())
        metres[account] = Math.round(
            measureLength(shown.x[index] - at.x, shown.z[index] - at.z),
        );
    return metres;
}

/** What every read of the window of `facts` starts from: the levels, the
 *  night picked, whose puts count, the rise's cost and the heads. */
function readWindowBasis({ group, bill }: WindowFacts) {
    const { level } = group;
    const nextLevel = level < topLevel ? level + 1 : null;
    const pick: NightPick = {
        isRise: bill.isRise,
        difficulty: bill.difficulty,
        boost: bill.boost,
    };
    return {
        level,
        nextLevel,
        pick,
        counted: listCounted(bill),
        cost: readCost(group),
        heads: countHeads(bill),
        nightLevel: pick.isRise && nextLevel !== null ? nextLevel : level,
    };
}

/** The window's needs from its basis: the rise's, then the boost's. */
function listWindowNeeds(
    facts: WindowFacts,
    {
        nextLevel,
        pick,
        counted,
        cost,
        heads,
    }: ReturnType<typeof readWindowBasis>,
): WindowNeed[] {
    return [
        ...listNeeds(facts, nextLevel, cost, counted),
        ...listBoostNeed(facts, pick, heads, cost, counted),
    ];
}

/** The night picked at the lantern of `facts`, its level and what it still
 *  needs, as the window reads them, with none of the window's cards: what a
 *  view that follows the setup away from the lantern reads on each change
 *  of the world. */
export function readWindowNeeds(facts: WindowFacts) {
    const basis = readWindowBasis(facts);
    return {
        pick: basis.pick,
        nightLevel: basis.nightLevel,
        needs: listWindowNeeds(facts, basis),
    };
}

/** The window of `facts`. */
export function readLanternWindow(facts: WindowFacts): LanternWindowState {
    const { group, bill, account } = facts;
    const basis = readWindowBasis(facts);
    const { level, nextLevel, pick, counted, cost, heads, nightLevel } = basis;
    //  What the lantern still takes, as the room caps a put: the rise's
    //  need, whatever night is picked, and the boost's embers.
    const due = readDue(
        addEmbers(cost, readPickBoostBill(group, pick, heads)),
        bill.puts,
        counted,
    );
    const back = pick.isRise ? readStakeBack(cost) : {};
    //  A helper puts in embers alone; the materials are the home's.
    if (facts.isHelper)
        for (const material of Object.keys(due) as Material[])
            if (material !== Material.Ember) delete due[material];
    const isFull = Object.keys(due).length === 0;
    const pot = readPaidPot(
        readNightPot(nightLevel, pick.difficulty),
        pick.isRise,
    );
    return {
        isHelper: facts.isHelper ?? false,
        level,
        nextLevel,
        pick,
        hasChoice: nextLevel !== null && level >= 2,
        needs: listWindowNeeds(facts, basis),
        due,
        spots: listSpots(facts),
        gives:
            nextLevel === null
                ? []
                : (readLadderRows(level)[nextLevel - 1]?.gives ?? []),
        difficulties: listDifficulties(group, pick, nightLevel, heads),
        hardestHeld: readHardestHeld(group, level),
        nightLevel,
        waves: readNightRow(nightLevel).waves.length,
        hold: {
            level: pick.isRise ? nextLevel : null,
            pot,
            helperPot: readHelperPay(pot),
        },
        helpers: bill.helpers.map((helper) => ({ ...helper })),
        boost: listBoost(facts, pick, nightLevel, heads),
        lose: {
            taken: addEmbers(
                pick.isRise ? readTaken(cost, back) : {},
                readPickBoostBill(group, pick, heads),
            ),
            back,
            //  Shares of what is in, once all of it is.
            yours:
                isFull && Object.keys(back).length > 0
                    ? (shareReturn(
                          bill.puts.filter((put) =>
                              counted.includes(put.account),
                          ),
                          back,
                      ).get(account) ?? {})
                    : null,
            isResting: isRestingLevel(nightLevel),
        },
        start: readStartState(facts),
    };
}

/** What a loss takes of a stake of `cost` that returns `back`. */
const readTaken = (cost: Materials, back: Materials): Materials =>
    Object.fromEntries(
        (Object.entries(cost) as [Material, number][]).map(
            ([material, count]) => [material, count - (back[material] ?? 0)],
        ),
    );

/** What of `due` a reader holding `held` cannot put in. */
export const readMissing = (
    due: Materials,
    held: Readonly<Partial<Record<string, number>>>,
): Materials =>
    Object.fromEntries(
        (Object.entries(due) as [Material, number][])
            .map(([material, count]) => [
                material,
                count - (held[material] ?? 0),
            ])
            .filter(([, count]) => Number(count) > 0),
    );

/** What the rise to `nextLevel` needs: its spark first, the rarest, then
 *  each material, against the puts of `counted`. */
function listNeeds(
    { group, bill }: WindowFacts,
    nextLevel: number | null,
    cost: Materials,
    counted: readonly string[],
): WindowNeed[] {
    if (nextLevel === null) return [];
    const held = sumPuts(bill.puts, counted);
    const needs: WindowNeed[] = [];
    const band = readSparkBand(nextLevel);
    if (band > 0) {
        const count = findSparkFor(group.sparks, nextLevel) === null ? 0 : 1;
        needs.push({
            key: "spark",
            name: "Spark",
            need: 1,
            count,
            short: 1 - count,
            source:
                band === 4 ? "Beat the Heart" : `Beat a Deep ${band} guardian`,
        });
    }
    for (const [material, need] of Object.entries(cost) as [
        Material,
        number,
    ][]) {
        const count = Math.min(held[material] ?? 0, need);
        needs.push({
            key: material,
            name: materialNames[material].displayName,
            need,
            count,
            short: need - count,
            source: needCardSources[material],
        });
    }
    return needs;
}

/** The picked boost's embers as a need of their own: the embers in past
 *  a rise's stake, which the start takes first. A repeat stakes nothing. */
function listBoostNeed(
    { group, bill }: WindowFacts,
    pick: NightPick,
    heads: number,
    cost: Materials,
    counted: readonly string[],
): WindowNeed[] {
    const need = readPickBoostBill(group, pick, heads);
    if (need === 0) return [];
    const held = sumPuts(bill.puts, counted)[Material.Ember] ?? 0;
    const stake = pick.isRise ? (cost[Material.Ember] ?? 0) : 0;
    const count = Math.min(Math.max(held - stake, 0), need);
    return [
        {
            key: "boost",
            name: boostNames[pick.boost],
            need,
            count,
            short: need - count,
            source: heads === 1 ? "" : `${need / heads} × ${heads} players`,
        },
    ];
}

/** Every member's spot and each helper's on the list, with a helper
 *  reader's own: the reader's first, then the members in the ring, the
 *  helpers, and those outside. */
function listSpots({ account, bill, names, metres }: WindowFacts) {
    const spots = bill.spots.map((spot): WindowSpot => ({
        account: spot.account,
        name: names[spot.account] ?? "A player",
        isYou: spot.account === account,
        isIn: spot.isIn,
        metres: spot.isIn ? null : (metres[spot.account] ?? null),
        puts: sumPuts(bill.puts, [spot.account]),
        isHelper: false,
    }));
    for (const helper of bill.helpers)
        if (helper.isIn || helper.account === account)
            spots.push({
                account: helper.account,
                name: names[helper.account] ?? "A player",
                isYou: helper.account === account,
                isIn: helper.isIn,
                metres: null,
                puts: sumPuts(bill.puts, [helper.account]),
                isHelper: true,
            });
    const rank = (spot: WindowSpot) =>
        spot.isYou ? 0 : !spot.isIn ? 3 : spot.isHelper ? 2 : 1;
    return [...spots].sort((a, b) => rank(a) - rank(b));
}

/** How many creatures the night to `level` sends `defenders` at
 *  `difficulty`, every kind counted. */
const countCreatures = (
    level: number,
    defenders: number,
    difficulty: NightDifficulty,
) =>
    composeNight(level, defenders, difficulty).waves.reduce(
        (sum, wave) =>
            sum +
            wave.shades +
            wave.runners +
            wave.flameBiters +
            wave.casters +
            wave.breakers,
        0,
    );

/** The three difficulties of `pick`'s night at `nightLevel`, for
 *  `defenders` on the list a start would fix. */
function listDifficulties(
    group: BellGroup,
    pick: NightPick,
    nightLevel: number,
    defenders: number,
): DifficultyCard[] {
    const standard = countCreatures(
        nightLevel,
        defenders,
        NightDifficulty.Standard,
    );
    return difficultyOrder.map((difficulty, rank) => {
        const isOpen = pick.isRise
            ? rank === 0
            : isDifficultyOpen(group, group.level, difficulty);
        const before = difficultyOrder[rank - 1];
        return {
            difficulty,
            isChosen: difficulty === pick.difficulty,
            waves: readNightRow(nightLevel).waves.length,
            moreCreatures:
                countCreatures(nightLevel, defenders, difficulty) - standard,
            pot: readPaidPot(readNightPot(nightLevel, difficulty), pick.isRise),
            lockedBy: isOpen
                ? null
                : pick.isRise
                  ? "On a repeat only"
                  : `Hold ${capitalize(before ?? NightDifficulty.Standard)} first`,
        };
    });
}

/** The boost's slider for `pick`'s night at `nightLevel`, priced for
 *  `heads`. */
function listBoost(
    { group }: WindowFacts,
    pick: NightPick,
    nightLevel: number,
    heads: number,
): LanternWindowState["boost"] {
    const potEach = readPaidPot(
        readNightPot(nightLevel, pick.difficulty),
        pick.isRise,
    );
    const isOpen = isBoostOpen(nightLevel);
    return {
        isOpen,
        heads,
        cards: boostSteps.map((step) => ({
            step,
            isChosen: step === pick.boost,
            price: readBoostHeadPrice(step, potEach),
            effects: readBoostEffects(step),
        })),
        embers: readPickBoostBill(group, pick, heads),
    };
}

/** The need Start names while its reader stands outside the ring. */
const stepInsideNeed = "Step inside the ring";

/** Start's line in a helper's window, which has no Start of its own. */
export const helperStartNeed = "Only the home's members start the night";

/** What Start shows the reader of `facts`, in the order the room judges a
 *  start. */
export function readStartState(facts: WindowFacts): StartState {
    const { group, nowSeconds, wait, bill, account } = facts;
    const pick = {
        isRise: bill.isRise,
        difficulty: bill.difficulty,
        boost: bill.boost,
    };
    const counted = listCounted(bill);
    const isIn = counted.includes(account);
    const due = readDue(
        readNightBill(group, pick, countHeads(bill)),
        bill.puts,
        counted,
    );
    if (facts.isFought) return { kind: "fought" };
    if (wait && wait.offeredSeconds === 0)
        return {
            kind: "waiting",
            place: wait.ahead + 1,
            isMissed: wait.isMissed,
            ...(wait.isPineHeld && { isPineHeld: true }),
        };
    if (facts.isHelper) return { kind: "locked", needs: [helperStartNeed] };
    //  The clocks no act clears come first, so a resting player always
    //  reads when the bell and the day's pick come free, then the acts in
    //  the order the room judges them.
    const clocks: string[] = [];
    const needs: string[] = [];
    if (!facts.isLit) needs.push("Feed the lantern");
    if (!isIn) needs.push(stepInsideNeed);
    if (facts.isSettling) needs.push("The last night is still ending");
    const rest = readGroupRestLeft(group, nowSeconds);
    if (rest > 0) clocks.push(`The bell rests ${formatClock(rest)}`);
    const called = readPickedCall(group, pick, nowSeconds);
    if ("refusal" in called) {
        if (called.refusal === "already-rung") {
            //  Below level 4 only a repeat waits, so it names the repeat.
            clocks.push(
                !pick.isRise && isEarlyNight(group.level)
                    ? readNextRepeatLine()
                    : readNextNightLine(),
            );
        } else if (called.refusal === "no-spark") needs.push("1 spark short");
        else needs.push("Pick a night this home has opened");
    }
    needs.unshift(...clocks);
    if (facts.isGated) needs.push("Close, then make 2 bandages in Crafting");
    if (Object.keys(due).length > 0)
        needs.push(`${readAmountWords(due)} short`);
    const [first, then] = needs;
    if (first !== undefined)
        return {
            kind: "locked",
            needs: then === undefined ? [first] : [first, then],
            //  Last in the order, so a need before it can push it out.
            ...(Object.keys(due).length > 0 &&
                needs.length <= 2 && { short: due }),
            ...(wait && { seconds: wait.offeredSeconds }),
        };
    return wait
        ? { kind: "offered", seconds: wait.offeredSeconds }
        : { kind: "ready" };
}

/** Who a press of Space in the window is for. */
export enum SpaceTaker {
    /** Start, which a held Space fills. */
    Start = "start",
    /** The focused control, as its own press. */
    Focused = "focused",
}

/** Where focus stands as Space goes down. */
export interface SpaceFacts {
    /** Whether the amount picker asks, holding the window behind it. */
    isPicking: boolean;
    /** Whether a button has focus. */
    isButton: boolean;
    /** Whether that button is Start. */
    isStart: boolean;
    /** Whether a pointer, not Tab, gave the focus. */
    isPointerFocus: boolean;
}

/** Who Space is for: the picker's own controls while it asks, a button
 *  the player tabbed to, and Start otherwise, a button a click focused
 *  included, as putting in does. */
export function readSpaceTaker(facts: SpaceFacts): SpaceTaker {
    if (facts.isPicking) return SpaceTaker.Focused;
    if (facts.isButton && !facts.isStart && !facts.isPointerFocus)
        return SpaceTaker.Focused;
    return SpaceTaker.Start;
}
