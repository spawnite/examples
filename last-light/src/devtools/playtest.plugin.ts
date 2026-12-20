import {
    anchorIfPresent,
    addTrait,
    boolean,
    cosine,
    measureLength,
    sine,
    createQuery,
    dealDamage,
    destroy,
    HealthTrait,
    readEach,
    defineCommand,
    definePlugin,
    defineSystem,
    DisconnectReason,
    entity,
    findCharacter,
    integer,
    InvulnerableTrait,
    number,
    oneOf,
    Phase,
    readCommands,
    readPlayerId,
    readUnixSeconds,
    removeTrait,
    setTrait,
    TransformTrait,
    transact,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { quickUse } from "../quickUse/quickUse.plugin";
import { giveToolTier, healLoad } from "./kit";
import { characters } from "@spawnite/engine/characters";
import { addItem, countItem, inventory } from "@spawnite/engine/inventory";
import { Vector3 } from "three";
import {
    DeepShadeTrait,
    readDeepCell,
    spawnDeepShade,
    type DeepKind,
} from "../deep/population";
import { LandmarkGuardTrait } from "../deep/traits";
import {
    findLandmarkWatch,
    LandmarkWatchTrait,
    listGuardSlots,
} from "../landmarks/guards";
import { isGuardedSite, readLandmarkSites } from "../landmarks/sites";
import { Band, readBand, type DeepBand } from "../gathering/bands";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { addMaterials } from "../gathering/materials";
import { HealItem } from "../deep/heals";
import { resetHeal } from "../deep/healing";
import { grantSpark, readNextLevel } from "../lantern/levels";
import {
    findGroupHome,
    lastWarningSeconds,
    lowFuelShare,
    writeTankFuel,
    readLanternLight,
    readLanternLights,
    readTankSeconds,
    type LanternLevel,
} from "../lantern/lantern";
import { Spark } from "../lantern/sparks";
import {
    inUnits,
    Material,
    readMaterialStack,
    readRiseCost,
    Tool,
    ToolItem,
} from "../gathering/resources";
import { homes } from "../home/home.plugin";
import { readGroundHeight } from "../night/ground";
import { readNightKnobs, setNightKnobs } from "../night/knobs";
import { night } from "../night/night.plugin";
import { ShadeKind } from "../night/shades";
import { readGuardianHealth } from "../landmarks/guardianRule";
import { WeaponId } from "../weapons/arms";
import { countRoundsInBag } from "../weapons/rules";
import { arms } from "../weapons/arms.plugin";
import { armGun, StandInTrait } from "../weapons/check";
import { plantLantern, plantRefusals } from "../lantern/lanterns.plugin";
import { HomePiece } from "../home/pieces";
import { ShadeTrait } from "../night/shades";
import {
    BiteKind,
    endSiege,
    isDefender,
    putOutFlame,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    type SiegeEndStage,
} from "../night/siege";
import {
    aimKeeperBot,
    dismissKeeperBot,
    isKeeperBotHeld,
    knockedOutAlong,
    knockOutKeeperBot,
    standKeeperBot,
    writeKeeperBotInputs,
} from "./keeperBot";
import {
    chestOutcomes,
    findSenderHome,
    joinNearestHome,
    listChestCells,
    raiseHome,
    readChestOutcome,
} from "./home";
import { seatMembers, tendSeatBots, unseatMembers } from "./seats";
import { groupCap } from "../group/roster";
import { furnishHome, pickTakeDownPiece, standBigHome } from "./furnish";
import { RoofHome, standRoofHome } from "./roofHomes";
import {
    firstHourCards,
    firstHourNoStop,
    firstHourStopReasons,
    FirstHourStopStep,
    placeOnFirstCell,
    standFirstHour,
    standReadyNight,
} from "./firstHour";
import {
    findRunningNight,
    helpedNightLevel,
    helpNeighbourNight,
    clearNeighbourHome,
    openNextWave,
    showWaveTimer,
    standNeighbourHome,
    ringHomeBell,
} from "./night";
import {
    findPlaytestPlace,
    PlaytestCreature,
    PlaytestFuel,
    PlaytestGift,
    PlaytestInvulnerableTrait,
    PlaytestPlace,
    PlaytestNightStep,
    PlaytestPineStep,
    PlaytestBoard,
    PlaytestRefusal,
    PlaytestKeeperBotAct,
    standOnPlaytestSpot,
} from "./playtest";
import { stepPine } from "./pine";
import { findNearestSignalSite, raiseSignal } from "../map/signals.plugin";
import { fillStandInResult, showBoard } from "./board";
import { runner } from "../night/table";

//  The creator's gameplay testing commands, which the devtools' Gameplay
//  testing buttons send and the world that decides answers: the room, or
//  the page of a game played alone. The engine refuses every other seat
//  `not-creator` before a system reads one. A spark of a chosen band lets a
//  playtest rise past level 3 before the guardians and the Pine pay one
//  (M-32).

/** The gun or the tool each gift is, or the tier's tools a tier gift
 *  gives, each in place of every other tier of its tool, so the play
 *  check swings at that tier alone. */
const giftWeapons: Readonly<
    Record<
        Exclude<PlaytestGift, PlaytestGift.Wood>,
        WeaponId | readonly (Tool | ToolItem)[]
    >
> = {
    [PlaytestGift.Revolver]: WeaponId.Revolver,
    [PlaytestGift.DoubleActionRevolver]: WeaponId.DoubleActionRevolver,
    [PlaytestGift.BlackwoodRevolver]: WeaponId.BlackwoodRevolver,
    [PlaytestGift.HeartwoodRevolver]: WeaponId.HeartwoodRevolver,
    [PlaytestGift.Rifle]: WeaponId.Rifle,
    [PlaytestGift.SingleShotRifle]: WeaponId.SingleShotRifle,
    [PlaytestGift.RifledSingleShot]: WeaponId.RifledSingleShot,
    [PlaytestGift.HeartwoodRifle]: WeaponId.HeartwoodRifle,
    [PlaytestGift.Hatchet]: [Tool.Axe],
    [PlaytestGift.Pick]: [Tool.Pick],
    [PlaytestGift.SecondTools]: [ToolItem.BlackwoodAxe, ToolItem.BlackwoodPick],
    [PlaytestGift.ThirdTools]: [ToolItem.HeartwoodAxe, ToolItem.HeartwoodPick],
};
/** The Deep's kind each creature spawns as. */
const creatureKinds: Readonly<Record<PlaytestCreature, DeepKind>> = {
    [PlaytestCreature.CommonAshen]: ShadeKind.Shade,
    [PlaytestCreature.Thrower]: ShadeKind.Caster,
    [PlaytestCreature.Heavy]: ShadeKind.Breaker,
    [PlaytestCreature.Guardian]: ShadeKind.Guardian,
};
//  Written in place for each order.
const forward = new Vector3();

/** Takes off the invulnerability the playtest gave `character`, and
 *  leaves one a room started with `ROOM_INVULNERABLE=1` gave. */
function clearPlaytestInvulnerability(
    step: AuthoritativeStep,
    character: Entity,
): void {
    if (!character.has(PlaytestInvulnerableTrait)) return;
    removeTrait(step, character, PlaytestInvulnerableTrait);
    removeTrait(step, character, InvulnerableTrait);
}

/** The creator's gameplay testing: gifts, invulnerability, creatures,
 *  teleports and the lamp. Invulnerability lasts the page's life: a
 *  dropped page, a hard refresh included, takes it off. */
/** Metres round the character `clearCreatures` and the reset reach. */
export const clearReach = 100;

/** Metres ahead of the creator `standNeighbour` reaches. */
export const neighbourReach = 120;

export const playtest = definePlugin(() => ({
    name: "playtest",
    description:
        "Creator-only gifts, invulnerability, creatures, destinations, lamp controls and sparks for gameplay testing.",
    requires: [characters, inventory, arms, homes, night],
    commands: {
        /** Puts a gun and its rounds in the sender's bag, in place of its
         *  family's other gun, a tool, or a stack of wood, as far as the bag
         *  has room. */
        give: defineCommand(
            { gift: oneOf(PlaytestGift) },
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
                //  What landed: whether the bag holds the gift, the whole
                //  stack where it is wood, and the gun's rounds it holds
                //  after.
                returns: { isHeld: boolean(), rounds: integer(0, 100_000) },
            },
        ),
        /** Makes the sender's character take no damage, or takes it off. */
        invulnerable: defineCommand(
            { on: boolean() },
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
            },
        ),
        /** Spawns a Deep creature that hunts, `distance` metres ahead. */
        spawnCreature: defineCommand(
            {
                creature: oneOf(PlaytestCreature),
                distance: number(2, 80),
                //  How many, side by side 2 m apart across the line ahead,
                //  or round the character where `isRing`.
                count: integer(1, 16),
                isRing: boolean(),
            },
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
            },
        ),
        /** Takes away every creature within `clearReach` of the sender's
         *  character, with its den, as the Deep's own cull does. */
        clearCreatures: defineCommand(
            {},
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
                returns: { count: integer(0, 100_000) },
            },
        ),
        /** Strikes the creature nearest the sender's character within
         *  `clearReach` of a siege in its wave that the sender defends,
         *  through the hit a shot deals, so the night's rule notes the
         *  sender's strike in that wave. */
        strikeCreature: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoCreature,
                    PlaytestRefusal.StrikeRefused,
                ],
                returns: { metres: number(0, clearReach) },
            },
        ),
        /** Strikes the guard of a guarded site nearest the sender's
         *  character within `clearReach`, as the sender's own blow, so the
         *  site's fight counts it: one health, which puts the site in a
         *  fight, or, with `clear`, the whole health of every guard of
         *  that site standing, which clears it to the sender's credit. A
         *  clear refuses a site one of whose guards has not stood yet, and
         *  lands every blow or none, none where one leaves its guard
         *  standing. */
        strikeGuard: defineCommand(
            { clear: boolean() },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoCreature,
                    PlaytestRefusal.StrikeRefused,
                    PlaytestRefusal.SiteNotClearable,
                ],
                returns: { metres: number(0, clearReach) },
            },
        ),
        /** Plants the sender's home 3 m ahead through the game's own plant
         *  rule, full, and stands a chest in its light on the first cell
         *  round the lantern that takes it, as a home saved with one holds
         *  it: the chest opens at level 2, past a new home's level. Answers
         *  the chest's outcome: placed, or the refusal of the last cell
         *  tried, `unsupported` where nothing holds it up. */
        plantHome: defineCommand(
            {},
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter, ...plantRefusals],
                returns: { chest: oneOf(chestOutcomes) },
            },
        ),
        /** Raises the sender's home to level 3 where it stands lower and
         *  places a furnished cabin east of its lantern through the
         *  building rule. Answers how many of its pieces stand. */
        furnishHome: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NightUnderWay,
                    PlaytestRefusal.TopLevel,
                    PlaytestRefusal.AtLevel,
                ],
                returns: { placed: integer(0, 32), asked: integer(0, 32) },
            },
        ),
        /** Picks one removable piece of the sender's home and steps the sender
         *  within reach so the Play tools action can send `building.commands.remove`. */
        pickTakeDownPiece: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NoRemovablePiece,
                ],
                returns: {
                    piece: entity(),
                    kind: oneOf(HomePiece),
                    wood: integer(0, 1000),
                    iron: integer(0, 1000),
                    blackwood: integer(0, 1000),
                },
            },
        ),
        /** Raises the sender's home to its light's widest where it stands
         *  lower and stands a big home of `count` pieces round its lantern
         *  through the building rule. Answers how many pieces the home
         *  holds, which may be more than it asked. */
        standBigHome: defineCommand(
            { count: integer(1, 1000) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NightUnderWay,
                    PlaytestRefusal.TopLevel,
                    PlaytestRefusal.AtLevel,
                ],
                returns: {
                    holds: integer(0, 100_000),
                    asked: integer(1, 1000),
                },
            },
        ),
        /** Raises the sender's home to its light's widest where it stands
         *  lower and stands one of the homes a roof is judged on east of
         *  its lantern through the building rule. Answers how many of its
         *  pieces stand. */
        standRoofHome: defineCommand(
            { home: oneOf(RoofHome) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NightUnderWay,
                    PlaytestRefusal.TopLevel,
                    PlaytestRefusal.AtLevel,
                ],
                returns: { placed: integer(0, 64), asked: integer(0, 64) },
            },
        ),
        /** Raises the sender's group's home through the game's own rise to
         *  `level`, or one level where `level` is 0. */
        raiseHome: defineCommand(
            { level: integer(0, 12) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NightUnderWay,
                    PlaytestRefusal.TopLevel,
                    PlaytestRefusal.AtLevel,
                ],
                returns: { level: integer(1, 12) },
            },
        ),
        /** Rings the sender's home's bell for tonight, refused while its
         *  window is shut: the page holds the hour at the nightfall first. */
        ringNow: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.HomeDark,
                    PlaytestRefusal.BellShut,
                    PlaytestRefusal.PineHoldsBells,
                    PlaytestRefusal.AlreadyRung,
                    PlaytestRefusal.PlanterAway,
                ],
            },
        ),
        /** Stands a neighbour's home 3 m ahead of the sender, or the one
         *  an earlier help planted, rings its night open, enrols the sender
         *  on it as a helper and stands them at its post, refused
         *  while the bell's window is shut: the page holds the hour at the
         *  nightfall first. Answers the night's level. */
        helpNight: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.BellShut,
                    PlaytestRefusal.PineHoldsBells,
                    PlaytestRefusal.HelpingAlready,
                    PlaytestRefusal.NightUnderWay,
                ],
                returns: { level: integer(1, 12) },
            },
        ),
        /** Stands the neighbour's home `metres` ahead of the sender with
         *  no night rung, or moves the one standing there, so a creator
         *  sees another group's land beside an aim. */
        standNeighbour: defineCommand(
            { metres: number(0, neighbourReach) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NightUnderWay,
                ],
            },
        ),
        /** Takes the neighbour's home off the map, with no packed lantern
         *  left. Answers whether one stood. */
        clearNeighbour: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NightUnderWay,
                ],
                returns: { wasStanding: boolean() },
            },
        ),
        /** Brings on the next wave of the night under way at the sender's
         *  home, or ends it held or unfinished. */
        stepNight: defineCommand(
            { step: oneOf(PlaytestNightStep) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NoNight,
                    PlaytestRefusal.LastWave,
                    PlaytestRefusal.BeforeNightfall,
                    PlaytestRefusal.NoWave,
                ],
                returns: { wave: integer(0, 100), waves: integer(0, 100) },
            },
        ),
        /** Rings the Pine's bell past its rests, opens its first wave past
         *  the gather or its third wave with the boss, brings the boss to
         *  its next kneel, or ends its event held or lost. */
        stepPine: defineCommand(
            { step: oneOf(PlaytestPineStep) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoPlaza,
                    PlaytestRefusal.PineUnderWay,
                    PlaytestRefusal.NoPineEvent,
                    PlaytestRefusal.NoPineBoss,
                    PlaytestRefusal.PineBossKneels,
                ],
            },
        ),
        /** Marks the signal site nearest the sender for every player, as
         *  another group's Signal for help does, starting no wait. */
        raiseSignal: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoPlace,
                ],
            },
        ),
        /** Ends a Pine's event at once with a full board and its pay, at a
         *  win or a loss, with the room's players and `standIns` more. */
        showBoard: defineCommand(
            { board: oneOf(PlaytestBoard), standIns: integer(0, 99) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoPlaza,
                    PlaytestRefusal.PineUnderWay,
                ],
            },
        ),
        /** Puts a builder's load in the sender's bag: the kiln's and a few
         *  pieces' materials, as far as the bag has room. */
        giveLoad: defineCommand(
            {},
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
                returns: { isWhole: boolean() },
            },
        ),
        /** Fills the room's bound on creatures alive with a stand-in
         *  night's places, or frees them. */
        fillBound: defineCommand(
            { isFull: boolean() },
            { creator: true, refusals: [PlaytestRefusal.NoCharacter] },
        ),
        /** Sets a solo home night's places alive at once, 8 as the game
         *  ships or 10 to compare, from its next wave. */
        soloAlive: defineCommand(
            { places: integer(8, 10) },
            { creator: true, refusals: [PlaytestRefusal.NoCharacter] },
        ),
        /** Puts a heal group's worth of heals in the sender's bag: five
         *  bandages and three tonics, as far as the bag has room. */
        giveHeals: defineCommand(
            {},
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
                returns: { isWhole: boolean() },
            },
        ),
        /** Stands, aims, lowers or dismisses the sender's keeper bot, a
         *  second keeper with the start revolver drawn, or lays it
         *  knocked out in the sender's group. */
        keeperBot: defineCommand(
            { act: oneOf(PlaytestKeeperBotAct) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoKeeperBot,
                    PlaytestRefusal.NoSeat,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.GroupClosed,
                    PlaytestRefusal.KeeperBotHeld,
                ],
            },
        ),
        /** Puts the sender in the group of the nearest home but their
         *  own, standing inside its ring. */
        joinHome: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoOtherHome,
                    PlaytestRefusal.GroupClosed,
                ],
            },
        ),
        /** Sets the sender back: full health, its home's tank full, and
         *  the creatures near it cleared. */
        reset: defineCommand(
            {},
            {
                creator: true,
                refusals: [PlaytestRefusal.NoCharacter],
            },
        ),
        /** Takes the sender back to the start of the first hour, or
         *  stands them at `card` of it: the group's home, its pieces, the
         *  group and the bag back to the start kit, then the cards before
         *  `card` built through the game's own rules. Refused while another
         *  member of the group is in the room. */
        firstHour: defineCommand(
            { card: integer(1, firstHourCards) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.GroupHere,
                    PlaytestRefusal.NoPlot,
                    PlaytestRefusal.NightUnderWay,
                    ...plantRefusals,
                ],
                //  What the reset removed, which the line names, and where
                //  a step after it stopped short: card 0, step and reason
                //  `none`, where none did.
                returns: {
                    hadHome: boolean(),
                    pieces: integer(0, 100_000),
                    hadGroup: boolean(),
                    stoppedAtCard: integer(0, firstHourCards),
                    stoppedStep: oneOf([
                        firstHourNoStop,
                        ...Object.values(FirstHourStopStep),
                    ]),
                    stoppedBy: oneOf([
                        firstHourNoStop,
                        ...firstHourStopReasons,
                    ]),
                },
            },
        ),
        /** Stands the sender ready for the home night that raises a
         *  lantern to `night`: the first hour's reset, then a home at
         *  `night` minus 1 with the pieces its level opens, the level's guns and rounds, the
         *  rise's stake and full health, the bell the sender's to ring.
         *  Refused as `firstHour` is. */
        readyNight: defineCommand(
            { night: integer(2, 12) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.GroupHere,
                    PlaytestRefusal.NoPlot,
                    PlaytestRefusal.NightUnderWay,
                    ...plantRefusals,
                ],
                returns: {
                    hadHome: boolean(),
                    pieces: integer(0, 100_000),
                    hadGroup: boolean(),
                    stoppedAtCard: integer(0, firstHourCards),
                    stoppedStep: oneOf([
                        firstHourNoStop,
                        ...Object.values(FirstHourStopStep),
                    ]),
                    stoppedBy: oneOf([
                        firstHourNoStop,
                        ...firstHourStopReasons,
                    ]),
                },
            },
        ),
        /** Stands the sender's character at a named place. */
        teleportTo: defineCommand(
            { place: oneOf(PlaytestPlace) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.NoHomeChest,
                    PlaytestRefusal.NoGround,
                    PlaytestRefusal.NoPlace,
                ],
            },
        ),
        /** Gives the sender's group a spark of the chosen band. */
        grantSpark: defineCommand(
            { spark: oneOf(Spark) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                ],
            },
        ),
        /** Stands a home's tank full, at a warning or dry, so its look
         *  and its lines show without the hours: the sender's group's own
         *  home, or else a scene's fixture whose light the sender stands
         *  in. Another player's home is never reached. */
        setFuel: defineCommand(
            { fuel: oneOf(PlaytestFuel) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                ],
            },
        ),
        /** Seats or unseats the sender's bot members until the sender's
         *  group holds `members` players, each new one standing in the
         *  home's ring with its share of the next rise put in. */
        seatMembers: defineCommand(
            { members: integer(1, groupCap) },
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.NoHome,
                    PlaytestRefusal.GroupClosed,
                    PlaytestRefusal.NoSeat,
                ],
            },
        ),
        /** Puts the materials of the sender's group's next rise in the
         *  sender's bag, as far as it has room, so a bell calls the rise. */
        giveRiseCost: defineCommand(
            {},
            {
                creator: true,
                refusals: [
                    PlaytestRefusal.NoCharacter,
                    PlaytestRefusal.NoGroup,
                    PlaytestRefusal.TopLevel,
                ],
                //  Whether the bag took the whole cost.
                returns: { isWhole: boolean() },
            },
        ),
    },
    systems: [
        defineSystem({
            name: "answerPlaytest",
            phase: Phase.Rules,
            //  Before a heal's step, so a reset on a use's last tick ends it
            //  before it finishes.
            before: [anchorIfPresent(quickUse.systems.quickHands)],
            answers: [
                "give",
                "invulnerable",
                "spawnCreature",
                "teleportTo",
                "grantSpark",
                "giveRiseCost",
                "setFuel",
                "clearCreatures",
                "strikeCreature",
                "strikeGuard",
                "plantHome",
                "furnishHome",
                "pickTakeDownPiece",
                "standBigHome",
                "standRoofHome",
                "raiseHome",
                "ringNow",
                "helpNight",
                "standNeighbour",
                "clearNeighbour",
                "stepNight",
                "stepPine",
                "raiseSignal",
                "showBoard",
                "joinHome",
                "giveLoad",
                "fillBound",
                "soloAlive",
                "giveHeals",
                "reset",
                "firstHour",
                "readyNight",
                "keeperBot",
                "seatMembers",
            ],
            description:
                "Answers the creator's gameplay testing commands on the world that decides.",
            run: answerPlaytest,
        }),
        defineSystem({
            name: "writePlaytestKeeperBots",
            phase: Phase.Input,
            description:
                "Writes each playtest keeper bot's heading and aim for the next tick.",
            run: writeKeeperBotInputs,
        }),
        defineSystem({
            name: "tendPlaytestSeats",
            phase: Phase.Rules,
            description:
                "Sends out a playtest's bots once their creator has left and no siege holds their group, and a bot's account a group kept through a room's close.",
            run: tendSeatBots,
        }),
    ],
    onPlayerDisconnect: ({ step, player, reason }) => {
        //  A keeper bot leaves with the creator who stood it.
        dismissKeeperBot(step, readPlayerId(player));
        unseatMembers(step, readPlayerId(player));
        if (reason !== DisconnectReason.Dropped) return;
        const character = findCharacter(step.world, player);
        if (character) clearPlaytestInvulnerability(step, character);
    },
    onPlayerLeave: ({ step, player }) => {
        dismissKeeperBot(step, readPlayerId(player));
        unseatMembers(step, readPlayerId(player));
    },
}));

