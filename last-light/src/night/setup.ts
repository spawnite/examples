import { scaleStoredCount } from "../gathering/unitScale";
import { BoostStep, readBoostBill } from "./boost";
import {
    addOrSetTrait,
    createQuery,
    defineSave,
    defineTrait,
    findCharacter,
    isEqualJson,
    isEvery,
    Reach,
    readEach,
    readPlayerId,
    readPlayers,
    removeTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import {
    EmberSource,
    isMaterialName,
    type EmbersPaid,
} from "../gathering/materials";
import { addToPurse } from "../gathering/purse";
import { readCombatMarkSeconds } from "../pvp/combatMark";
import { Material, readRiseCost, type Materials } from "../gathering/resources";
import { GroupTrait, type GroupRecord } from "../group/group";
import { LanternTrait, topLevel } from "../lantern/lantern";
import {
    addPut,
    addEmbers,
    readDue,
    sumPuts,
    takePut,
    trimPuts,
    type LanternPut,
    spendLatest,
} from "./deposit";
import { BellWaitTrait, findBellWait, type BellWaitStatus } from "./bellWait";
import { NightDifficulty } from "./difficulty";
import { readLanternGroup, type LanternLight } from "./lanterns";
import {
    dropStrayHelpers,
    findInCircle,
    isInCircle,
    readCardHelpers,
    readHelpersInside,
    readPick,
    readStartList,
    trimHelpers,
} from "./list";
import { readMaterials, takeMaterials } from "./materials";
import { readFirstPick, readPaidPot, type NightPick } from "./ringing";
import { readNightPot } from "./table";
import { payBack } from "./settlement";

//  A home's night before it starts: what each player put into the lantern
//  for the next level, the night the home picked, and the view of both each
//  member's page gets. A put counts while its player would be on the
//  night's list, so nobody pays for a night they are not in: a member who
//  steps out of the ring keeps theirs in the lantern, uncounted, and a
//  player who leaves the home gets it back. A helper on the home's card
//  puts in embers alone, and gets them back as they leave the card or the
//  circle. A start spends exactly the need from the list's puts and gives
//  everyone else theirs back.

/** What players put into a home's lantern for its next level, in order, on
 *  the home's group, so it travels with a packed lantern: the room's alone,
 *  since a page reads it from its own bill. */
export const LanternDepositTrait = defineTrait(
    "lanternDeposit",
    { puts: () => [] as LanternPut[] },
    { reach: Reach.Authority },
);

/** Each group's deposit in the world's record. A game lists it on
 *  `defineGame`'s `worldSaves`, under `lanternDeposits`. */
export const lanternDepositSave = defineSave({
    scopes: ["world"],
    each: LanternDepositTrait,
    version: 2,
    migrations: {
        //  Version 1 kept each put before its material took its unit.
        2: ({ puts, ...fields }: { puts: LanternPut[] }) => ({
            ...fields,
            puts: puts.map((put) => ({
                ...put,
                count: scaleStoredCount(put.material, put.count),
            })),
        }),
    },
    //  A put's material is typed in the game's code; a record is data from
    //  outside it.
    onEntityRestore: ({ entity }) => {
        const puts: DeepReadonly<LanternPut[]> =
            entity.get(LanternDepositTrait)?.puts ?? [];
        const stray = puts.find(
            ({ material, count }) =>
                !isMaterialName(material) ||
                !Number.isInteger(count) ||
                count <= 0,
        );
        if (stray)
            throw new Error(
                `lanternDepositSave: a lantern came back holding ${stray.count} "${stray.material}": raise the save's version with a step that repairs it.`,
            );
    },
});

const noPuts: DeepReadonly<LanternPut[]> = [];

/** What `group`'s lantern holds, in the order it was put in. */
export const readPuts = (group: Entity | null | undefined) =>
    group?.get(LanternDepositTrait)?.puts ?? noPuts;

function writePuts(
    step: AuthoritativeStep,
    group: Entity,
    puts: DeepReadonly<LanternPut[]>,
) {
    if (puts.length === 0) removeTrait(step, group, LanternDepositTrait);
    else
        addOrSetTrait(step, group, LanternDepositTrait, {
            puts: puts.map((put) => ({ ...put })),
        });
}

/** What the rise from `group`'s level asks to be put in: nothing at the
 *  top. */
export const readNeed = (group: Pick<GroupRecord, "level">): Materials =>
    group.level >= topLevel ? {} : { ...readRiseCost(group.level + 1) };

/** The embers `pick`'s boost costs `heads` players at a home of `group`. */
export function readPickBoostBill(
    group: Pick<GroupRecord, "level">,
    pick: NightPick,
    heads: number,
) {
    if (pick.boost === BoostStep.None) return 0;
    const level = pick.isRise ? group.level + 1 : group.level;
    const potEach = readPaidPot(
        readNightPot(level, pick.difficulty),
        pick.isRise,
    );
    return readBoostBill(pick.boost, potEach, heads);
}

/** What `lantern`'s home takes in now from the puts of `counted`: the next
 *  rise's need, whatever night is picked, and the picked boost's embers
 *  for each of them. */
export function readTakenNeed(
    world: World,
    lantern: Entity,
    record: Pick<GroupRecord, "level">,
    counted: readonly string[],
): Materials {
    const need = readNeed(record);
    const pick = readNightPick(world, lantern);
    const boost = pick ? readPickBoostBill(record, pick, counted.length) : 0;
    return addEmbers(need, boost);
}

/** The night `lantern`'s home would start now: its pick, or the one it
 *  calls by itself. */
export function readNightPick(world: World, lantern: Entity): NightPick | null {
    const group = lantern.get(LanternTrait)?.group?.get(GroupTrait);
    if (!group) return null;
    return readPick(world, lantern) ?? readFirstPick(group);
}

/** The accounts a start at `lantern` by `account` would list now: those
 *  whose puts count. A fixture's lantern has no members, so whoever stands
 *  inside is its member. */
export const listCounted = (
    world: World,
    lantern: Pick<LanternLight, "entity" | "x" | "z" | "radius">,
    account: string,
): string[] =>
    readStartList(
        world,
        lantern,
        readLanternGroup(lantern.entity).length === 0 ? account : "",
    ).map((listed) => listed.account);

/** Why the lantern takes nothing from a player. */
export enum PutRefusal {
    /** Outside the ring, where a put would not count. */
    TooFar = "too-far",
    /** Off the list: the ring already holds eight. */
    Full = "full",
    /** The next level asks for none, or no more. */
    NotNeeded = "not-needed",
    /** The player holds none to spend. */
    TooFew = "too-few",
}

/** Puts up to `count` of `material` from `player` into `lantern`, as much
 *  as the next level still lacks and the player holds, embers from `from`:
 *  why not, or where its embers came from. */
export function putIn(
    step: AuthoritativeStep,
    lantern: LanternLight,
    player: PlayerEntity,
    {
        material,
        count,
        from = EmberSource.Any,
    }: { material: Material; count: number; from?: EmberSource },
): PutRefusal | EmbersPaid {
    const account = readPlayerId(player);
    const group = lantern.entity.get(LanternTrait)?.group;
    const record = group?.get(GroupTrait);
    if (!group || !record || !isInCircle(step.world, lantern, account))
        return PutRefusal.TooFar;
    const counted = listCounted(step.world, lantern, account);
    if (!counted.includes(account)) return PutRefusal.Full;
    //  A helper pays toward the night in embers; the materials are the
    //  home's own.
    if (
        material !== Material.Ember &&
        record.members.length > 0 &&
        !record.members.includes(account)
    )
        return PutRefusal.NotNeeded;
    const puts = readPuts(group);
    const due =
        readDue(
            readTakenNeed(step.world, lantern.entity, record, counted),
            puts,
            counted,
        )[material] ?? 0;
    if (due === 0) return PutRefusal.NotNeeded;
    const held = readMaterials(step.world, player, from)[material];
    const taken = Math.min(count, due, held);
    const paid =
        taken > 0 && takeMaterials(step, player, { [material]: taken }, from);
    if (!paid) return PutRefusal.TooFew;
    writePuts(step, group, addPut(puts, { account, material, count: taken }));
    return paid;
}

/** Why a player takes nothing back. */
export enum TakeRefusal {
    TooFar = "too-far",
    /** The player has none of it in the lantern. */
    NoneIn = "none-in",
    BagFull = "bag-full",
}

/** Gives `player` back up to `count` of the `material` they put into
 *  `lantern`, embers to the purse and the rest as far as the bag has room:
 *  why not, or null. A marked player's embers come back to the bag, so a
 *  put and a take-back never bank past the mark. */
export function takeBack(
    step: AuthoritativeStep,
    lantern: LanternLight,
    player: PlayerEntity,
    { material, count }: { material: Material; count: number },
): TakeRefusal | null {
    const account = readPlayerId(player);
    const group = lantern.entity.get(LanternTrait)?.group;
    const character = findCharacter(step.world, player);
    if (!group || !character || !isInCircle(step.world, lantern, account))
        return TakeRefusal.TooFar;
    const puts = readPuts(group);
    const own = sumPuts(puts, [account])[material] ?? 0;
    const asked = Math.min(count, own);
    if (asked <= 0) return TakeRefusal.NoneIn;
    const isBanked =
        material === Material.Ember && readCombatMarkSeconds(step, player) <= 0;
    const taken = isBanked
        ? asked
        : addItem(step, character, { item: material, count: asked });
    if (taken === 0) return TakeRefusal.BagFull;
    if (isBanked) addToPurse(step, player, taken);
    writePuts(step, group, takePut(puts, { account, material, count: taken }));
    return null;
}

/** Gives each of `back` to its player: in the room as a pay is, owed to one
 *  away. A marked player's embers come back to the bag as far as it has
 *  room, as a take-back's do, and the rest as a pay. */
function returnPuts(step: AuthoritativeStep, back: DeepReadonly<LanternPut[]>) {
    for (const { account, material, count } of back) {
        const player = readPlayers(step.world).find(
            (each) => account !== "" && readPlayerId(each) === account,
        );
        const character = player && findCharacter(step.world, player);
        const toBag =
            material === Material.Ember &&
            !!player &&
            !!character &&
            readCombatMarkSeconds(step, player) > 0
                ? addItem(step, character, { item: material, count })
                : 0;
        payBack(step, account, { [material]: count - toBag });
    }
}

/** Gives back everything put into `group`'s lantern, before the group is
 *  destroyed, as a fold or an erased player's home is. */
export function returnDeposit(step: AuthoritativeStep, group: Entity) {
    const puts = readPuts(group);
    if (puts.length === 0) return;
    const back = puts.map((put) => ({ ...put }));
    writePuts(step, group, []);
    returnPuts(step, back);
}

/** Gives back what `lantern`'s counted puts hold past the next level's need,
 *  as a member back in the ring brings it, latest first. */
export function trimDeposit(
    step: AuthoritativeStep,
    lantern: LanternLight,
    account: string,
) {
    const group = lantern.entity.get(LanternTrait)?.group;
    const record = group?.get(GroupTrait);
    if (!group || !record) return;
    const counted = listCounted(step.world, lantern, account);
    const { kept, back } = trimPuts(
        readPuts(group),
        readTakenNeed(step.world, lantern.entity, record, counted),
        counted,
    );
    if (back.length === 0) return;
    writePuts(step, group, kept);
    returnPuts(step, back);
}

/** Gives back the puts at `lantern` of everyone off `list`, as every start
 *  does, and keeps the list's: what it kept, in order. */
export function returnOffList(
    step: AuthoritativeStep,
    lantern: LanternLight,
    list: readonly string[],
): LanternPut[] {
    const group = lantern.entity.get(LanternTrait)?.group;
    if (!group) return [];
    const puts = readPuts(group).map((put) => ({ ...put }));
    const kept = puts.filter(({ account }) => list.includes(account));
    if (kept.length === puts.length) return kept;
    writePuts(step, group, kept);
    returnPuts(
        step,
        puts.filter(({ account }) => !list.includes(account)),
    );
    return kept;
}

/** Spends `embers` of the boost from the puts of `list` at `lantern`,
 *  latest first, as a replay's start does: what it spent, in order. What
 *  the list put in past it stays for the rise. */
export function spendBoost(
    step: AuthoritativeStep,
    lantern: LanternLight,
    list: readonly string[],
    embers: number,
): LanternPut[] {
    const group = lantern.entity.get(LanternTrait)?.group;
    if (!group || embers <= 0) return [];
    const { kept, spent } = spendLatest(
        readPuts(group),
        { [Material.Ember]: embers },
        list,
    );
    writePuts(step, group, kept);
    return spent;
}

/** Spends the puts of `list` at `lantern`, which a start found to hold its
 *  whole stake, and gives everyone else theirs back: what it spent, in
 *  order. */
export function spendDeposit(
    step: AuthoritativeStep,
    lantern: LanternLight,
    list: readonly string[],
): LanternPut[] {
    const group = lantern.entity.get(LanternTrait)?.group;
    if (!group) return [];
    const spent = returnOffList(step, lantern, list);
    writePuts(step, group, []);
    return spent;
}

const deposits = createQuery(LanternDepositTrait);
//  Scratch, written in place.
const depositGroups: Entity[] = [];

/** Whether `group` is a fixture's, which nobody joins or leaves. */
const isFixture = ({ id, members }: Pick<GroupRecord, "id" | "members">) =>
    id === "" && members.length === 0;

/** Gives back what a player no longer of the home put into its lantern:
 *  a member who left it, or a helper off its card or outside its circle. */
function returnLeavers(
    step: AuthoritativeStep,
    lanterns: readonly LanternLight[],
) {
    depositGroups.length = 0;
    readEach(step.world, deposits, (_traits, group) => {
        depositGroups.push(group);
    });
    for (const group of depositGroups) {
        const record = group.get(GroupTrait);
        if (!record || isFixture(record)) continue;
        const puts = readPuts(group);
        //  Most homes hold their members' puts alone: no card to read.
        if (puts.every(({ account }) => record.members.includes(account)))
            continue;
        const lantern = lanterns.find(
            (each) => each.entity.get(LanternTrait)?.group === group,
        );
        const helping = lantern ? readHelpersInside(step.world, lantern) : [];
        const isKept = (account: string) =>
            record.members.includes(account) || helping.includes(account);
        const back = puts.filter(({ account }) => !isKept(account));
        if (back.length === 0) continue;
        writePuts(
            step,
            group,
            puts.filter(({ account }) => isKept(account)),
        );
        returnPuts(step, back);
    }
}

/** One member's place in the lantern's window, and whether they are in:
 *  inside the ring, on the list a start would fix. */
export interface BillSpot {
    account: string;
    isIn: boolean;
}

/** A helper on the home's card: on the list a start would fix, and inside
 *  the ring, which a helper may be with no place left on the list. */
export interface BillHelper extends BillSpot {
    isInside: boolean;
}

/** On each member of a home, that member's page alone: the night their
 *  home sets up, every member's spot, each helper on its card and whether
 *  a start would list them, and what was put in, in order. */
export const NightBillTrait = defineTrait(
    "nightBill",
    {
        /** The id of the home's group it was written for. */
        home: "",
        isRise: true,
        difficulty: NightDifficulty.Standard,
        boost: BoostStep.None,
        spots: () => [] as BillSpot[],
        helpers: () => [] as BillHelper[],
        puts: () => [] as LanternPut[],
        /** The home’s place and offer deadline while it waits. */
        wait: (): BellWaitStatus | null => null,
    },
    { reach: Reach.Owner },
);

/** A bill as a page reads it. */
export type NightBill = DeepReadonly<{
    home: string;
    isRise: boolean;
    difficulty: NightDifficulty;
    boost: BoostStep;
    spots: BillSpot[];
    helpers: BillHelper[];
    puts: LanternPut[];
    wait: BellWaitStatus | null;
}>;

/** `lantern`'s bill as its members' pages show it, or null for a lantern of
 *  no members. */
function composeBill(
    step: AuthoritativeStep,
    lantern: LanternLight,
): NightBill | null {
    const group = lantern.entity.get(LanternTrait)?.group;
    const record = group?.get(GroupTrait);
    const pick = readNightPick(step.world, lantern.entity);
    if (!record || !pick || record.members.length === 0) return null;
    //  The list a start would fix, under its cap, read once for both rows.
    const listed = readStartList(step.world, lantern, "").map(
        (each) => each.account,
    );
    //  A helper who joined the home is a member now, whatever the card holds.
    const helpers = readCardHelpers(step.world, lantern.entity).filter(
        (account) => !record.members.includes(account),
    );
    const inside =
        helpers.length === 0 ? [] : findInCircle(step.world, lantern, helpers);
    const wait = findBellWait(step.world, lantern.entity)?.get(BellWaitTrait);
    return {
        home: record.id,
        ...pick,
        spots: record.members.map((account) => ({
            account,
            isIn: listed.includes(account),
        })),
        helpers: helpers.map((account) => ({
            account,
            isIn: listed.includes(account),
            isInside: inside.includes(account),
        })),
        puts: readPuts(group),
        wait: wait
            ? {
                  ahead: wait.ahead,
                  isMissed: wait.isMissed,
                  offeredUntilSeconds: wait.offeredUntilSeconds,
              }
            : null,
    };
}

/** On each helper on a home's card, that helper's page alone: the bill of
 *  the home they help, as its members' pages read it, so the helper's window
 *  shows the night and their own spot in it. Never saved. */
export const HelperBillTrait = defineTrait(
    "helperBill",
    {
        home: "",
        isRise: true,
        difficulty: NightDifficulty.Standard,
        boost: BoostStep.None,
        spots: () => [] as BillSpot[],
        helpers: () => [] as BillHelper[],
        puts: () => [] as LanternPut[],
        wait: (): BellWaitStatus | null => null,
    },
    { reach: Reach.Owner },
);

/** Writes `bill` on `player` as `trait`, where it changed. */
function writeBill(
    step: AuthoritativeStep,
    player: PlayerEntity,
    bill: NightBill,
    trait: typeof NightBillTrait | typeof HelperBillTrait = NightBillTrait,
) {
    if (isEqualJson(player.get(trait), bill)) return;
    addOrSetTrait(step, player, trait, {
        home: bill.home,
        isRise: bill.isRise,
        difficulty: bill.difficulty,
        boost: bill.boost,
        spots: bill.spots.map((spot) => ({ ...spot })),
        helpers: bill.helpers.map((spot) => ({ ...spot })),
        puts: bill.puts.map((put) => ({ ...put })),
        wait: bill.wait,
    });
}

/** Writes the bill of `lantern`'s home on each of its members in the room,
 *  and on each helper on its card, as a put, a take or a pick changes it,
 *  and notes them in `into` and `helping`. */
export function writeBills(
    step: AuthoritativeStep,
    lantern: LanternLight,
    into?: Set<Entity>,
    helping?: Set<Entity>,
) {
    const bill = composeBill(step, lantern);
    if (!bill) return;
    for (const player of readPlayers(step.world)) {
        const account = readPlayerId(player);
        if (bill.spots.some((spot) => spot.account === account)) {
            writeBill(step, player, bill);
            into?.add(player);
        } else if (bill.helpers.some((spot) => spot.account === account)) {
            writeBill(step, player, bill, HelperBillTrait);
            helping?.add(player);
        }
    }
}

/** Seconds between two looks at who stands in each home's ring. */
const tendSeconds = 0.25;
const billed = createQuery(NightBillTrait);
const helperBilled = createQuery(HelperBillTrait);
//  Scratch, written in place.
const housed = new Set<Entity>();
const helping = new Set<Entity>();
const homeless: Entity[] = [];

/** Keeps every home's night before its start: a leaver's puts and the ones
 *  past the need go back, a full ring's latest helper and a helper outside
 *  the circle come off the card, and each member's and helper's bill says
 *  who is in. */
export function tendSetups(
    step: AuthoritativeStep,
    lanterns: readonly LanternLight[],
) {
    //  Every step, so a group that ends keeps nobody's.
    returnLeavers(step, lanterns);
    if (!isEvery(step, tendSeconds)) return;
    housed.clear();
    helping.clear();
    for (const lantern of lanterns) {
        dropStrayHelpers(step, lantern);
        trimHelpers(step, lantern);
        trimDeposit(step, lantern, "");
        writeBills(step, lantern, housed, helping);
    }
    homeless.length = 0;
    readEach(step.world, billed, (_traits, player) => {
        if (!housed.has(player)) homeless.push(player);
    });
    for (const player of homeless) removeTrait(step, player, NightBillTrait);
    homeless.length = 0;
    readEach(step.world, helperBilled, (_traits, player) => {
        if (!helping.has(player)) homeless.push(player);
    });
    for (const player of homeless) removeTrait(step, player, HelperBillTrait);
}
