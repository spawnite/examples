import {
    CommandRefusal,
    cosine,
    createQuery,
    Refusal,
    destroy,
    DownedTrait,
    HealthTrait,
    readEach,
    readPlayerId,
    removeTrait,
    setTrait,
    sine,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    BuildRefusal,
    demolishPiece,
    PieceTrait,
    placePiece,
    type BuildRefusalReason,
    type BuildRefusalResult,
} from "@spawnite/engine/building";
import {
    addItem,
    countItem,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { Vector3 } from "three";
import { resetHeal } from "../deep/healing";
import { bankIntoPurse, PurseTrait } from "../gathering/purse";
import { addMaterials, takeMaterials } from "../gathering/materials";
import { benchCosts, Material, readRiseCost } from "../gathering/resources";
import { findStash, StashTrait } from "../gathering/stash";
import { findPlayerGroup, GroupRosterTrait, GroupTrait } from "../group/group";
import { findSeated, listGroupLanterns, listGroups } from "../group/membership";
import { forgetLessons } from "../hud/lessons";
import { startingItems } from "../inventory/hotbar";
import { homePieces } from "../home/kit";
import { Facing, HomePiece } from "../home/pieces";
import { aimPiece } from "../home/aim";
import {
    blockCells,
    readBlockStart,
    readCellAt,
    readCellMetres,
    readWallAnchor,
    storeyLevels,
    type PlacedPiece,
} from "../home/layout";
import { readGroundHeight } from "../night/ground";
import {
    findGroundRefusal,
    judgePlanting,
    listCrowdedLanterns,
    readPostGround,
} from "../lantern/claims";
import { findGroupHome, readLanternLights } from "../lantern/lantern";
import { grantSpark } from "../lantern/levels";
import { BenchItem } from "../lantern/bench";
import { firstBellBandages } from "../lantern/bell";
import { readRiseSpark } from "../lantern/sparks";
import { plantLantern, plantRefusals } from "../lantern/lanterns.plugin";
import { findPackedLantern, PackedLanternTrait } from "../lantern/packed";
import { packHome, PackRefusal, PackTrigger } from "../lantern/pack";
import {
    destroySiege,
    destroySiegeCreatures,
    SiegeTrait,
} from "../night/siege";
import { isGroupCalling } from "../group/membership";
import { craftedRoundItems, RoundKind, WeaponId } from "../weapons/arms";
import { GunFamily } from "../weapons/gunFamily";
import { roundRecipe } from "../gathering/kinds";
import { readNightRow } from "../night/table";
import { armGun } from "../weapons/check";
import { readLadderGuns, readReferenceGun } from "../weapons/ladderGuns";
import { giveToolTier, readLadderHeals, readLadderTools } from "./kit";
import { listChestCells, raiseHome } from "./home";
import {
    findHomeGroundSpot,
    findPlaytestPlace,
    PlaytestPlace,
    PlaytestRefusal,
    standOnPlaytestSpot,
    type PlaytestSpot,
} from "./playtest";

//  The play check's first hour: one press takes the sender back to the
//  start of the first hour at the spawn, or stands them at a card of the
//  tracker's first hour, built through the game's own plant, rise and building
//  rules. Each card stands on the state the cards before it leave.

/** The first hour's places the play check stands a creator at, by the
 *  tracker's cards: the first night, the card to level 3 at its chest, at
 *  its burnt camp and at its night, the rifle, levels 4 to 6, and the
 *  Pine's stash. Card 1 is the start. */
export const firstHourCards = 9;

/** Each card's name in the play check's line, card 1 first. */
export const firstHourCardNames: readonly string[] = [
    "the first night",
    "the card to level 3, at its chest",
    "the card to level 3, at its burnt camp",
    "the card to level 3, at its night",
    "the rifle",
    "the rise to level 4",
    "the rise to level 5",
    "the rise to level 6",
    "the Pine's stash",
];

/** What a first hour's stand removed, which its line names. */
export interface FirstHourRemoved {
    hadHome: boolean;
    pieces: number;
    hadGroup: boolean;
}

/** Where a stand that took the sender back to the start stopped short:
 *  the card it reached, the step a rule refused after the reset, and why.
 *  A press from open ground finishes it. */
export interface FirstHourStop {
    reached: number;
    step: FirstHourStopStep;
    reason: FirstHourStopReason;
}

/** The steps after the reset that a rule can refuse. */
export enum FirstHourStopStep {
    Plant = "plant",
    Build = "build",
}

/** Why a step after the reset refused. */
export type FirstHourStopReason =
    (typeof plantRefusals)[number] | BuildRefusalReason;

/** Every reason a step after the reset can refuse with, each once. */
export const firstHourStopReasons: readonly FirstHourStopReason[] = [
    ...new Set<FirstHourStopReason>([
        ...plantRefusals,
        ...Object.values(BuildRefusal),
        CommandRefusal.WorldFull,
        Refusal.Downed,
        Refusal.OutOfRange,
        Refusal.NoResource,
    ]),
];

/** The reply's step and reason where nothing stopped, the stand reaching
 *  the card asked: a word of its own, so a raw reply never reads as a
 *  refusal. */
export const firstHourNoStop = "none";

/** Why a stand was refused. */
export type FirstHourRefusal =
    | PlaytestRefusal.GroupHere
    | PlaytestRefusal.NoPlot
    | PlaytestRefusal.NightUnderWay
    | (typeof plantRefusals)[number];

/** The start kit's items, which a reset keeps in the bag. */
const kitItems: readonly string[] = startingItems.map(({ item }) => item);

/** The first charcoal rounds the level 3 card asks for, made for a card
 *  past its rounds: the first held night's sulfur's worth. */
const hotRounds =
    craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal].item;