/** Metres ahead each knocked-out act lays the keeper bot. */
const knockedOutAlongByAct: Partial<Record<PlaytestKeeperBotAct, number>> = {
    [PlaytestKeeperBotAct.KnockedOutAhead]: knockedOutAlong.ahead,
    [PlaytestKeeperBotAct.KnockedOutFar]: knockedOutAlong.far,
    [PlaytestKeeperBotAct.KnockedOutBehind]: knockedOutAlong.behind,
};

const commands = [
    playtest.commands.give,
    playtest.commands.invulnerable,
    playtest.commands.spawnCreature,
    playtest.commands.teleportTo,
    playtest.commands.grantSpark,
    playtest.commands.giveRiseCost,
    playtest.commands.setFuel,
    playtest.commands.clearCreatures,
    playtest.commands.strikeCreature,
    playtest.commands.strikeGuard,
    playtest.commands.plantHome,
    playtest.commands.furnishHome,
    playtest.commands.pickTakeDownPiece,
    playtest.commands.standBigHome,
    playtest.commands.standRoofHome,
    playtest.commands.raiseHome,
    playtest.commands.ringNow,
    playtest.commands.helpNight,
    playtest.commands.standNeighbour,
    playtest.commands.clearNeighbour,
    playtest.commands.stepNight,
    playtest.commands.stepPine,
    playtest.commands.raiseSignal,
    playtest.commands.showBoard,
    playtest.commands.giveLoad,
    playtest.commands.fillBound,
    playtest.commands.soloAlive,
    playtest.commands.giveHeals,
    playtest.commands.reset,
    playtest.commands.firstHour,
    playtest.commands.readyNight,
    playtest.commands.keeperBot,
    playtest.commands.joinHome,
    playtest.commands.seatMembers,
] as const;

