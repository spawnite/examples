import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    destroy,
    findCharacter,
    measureLength,
    readEach,
    readPlayerId,
    readPlayers,
    Reach,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait } from "../group/group";
import { LanternTrait, topLevel } from "../lantern/lantern";
import { BoostStep, isBoostOpen } from "./boost";
import { isDifficultyOpen, NightDifficulty } from "./difficulty";
import { readLanternGroup, type LanternLight } from "./lanterns";
import type { NightPick } from "./ringing";
import { NightRole, type NightListed } from "./record";
import { arenaPastRim, rosterCap } from "./table";

//  Who fights a home night. Before its bell the home's card says whether
//  the night is open, and which helpers asked to join it from inside the
//  circle. The bell fixes the list: every member of the home inside the
//  circle, then on an open night each helper on the card still inside it,
//  at most `rosterCap` in all. Nobody joins or leaves it after. A listed
//  player whose character the room removed comes back at the lantern.

/** Metres from a lantern's post to its night's wall: the circle a list
 *  forms in and a night is fought in, for a lantern of light `radius`. */
export const readCircleMetres = (radius: number) => radius + arenaPastRim;

/** A home lantern's card before its bell, on an entity of its own beside
 *  the lantern so the pages near it show it: whether the home opened the
 *  night to helpers, and the helpers who asked to join, in the order they
 *  asked. Never saved: a restart forgets the helpers, and the night goes
 *  back to closed. */
export const NightCardTrait = defineTrait(
    "nightCard",
    {
        lantern: null as Entity | null,
        isOpen: false,
        helpers: () => [] as string[],
    },
    { entities: ["lantern"] },
);

/** A card's part the room keeps to itself, on the card's entity: the
 *  helpers a member took off it, who may not ask again before its bell, so
 *  no page learns who was turned away, and the night the home picked, null
 *  for the one it calls by itself, which each member's bill shows them. */
export const NightCardRoomTrait = defineTrait(
    "nightCardRoom",
    { removed: () => [] as string[], pick: () => null as NightPick | null },
    { reach: Reach.Authority },
);

const cards = createQuery(NightCardTrait);

/** The card of `lantern`, or undefined where none was made: on the room
 *  or a page. */
export const findCard = (world: World, lantern: Entity) =>
    world
        .query(cards)
        .find((card) => card.get(NightCardTrait)?.lantern === lantern);

/** Whether the home opened `lantern`'s night to helpers. */
export const isNightOpen = (world: World, lantern: Entity) =>
    findCard(world, lantern)?.get(NightCardTrait)?.isOpen ?? false;

/** The helpers on `lantern`'s card, in the order they asked. */
export const readCardHelpers = (
    world: World,
    lantern: Entity,
): readonly string[] =>
    findCard(world, lantern)?.get(NightCardTrait)?.helpers ?? noAccounts;
const noAccounts: readonly string[] = [];

/** What a home picked for its lantern's night, or null before a pick. */
export const readPick = (world: World, lantern: Entity): NightPick | null => {
    const pick = findCard(world, lantern)?.get(NightCardRoomTrait)?.pick;
    return pick ? { ...pick } : null;
};

/** What a card holds, as a change to it names it. */
interface CardFields {
    isOpen: boolean;
    helpers: string[];
    removed: string[];
    pick: NightPick | null;
}

/** Writes `lantern`'s card as `fields` over what it holds, making it
 *  where none stands. */
function writeCard(
    step: AuthoritativeStep,
    lantern: Pick<LanternLight, "entity" | "x" | "y" | "z">,
    fields: Partial<CardFields>,
) {
    const card = findCard(step.world, lantern.entity);
    const held = card?.get(NightCardTrait);
    const next = {
        lantern: lantern.entity,
        isOpen: fields.isOpen ?? held?.isOpen ?? false,
        helpers: fields.helpers ?? [...(held?.helpers ?? [])],
    };
    const kept = {
        removed: fields.removed ?? [...readRemoved(card)],
        pick:
            fields.pick === undefined
                ? readPick(step.world, lantern.entity)
                : fields.pick,
    };
    if (card) {
        setTrait(step, card, NightCardTrait, next);
        addOrSetTrait(step, card, NightCardRoomTrait, kept);
    } else
        spawn(step, {
            position: [lantern.x, lantern.y, lantern.z],
            traits: [NightCardTrait(next), NightCardRoomTrait(kept)],
        });
}

/** The helpers taken off `card` before its bell. */
const readRemoved = (card: Entity | undefined): readonly string[] =>
    card?.get(NightCardRoomTrait)?.removed ?? noAccounts;

/** Sets whether the home opens `lantern`'s night to helpers. Closing it
 *  takes every helper off the card. */