const firstRounds =
    Math.floor(
        (readNightRow(2).drop[Material.Sulfur] ?? 0) /
            roundRecipe.cost[Material.Sulfur],
    ) * roundRecipe.revolverRounds;

/** The first build card's pieces, placed for a card past it. */
const firstBuild = [HomePiece.Chest, HomePiece.Kiln];

/** Metres east of a lantern's foot the first shelter's west wall stands
 *  at least, so its doorway's side keeps the post in reach. */
const shelterClearance = 3.2;

/** A first shelter that meets the level 3 card's roofed crafting table,
 *  for a home whose lantern stands at `at`: one block east of it, clear of its
 *  ring, with a floor, walls on its west, east and north edges, a doorway
 *  on its south, a gable roof a storey up and a crafting table in its
 *  north-west cell facing the doorway. Each level counts from the
 *  floor's, which the ground sets. */
export function listFirstShelter(at: { x: number; z: number }): PlacedPiece[] {
    const clear = at.x + shelterClearance;
    let x = readBlockStart(readCellAt(clear));
    if (readCellMetres(x) < clear) x += blockCells;
    const z = readBlockStart(readCellAt(at.z - 2));
    const wall = (
        piece: HomePiece,
        isAlongX: boolean,
        line: number,
        along: number,
    ): PlacedPiece => ({
        piece,
        ...readWallAnchor(blockCells, isAlongX, line, along, 0),
    });
    return [
        { piece: HomePiece.Floor, cell: [x, 0, z], quarterTurns: 0 },
        wall(HomePiece.Wall, false, x, z),
        wall(HomePiece.Wall, false, x + blockCells, z),
        wall(HomePiece.Wall, true, z + blockCells, x),
        wall(HomePiece.Doorway, true, z, x),
        {
            piece: HomePiece.GableRoof,
            cell: [x, storeyLevels, z],
            quarterTurns: 0,
        },
        {
            piece: HomePiece.CraftingTable,
            cell: [x, 0, z + 1],
            quarterTurns: 2,
        },
    ];
}

/** Metres between the ground reads across the first shelter's block:
 *  every vertex of a 1 m terrain cell, so no crest falls between them. */
const floorReadMetres = 0.5;
/** Levels over the highest one the search still tries. */
const floorLevelsOver = 4;

/** The level the hammer's aim offers a floor aimed at ground `metres`
 *  high. */
function readHammerFloorLevel(metres: number) {
    return aimPiece(
        HomePiece.Floor,
        {
            point: { x: 0, y: metres, z: 0 },
            normal: { x: 0, y: 1, z: 0 },
            deck: null,
            isGround: true,
        },
        0,
    ).cell[1];
}

/** The levels to try for `floor`, best first: from the one the hammer
 *  offers on the highest ground across its block down to the one it
 *  offers on the lowest, so its boards show as far as the footing rule
 *  lets them, then up from the highest. */