/** Answers each gameplay testing command of this step, in the order
 *  they were sent. */
function answerPlaytest(step: AuthoritativeStep): void {
    for (const order of readCommands(step, commands)) {
        const character = findCharacter(step.world, order.player);
        const transform = character?.get(TransformTrait);
        if (!character || !transform) {
            order.refuse(PlaytestRefusal.NoCharacter);
            continue;
        }
        switch (order.key) {
            case "give": {
                if (order.payload.gift === PlaytestGift.Wood) {
                    const stack = {
                        item: Material.Wood,
                        count: readMaterialStack(Material.Wood),
                    };
                    const kept = addItem(step, character, stack);
                    order.accept({ isHeld: kept === stack.count, rounds: 0 });
                    continue;
                }
                const gift = giftWeapons[order.payload.gift];
                if (typeof gift === "object") {
                    order.accept({
                        isHeld: giveToolTier(step, character, gift),
                        rounds: 0,
                    });
                    continue;
                }
                armGun(step, character, { gun: gift });
                order.accept({
                    isHeld: countItem(character, gift) > 0,
                    rounds: countRoundsInBag(character, gift),
                });
                continue;
            }
            case "invulnerable":
                if (order.payload.on) {
                    //  A room started invulnerable keeps its own.
                    if (!character.has(InvulnerableTrait)) {
                        addTrait(step, character, InvulnerableTrait);
                        addTrait(step, character, PlaytestInvulnerableTrait);
                    }
                } else clearPlaytestInvulnerability(step, character);
                break;
            case "spawnCreature": {
                forward.set(0, 0, -1).applyQuaternion(transform.rotation);
                forward.y = 0;
                forward.normalize();
                const { creature, distance, count, isRing } = order.payload;
                const by = readPlayerId(order.player);
                for (let index = 0; index < count; index++) {
                    //  Round the character, or side by side across the line
                    //  ahead, 2 m apart about its middle.
                    const turn = isRing ? (index * Math.PI * 2) / count : 0;
                    const aside = isRing ? 0 : (index - (count - 1) / 2) * 2;
                    const aheadX =
                        forward.x * cosine(turn) - forward.z * sine(turn);
                    const aheadZ =
                        forward.x * sine(turn) + forward.z * cosine(turn);
                    spawnStandIn(step, {
                        creature,
                        by,
                        x:
                            transform.position.x +
                            aheadX * distance -
                            aheadZ * aside,
                        z:
                            transform.position.z +
                            aheadZ * distance +
                            aheadX * aside,
                    });
                }
                break;
            }
            case "clearCreatures":
                order.accept({
                    count: clearCreaturesNear(step, transform.position),
                });
                continue;
            case "strikeCreature": {
                const near = findNearestSiegeCreature(
                    step,
                    transform.position,
                    readPlayerId(order.player),
                );
                if (!near) {
                    order.refuse(PlaytestRefusal.NoCreature);
                    continue;
                }
                const refusal = dealDamage(step, near.entity, {
                    amount: strikeDamage,
                    source: character,
                });
                if (refusal) order.refuse(PlaytestRefusal.StrikeRefused);
                else order.accept({ metres: near.metres });
                continue;
            }
            case "strikeGuard": {
                const near = findNearestSiteGuard(step, transform.position);
                if (!near) {
                    order.refuse(PlaytestRefusal.NoCreature);
                    continue;
                }
                const struck = order.payload.clear
                    ? listSiteGuards(step, near.site)
                    : [near.entity];
                if (
                    order.payload.clear &&
                    !isWatchWhole(step, near.site, struck)
                ) {
                    order.refuse(PlaytestRefusal.SiteNotClearable);
                    continue;
                }
                const isLanded = transact(step, () => {
                    for (const guard of struck) {
                        const refusal = dealDamage(step, guard, {
                            amount: order.payload.clear
                                ? (guard.get(HealthTrait)?.current ?? 0)
                                : 1,
                            source: character,
                        });
                        if (refusal) throw new Error(refusal);
                        //  A clear's blow that leaves its guard standing,
                        //  as a rule that lessens it would, clears nothing.
                        if (
                            order.payload.clear &&
                            (guard.get(HealthTrait)?.current ?? 0) > 0
                        )
                            throw new Error("standing");
                    }
                }).isApplied;
                if (isLanded) order.accept({ metres: near.metres });
                else order.refuse(PlaytestRefusal.StrikeRefused);
                continue;
            }
            case "plantHome": {
                forward.set(0, 0, -1).applyQuaternion(transform.rotation);
                forward.y = 0;
                forward.normalize();
                const x = transform.position.x + forward.x * 3;
                const z = transform.position.z + forward.z * 3;
                const planted = plantLantern(step, order.player, x, z);
                if ("refusal" in planted) {
                    order.refuse(planted.refusal);
                    continue;
                }
                const refused = placeOnFirstCell(
                    step,
                    readPlayerId(order.player),
                    HomePiece.Chest,
                    listChestCells(step.world, { x, z }, forward),
                );
                order.accept({ chest: readChestOutcome(refused) });
                continue;
            }
            case "furnishHome": {
                const furnished = furnishHome(step, order.player);
                if (typeof furnished === "string") order.refuse(furnished);
                else order.accept(furnished);
                continue;
            }
            case "pickTakeDownPiece": {
                const picked = pickTakeDownPiece(step, order.player);
                if (typeof picked === "string") order.refuse(picked);
                else order.accept(picked);
                continue;
            }
            case "standBigHome": {
                const stood = standBigHome(
                    step,
                    order.player,
                    order.payload.count,
                );
                if (typeof stood === "string") order.refuse(stood);
                else order.accept(stood);
                continue;
            }
            case "standRoofHome": {
                const stood = standRoofHome(
                    step,
                    order.player,
                    order.payload.home,
                );
                if (typeof stood === "string") order.refuse(stood);
                else order.accept(stood);
                continue;
            }
            case "raiseHome": {
                const raised = raiseHome(
                    step,
                    order.player,
                    order.payload.level,
                );
                if (typeof raised === "string") {
                    order.refuse(raised);
                    continue;
                }
                order.accept({ level: raised });
                continue;
            }
            case "ringNow": {
                const home = findSenderHome(step.world, order.player);
                if (typeof home === "string") {
                    order.refuse(home);
                    continue;
                }
                const refusal = ringHomeBell(step, home);
                if (refusal) {
                    order.refuse(refusal);
                    continue;
                }
                order.accept();
                continue;
            }
            case "helpNight": {
                forward.set(0, 0, -1).applyQuaternion(transform.rotation);
                forward.y = 0;
                forward.normalize();
                const x = transform.position.x + forward.x * 3;
                const z = transform.position.z + forward.z * 3;
                const refusal = helpNeighbourNight(
                    step,
                    order.player,
                    x,
                    readGroundHeight(step.world, x, z),
                    z,
                );
                if (refusal) {
                    order.refuse(refusal);
                    continue;
                }
                order.accept({ level: helpedNightLevel });
                continue;
            }
            case "standNeighbour": {
                forward.set(0, 0, -1).applyQuaternion(transform.rotation);
                forward.y = 0;
                forward.normalize();
                const x =
                    transform.position.x + forward.x * order.payload.metres;
                const z =
                    transform.position.z + forward.z * order.payload.metres;
                const refusal = standNeighbourHome(
                    step,
                    x,
                    readGroundHeight(step.world, x, z),
                    z,
                );
                if (refusal) order.refuse(refusal);
                else order.accept();
                continue;
            }
            case "clearNeighbour": {
                const cleared = clearNeighbourHome(step);
                if (typeof cleared === "string") order.refuse(cleared);
                else order.accept({ wasStanding: cleared });
                continue;
            }
            case "stepNight": {
                const home = findSenderHome(step.world, order.player);
                if (typeof home === "string") {
                    order.refuse(home);
                    continue;
                }
                const siege = findRunningNight(step.world, home);
                const record = siege?.get(SiegeTrait);
                if (!siege || !record) {
                    order.refuse(PlaytestRefusal.NoNight);
                    continue;
                }
                const { step: asked } = order.payload;
                if (asked === PlaytestNightStep.NextWave) {
                    const refusal = openNextWave(step, siege);
                    if (refusal) {
                        order.refuse(refusal);
                        continue;
                    }
                } else if (asked === PlaytestNightStep.ShowTimer) {
                    const refusal = showWaveTimer(step, siege);
                    if (refusal) {
                        order.refuse(refusal);
                        continue;
                    }
                } else {
                    //  A loss goes out as the room's own does, its cause
                    //  written by the same code.
                    const isToRunners =
                        asked === PlaytestNightStep.LoseToRunners;
                    //  The plate reads the tally: one nobody fought shows
                    //  stand-in numbers.
                    if (asked !== PlaytestNightStep.EndUnfinished)
                        fillStandInResult(step, siege);
                    if (nightStepEnds[asked] === SiegeStage.Lost)
                        putOutFlame(step, siege, {
                            bites:
                                isToRunners &&
                                !Object.values(record.bites).some(Boolean)
                                    ? {
                                          [BiteKind.Runner]:
                                              readPlaytestRunnerBites(
                                                  record.fullFlame,
                                              ),
                                      }
                                    : undefined,
                            isBurst: isToRunners,
                        });
                    else endSiege(step, siege, nightStepEnds[asked]);
                }
                order.accept({ wave: record.wave, waves: record.waves });
                continue;
            }
            case "stepPine": {
                const refusal = stepPine(
                    step,
                    order.player,
                    order.payload.step,
                );
                if (refusal) order.refuse(refusal);
                else order.accept();
                continue;
            }
            case "raiseSignal": {
                const site = findNearestSignalSite(
                    step.world,
                    transform.position,
                );
                if (!site) {
                    order.refuse(PlaytestRefusal.NoPlace);
                    continue;
                }
                raiseSignal(step, site.id);
                order.accept();
                continue;
            }
            case "showBoard": {
                const refusal = showBoard(step, order.player, order.payload);
                if (refusal) order.refuse(refusal);
                else order.accept();
                continue;
            }
            case "giveLoad": {
                const added = addMaterials(step, order.player, builderLoad);
                //  The embers into the bag, a trip's haul for the player to bank.
                const haul = addItem(step, character, {
                    item: Material.Ember,
                    count: builderHaul,
                });
                order.accept({
                    isWhole:
                        haul === builderHaul &&
                        Object.entries(builderLoad).every(
                            ([material, count]) =>
                                (added[material as keyof typeof added] ?? 0) >=
                                count,
                        ),
                });
                continue;
            }
            case "fillBound": {
                const knobs = readNightKnobs(step.world);
                setNightKnobs(step, {
                    ...knobs,
                    boundFill: order.payload.isFull ? knobs.aliveBound : 0,
                });
                order.accept();
                continue;
            }
            case "soloAlive": {
                setNightKnobs(step, {
                    ...readNightKnobs(step.world),
                    soloAlive: order.payload.places,
                });
                order.accept();
                continue;
            }
            case "giveHeals": {
                const bandages = healLoad[HealItem.Bandage];
                const tonics = healLoad[HealItem.Tonic];
                const addedBandages = addItem(step, character, {
                    item: HealItem.Bandage,
                    count: bandages,
                });
                const addedTonics = addItem(step, character, {
                    item: HealItem.Tonic,
                    count: tonics,
                });
                order.accept({
                    isWhole:
                        addedBandages === bandages && addedTonics === tonics,
                });
                continue;
            }
            case "seatMembers": {
                const refusal = seatMembers(
                    step,
                    order.player,
                    order.payload.members,
                );
                if (refusal) {
                    order.refuse(refusal);
                    continue;
                }
                break;
            }
            case "joinHome": {
                const refusal = joinNearestHome(step, order.player, character);
                if (refusal) {
                    order.refuse(refusal);
                    continue;
                }
                break;
            }
            case "keeperBot": {
                const by = readPlayerId(order.player);
                const { act } = order.payload;
                const along = knockedOutAlongByAct[act];
                if (along !== undefined) {
                    const refusal = knockOutKeeperBot(
                        step,
                        order.player,
                        character,
                        along,
                    );
                    if (refusal) {
                        order.refuse(refusal);
                        continue;
                    }
                    break;
                }
                //  A siege holds the bot's leave, so the dismissal is
                //  refused and the creator presses it again once the siege
                //  settles.
                if (
                    act === PlaytestKeeperBotAct.Dismiss &&
                    isKeeperBotHeld(step.world, by)
                ) {
                    order.refuse(PlaytestRefusal.KeeperBotHeld);
                    continue;
                }
                const isDone =
                    act === PlaytestKeeperBotAct.Stand
                        ? standKeeperBot(step, character, by) !== null
                        : act === PlaytestKeeperBotAct.Dismiss
                          ? dismissKeeperBot(step, by)
                          : aimKeeperBot(
                                step,
                                by,
                                act === PlaytestKeeperBotAct.Aim,
                            );
                if (!isDone) {
                    order.refuse(
                        act === PlaytestKeeperBotAct.Stand
                            ? PlaytestRefusal.NoSeat
                            : PlaytestRefusal.NoKeeperBot,
                    );
                    continue;
                }
                break;
            }
            case "reset": {
                resetHeal(step, character);
                const health = character.get(HealthTrait);
                if (health)
                    setTrait(step, character, HealthTrait, {
                        ...health,
                        current: health.maximum,
                    });
                const group = findPlayerGroup(
                    step.world,
                    readPlayerId(order.player),
                );
                const home = group && findGroupHome(step.world, group);
                const light = home && readLanternLight(step.world, home);
                //  A night under way pauses the tank's clock until its end:
                //  the tank stays its own.
                if (home && light && !findRunningNight(step.world, home))
                    writeTankFuel(
                        step,
                        home,
                        readTankSeconds(light.level),
                        readUnixSeconds(step),
                    );
                clearCreaturesNear(step, transform.position);
                break;
            }
            case "teleportTo": {
                const spot = findPlaytestPlace(
                    step.world,
                    order.player,
                    order.payload.place,
                );
                if (!spot) {
                    order.refuse(readPlaceRefusal(order.payload.place));
                    continue;
                }
                standOnPlaytestSpot(step, character, spot);
                break;
            }
            case "firstHour": {
                const stood = standFirstHour(
                    step,
                    order.player,
                    character,
                    order.payload.card,
                );
                if ("refusal" in stood) {
                    order.refuse(stood.refusal);
                    continue;
                }
                order.accept({
                    ...stood.removed,
                    stoppedAtCard: stood.stop?.reached ?? 0,
                    stoppedStep: stood.stop?.step ?? firstHourNoStop,
                    stoppedBy: stood.stop?.reason ?? firstHourNoStop,
                });
                continue;
            }
            case "readyNight": {
                const stood = standReadyNight(
                    step,
                    order.player,
                    character,
                    order.payload.night,
                );
                if ("refusal" in stood) {
                    order.refuse(stood.refusal);
                    continue;
                }
                order.accept({
                    ...stood.removed,
                    stoppedAtCard: stood.stop?.reached ?? 0,
                    stoppedStep: stood.stop?.step ?? firstHourNoStop,
                    stoppedBy: stood.stop?.reason ?? firstHourNoStop,
                });
                continue;
            }
            case "grantSpark": {
                const group = findPlayerGroup(
                    step.world,
                    readPlayerId(order.player),
                );
                if (!group) {
                    order.refuse(PlaytestRefusal.NoGroup);
                    continue;
                }
                grantSpark(step, group, order.payload.spark);
                break;
            }
            case "setFuel": {
                //  The creator's own home, or else a scene's fixture whose
                //  light the creator stands in.
                const group = findPlayerGroup(
                    step.world,
                    readPlayerId(order.player),
                );
                const home =
                    (group && findGroupHome(step.world, group)) ??
                    findFixtureAround(step.world, transform.position);
                const light = home && readLanternLight(step.world, home);
                if (!home || !light) {
                    order.refuse(
                        group
                            ? PlaytestRefusal.NoHome
                            : PlaytestRefusal.NoGroup,
                    );
                    continue;
                }
                writeTankFuel(
                    step,
                    home,
                    readPlaytestFuelSeconds(order.payload.fuel, light.level),
                    readUnixSeconds(step),
                );
                break;
            }
            case "giveRiseCost": {
                const group = findPlayerGroup(
                    step.world,
                    readPlayerId(order.player),
                );
                const level = group?.get(GroupTrait)?.level;
                if (level === undefined) {
                    order.refuse(PlaytestRefusal.NoGroup);
                    continue;
                }
                const next = readNextLevel(level);
                if (next === null) {
                    order.refuse(PlaytestRefusal.TopLevel);
                    continue;
                }
                const cost = readRiseCost(next);
                const added = addMaterials(step, order.player, cost);
                order.accept({
                    isWhole: Object.entries(cost).every(
                        ([material, count]) =>
                            (added[material as keyof typeof added] ?? 0) >=
                            (count ?? 0),
                    ),
                });
                continue;
            }
        }
        order.accept();
    }
}