export function setNightOpen(
    step: AuthoritativeStep,
    lantern: Pick<LanternLight, "entity" | "x" | "y" | "z">,
    isOpen: boolean,
) {
    writeCard(step, lantern, isOpen ? { isOpen } : { isOpen, helpers: [] });
}

/** Sets the night `lantern`'s home picked. */
export const setPick = (
    step: AuthoritativeStep,
    lantern: Pick<LanternLight, "entity" | "x" | "y" | "z">,
    pick: NightPick,
) => writeCard(step, lantern, { pick: { ...pick } });

/** Whether `lantern`'s home has `pick` to set up, whatever holds it back
 *  today. */
export function isPickOpen(
    lantern: Pick<LanternLight, "entity">,
    pick: NightPick,
) {
    const held = lantern.entity.get(LanternTrait)?.group?.get(GroupTrait);
    if (!held) return false;
    const level = pick.isRise ? held.level + 1 : held.level;
    if (pick.boost !== BoostStep.None && !isBoostOpen(level)) return false;
    if (pick.isRise)
        return (
            held.level < topLevel &&
            pick.difficulty === NightDifficulty.Standard
        );
    return (
        held.level >= 2 && isDifficultyOpen(held, held.level, pick.difficulty)
    );
}

/** Sets a lost night's `pick` back on `lantern`'s card, so every member's
 *  window opens on it for the retry: as much of it as the home may still
 *  pick, the boost left out first, then the difficulty. */
export function restorePick(
    step: AuthoritativeStep,
    lantern: Pick<LanternLight, "entity" | "x" | "y" | "z">,
    pick: NightPick,
) {
    const tries: NightPick[] = [
        pick,
        { ...pick, boost: BoostStep.None },
        { ...pick, difficulty: NightDifficulty.Standard },
        {
            ...pick,
            difficulty: NightDifficulty.Standard,
            boost: BoostStep.None,
        },
    ];
    const open = tries.find((each) => isPickOpen(lantern, each));
    if (open) setPick(step, lantern, open);
}

/** Why a helper's ask to join is refused. */
export enum AskRefusal {
    /** The home has not opened its night. */
    Closed = "closed",
    /** A member took the helper off the card before this bell. */
    Removed = "removed",
    /** The members inside the circle and the helpers on the card who
     *  stand inside it fill `rosterCap`. */
    Full = "full",
    /** The home's group has not rung its first bell: helpers come from
     *  its second night. */
    FirstNight = "first-night",
}

/** Puts `account`, a helper inside `lantern`'s circle, on its card: the
 *  refusal, or null where it did. A member of the home is on the card
 *  already, and asks for nothing. A helper stands on one card: a place
 *  here takes them off any other card, whose lantern then gives their
 *  deposit back, and they may ask there again. */
export function askToJoin(
    step: AuthoritativeStep,
    lantern: LanternLight,
    account: string,
): AskRefusal | null {
    const group = readLanternGroup(lantern.entity);
    if (group.includes(account)) return null;
    //  A fixture's lantern has no members, and no first night to wait.
    const record = lantern.entity.get(LanternTrait)?.group?.get(GroupTrait);
    if (group.length > 0 && record?.hasRung === false)
        return AskRefusal.FirstNight;
    const card = findCard(step.world, lantern.entity);
    const held = card?.get(NightCardTrait);
    if (!held?.isOpen) return AskRefusal.Closed;
    if (held.helpers.includes(account)) return null;
    if (readRemoved(card).includes(account)) return AskRefusal.Removed;
    //  The places the bell would fill now: a helper who stepped out, or
    //  joined the home, holds none.
    const inside = findInCircle(step.world, lantern, group).length;
    const helping = findInCircle(
        step.world,
        lantern,
        held.helpers.filter((each) => !group.includes(each)),
    ).length;
    if (inside + helping >= rosterCap) return AskRefusal.Full;
    otherCards.length = 0;
    readEach(step.world, cards, (_traits, other) => {
        if (other !== card) otherCards.push(other);
    });
    for (const other of otherCards) {
        const was = other.get(NightCardTrait);
        if (!was?.helpers.includes(account)) continue;
        setTrait(step, other, NightCardTrait, {
            ...was,
            helpers: was.helpers.filter((each) => each !== account),
        });
    }
    writeCard(step, lantern, { helpers: [...held.helpers, account] });
    return null;
}

const otherCards: Entity[] = [];

/** Takes `helper` off `lantern`'s card, so they may not ask again before
 *  its bell. Whether they were on it. */