export function listFirstFloorLevels(
    floor: PlacedPiece,
    readGround: (x: number, z: number) => number,
): number[] {
    const side = readCellMetres(blockCells);
    const x = readCellMetres(floor.cell[0]);
    const z = readCellMetres(floor.cell[2]);
    let high = -Infinity;
    let low = Infinity;
    for (let dx = 0; dx <= side; dx += floorReadMetres)
        for (let dz = 0; dz <= side; dz += floorReadMetres) {
            const ground = readGround(x + dx, z + dz);
            high = Math.max(high, ground);
            low = Math.min(low, ground);
        }
    const top = readHammerFloorLevel(high);
    const levels: number[] = [];
    for (let level = top; level >= readHammerFloorLevel(low); level--)
        levels.push(level);
    for (let level = top + 1; level <= top + floorLevelsOver; level++)
        levels.push(level);
    return levels;
}

/** Places the first shelter for `account` round the home planted at `at`,
 *  its floor at the first of its levels that the room takes:
 *  answers the refusal of the first piece that would not stand, or null. */
function placeFirstShelter(
    step: AuthoritativeStep,
    account: string,
    at: { x: number; z: number },
): BuildRefusalReason | null {
    const [floor, ...rest] = listFirstShelter(at);
    let level: number | null = null;
    let refusal: BuildRefusalReason = BuildRefusal.Blocked;
    for (const each of listFirstFloorLevels(floor, (x, z) =>
        readGroundHeight(step.world, x, z),
    )) {
        const placed = placePiece(step, homePieces[floor.piece], {
            cell: [floor.cell[0], each, floor.cell[2]],
            variant: Facing.Wood,
            placedBy: account,
        });
        if (placed.refusal === undefined) {
            level = each;
            break;
        }
        refusal = placed.refusal;
    }
    if (level === null) return refusal;
    for (const piece of rest) {
        const placed = placePiece(step, homePieces[piece.piece], {
            cell: [piece.cell[0], piece.cell[1] + level, piece.cell[2]],
            quarterTurns: piece.quarterTurns,
            variant: Facing.Wood,
            placedBy: account,
        });
        if (placed.refusal !== undefined) return placed.refusal;
    }
    return null;
}

const pieces = createQuery(PieceTrait);
const sieges = createQuery(SiegeTrait);

/** The pieces standing in the world. */
function countPieces(step: AuthoritativeStep) {
    let count = 0;
    readEach(step.world, pieces, () => {
        count++;
    });
    return count;
}

//  Written in place for each stand.
const forward = new Vector3();

/** Whether another member of `group` than `account` is in the room. */
function isOtherMemberHere(
    step: AuthoritativeStep,
    group: Entity,
    account: string,
) {
    return (group.get(GroupTrait)?.members ?? []).some(
        (member) =>
            member !== account && findSeated(step.world, member) !== null,
    );
}

const packedLanterns = createQuery(PackedLanternTrait);

/** Ends each old group of one that waits, with no members, for `account`
 *  to plant it again: its packed lantern, its crate and the group.
 *  A group with members, and every other player's, stays. */
function endWaitingGroups(step: AuthoritativeStep, account: string) {
    const world = step.world;
    const waiting = listGroups(world).filter(
        (group) =>
            group.get(GroupRosterTrait)?.formerPlayer === account &&
            (group.get(GroupTrait)?.members.length ?? 0) === 0,
    );
    if (waiting.length === 0) return;
    const ended: Entity[] = [];
    readEach(world, packedLanterns, ([record], entity) => {
        if (record.group && waiting.includes(record.group)) ended.push(entity);
    });
    ended.push(...waiting);
    for (const entity of ended) destroy(step, entity);
}

/** Takes the sender back to the start of the first hour: the group's
 *  home packed through the game's own pack and its record gone, every
 *  piece the sender placed demolished, the group gone, the bag down to
 *  the start kit, the Pine's step undone, and no lesson taught. */
