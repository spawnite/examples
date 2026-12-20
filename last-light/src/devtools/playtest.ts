import {
    arcCosine,
    cosine,
    createQuery,
    defineTrait,
    findCharacter,
    InteractTrait,
    measureLength,
    readEach,
    readInteractCenter,
    readPlayerId,
    sine,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
    readUnixSeconds,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { Band, bandStarts, readBand } from "../gathering/bands";
import { stashChestPositions } from "../gathering/stash";
import { findHomeLantern, readPlacedFromEntity } from "../home/rules";
import { ChestTrait } from "../home/traits";
import {
    findGroundRefusal,
    listCrowdedLanterns,
    readPostGround,
} from "../lantern/claims";
import { findPlayerGroup } from "../group/group";
import {
    findGroupHome,
    readLanternLights,
    type LanternLight,
} from "../lantern/lantern";
import {
    borderWidth,
    designValley,
    forestEdgeSpawn,
    gameMap,
    gameValley,
    isClearOfValleyBorder,
    valleySpawn,
} from "../lantern/valley";
import { readGroundHeight } from "../night/ground";
import { pinePost, readPostSpot } from "../pine/bell";
import {
    bandOneFort,
    fortYardRadius,
    heart,
    readLandmarkSites,
    type LandmarkSite,
} from "../landmarks/sites";
import { readWorldScatter } from "../gathering/scatter";
import { nodeGathers, nodeHealth, NodeKind } from "../gathering/kinds";
import {
    readNodeState,
    readSiteHealth,
    readSiteYield,
} from "../gathering/nodes";
import { type PlacedSite, readBarkRadius } from "../gathering/forestSites";
import {
    isChoppedTrunk,
    isStruckStone,
    isWithinSwingReach,
    maxWarpSlide,
} from "../gathering/bite";
import { isStrikeInReach } from "../gathering/strike";
import { isRichSite, readRichDraw } from "../gathering/rich";
import { isClearedSite, readHomeClearings } from "../gathering/clearing";

//  The places, gifts and creatures of Last Light's gameplay testing, and
//  where each place stands on the map the world runs.

/** What `playtest.commands.give` puts in the bag: a gun with its rounds, a
 *  tool, the hatchet or the pick, or a stack of wood. A gun's value is its
 *  `WeaponId`. */
export enum PlaytestGift {
    Revolver = "revolver",
    DoubleActionRevolver = "double-action-revolver",
    BlackwoodRevolver = "blackwood-revolver",
    HeartwoodRevolver = "heartwood-revolver",
    Rifle = "blackwood-rifle",
    SingleShotRifle = "single-shot-rifle",
    RifledSingleShot = "rifled-single-shot",
    HeartwoodRifle = "heartwood-rifle",
    Hatchet = "hatchet",
    Pick = "pick",
    /** The blackwood axe and pick, in place of every other tier of each. */
    SecondTools = "second-tools",
    /** The heartwood axe and pick, in place of every other tier of each. */
    ThirdTools = "third-tools",
    /** A full stack of wood, on top of what the bag holds. */
    Wood = "wood",
}

/** The Deep creature `spawnCreature` spawns, by the game's name for its
 *  `ShadeKind`: the common Ashen is the shade, the thrower the caster and
 *  the heavy the breaker. */
export enum PlaytestCreature {
    CommonAshen = "common-ashen",
    Thrower = "thrower",
    Heavy = "heavy",
    /** A fort's guardian at band 1's health for one player. */
    Guardian = "guardian",
}

/** Where `teleportTo` stands the character. */
export enum PlaytestPlace {
    Spawn = "spawn",
    HomeChest = "home-chest",
    /** 2 m before the player's own home lantern, facing it. */
    HomeLantern = "home-lantern",
    PineChest = "pine-chest",
    /** In the Pine's plaza, 2 m before the bell's post, in its reach. */
    PinePlaza = "pine-plaza",
    FirstBand = "first-band",
    SecondBand = "second-band",
    ThirdBand = "third-band",
    /** In the light of the south-east road post, facing it. */
    RoadPost = "road-post",
    /** In the light of the north-west road post, facing it: the post
     *  whose road leads into the PvP zone. */
    NorthWestPost = "north-west-post",
    /** Outside the gate of the first camp, past the south-east post. */
    FirstCamp = "first-camp",
    /** Outside the watchpost's gate, facing its yard. */
    WatchpostGate = "watchpost-gate",
    /** Outside the band-1 fort's gate, facing its yard and its guardian. */
    BandOneFort = "band-one-fort",
    /** Outside the east watch fort's gate, a band-3 fort, facing its
     *  yard and its guardian. */
    BandThreeFort = "band-three-fort",
    /** Outside the PvP zone's watch fort's gate, facing its yard. */
    ZoneFort = "zone-fort",
    /** Outside the heart's open yard, facing its stump's hollow and its
     *  guardian. */
    Heart = "heart",
    /** Outside the gate of band 1's sulfur working, facing its yard. */
    SulfurWorking = "sulfur-working",
    /** Beside the PvP zone's cache, facing it. */
    PvpCache = "pvp-cache",
    /** On the south-east road 20 m before the Deep's line, facing out. */
    DeepLineOutside = "deep-line-outside",
    /** On the south-east road 15 m past the Deep's line, facing out. */
    DeepLineInside = "deep-line-inside",
    /** Beside the gathering site past the line nearest the character. */
    DeepNode = "deep-node",
    /** In reach of the whole Blackwood nearest the character, facing it. */
    Blackwood = "blackwood",
    /** In reach of the whole Heartwood nearest the character, facing it. */
    Heartwood = "heartwood",
    /** Beside the whole rich node nearest the character, as this dawn
     *  draws them. */
    RichNode = "rich-node",
    /** 3 m before the ore rock with health left nearest the character,
     *  facing it, so a walk in meets it. */
    OreRock = "ore-rock",
    /** 3 m before the sulfur vein with health left nearest the character,
     *  facing it, so a walk in meets it. */
    SulfurVein = "sulfur-vein",
    /** Beside the whole rich tree nearest the character, as this dawn
     *  draws them. */
    RichTree = "rich-tree",
    /** 3 m before the nearest open ground the plant rule lets a home take,
     *  facing it, so "plant here" plants there. */
    HomeGround = "home-ground",
    /** On the lake's far shore, facing the Pine over the water: the near
     *  open view of it from afar on the valley. */
    PineAcrossLake = "pine-across-lake",
    /** Under the Pine's crown on the spawn's side, facing its trunk. */
    UnderPine = "under-pine",
    /** 70 m inside a round map's edge, 10 m short of its border's dark,
     *  south of east and outside the PvP zone, facing out. */
    WorldEdge = "world-edge",
}

/** The bearing the world's edge is met on, from +x toward +z, which is
 *  south: south of east, clear of the PvP zone and of the north-east road. */
const worldEdgeBearingRadians = (22.5 * Math.PI) / 180;

/** The lake's far shore the valley sees the Pine from, in metres from the
 *  Pine: 550 m west, at the water's edge, where only the water lies
 *  between it and the stand round the plaza (the scale sheet,
 *  2026-11-13). The forest edge's map has no such view. */
export const pineViewSpots: Readonly<
    Partial<Record<string, { x: number; z: number }>>
> = { valley: { x: -550, z: 0 } };

/** Metres from the Pine's trunk, on the spawn's side, that "under the
 *  Pine" stands the character: inside its crown's drip line, past the
 *  bell's post. */
export const underPineMetres = 12;

/** Where `setFuel` stands the creator's home's tank. */
export enum PlaytestFuel {
    Full = "full",
    /** A minute past the first warning, a quarter of the tank. */
    Quarter = "quarter",
    /** A minute past the second warning, 12 h ahead, from level 4; the
     *  first warning's below it. */
    Last = "last",
    Dry = "dry",
}

/** What `stepNight` does to the night under way at the sender's home. */
export enum PlaytestNightStep {
    NextWave = "next-wave",
    /** Brings the wave's time limit to 125 s from now, so its countdown
     *  shows within seconds. */
    ShowTimer = "show-timer",
    Hold = "hold",
    EndUnfinished = "end-unfinished",
    /** Ends it lost, as when the creatures drain the flame. */
    Lose = "lose",
    /** Ends it lost to the flame with runners counted at it, where the
     *  night counted no bite, so its card names a cause and a fix. */
    LoseToRunners = "lose-to-runners",
}

/** What `stepPine` does to the Pine's event. */
export enum PlaytestPineStep {
    /** Rings the bell now, whatever its rests. */
    Ring = "ring",
    /** Ends the gather, so the event opens its first wave on its own step. */
    FirstWave = "first-wave",
    /** Opens the wave immediately for a Play check. */
    ForceFirstWave = "force-first-wave",
    /** Opens the second stage now. */
    SecondWave = "second-wave",
    /** Opens the third stage now. */
    ThirdWave = "third-wave",
    /** Ends the event held. */
    Hold = "hold",
    /** Ends the event lost. */
    Lose = "lose",
    /** Clears the third stage and calls the Warden. */
    Boss = "boss",
    /** Kneels the standing Warden now, through the wave that runs or the
     *  next. */
    BossKneel = "boss-kneel",
    /** Bleeds the sender's character out in the event's fight, past its
     *  ward, so the death at the Pine plays. */
    BleedOut = "bleed-out",
    /** Stands the sender's character at the spawn, where a newcomer who
     *  joins during the event stands, outside its dark. */
    Newcomer = "newcomer",
}

/** Which board `showBoard` fills for the sender. */
export enum PlaytestBoard {
    /** The Pine's event ended held at once, its board full. */
    PineWin = "pine-win",
    /** The Pine's event ended lost after two waves, its board full. */
    PineLoss = "pine-loss",
}

/** What `keeperBot` does with the sender's keeper bot. */
export enum PlaytestKeeperBotAct {
    /** Stands it beside the sender, adding it first where there is none. */
    Stand = "stand",
    Aim = "aim",
    Lower = "lower",
    Dismiss = "dismiss",
    /** Puts it in the sender's group and lays it knocked out 20 m ahead
     *  of the sender, in sight. */
    KnockedOutAhead = "knocked-out-ahead",
    /** As `KnockedOutAhead`, 90 m ahead: past the page's 60 m reach. */
    KnockedOutFar = "knocked-out-far",
    /** As `KnockedOutAhead`, 12 m behind the sender: behind the camera. */
    KnockedOutBehind = "knocked-out-behind",
}

/** Why a gameplay testing command was refused. */
export enum PlaytestRefusal {
    NoCharacter = "no-character",
    /** The scene holds no Pine's plaza, so no Pine's event. */
    NoPlaza = "no-plaza",
    /** The Pine's event runs already. */
    PineUnderWay = "pine-under-way",
    /** No Pine's event runs, or it is past its gather. */
    NoPineEvent = "no-pine-event",
    /** No Pine's Warden stands. */
    NoPineBoss = "no-pine-boss",
    /** The Pine's boss kneels now. */
    PineBossKneels = "pine-boss-kneels",
    NoHomeChest = "no-home-chest",
    /** No dry ground inside the band on the map the world runs. */
    NoGround = "no-ground",
    /** The sender belongs to no group, which a spark is given to. */
    NoGroup = "no-group",
    /** The sender's group stands at the top level: no rise is next. */
    TopLevel = "top-level",
    /** The sender's group keeps no home, whose tank is set. */
    NoHome = "no-home",
    /** The map the world runs has no such place. */
    NoPlace = "no-place",
    /** The home's tank is dry: a dark home rings no bell. */
    HomeDark = "home-dark",
    /** The bell's window is shut on the room's clock. */
    BellShut = "bell-shut",
    /** The Pine's fight holds every home's bell until its event ends. */
    PineHoldsBells = "pine-holds-bells",
    /** The home's bell was rung for tonight already. */
    AlreadyRung = "already-rung",
    /** The home's planter is not inside its circle. */
    PlanterAway = "planter-away",
    /** No night of the sender's home is under way. */
    NoNight = "no-night",
    /** The sender helps a neighbour's night under way already. */
    HelpingAlready = "helping-already",
    /** A night is under way, which the asked change would cut through. */
    NightUnderWay = "night-under-way",
    /** No wave of the night is under way, so no time limit runs. */
    NoWave = "no-wave",
    /** The night stands on its last wave: no wave is next. */
    LastWave = "last-wave",
    /** A ward night waits for the nightfall before its first wave. */
    BeforeNightfall = "before-nightfall",
    /** The group stands at the asked level or above. */
    AtLevel = "at-level",
    /** The sender has stood no keeper bot. */
    NoKeeperBot = "no-keeper-bot",
    /** The room has no free seat for a keeper bot. */
    NoSeat = "no-seat",
    /** The sender's group takes no member now: it is full, or its siege
     *  holds every join until it settles. */
    GroupClosed = "group-closed",
    /** No group but the sender's own keeps a home in the room. */
    NoOtherHome = "no-other-home",
    /** The sender's keeper bot is in a group whose siege holds every leave
     *  until it settles. */
    KeeperBotHeld = "keeper-bot-held",
    /** Another member of the sender's group is in the room, whose home a
     *  reset of the first hour would take. */
    GroupHere = "group-here",
    /** No open ground for a home lies within reach of the character. */
    NoPlot = "no-plot",
    /** No creature of a siege in its wave that the sender defends, or no
     *  standing guard of a guarded site, stands within reach of the
     *  character. */
    NoCreature = "no-creature",
    /** The game's hit rule refused the strike, such as from a player who
     *  is no defender of that night. */
    StrikeRefused = "strike-refused",
    /** A guard of the nearest guarded site has neither stood nor fallen,
     *  so striking every standing one would not clear it. */
    SiteNotClearable = "site-not-clearable",
    /** The sender's home holds no standing piece that can be taken down right
     *  now. */
    NoRemovablePiece = "no-removable-piece",
}

/** A spot to stand on, and the yaw to face, as `valleySpawn.facing`. */
export interface PlaytestSpot {
    x: number;
    y: number;
    z: number;
    facing: number;
}

const up = new Vector3(0, 1, 0);
const spotFacing = new Quaternion();

/** Stands `character` on `spot`, turned to its facing and at rest. */
export function standOnPlaytestSpot(
    step: AuthoritativeStep,
    character: Entity,
    spot: PlaytestSpot,
) {
    teleport(step, character, {
        position: { x: spot.x, y: spot.y, z: spot.z },
        rotation: spotFacing.setFromAxisAngle(up, spot.facing),
        keepVelocity: false,
    });
}

/** Marks a character the playtest made invulnerable. */
export const PlaytestInvulnerableTrait = defineTrait("playtestInvulnerable");

const chests = createQuery(ChestTrait, TransformTrait);
/** Metres in front of the home chest its place stands, well inside the
 *  chest's 2 m reach rather than on its edge. */
const chestStandOff = 1.2;
const chestForward = new Vector3();
const placeBands = {
    [PlaytestPlace.FirstBand]: Band.First,
    [PlaytestPlace.SecondBand]: Band.Second,
    [PlaytestPlace.ThirdBand]: Band.Third,
} as const;

/** The yaw that faces a character along `-(x, z)`, as `valleySpawn.facing`
 *  turns the engine's forward, -z: `x` and `z` point from what it faces
 *  to where it stands. An arc cosine, the same on every engine. */
export function readYaw(x: number, z: number) {
    const angle = arcCosine(z / measureLength(x, z));
    return x < 0 ? -angle : angle;
}

const interacts = createQuery(InteractTrait);
const interactAt = new Vector3();
/** Metres from a home lantern the creator stands, inside its reach. */
const lanternStandOff = 2;

/** The spot `lanternStandOff` metres from `lantern`, facing it, on the
 *  first of eight bearings whose nearest other Interact stands farthest,
 *  so the creator's press is the lantern's and not the home chest's. */
function findLanternSpot(world: World, lantern: Entity): PlaytestSpot | null {
    const at = lantern.get(TransformTrait)?.position;
    if (!at) return null;
    let best = { x: at.x, z: at.z + lanternStandOff, gap: -1, dx: 0, dz: 1 };
    for (let turn = 0; turn < 8; turn++) {
        const dx = sine((turn * Math.PI) / 4);
        const dz = cosine((turn * Math.PI) / 4);
        const x = at.x + dx * lanternStandOff;
        const z = at.z + dz * lanternStandOff;
        let gap = Infinity;
        readEach(world, interacts, (_traits, entity) => {
            if (entity === lantern) return;
            const from = readInteractCenter(entity, interactAt);
            if (from)
                gap = Math.min(gap, measureLength(from.x - x, from.z - z));
        });
        if (gap > best.gap) best = { x, z, gap, dx, dz };
    }
    return {
        x: best.x,
        y: readGroundHeight(world, best.x, best.z),
        z: best.z,
        facing: readYaw(best.dx, best.dz),
    };
}

/** Dry ground in the middle of a band's ring, facing the Pine, on the
 *  first of sixteen bearings from the valley's road that has some. */
function findBandSpot(
    world: World,
    band: Band.First | Band.Second | Band.Third,
): PlaytestSpot | null {
    const inner = band === Band.First ? 0 : bandStarts[band];
    const outer =
        bandStarts[
            band === Band.First
                ? Band.Second
                : band === Band.Second
                  ? Band.Third
                  : Band.Fourth
        ];
    const radius =
        designValley.lineRadius * gameValley.scale + (inner + outer) / 2;
    const ground = readPostGround(world);
    for (let index = 0; index < 16; index++) {
        const bearing = Math.PI / 4 + (index * Math.PI * 2) / 16;
        const x = gameValley.pine.x + cosine(bearing) * radius;
        const z = gameValley.pine.z + sine(bearing) * radius;
        if (
            !isClearOfValleyBorder(gameValley, x, z) ||
            ground?.isUnderWaterAt({ x, z }) ||
            readBand(x, z) !== band
        )
            continue;
        return {
            x,
            y: readGroundHeight(world, x, z),
            z,
            facing: readYaw(x - gameValley.pine.x, z - gameValley.pine.z),
        };
    }
    return null;
}

/** The bearing of the valley's south-east road from the Pine, radians
 *  from +x toward +z, as `landmarks/sites.ts` gives its roads. */
const southEastRoad = Math.PI / 4;

/** A spot `distance` metres from the Pine along the south-east road,
 *  facing out along it. */
function findRoadSpot(world: World, distance: number): PlaytestSpot {
    const x = gameValley.pine.x + cosine(southEastRoad) * distance;
    const z = gameValley.pine.z + sine(southEastRoad) * distance;
    return {
        x,
        y: readGroundHeight(world, x, z),
        z,
        facing: readYaw(-cosine(southEastRoad), -sine(southEastRoad)),
    };
}

/** A spot `out` metres from `site`'s middle along its gate's bearing,
 *  facing its middle, or null where the map the world runs lacks it. */
function findSiteSpot(
    world: World,
    id: LandmarkSite["id"],
    out: number,
): PlaytestSpot | null {
    const site = readLandmarkSites(world).find((each) => each.id === id);
    if (
        !site ||
        !isClearOfValleyBorder(gameValley, site.middle.x, site.middle.z)
    )
        return null;
    const awayX = cosine(site.gateBearing);
    const awayZ = sine(site.gateBearing);
    const x = site.middle.x + awayX * out;
    const z = site.middle.z + awayZ * out;
    return {
        x,
        y: readGroundHeight(world, x, z),
        z,
        facing: readYaw(awayX, awayZ),
    };
}

/** Metres from a site's middle the search for its reach starts at, past
 *  every node's. */
const strikeSearchFrom = 6;
/** Metres each step of that search moves in. */
const strikeSearchStep = 0.05;

/** Metres from `site` along the ground direction `away` at which a body
 *  strikes it with no step: the edge of its tool's reach, by the page's
 *  own rule, less the slide the chop's and the pick's warp gives, so the
 *  clip's bite lands as drawn. A node pressed by hand reaches its Interact
 *  radius. Null where no point on that bearing is in reach. */
function readStrikeStandOff(
    world: World,
    site: PlacedSite,
    away: { x: number; z: number },
): number | null {
    const isInReach = (distance: number) => {
        const x = site.x + away.x * distance;
        const z = site.z + away.z * distance;
        if (isChoppedTrunk(site.kind))
            return isWithinSwingReach({ x, z }, site, readBarkRadius(site));
        if (isStruckStone(site.kind))
            return isStrikeInReach(site, readSiteHealth(world, site.id), {
                x,
                y: readGroundHeight(world, x, z),
                z,
            });
        return distance <= site.reach;
    };
    let edge = strikeSearchFrom;
    while (edge > strikeSearchStep && !isInReach(edge))
        edge -= strikeSearchStep;
    if (!isInReach(edge)) return null;
    const stand = edge - maxWarpSlide;
    return stand > 0 && isInReach(stand) ? stand : edge;
}

/** Bearings `findNodeSpot` tries round a node, the way in first. */
const strikeBearings = 8;

/** Within a strike's reach of the gathering site nearest `from` that
 *  `isWanted` takes, facing it, or null where the world has no such
 *  site. */
function findNodeSpot(
    world: World,
    from: { x: number; z: number },
    isWanted: (site: PlacedSite) => boolean,
): PlaytestSpot | null {
    const scatter = readWorldScatter(world);
    if (!scatter) return null;
    let nearest: PlacedSite | null = null;
    let nearestSquared = Infinity;
    for (const site of scatter.sites) {
        if (!isWanted(site)) continue;
        const dx = site.x - from.x;
        const dz = site.z - from.z;
        const squared = dx * dx + dz * dz;
        if (squared >= nearestSquared) continue;
        nearest = site;
        nearestSquared = squared;
    }
    if (!nearest) return null;
    //  Back toward `from`, so the walk there stands on the near side; from
    //  its very middle, the south side.
    const length = Math.sqrt(nearestSquared);
    const wayIn =
        length > 0 ? readYaw(from.x - nearest.x, from.z - nearest.z) : 0;
    //  A stone's face can keep the pick off one side: the next bearings
    //  round it, both ways, until one is in reach.
    for (let turn = 0; turn < strikeBearings; turn++) {
        const step = Math.ceil(turn / 2) * (turn % 2 === 0 ? -1 : 1);
        const bearing = wayIn + (step * 2 * Math.PI) / strikeBearings;
        const away = { x: sine(bearing), z: cosine(bearing) };
        const off = readStrikeStandOff(world, nearest, away);
        if (off === null) continue;
        const x = nearest.x + away.x * off;
        const z = nearest.z + away.z * off;
        return {
            x,
            y: readGroundHeight(world, x, z),
            z,
            facing: readYaw(away.x, away.z),
        };
    }
    return null;
}

/** Metres before a rock `findRockApproach` stands the character. */
const rockApproachMetres = 3;

/** `rockApproachMetres` before the rock of `kind` with health left nearest
 *  `from`, on the side toward `from`, facing it, or null where the world
 *  has none. */
function findRockApproach(
    world: World,
    from: { x: number; z: number },
    kind: NodeKind,
): PlaytestSpot | null {
    const scatter = readWorldScatter(world);
    //  A home's land clears the rocks on it.
    const clearings = readHomeClearings(world);
    let nearest: PlacedSite | null = null;
    let nearestSquared = Infinity;
    for (const site of scatter?.sites ?? []) {
        if (site.kind !== kind || !site.rock) continue;
        const squared = (site.x - from.x) ** 2 + (site.z - from.z) ** 2;
        if (
            squared >= nearestSquared ||
            readNodeState(world, site.id, site.kind).health <= 0 ||
            isClearedSite(site, clearings)
        )
            continue;
        nearest = site;
        nearestSquared = squared;
    }
    if (!nearest) return null;
    const length = Math.sqrt(nearestSquared);
    const away =
        length > 0
            ? {
                  x: (from.x - nearest.x) / length,
                  z: (from.z - nearest.z) / length,
              }
            : { x: 0, z: 1 };
    const x = nearest.x + away.x * rockApproachMetres;
    const z = nearest.z + away.z * rockApproachMetres;
    return {
        x,
        y: readGroundHeight(world, x, z),
        z,
        facing: readYaw(away.x, away.z),
    };
}

/** The rings `findHomeGroundSpot` searches, metres from the character. */
const homeGroundRings = { first: 10, step: 10, last: 400, bearings: 24 };

/** 3 m before the open ground nearest `from` whose land the plant rule's
 *  ground check and every other land of `lights` leave free, facing it,
 *  or null where none lies within `homeGroundRings.last`. */
export function findHomeGroundSpot(
    world: World,
    player: PlayerEntity,
    from: { x: number; z: number },
    lights: readonly LanternLight[] = readLanternLights(world),
): PlaytestSpot | null {
    const ground = readPostGround(world);
    const playerId = readPlayerId(player);
    const { first, step, last, bearings } = homeGroundRings;
    for (let radius = first; radius <= last; radius += step)
        for (let index = 0; index < bearings; index++) {
            const bearing = (index * Math.PI * 2) / bearings;
            const x = from.x + cosine(bearing) * radius;
            const z = from.z + sine(bearing) * radius;
            if (
                findGroundRefusal(x, z, ground) !== null ||
                listCrowdedLanterns(lights, playerId, x, z).length > 0
            )
                continue;
            //  Stand 3 m short of it on the line from `from`, facing it.
            const standX = x - cosine(bearing) * 3;
            const standZ = z - sine(bearing) * 3;
            return {
                x: standX,
                y: readGroundHeight(world, standX, standZ),
                z: standZ,
                facing: readYaw(-cosine(bearing), -sine(bearing)),
            };
        }
    return null;
}

/** The Deep's line on the map the world runs, metres from the Pine. */
const readLineRadius = () => designValley.lineRadius * gameValley.scale;

/** Where `place` stands on the map the world runs: null for a home chest
 *  `player`'s group lacks, a band with no dry ground, or a place the map
 *  lacks. */
export function findPlaytestPlace(
    world: World,
    player: PlayerEntity,
    place: PlaytestPlace,
): PlaytestSpot | null {
    switch (place) {
        case PlaytestPlace.Spawn: {
            const spawn = gameMap === "valley" ? valleySpawn : forestEdgeSpawn;
            const [x, , z] = spawn.position;
            return {
                x,
                y: readGroundHeight(world, x, z),
                z,
                facing: spawn.facing,
            };
        }
        case PlaytestPlace.PineChest: {
            const chest = stashChestPositions.pine;
            const awayX = chest.x - gameValley.pine.x;
            const awayZ = chest.z - gameValley.pine.z;
            const distance = measureLength(awayX, awayZ);
            const x = chest.x + (awayX / distance) * 2;
            const z = chest.z + (awayZ / distance) * 2;
            return {
                x,
                y: readGroundHeight(world, x, z),
                z,
                facing: readYaw(awayX, awayZ),
            };
        }
        case PlaytestPlace.PinePlaza: {
            const post = readPostSpot(world);
            const x = post.x;
            //  A metre inside the post's reach, so its prompt shows.
            const z = post.z + pinePost.reach - 1;
            return {
                x,
                y: readGroundHeight(world, x, z),
                z,
                facing: readYaw(0, 1),
            };
        }
        case PlaytestPlace.HomeChest: {
            const playerId = readPlayerId(player);
            let found: PlaytestSpot | null = null;
            readEach(world, chests, ([, transform], chest) => {
                if (found) return;
                const placed = readPlacedFromEntity(chest);
                if (!placed || !findHomeLantern(world, placed, playerId))
                    return;
                chestForward.set(0, 0, -1).applyQuaternion(transform.rotation);
                chestForward.y = 0;
                chestForward.normalize();
                found = {
                    x: transform.position.x + chestForward.x * chestStandOff,
                    y: transform.position.y,
                    z: transform.position.z + chestForward.z * chestStandOff,
                    facing: readYaw(chestForward.x, chestForward.z),
                };
            });
            return found;
        }
        case PlaytestPlace.HomeLantern: {
            const group = findPlayerGroup(world, readPlayerId(player));
            const home = group && findGroupHome(world, group);
            return home ? findLanternSpot(world, home) : null;
        }
        case PlaytestPlace.FirstBand:
        case PlaytestPlace.SecondBand:
        case PlaytestPlace.ThirdBand:
            return findBandSpot(world, placeBands[place]);
        case PlaytestPlace.RoadPost:
            return findSiteSpot(world, "post-south-east", 7);
        case PlaytestPlace.NorthWestPost:
            return findSiteSpot(world, "post-north-west", 7);
        case PlaytestPlace.FirstCamp:
            return findSiteSpot(world, "camp-south-east", 20);
        case PlaytestPlace.WatchpostGate:
            return findSiteSpot(world, "watchpost", fortYardRadius + 4);
        case PlaytestPlace.BandOneFort:
            return findSiteSpot(world, bandOneFort.id, 26);
        case PlaytestPlace.BandThreeFort:
            return findSiteSpot(world, "fort-east", 26);
        case PlaytestPlace.ZoneFort:
            return findSiteSpot(world, "fort-zone", 26);
        case PlaytestPlace.Heart:
            return findSiteSpot(world, heart.id, 26);
        case PlaytestPlace.SulfurWorking:
            return findSiteSpot(world, "working-south", 20);
        case PlaytestPlace.PvpCache:
            return findSiteSpot(world, "pvp-cache", 6);
        case PlaytestPlace.DeepLineOutside:
            return findRoadSpot(world, readLineRadius() - 20);
        case PlaytestPlace.DeepLineInside:
            return findRoadSpot(world, readLineRadius() + 15);
        case PlaytestPlace.PineAcrossLake: {
            const spot = pineViewSpots[gameMap];
            if (!spot) return null;
            const x = gameValley.pine.x + spot.x;
            const z = gameValley.pine.z + spot.z;
            return {
                x,
                y: readGroundHeight(world, x, z),
                z,
                facing: readYaw(spot.x, spot.z),
            };
        }
        case PlaytestPlace.WorldEdge: {
            if (gameValley.radius === undefined) return null;
            const out = gameValley.radius - borderWidth - 10;
            const x = gameValley.pine.x + cosine(worldEdgeBearingRadians) * out;
            const z = gameValley.pine.z + sine(worldEdgeBearingRadians) * out;
            return {
                x,
                y: readGroundHeight(world, x, z),
                z,
                //  Away from the Pine: `readYaw` takes the way from what
                //  the character faces to where it stands.
                facing: readYaw(gameValley.pine.x - x, gameValley.pine.z - z),
            };
        }
        case PlaytestPlace.UnderPine: {
            const x = gameValley.pine.x;
            const z = gameValley.pine.z + underPineMetres;
            return {
                x,
                y: readGroundHeight(world, x, z),
                z,
                facing: readYaw(0, underPineMetres),
            };
        }
        case PlaytestPlace.OreRock:
        case PlaytestPlace.SulfurVein: {
            const feet = findCharacter(world, player)?.get(TransformTrait);
            const kind =
                place === PlaytestPlace.OreRock
                    ? NodeKind.OreOutcrop
                    : NodeKind.SulfurVein;
            return feet ? findRockApproach(world, feet.position, kind) : null;
        }
        case PlaytestPlace.HomeGround: {
            const feet = findCharacter(world, player)?.get(TransformTrait);
            return feet
                ? findHomeGroundSpot(world, player, feet.position)
                : null;
        }
        case PlaytestPlace.DeepNode: {
            const feet = findCharacter(world, player)?.get(TransformTrait);
            return feet
                ? findNodeSpot(
                      world,
                      feet.position,
                      (site) =>
                          readBand(site.x, site.z) >= Band.First &&
                          readNodeState(world, site.id, site.kind).health > 0,
                  )
                : null;
        }
        case PlaytestPlace.Blackwood:
        case PlaytestPlace.Heartwood: {
            const feet = findCharacter(world, player)?.get(TransformTrait);
            const kind =
                place === PlaytestPlace.Blackwood
                    ? NodeKind.Blackwood
                    : NodeKind.Heartwood;
            return feet
                ? findNodeSpot(
                      world,
                      feet.position,
                      (site) =>
                          site.kind === kind &&
                          readNodeState(world, site.id, site.kind).health > 0,
                  )
                : null;
        }
        case PlaytestPlace.RichNode:
        case PlaytestPlace.RichTree: {
            const feet = findCharacter(world, player)?.get(TransformTrait);
            const draw = readRichDraw(world, readUnixSeconds(world));
            const isTreeOnly = place === PlaytestPlace.RichTree;
            const clearings = readHomeClearings(world);
            //  A whole one, whose harvest has not begun, that pays rich by
            //  this dawn's draw. A home's land clears a small one. The tree
            //  is a marked tree of its kind's yield, so it pays three times
            //  a plain one's wood in all.
            const treeYield = nodeGathers[NodeKind.MarkedTree].yield;
            return feet
                ? findNodeSpot(world, feet.position, (site) => {
                      const state = readNodeState(world, site.id, site.kind);
                      return (
                          (!isTreeOnly ||
                              (site.kind === NodeKind.MarkedTree &&
                                  readSiteYield(site) === treeYield)) &&
                          state.health === nodeHealth &&
                          !isClearedSite(site, clearings) &&
                          isRichSite(site, draw)
                      );
                  })
                : null;
        }
    }
}