/** Why a teleport to `place` found no spot: the group's missing chest, a
 *  band's missing dry ground, or a place the map lacks. */
function readPlaceRefusal(place: PlaytestPlace) {
    if (place === PlaytestPlace.HomeChest) return PlaytestRefusal.NoHomeChest;
    if (place === PlaytestPlace.HomeLantern) return PlaytestRefusal.NoHome;
    if (
        place === PlaytestPlace.FirstBand ||
        place === PlaytestPlace.SecondBand ||
        place === PlaytestPlace.ThirdBand
    )
        return PlaytestRefusal.NoGround;
    return PlaytestRefusal.NoPlace;
}

/** What `spawnStandIn` takes. */
interface StandInOptions {
    creature: PlaytestCreature;
    /** The creator's player id, which the stand check clears by. */
    by: string;
    x: number;
    z: number;
}

/** Spawns a Deep creature of `creature` that hunts at `x`, `z`, the
 *  room's ordinary one of its band, with the heavy in band 2 at least. */
function spawnStandIn(
    step: AuthoritativeStep,
    { creature, by, x, z }: StandInOptions,
) {
    const band = readBand(x, z);
    const minimum =
        creature === PlaytestCreature.Heavy ? Band.Second : Band.First;
    const spawnBand: DeepBand =
        band >= Band.Third
            ? Band.Third
            : band >= Band.Second || minimum === Band.Second
              ? Band.Second
              : Band.First;
    const spawned = spawnDeepShade(step, {
        kind: creatureKinds[creature],
        band: spawnBand,
        cell: readDeepCell(x, z),
        at: { x, y: readGroundHeight(step.world, x, z), z },
    });
    addTrait(step, spawned, StandInTrait, { by });
    //  A guardian stands at band 1's health for one player, as its fort
    //  stands it; its fight and its clear are its fort's alone.
    if (creature === PlaytestCreature.Guardian) {
        const health = readGuardianHealth(1, 1);
        setTrait(step, spawned, HealthTrait, {
            current: health,
            maximum: health,
        });
    }
}