function takeToStart(
    step: AuthoritativeStep,
    player: PlayerEntity,
    character: Entity,
): FirstHourRemoved | PlaytestRefusal.NightUnderWay | Refusal.Downed {
    const world = step.world;
    const account = readPlayerId(player);
    const group = findPlayerGroup(world, account);
    let hadHome = false;
    let removedPieces = 0;
    if (group) {
        if (isGroupCalling(world, group)) return PlaytestRefusal.NightUnderWay;
        //  The group's lanterns and their settled nights, read before the
        //  pack takes the home they point at.
        const lanterns = listGroupLanterns(world, group);
        const settled: Entity[] = [];
        readEach(world, sieges, ([siege], entity) => {
            if (siege.lantern && lanterns.includes(siege.lantern))
                settled.push(entity);
        });
        const home = findGroupHome(world, group);
        if (home) {
            const before = countPieces(step);
            const packed = packHome(step, home, PackTrigger.Left, account);
            if ("refusal" in packed)
                return packed.refusal === PackRefusal.MemberDowned
                    ? Refusal.Downed
                    : PlaytestRefusal.NightUnderWay;
            removedPieces += before - countPieces(step);
            hadHome = true;
        }
        for (const siege of settled) {
            destroySiegeCreatures(step, siege);
            destroySiege(step, siege);
        }
        const ended = lanterns.filter((lantern) => lantern.isAlive());
        const packedLantern = findPackedLantern(world, group);
        if (packedLantern) ended.push(packedLantern);
        for (const entity of ended) destroy(step, entity);
        destroy(step, group);
    }
    //  A home of one the sender left waits for them, packed, and a plant
    //  would take it back at its level: end it.
    endWaitingGroups(step, account);
    //  The pieces the sender placed past the home's land, which no pack
    //  took.
    const placed: Entity[] = [];
    readEach(world, pieces, ([piece], entity) => {
        if (piece.placedBy === account) placed.push(entity);
    });
    for (const piece of placed)
        if (!("refusal" in demolishPiece(step, piece))) removedPieces++;
    //  A heal under way ends unspent and its cooldown with it, before
    //  the bag is replaced, so a use on its last tick spends nothing the
    //  stand grants.
    resetHeal(step, character);
    //  The bag down to the start kit, its gun loaded, and the purse empty.
    for (const stack of character.get(InventoryTrait)?.stacks ?? [])
        if (stack && !kitItems.includes(stack.item))
            removeItem(step, character, stack);
    if (countItem(character, WeaponId.Revolver) === 0)
        armGun(step, character, { gun: WeaponId.Revolver });
    for (const { item, count } of startingItems)
        if (item !== WeaponId.Revolver && countItem(character, item) === 0)
            addItem(step, character, { item, count });
    if (player.has(PurseTrait)) removeTrait(step, player, PurseTrait);
    const stash = findStash(world, player);
    if (stash?.get(StashTrait)?.hasOpenedAtPine)
        setTrait(step, stash, StashTrait, { hasOpenedAtPine: false });
    forgetLessons(step, player);
    return { hadHome, pieces: removedPieces, hadGroup: group !== null };
}

/** Where a stand plants the home, where it judged from, and the spot it
 *  stands the character at, if it moves it. */
interface Plot {
    at: { x: number; z: number };
    from: { x: number; z: number };
    stand: PlaytestSpot | null;
}

/** Where a stand plants the home: 3 m ahead of the character where the
 *  ground and every other group's land allow, else before the nearest
 *  open ground, with the spot the character is stood at; null where none
 *  lies near. The sender's own group's lanterns are left out, as the
 *  reset takes them. */
function choosePlot(
    world: World,
    player: PlayerEntity,
    character: Entity,
): Plot | null {
    const transform = character.get(TransformTrait);
    if (!transform) return null;
    const account = readPlayerId(player);
    const group = findPlayerGroup(world, account);
    const lights = readLanternLights(world).filter(
        (light) => !group || light.group !== group,
    );
    const ground = readPostGround(world);
    forward.set(0, 0, -1).applyQuaternion(transform.rotation);
    forward.y = 0;
    forward.normalize();
    const from = { x: transform.position.x, z: transform.position.z };
    const ahead = { x: from.x + forward.x * 3, z: from.z + forward.z * 3 };
    const isAheadOpen =
        findGroundRefusal(ahead.x, ahead.z, ground) === null &&
        listCrowdedLanterns(lights, account, ahead.x, ahead.z).length === 0;
    const stand = isAheadOpen
        ? null
        : findHomeGroundSpot(world, player, from, lights);
    if (!isAheadOpen && !stand) return null;
    const at = stand
        ? {
              x: stand.x - sine(stand.facing) * 3,
              z: stand.z - cosine(stand.facing) * 3,
          }
        : ahead;
    return {
        at,
        from: stand ? { x: stand.x, z: stand.z } : from,
        stand,
    };
}