export function removeHelper(
    step: AuthoritativeStep,
    lantern: LanternLight,
    helper: string,
) {
    const card = findCard(step.world, lantern.entity);
    const held = card?.get(NightCardTrait);
    if (!held?.helpers.includes(helper)) return false;
    writeCard(step, lantern, {
        helpers: held.helpers.filter((each) => each !== helper),
        removed: [...readRemoved(card), helper],
    });
    return true;
}

/** Takes the latest helpers off `lantern`'s card, while the members inside
 *  its circle and the helpers on the card inside it pass `rosterCap`, as a
 *  member who steps into a full circle makes them. They may ask again. */
export function trimHelpers(step: AuthoritativeStep, lantern: LanternLight) {
    const held = findCard(step.world, lantern.entity)?.get(NightCardTrait);
    if (!held || held.helpers.length === 0) return;
    const group = readLanternGroup(lantern.entity);
    const inside = findInCircle(step.world, lantern, group).length;
    const here = findInCircle(
        step.world,
        lantern,
        held.helpers.filter((each) => !group.includes(each)),
    );
    let over = inside + here.length - rosterCap;
    if (over <= 0) return;
    const helpers: string[] = [];
    for (const helper of [...held.helpers].reverse())
        if (over > 0 && here.includes(helper)) over--;
        else helpers.push(helper);
    writeCard(step, lantern, { helpers: helpers.reverse() });
}

/** Takes each helper who stands outside `lantern`'s circle, or left the
 *  room, off its card, at the same edge a put counts at, so the room gives
 *  their deposit back. They may ask again from inside. A fixture's card
 *  keeps its own, since everyone on it is a member. */
export function dropStrayHelpers(
    step: AuthoritativeStep,
    lantern: LanternLight,
) {
    const held = findCard(step.world, lantern.entity)?.get(NightCardTrait);
    const group = readLanternGroup(lantern.entity);
    if (!held || held.helpers.length === 0 || group.length === 0) return;
    const here = findInCircle(step.world, lantern, held.helpers);
    const helpers = held.helpers.filter(
        (each) => group.includes(each) || here.includes(each),
    );
    if (helpers.length < held.helpers.length)
        writeCard(step, lantern, { helpers });
}

/** The helpers on `lantern`'s card who stand inside its circle: those whose
 *  puts the lantern keeps, members aside. */
export function readHelpersInside(
    world: World,
    lantern: Pick<LanternLight, "entity" | "x" | "z" | "radius">,
) {
    const group = readLanternGroup(lantern.entity);
    const helpers = readCardHelpers(world, lantern.entity).filter(
        (each) => !group.includes(each),
    );
    return helpers.length === 0
        ? helpers
        : findInCircle(world, lantern, helpers);
}

/** The accounts of `accounts` whose characters stand inside `lantern`'s
 *  circle, in the room's order of players. */
export function findInCircle(
    world: World,
    lantern: Pick<LanternLight, "x" | "z" | "radius">,
    accounts: readonly string[],
) {
    const inside: string[] = [];
    countInCircle(world, { lantern, accounts, inside });
    return inside;
}

interface CircleAccounts {
    lantern: Pick<LanternLight, "x" | "z" | "radius">;
    accounts: readonly string[];
    inside?: string[];
}

/** Counts the named accounts standing inside the circle. */
export function countInCircle(
    world: World,
    { lantern, accounts, inside }: CircleAccounts,
) {
    let count = 0;
    const circle = readCircleMetres(lantern.radius);
    for (const player of readPlayers(world)) {
        const account = readPlayerId(player);
        if (!account || !accounts.includes(account)) continue;
        const feet = findCharacter(world, player)?.get(
            TransformTrait,
        )?.position;
        if (
            feet &&
            measureLength(feet.x - lantern.x, feet.z - lantern.z) <= circle
        ) {
            inside?.push(account);
            count++;
        }
    }
    return count;
}

/** Whether `account`'s character stands inside `lantern`'s circle. */
export const isInCircle = (
    world: World,
    lantern: Pick<LanternLight, "x" | "z" | "radius">,
    account: string,
) => findInCircle(world, lantern, [account]).length > 0;

/** The list a bell rung at `lantern` by `ringer` fixes now: the ringer,
 *  then every other member of the home inside the circle in the order
 *  they joined, then on an open night each helper on the card still
 *  inside it, in the order they asked, until `rosterCap`. A fixture's
 *  lantern has no group, so its night has no helpers: the ringer and
 *  those on its card are its members. */