const creatures = createQuery(ShadeTrait, TransformTrait);
//  Written in place by each clear.
const cleared: Entity[] = [];

/** Takes away every creature within `clearReach` of `feet`, with its
 *  den; answers how many. */
function clearCreaturesNear(
    step: AuthoritativeStep,
    feet: { x: number; z: number },
): number {
    cleared.length = 0;
    readEach(step.world, creatures, ([, transform], entity) => {
        const { x, z } = transform.position;
        if (measureLength(x - feet.x, z - feet.z) <= clearReach)
            cleared.push(entity);
    });
    for (const entity of cleared) {
        const den = entity.get(DeepShadeTrait)?.den;
        if (den?.isAlive()) destroy(step, den);
        destroy(step, entity);
    }
    return cleared.length;
}

/** Health one strike takes: a hatchet's blow's worth, which the night
 *  counts as any landed hit. */
const strikeDamage = 10;

const siegeCreatures = createQuery(SiegeShadeTrait, TransformTrait);

/** The living creature nearest `feet` within `clearReach` of a siege
 *  in its wave that `account` defends, and its metres away, or null:
 *  another night's creature takes no strike the wave counts. */
function findNearestSiegeCreature(
    step: AuthoritativeStep,
    feet: { x: number; z: number },
    account: string,
): { entity: Entity; metres: number } | null {
    let nearest: { entity: Entity; metres: number } | null = null;
    readEach(step.world, siegeCreatures, ([shade, transform], entity) => {
        if ((entity.get(HealthTrait)?.current ?? 0) <= 0) return;
        const siege = shade.siege;
        if (
            !siege ||
            siege.get(SiegeTrait)?.stage !== SiegeStage.Wave ||
            !isDefender(siege, account)
        )
            return;
        const { x, z } = transform.position;
        const metres = measureLength(x - feet.x, z - feet.z);
        if (metres <= clearReach && (!nearest || metres < nearest.metres))
            nearest = { entity, metres };
    });
    return nearest;
}