/** The first hour's card each night's ready state stands on: the home
 *  at level 1 for the first night, at 2 with the stake for the
 *  night to 3, and at 3 with the rifle from the night to 4. */
const readyCards = { firstNight: 2, toThree: 4, fromFour: 6 } as const;

/** Stands the sender ready for the home night that raises a lantern to
 *  `night`: the first hour's reset and cards, a home at `night` minus 1
 *  with the first build from level 2, the level's kit (its best revolver
 *  and the night's reference gun with their rounds, its best axe and
 *  pick, and from night 4 a group of each heal it opened), the rise's
 *  stake in the bag, the first night's bandages, its spark and full
 *  health. The bell is the player's to ring. */
export function standReadyNight(
    step: AuthoritativeStep,
    player: PlayerEntity,
    character: Entity,
    night: number,
): ReturnType<typeof standFirstHour> {
    const card =
        night <= 2
            ? readyCards.firstNight
            : night === 3
              ? readyCards.toThree
              : readyCards.fromFour;
    const stood = standFirstHour(step, player, character, card, {
        isFirstNight: night <= 2,
    });
    if ("refusal" in stood || stood.stop) return stood;
    if (night - 1 > 3) raiseHome(step, player, night - 1);
    //  The level's whole kit, in place of any gun or tool of an earlier
    //  tier a bag kept from another check: its best revolver and long gun
    //  with their rounds, its best axe and pick, and from the night to 4 a
    //  heal group of each heal it opened.
    const level = night - 1;
    armGun(step, character, { gun: readLadderGuns(level).revolver });
    armGun(step, character, { gun: readReferenceGun(night) });
    giveToolTier(step, character, readLadderTools(level));
    if (night > 3)
        for (const [heal, count] of Object.entries(readLadderHeals(level))) {
            const short = count - countItem(character, heal);
            if (short > 0)
                addItem(step, character, { item: heal, count: short });
        }
    if (night > 3) addMaterials(step, player, readRiseCost(night));
    //  The first night's bell waits for the bandages its card makes.
    if (night <= 2)
        addItem(step, character, {
            item: BenchItem.Bandage,
            count: firstBellBandages,
        });
    const spark = readRiseSpark(night);
    const group = findPlayerGroup(step.world, readPlayerId(player));
    if (spark !== null && group) grantSpark(step, group, spark);
    const health = character.get(HealthTrait);
    if (health && !character.has(DownedTrait))
        setTrait(step, character, HealthTrait, {
            ...health,
            current: health.maximum,
        });
    return stood;
}

/** Places the first build's chest and kiln round the home planted at
 *  `at`, each on the first cell round it that takes it: answers the last
 *  refusal of the first piece no cell took, or null. */
function placeFirstBuild(
    step: AuthoritativeStep,
    account: string,
    at: { x: number; z: number },
): BuildRefusalReason | null {
    const cells = listChestCells(step.world, at, forward);
    for (const piece of firstBuild) {
        const refusal = placeOnFirstCell(step, account, piece, cells);
        if (refusal !== null) return refusal.refusal;
    }
    return null;
}

/** Places `piece` for `account` on the first of `cells` that takes it,
 *  through the room's own placement, which skips the hammer's level rule:
 *  answers the last refusal and its detail where none took it, or null. */
export function placeOnFirstCell(
    step: AuthoritativeStep,
    account: string,
    piece: HomePiece,
    cells: readonly { x: number; y: number; z: number }[],
): BuildRefusalResult | null {
    let refusal: BuildRefusalResult | null = {
        refusal: BuildRefusal.Blocked,
    };
    for (const cell of cells) {
        const placed = placePiece(step, homePieces[piece], {
            cell: [cell.x, cell.y, cell.z],
            variant: Facing.Wood,
            placedBy: account,
        });
        refusal =
            placed.refusal === undefined
                ? null
                : { refusal: placed.refusal, detail: placed.detail };
        if (refusal === null) break;
    }
    return refusal;
}

/** Takes the sender back to the start, then stands them at `card` of the
 *  first hour: answers what the reset removed, or why not. */