export function readStartList(
    world: World,
    lantern: Pick<LanternLight, "entity" | "x" | "z" | "radius">,
    ringer: string,
): NightListed[] {
    const group = readLanternGroup(lantern.entity);
    const inside = findInCircle(world, lantern, group);
    const members = [
        ...(ringer ? [ringer] : []),
        ...group.filter(
            (account) => account !== ringer && inside.includes(account),
        ),
    ];
    const list: NightListed[] = members
        .slice(0, rosterCap)
        .map((account) => ({ account, role: NightRole.Member }));
    const held = findCard(world, lantern.entity)?.get(NightCardTrait);
    if (!held?.isOpen) return list;
    const here = findInCircle(world, lantern, held.helpers);
    const role = group.length === 0 ? NightRole.Member : NightRole.Helper;
    for (const account of held.helpers) {
        if (list.length >= rosterCap) break;
        if (
            here.includes(account) &&
            !group.includes(account) &&
            account !== ringer
        )
            list.push({ account, role });
    }
    return list;
}

/** A bell the world's clock rings: its home's lantern, and who rings it,
 *  "" for a fixture's. */
export interface ClockBell {
    lantern: Pick<LanternLight, "entity" | "x" | "z" | "radius">;
    ringer: string;
}

/** The lists the bells the world's clock rings on one step fix, one for
 *  each of `bells` in its order, for the bench's and the Play tools'
 *  homes, where no player opens a card. Each is its ringer, wherever they
 *  stand, then the home's members inside its circle, then each player of
 *  none of the bells' homes, at the nearest of `bells` whose circle holds
 *  them, until `rosterCap`. `bells` holds only the bells that start a
 *  night, so each player takes one place: circles overlap on the bench.
 *  Nobody in `fighting`, the running nights' lists, takes another but as
 *  a ringer. A fixture's lantern has no group, so everyone on its list is
 *  a member. */
export function readClockLists(
    world: World,
    bells: readonly ClockBell[],
    fighting: ReadonlySet<string>,
): NightListed[][] {
    const placed = new Set(fighting);
    const lists = bells.map(({ ringer }): NightListed[] => {
        if (ringer) placed.add(ringer);
        return ringer ? [{ account: ringer, role: NightRole.Member }] : [];
    });
    const place = (list: NightListed[], account: string, role: NightRole) => {
        if (list.length >= rosterCap || placed.has(account)) return;
        placed.add(account);
        list.push({ account, role });
    };
    for (const [index, { lantern }] of bells.entries()) {
        const group = readLanternGroup(lantern.entity);
        const inside = findInCircle(world, lantern, group);
        for (const account of group)
            if (inside.includes(account))
                place(lists[index], account, NightRole.Member);
    }
    const housed = new Set(
        bells.flatMap(({ lantern, ringer }) => [
            ringer,
            ...readLanternGroup(lantern.entity),
        ]),
    );
    const lanterns = bells.map(({ lantern }) => lantern);
    for (const player of readPlayers(world)) {
        const account = readPlayerId(player);
        const feet = findCharacter(world, player)?.get(
            TransformTrait,
        )?.position;
        if (!account || !feet || housed.has(account)) continue;
        const nearest = findCircleLantern(lanterns, feet);
        if (nearest)
            place(
                lists[lanterns.indexOf(nearest)],
                account,
                readLanternGroup(nearest.entity).length === 0
                    ? NightRole.Member
                    : NightRole.Helper,
            );
    }
    return lists;
}

/** Clears `lantern`'s card as its night starts: its helpers are on the list
 *  or off the night, its pick is taken, and the night's open or closed stays
 *  the home's. */
export function clearCard(step: AuthoritativeStep, lantern: Entity) {
    const card = findCard(step.world, lantern);
    const held = card?.get(NightCardTrait);
    if (!card || !held) return;
    if (held.helpers.length > 0)
        setTrait(step, card, NightCardTrait, {
            lantern,
            isOpen: held.isOpen,
            helpers: [],
        });
    if (readRemoved(card).length > 0 || readPick(step.world, lantern))
        setTrait(step, card, NightCardRoomTrait, { removed: [], pick: null });
}

/** Destroys each card whose lantern is gone. */
export function removeOrphanCards(step: AuthoritativeStep) {
    readEach(step.world, cards, ([card], entity) => {
        if (!card.lantern?.isAlive()) destroy(step, entity);
    });
}

/** The home lantern of `lanterns` whose circle `feet` stand inside, or
 *  within `past` metres outside it, nearest first. */
export function findCircleLantern<
    Light extends Pick<LanternLight, "x" | "z" | "radius">,
>(lanterns: readonly Light[], feet: { x: number; z: number }, past = 0) {
    let found: Light | undefined;
    let nearest = Infinity;
    for (const lantern of lanterns) {
        const away = measureLength(feet.x - lantern.x, feet.z - lantern.z);
        if (away <= readCircleMetres(lantern.radius) + past && away < nearest) {
            found = lantern;
            nearest = away;
        }
    }
    return found;
}