/** The end `stepNight` gives the night for each step that ends it. */
const nightStepEnds: Readonly<
    Record<
        Exclude<
            PlaytestNightStep,
            PlaytestNightStep.NextWave | PlaytestNightStep.ShowTimer
        >,
        SiegeEndStage
    >
> = {
    [PlaytestNightStep.Hold]: SiegeStage.Held,
    [PlaytestNightStep.EndUnfinished]: SiegeStage.Retreat,
    [PlaytestNightStep.Lose]: SiegeStage.Lost,
    [PlaytestNightStep.LoseToRunners]: SiegeStage.Lost,
};

/** The runners' bites `LoseToRunners` counts on a night that counted
 *  none: the fewest bursts that put out a flame of `fullFlame`, each
 *  counting its whole `runner.burstPoints`. */
const readPlaytestRunnerBites = (fullFlame: number) => {
    const count = Math.ceil(fullFlame / runner.burstPoints);
    return { count, share: (count * runner.burstPoints) / fullFlame };
};

/** A builder's load: wood for the kilns with room for a floor, walls
 *  and a chest, ore for iron, and heartwood for heart-charcoal. */
export const builderLoad = inUnits({
    [Material.Wood]: 60,
    ore: 20,
    heartwood: 5,
} as const);

/** The embers a builder's load puts in the bag, a trip's haul. */
export const builderHaul = 14;