export function standFirstHour(
    step: AuthoritativeStep,
    player: PlayerEntity,
    character: Entity,
    card: number,
    { isFirstNight = false }: { isFirstNight?: boolean } = {},
):
    | { removed: FirstHourRemoved; stop?: FirstHourStop }
    | { refusal: FirstHourRefusal } {
    const account = readPlayerId(player);
    const group = findPlayerGroup(step.world, account);
    if (group && isOtherMemberHere(step, group, account))
        return { refusal: PlaytestRefusal.GroupHere };
    //  Card 2 on plants a home: its ground is chosen first, and the
    //  character stood before it where it lies away.
    const plot = card > 1 ? choosePlot(step.world, player, character) : null;
    if (card > 1 && !plot) return { refusal: PlaytestRefusal.NoPlot };
    //  Every refusal is judged before anything moves or is taken: a night
    //  under way, and the plant rule's whole judgement of the home planted
    //  after the reset, the group judged as gone and the character as
    //  stood where the stand will stand it.
    if (group && isGroupCalling(step.world, group))
        return { refusal: PlaytestRefusal.NightUnderWay };
    if (plot) {
        const { refusal } = judgePlanting(step.world, {
            player,
            x: plot.at.x,
            z: plot.at.z,
            ...(group && { withoutGroup: group }),
            ...(plot.stand && { feet: plot.stand }),
        });
        if (refusal !== null) return { refusal };
    }
    const removed = takeToStart(step, player, character);
    if (typeof removed === "string") return { refusal: removed };
    //  The start stands them at the spawn, as a newcomer's first join does.
    const stand = plot
        ? plot.stand
        : findPlaytestPlace(step.world, player, PlaytestPlace.Spawn);
    if (stand) standOnPlaytestSpot(step, character, stand);
    if (plot) {
        //  The refusals judged before the reset stop the press unchanged;
        //  one only the reset's own changes bring, such as a floor it took
        //  from under the character, is said with what the reset did.
        const planted = plantLantern(step, player, plot.at.x, plot.at.z);
        if ("refusal" in planted)
            return {
                removed,
                stop: {
                    reached: 1,
                    step: FirstHourStopStep.Plant,
                    reason: planted.refusal,
                },
            };
    }
    if (card <= 1 || !plot) return { removed };

    //  Card 2 on: the first night held, or, ready for it, the home at
    //  level 1, which opens no piece of the first build.
    if (isFirstNight) return { removed };
    raiseHome(step, player, 2);
    //  The first hold's sulfur, which card 3 has already made into rounds.
    if (card <= 2) {
        addMaterials(step, player, {
            [Material.Sulfur]: readNightRow(2).drop[Material.Sulfur] ?? 0,
        });
        return { removed };
    }

    //  Card 3: the first build and the first shelter stand, and the rounds
    //  are made at its table.
    const at = plot.at;
    forward.set(at.x - plot.from.x, 0, at.z - plot.from.z).normalize();
    const unbuilt =
        placeFirstBuild(step, account, at) ??
        placeFirstShelter(step, account, at);
    if (unbuilt !== null)
        return {
            removed,
            stop: {
                reached: 2,
                step: FirstHourStopStep.Build,
                reason: unbuilt,
            },
        };
    //  The first charcoal rounds made, of the first win's sulfur.
    addItem(step, character, { item: hotRounds, count: firstRounds });
    if (card <= 3) return { removed };

    //  Card 4: a haul banked, with the rise's stake and the rifle's embers.
    const stake = readRiseCost(3);
    bankIntoPurse(
        step,
        player,
        (stake[Material.Ember] ?? 0) +
            (benchCosts[BenchItem.SingleShotRifle][Material.Ember] ?? 0),
    );
    addMaterials(step, player, { ...stake, [Material.Ember]: 0 });
    if (card <= 4) return { removed };

    //  Card 5: the rise to level 3 held, its stake spent.
    takeMaterials(step, player, stake);
    raiseHome(step, player, 3);
    if (card <= 5) return { removed };

    //  Card 6: the rifle made.
    armGun(step, character, { gun: WeaponId.SingleShotRifle });
    if (card <= 6) return { removed };

    //  Card 7: level 4.
    raiseHome(step, player, 4);
    if (card <= 7) return { removed };

    //  Cards 8 and 9: levels 5 and 6.
    raiseHome(step, player, card === 8 ? 5 : 6);
    return { removed };
}