/** The nearest fixture home in whose light `feet` stand: a home whose
 *  group has no members, as a scene places one, so the creator's tool
 *  never writes another player's record. Null where none stands. */
function findFixtureAround(world: World, feet: { x: number; z: number }) {
    let nearest: Entity | null = null;
    let nearestDistance = Infinity;
    for (const light of readLanternLights(world)) {
        if ((light.group.get(GroupTrait)?.members.length ?? 0) > 0) continue;
        const distance = Math.hypot(
            feet.x - light.position.x,
            feet.z - light.position.z,
        );
        if (distance <= light.radius && distance < nearestDistance) {
            nearest = light.entity;
            nearestDistance = distance;
        }
    }
    return nearest;
}

/** Seconds of fuel `fuel` leaves in a home's tank at `level`: a minute
 *  inside each warning, so the tank reads it at once. */
function readPlaytestFuelSeconds(fuel: PlaytestFuel, level: LanternLevel) {
    const tank = readTankSeconds(level);
    const quarter = tank * lowFuelShare;
    switch (fuel) {
        case PlaytestFuel.Full:
            return tank;
        case PlaytestFuel.Quarter:
            return quarter - 60;
        case PlaytestFuel.Last:
            return Math.min(quarter, lastWarningSeconds) - 60;
        case PlaytestFuel.Dry:
            return -1;
    }
}

const siteGuards = createQuery(LandmarkGuardTrait, HealthTrait, TransformTrait);

/** The standing guard of a guarded site nearest `at` within `clearReach`,
 *  a guardian left out, with its site and its distance; or null. */
function findNearestSiteGuard(
    step: AuthoritativeStep,
    at: { x: number; y: number; z: number },
) {
    let nearest: { entity: Entity; site: string; metres: number } | null = null;
    readEach(step.world, siteGuards, ([guard, health, transform], entity) => {
        if (guard.slot < 0 || health.current <= 0) return;
        const metres = Math.hypot(
            transform.position.x - at.x,
            transform.position.y - at.y,
            transform.position.z - at.z,
        );
        if (metres > clearReach || (nearest && nearest.metres <= metres))
            return;
        nearest = { entity, site: guard.site, metres };
    });
    return nearest as { entity: Entity; site: string; metres: number } | null;
}

/** Whether each guard slot of the site `site` has its guard among
 *  `standing` or has fallen, so striking `standing` down clears it. */
function isWatchWhole(
    step: AuthoritativeStep,
    site: string,
    standing: readonly Entity[],
) {
    const guarded = readLandmarkSites(step.world).find(
        (each) => each.id === site,
    );
    if (!guarded || !isGuardedSite(guarded)) return false;
    const stood = new Set(
        standing.map((guard) => guard.get(LandmarkGuardTrait)?.slot ?? -1),
    );
    const fallen =
        findLandmarkWatch(step.world, site)?.get(LandmarkWatchTrait)
            ?.fallenAtSeconds ?? [];
    return listGuardSlots(guarded).every(
        ({ slot }) => stood.has(slot) || (fallen[slot] ?? -1) >= 0,
    );
}

/** Every standing guard of the site `site`, its guardian left out. */
function listSiteGuards(step: AuthoritativeStep, site: string): Entity[] {
    const found: Entity[] = [];
    readEach(step.world, siteGuards, ([guard, health], entity) => {
        if (guard.site === site && guard.slot >= 0 && health.current > 0)
            found.push(entity);
    });
    return found;
}
