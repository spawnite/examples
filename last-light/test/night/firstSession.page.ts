//  The first hour on a page, run by `spawnite play eval --file` on a fresh
//  session of the valley under the ward's setting: a newcomer plants, cuts
//  a tree, makes 2 bandages at the lantern, rings the first bell and holds
//  its own dusk; cuts wood and builds the chest, the kiln and the first
//  shelter, a floor, three walls, a doorway and a roof over a crafting
//  table;
//  walks out to band 1's burnt camp, clears its guards and opens its
//  chest; and rings to level 3 once the purse and the bag hold its stake and the
//  rise's allowance is free, holding a replay for its pot first where the
//  embers fall short. Every act is a command
//  or the page's own input, as a player's page sends them. At each act the
//  tracker's leading card is read, and a card out of order ends the run.
//  Answers each act's log line and how the run ended.
import {
    CommandStatus,
    createQuery,
    dumpKey,
    GroundTrait,
    HealthTrait,
    isClientNavMeshSkipped,
    readLocalCharacter,
    readLocalPlayer,
    readGameSeconds,
    readPlayerId,
    readUnixSeconds,
    requireHeightfieldSurface,
    TransformTrait,
    type PlayScope,
    type Entity,
} from "@spawnite/engine";
import {
    countItem,
    findItemInHand,
    useInventory,
} from "@spawnite/engine/inventory";
import { ChunkTrait } from "../../src/gathering/chunks.ts";
import {
    Material,
    NodeKind,
    nodeGathers,
    readRiseCost,
    Tool,
} from "../../src/gathering/resources.ts";
import {
    collectSitesNear,
    readPageScatter,
} from "../../src/gathering/scatter.ts";
import {
    GatherNodeTrait,
    readFelledTrees,
    readMinedRocks,
} from "../../src/gathering/nodes.ts";
import { findGroundRefusal } from "../../src/lantern/claims.ts";
import { BenchItem } from "../../src/lantern/bench.ts";
import { LandmarkChestTrait } from "../../src/landmarks/chest.ts";
import { sitePay } from "../../src/landmarks/pay.ts";
import type { SentShot } from "@spawnite/schema";
import { readLandmarkSites } from "../../src/landmarks/sites.ts";
import { findFirstCamp } from "../../src/hud/stepSites.ts";
import { readSiteState, SiteState } from "../../src/landmarks/siteStates.ts";
import { isNightSettling } from "../../src/night/homeNight.ts";
import { readBanked, readPurse } from "../../src/gathering/purse.ts";
import { HealItem, healRows, readHealInUse } from "../../src/deep/heals.ts";
import { LanternTrait } from "../../src/lantern/lantern.ts";
import {
    shadeCapsules,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades.ts";
import { postReach, SiegeTrait } from "../../src/night/siege.ts";
import { readGunInHand } from "../../src/weapons/rules.ts";
import { readHands, readPageSeconds } from "../../src/weapons/pageGuns.ts";
import { weaponData, WeaponId } from "../../src/weapons/arms.ts";
import { GroupTrait } from "../../src/group/group";
import { readHoldFreeAtSeconds } from "../../src/night/ringing.ts";
import { readNightRow } from "../../src/night/table.ts";
import { readStarterObjectives } from "../../src/hud/starterChain.ts";
import { isToolCarried } from "../../src/woodsman/toolCarry.ts";
import { continueAfterMs } from "../../src/hud/DayTrack.tsx";
import { OpenCardKind } from "../../src/hud/openCard.tsx";
import { HomePiece, Facing, pieceRows } from "../../src/home/pieces.ts";
import {
    listFirstShelter,
    listFirstFloorLevels,
} from "../../src/devtools/firstHour.ts";
import { readPieceCentre } from "../../src/home/layout.ts";
import { readClaimLights } from "../../src/pvp/light.ts";
import { combatMarkSeconds } from "../../src/pvp/mark.ts";
import { findClearStand } from "./clearStand.ts";
import { nameMet } from "./shotMet.ts";
import { describeMissRun, judgeShots } from "./shotVerdict.ts";
import { startPageNight } from "./pageStart.ts";
import { describeStartFailure } from "./pageStartLine.ts";
import { describeWaveLeft, nameCreature } from "./creatureLabel.ts";
import { readRiseStep } from "./risePlan.ts";
import { createSessionDeadline, SessionOutOfTime } from "./sessionDeadline.ts";
import { readFightStall, stallSeconds, type PageMark } from "./fightStall.ts";
import { swingUntilSpent } from "./swingSite.ts";

/** How the run ended, as the extended check reads it. */
export interface FirstSessionResult {
    end: string;
    /** Game seconds from the script's start to the end. */
    seconds: number;
    /** Game seconds from the script's start to the first bell. */
    ringSeconds: number;
    /** Each card the tracker led with, in the order it led. */
    cards: string[];
    lowestHealth: number;
    level: number | undefined;
    log: string[];
}

/** The card a run starts at: the plant, or a card the play check's
 *  State actions stood the session at, so a rerun of one act is quick. */
type StartCard = "plant" | "first-build" | "first-trip" | "level-3";

type Scope = Pick<
    PlayScope,
    "world" | "input" | "aim" | "session" | "soundPlays"
> & {
    /** `until` stops the run where that card's act would start, so a
     *  rerun of the first night alone fits one short hold. */
    args?: { from?: StartCard; until?: StartCard; limitSeconds?: number };
};

/** What a command's send answers, as `spawnite play command` reads it. */
interface Sent {
    id: string;
    status: "pending" | "accepted" | "refused" | "unknown";
    reason?: string;
}

/** The devtools' calls the script makes. */
interface Devtools {
    sendDeclaredCommand: (
        name: string,
        payload: Record<string, unknown>,
    ) => Sent;
    readSentCommandResult: (id: string) => Sent;
    aimCamera: (look: { turnRadians?: number; pitchRadians?: number }) => {
        pitchRadians: number;
    };
}

const devtools = () =>
    (
        window as unknown as { __GAME_DEVTOOLS__: { getState: () => Devtools } }
    ).__GAME_DEVTOOLS__.getState();

type Point = { x: number; y: number; z: number };

/** The tracker's cards in the order the run meets them. */
const cardOrder = ["first-night", "level-3", "rifle"] as const;

const grounds = createQuery(GroundTrait);
const chunks = createQuery(ChunkTrait, TransformTrait);
const gatherNodes = createQuery(GatherNodeTrait);
const lanterns = createQuery(LanternTrait, TransformTrait);
const sieges = createQuery(SiegeTrait);
const shades = createQuery(ShadeTrait, TransformTrait);
const landmarkChests = createQuery(LandmarkChestTrait, TransformTrait);

/** The share of a creature's height the revolver aims at, over its feet:
 *  its chest, where a player aims, 1.2 m on the common's 1.75 m. */
const chestShare = 0.7;
/** The shares of a creature's height the crosshair tries in turn, the
 *  chest first, until it meets the creature's body as the page draws it. */
const aimShares = [chestShare, 0.5, 0.35, 0.85, 0.2];
/** Metres out the revolver fires on a shade. */
const revolverRange = 30;
/** Metres from a creature to stop when walking around cover. */
const coverApproachDistance = 1.25;
const revolver = weaponData[WeaponId.Revolver];

/** Why a sent shot took nothing, from what the page kept of it: the
 *  room's refusal where it gave one, or how far the gun's spread carried
 *  the shot's line off the crosshair's point. With the crosshair on the
 *  creature, no refusal and a line within its body, the room's judge is
 *  the one to ask, through a replay of its verdict. */
function describeMiss(
    shot: SentShot,
    isOnTarget: boolean,
    waitedSeconds: number,
) {
    if (shot.refused)
        return `the room refused shot ${shot.id}: ${shot.refused.rule}, ${shot.refused.reason}`;
    const off =
        shot.missDistance === undefined
            ? "no point to pass"
            : `${shot.missDistance.toFixed(2)} m from the crosshair's point${isOnTarget ? " on the creature itself" : ""}`;
    return `shot ${shot.id} had no refusal ${waitedSeconds.toFixed(1)} s on, its line passing ${off}`;
}
/** Real seconds past a shot's cycle the driver waits for the room's
 *  verdict before it counts a miss. The room's event loop ran up to 2.9 s
 *  late in run 7 of the check. */
const verdictSeconds = 3;
/** Metres over the feet the keeper's eye stands, for a stand's line. */
const eyeRise = 1.6;
/** Metres from where the shooting starts a sidestep keeps within, where
 *  no lantern holds it, as at a camp. */
const stepKeep = 4;
/** Metres from a sidestep's stand within which the walk counts it
 *  reached. */
const stepArrival = 0.4;
/** Metres inside the post's reach of the lantern a sidestep's stand keeps:
 *  more than the walk's arrival, so wherever it stops is at the post. */
const postReachMargin = stepArrival + 0.1;
/** Sidesteps toward one creature before the script fires into the cover
 *  anyway, so a stand the camera still sees blocked cannot loop. */
const stepsPerTarget = 3;
/** Game seconds a creature whose crosshair line met cover is passed over
 *  while another in range stands in the open. */
const coverSeconds = 8;
/** The health below which the keeper bandages, and the seconds from one
 *  bandage's end to the next press, past the heals' cooldown. */
const bandageBelow = 55;
const bandageSeconds = 6;
/** The health under which the keeper bandages with a creature at its
 *  side. Above that health, the keeper waits for a lull before using
 *  both hands to bandage. */
const bandageInReachBelow = 20;
/** Metres around the keeper to check for creatures before bandaging. */
const bandageClearDistance = 2.5;
/** The game seconds past a bandage's use the page waits for its item to
 *  leave the bag before it calls the use stalled. */
const bandageSlackSeconds = 3;
/** Metres inside the home's light a sidestep keeps, when no creature in
 *  range stands in the open, so the ward still holds the creatures off. */
const lightMargin = 1.5;

const sleep = (milliseconds: number) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));
/** Two frames: the camera's ray moves on the frame after a turn. */
//  A quarter second at the most, so a page that draws no frame, such as
//  one the card starves, leaves the aim late rather than stuck.
const frame = () =>
    Promise.race([
        new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
        sleep(250),
    ]);
const readAngles = ([x, y, z]: number[]) => [
    Math.atan2(-x, -z),
    Math.atan2(y, Math.hypot(x, z)),
];
const wrapAngle = (angle: number) =>
    ((((angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
const isOver = (stage: string | undefined) =>
    stage === undefined ||
    stage === "held" ||
    stage === "lost" ||
    stage === "retreat";

/** Ends the run where it stands, with the reason. */
class RunEnd extends Error {}

/** Real seconds the run takes at the most: 2 minutes under the check's eval
 *  timeout of 4,800 s, so a stalled run ends itself and answers its log. */
const limitSeconds = 2 * 40 * 60 - 120;

export default async (scope: Scope): Promise<FirstSessionResult> => {
    const { world, input, aim, args } = scope;
    const startAt: StartCard = args?.from ?? "plant";
    const acts: StartCard[] = ["plant", "first-build", "first-trip", "level-3"];
    const startIndex = acts.indexOf(startAt);
    const untilIndex = args?.until ? acts.indexOf(args.until) : acts.length;
    /** Ends the run before act `index` where `until` names it or one
     *  before it. */
    const stopBefore = (index: number) => {
        if (index >= untilIndex)
            throw new RunEnd(`stopped before ${acts[index]}`);
    };
    const log: string[] = [];
    const cards: string[] = [];
    //  The game's clock, which a room slowed under load runs slower: the
    //  check's minutes are game minutes.
    const startSeconds = readGameSeconds(world);
    const clock = () => readGameSeconds(world) - startSeconds;
    //  Every pause below checks it, so any loop that stalls ends the run.
    const deadline = createSessionDeadline({
        limitSeconds: args?.limitSeconds ?? limitSeconds,
        readWallSeconds: () => performance.now() / 1000,
        readGameSeconds: () => readGameSeconds(world),
    });
    const wait = (milliseconds: number) => deadline.wait(milliseconds);
    //  Each line goes to the page's console as it is noted too, which the
    //  session's console log keeps, so a run its timeout cut still reads.
    const note = (line: string) => {
        const stamped = `${clock().toFixed(1)} s ${line}`;
        log.push(stamped);
        console.info(`first session: ${stamped}`);
    };
    /** The act under way, which each step's name starts with. */
    let act: StartCard = startAt;
    /** Marks the step the run stands in, which a run out of time names. */
    const enter = (step: string) => {
        deadline.enter(`${act}: ${step}`);
        note(`now ${step}`);
    };
    let ringSeconds = -1;
    let lowestHealth = 100;

    const send = async (
        name: string,
        payload: Record<string, unknown> = {},
    ) => {
        //  A command sent past its rate is refused too-fast: sent again
        //  once the rate allows, as a player's next press would be.
        for (let attempt = 0; ; attempt++) {
            let sent = devtools().sendDeclaredCommand(name, payload);
            for (
                let tries = 0;
                sent.status === "pending" && tries < 400;
                tries++
            ) {
                await wait(25);
                sent = devtools().readSentCommandResult(sent.id);
            }
            if (sent.reason !== "too-fast" || attempt >= 20) return sent;
            await wait(250);
        }
    };
    const ground = world.queryFirst(grounds)?.get(GroundTrait);
    if (!ground) throw new Error("The valley has no ground.");
    const surface = requireHeightfieldSurface(ground.surface);
    const height = (x: number, z: number) => surface.readHeightAt({ x, z });
    const me = () => readLocalCharacter(world);
    const feet = () => {
        const at = me()?.get(TransformTrait)?.position;
        return { x: at?.x ?? 0, y: at?.y ?? 0, z: at?.z ?? 0 };
    };
    const health = () => me()?.get(HealthTrait)?.current ?? 0;
    const purse = () => {
        const player = readLocalPlayer(world);
        return player ? readPurse(player) : 0;
    };
    const bag = (item: string) => {
        const character = me();
        return character ? countItem(character, item) : 0;
    };

    /** The tracker's leading card: the first with a step not done. */
    const readLeading = () =>
        (readStarterObjectives(world) ?? []).find((card) =>
            card.steps.some((step) => !step.isComplete),
        );
    /** The key of the leading card's first step not done. */
    const readLeadingStep = () =>
        readLeading()?.steps.find((each) => !each.isComplete)?.key;
    /** Waits for the tracker to lead with `key`, and with its `step`
     *  where named, noting each card it led with; ends the run where it
     *  leads with another. */
    const expectCard = async (
        key: (typeof cardOrder)[number],
        step?: string,
    ) => {
        const isLed = () =>
            readLeading()?.key === key &&
            (step === undefined || readLeadingStep() === step);
        for (let tries = 0; !isLed() && tries < 30; tries++) await wait(100);
        const leading = readLeading()?.key;
        if (cards.at(-1) !== leading) cards.push(leading ?? "none");
        if (!isLed())
            throw new RunEnd(
                `card out of order: expected ${key}${step ? ` at ${step}` : ""}, the tracker led with ${leading ?? "none"} at ${readLeadingStep() ?? "none"}`,
            );
        note(`the tracker leads with ${key}`);
    };

    /** The last walk the room refused, for a long walk's give-up note. */
    let walkRefusal = "";
    /** Walks to `x`, `z`, waiting till within `near` metres or `seconds`. */
    const walk = async (x: number, z: number, near = 1.2, seconds = 20) => {
        const sent = await send("characters.walk", {
            to: [x, height(x, z), z],
        });
        if (sent.status !== "accepted") {
            walkRefusal = sent.reason ?? sent.status;
            return false;
        }
        for (let tries = 0; tries < seconds * 10; tries++) {
            const at = feet();
            if (Math.hypot(at.x - x, at.z - z) < near) return true;
            await wait(100);
        }
        return false;
    };
    /** Walks a long way in legs of at most `leg` metres. */
    const walkFar = async (x: number, z: number, near = 2, leg = 40) => {
        for (let legs = 0; legs < 60; legs++) {
            const at = feet();
            const away = Math.hypot(x - at.x, z - at.z);
            if (away < near) return true;
            const share = Math.min(1, leg / away);
            await walk(
                at.x + (x - at.x) * share,
                at.z + (z - at.z) * share,
                near,
                leg / 2,
            );
        }
        const at = feet();
        note(
            `the walk to (${Math.round(x)}, ${Math.round(z)}) stopped ${Math.round(Math.hypot(x - at.x, z - at.z))} m short${walkRefusal ? `, the last walk refused ${walkRefusal}` : ""}`,
        );
        return false;
    };

    /** The scatter's sites of `kind` within `range` of `from`, nearest
     *  first, the felled trees left out. */
    const scratch = new Set<number>();
    const listSites = (kind: NodeKind, from: Point, range: number) => {
        const scatter = readPageScatter(world);
        if (!scatter) return [];
        const felled = new Set(readFelledTrees(world));
        collectSitesNear(scatter, [from], range, scratch);
        return [...scratch]
            .map((index) => scatter.sites[index])
            .filter((site) => site.kind === kind && !felled.has(site.id))
            .sort(
                (a, b) =>
                    Math.hypot(a.x - from.x, a.z - from.z) -
                    Math.hypot(b.x - from.x, b.z - from.z),
            );
    };
    /** Whether the node at `siteId` is spent on the page: its entity's
     *  health, or the ledgers every page holds past its entities. */
    const isSpent = (siteId: string) => {
        const node = world
            .query(gatherNodes)
            .find((each) => each.get(GatherNodeTrait)?.siteId === siteId);
        if (node) return (node.get(GatherNodeTrait)?.health ?? 0) <= 0;
        return (
            readFelledTrees(world).includes(siteId) ||
            readMinedRocks(world).includes(siteId)
        );
    };
    /** Waits, 5 s at the most, until the room has stepped to the tick the
     *  page steps next, so the room's copy of the character stands where
     *  the page's stood when it was called. */
    const awaitRoom = async () => {
        const tick = scope.session?.tick;
        if (tick === undefined) return;
        for (let tries = 0; tries < 50; tries++) {
            if ((scope.session?.roomTick ?? tick) >= tick) return;
            await wait(100);
        }
    };
    /** Takes `tool` in hand with its hotbar key, as a player presses it,
     *  and waits out a gun's stow and the tool's equip, the room's carry
     *  read from the page. */
    const takeTool = async (tool: Tool) => {
        const keeper = me();
        if (!keeper) throw new RunEnd(`no keeper to take the ${tool}`);
        if (findItemInHand(keeper)?.item !== tool) {
            const slot = useInventory
                .getState()
                .hotbarSlots.findIndex((stack) => stack?.item === tool);
            if (slot < 0) throw new RunEnd(`no ${tool} on the hotbar`);
            //  A press the page misses leaves the hand as it was: press
            //  again, twice at most, and end the run where it never comes.
            for (let presses = 1; ; presses++) {
                await input.press([`Digit${slot + 1}`]);
                for (
                    let tries = 0;
                    tries < 20 && findItemInHand(keeper)?.item !== tool;
                    tries++
                )
                    await wait(100);
                if (findItemInHand(keeper)?.item === tool) break;
                if (presses === 3)
                    throw new RunEnd(`the ${tool} never came to hand`);
                note(`the ${tool} missed its key, pressed again`);
            }
        }
        //  The room swings nothing while the tool still comes to hand, a
        //  1.1 s stow and equip that a loaded room runs slower.
        for (
            let tries = 0;
            tries < 100 && !isToolCarried(keeper, tool);
            tries++
        )
            await wait(100);
        if (!isToolCarried(keeper, tool))
            throw new RunEnd(`the ${tool} never finished its equip`);
    };
    /** Swings at sites of `kind` near `from` until the bag holds `count`
     *  of `item`, taking up what each drops. */
    const gather = async (
        kind: NodeKind,
        item: string,
        count: number,
        from: Point,
        range = 160,
    ) => {
        enter(`gathering ${count} ${item}`);
        const tool = nodeGathers[kind].tool;
        if (tool) await takeTool(tool);
        const tried = new Set<string>();
        for (let round = 0; bag(item) < count && round < 12; round++) {
            const sites = listSites(kind, from, range);
            const site = sites.find((each) => !tried.has(each.id));
            if (!site) {
                note(
                    `no ${kind} left within ${range} m of ${Math.round(from.x)}, ${Math.round(from.z)}`,
                );
                break;
            }
            tried.add(site.id);
            //  A far site in legs first, as the navmesh walks a few tens
            //  of metres at a time.
            if (Math.hypot(site.x - feet().x, site.z - feet().z) > 40)
                await walkFar(site.x, site.z, 6);
            const at = feet();
            const away = Math.hypot(site.x - at.x, site.z - at.z) || 1;
            const isThere = await walk(
                site.x + ((at.x - site.x) / away) * 1.6,
                site.z + ((at.z - site.z) / away) * 1.6,
                1.2,
                Math.max(20, away / 2),
            );
            if (!isThere) {
                note(
                    `${kind} ${site.id}, ${Math.round(away)} m off: not reached`,
                );
                continue;
            }
            const decimetres = {
                kind,
                x: Math.round(site.x * 10),
                z: Math.round(site.z * 10),
            };
            //  The chunks already lying, so the wait below waits for this
            //  node's own.
            const lying = new Set(world.query(chunks));
            type Chunk = typeof lying extends Set<infer Item> ? Item : never;
            const { swings, last } = await swingUntilSpent({
                swing: () => send("gathering.swing", decimetres),
                isSpent: () => isSpent(site.id),
                awaitRoom,
                wait,
                now: () => performance.now() / 1000,
            });
            note(`${kind} ${site.id}: ${swings} swings, then ${last}`);
            const here = feet();
            const listChunks = () =>
                world
                    .query(chunks)
                    .map((each) => each.get(TransformTrait)?.position)
                    .filter(
                        (at): at is NonNullable<typeof at> =>
                            !!at &&
                            Math.hypot(at.x - here.x, at.z - here.z) < 20,
                    );
            //  A spent swing node lays its chunks as its fall lands, in the
            //  room's seconds, which run slower than the page's on a loaded
            //  machine: 15 s at the most for the first to reach the page.
            const isDropping = isSpent(site.id);
            await wait(2500);
            for (let tries = 0; isDropping && tries < 50; tries++) {
                const isOwn = (each: Chunk) => {
                    const at = each.get(TransformTrait)?.position;
                    return (
                        !lying.has(each) &&
                        each.get(ChunkTrait)?.material === item &&
                        !!at &&
                        Math.hypot(at.x - here.x, at.z - here.z) < 20
                    );
                };
                if (world.query(chunks).some(isOwn)) break;
                await wait(250);
            }
            await wait(500);
            for (const chunk of listChunks())
                await walk(chunk.x, chunk.z, 0.8, 6);
            await wait(500);
        }
        note(`holds ${bag(item)} ${item}`);
        if (bag(item) < count)
            throw new RunEnd(`gathered too little ${item}: ${bag(item)}`);
    };

    //  The revolver: the crosshair turned onto a point, a round a frame.
    //  The point is read again each frame, since a running creature
    //  covers metres over a few slow frames.
    const aimAt = async (readPoint: () => Point) => {
        for (let round = 0; round < 3; round++) {
            await frame();
            const point = readPoint();
            const { origin, direction } = aim().crosshair;
            const [wantYaw, wantPitch] = readAngles([
                point.x - origin[0],
                point.y - origin[1],
                point.z - origin[2],
            ]);
            const [yaw, pitch] = readAngles(direction);
            const now = devtools().aimCamera({ turnRadians: 0 });
            devtools().aimCamera({
                turnRadians: wrapAngle(wantYaw - yaw),
                pitchRadians: now.pitchRadians + (wantPitch - pitch),
            });
        }
    };
    /** The shades near the character, nearest first, the watchers left
     *  out. */
    const listShades = () => {
        const at = feet();
        return world
            .query(shades)
            .filter(
                (shade) => shade.get(ShadeTrait)?.kind !== ShadeKind.Watcher,
            )
            .map((shade) => {
                const position = shade.get(TransformTrait)!.position;
                return {
                    shade,
                    away: Math.hypot(position.x - at.x, position.z - at.z),
                };
            })
            .sort((a, b) => a.away - b.away);
    };
    let isAiming = false;
    /** A creature's name on every line the driver prints. */
    const nameOf = (shade: Entity) => nameCreature(shade) ?? "?";
    //  The night's timeline, so a lost night explains itself: each stage's
    //  creatures by kind, its kills, the damage dealt, the flame from its
    //  start to its end, and what the scripted player did in it.
    const seen = new Map<Entity, { kind: string; health: number }>();
    const newTally = (flame: number) => ({
        came: new Map<string, number>(),
        killed: new Map<string, number>(),
        //  Taken off by the night's end, not by a hit.
        cleared: new Map<string, number>(),
        damage: 0,
        shots: 0,
        missed: 0,
        steps: 0,
        flame,
    });
    let tally = newTally(0);
    const count = (into: Map<string, number>, kind: string) =>
        into.set(kind, (into.get(kind) ?? 0) + 1);
    const listKinds = (counts: Map<string, number>) =>
        [...counts].map(([kind, n]) => `${n} ${kind}`).join(", ") || "none";
    //  ponytail: a kill is read from a creature gone at a 0.5 s poll, so a
    //  kill in the poll after a night's end reads as cleared, and a removal
    //  that is no kill while it runs reads as a kill. A confirmed death read
    //  from the room's events would lift it.
    /** Counts the creatures that fell, or that the night's end cleared,
     *  since the last read, into the stage they stood in. */
    const readDepartures = (isNightOver: boolean) => {
        const standing = new Set<Entity>(world.query(shades));
        for (const [shade, was] of seen)
            if (!standing.has(shade)) {
                if (isNightOver) count(tally.cleared, was.kind);
                else {
                    tally.damage += was.health;
                    count(tally.killed, was.kind);
                }
                seen.delete(shade);
            }
    };
    /** Counts the creatures that came or were hurt since the last read,
     *  and answers how many stand. */
    const readArrivals = () => {
        let standing = 0;
        for (const shade of world.query(shades)) {
            const body = shade.get(ShadeTrait)?.kind;
            if (!body || body === ShadeKind.Watcher) continue;
            const kind = nameOf(shade);
            const now = shade.get(HealthTrait)?.current ?? 0;
            standing++;
            const was = seen.get(shade);
            if (!was) count(tally.came, kind);
            else if (now < was.health) tally.damage += was.health - now;
            seen.set(shade, { kind, health: now });
        }
        return standing;
    };
    /** The home's light less `lightMargin`, where a sidestep may go when
     *  no creature stands in the open; null with no plot or light. */
    const readLightKeep = () => {
        if (!plot) return null;
        const home = plot;
        const light = readClaimLights(world).find(
            (each) => Math.hypot(each.x - home.x, each.z - home.z) < 1,
        );
        return light
            ? { x: light.x, z: light.z, radius: light.radius - lightMargin }
            : null;
    };
    /** Fires on the nearest shade in range with a clear line, once each
     *  cycle while `isGoing` holds, and reloads when the cylinder runs dry.
     *  A sidestep keeps inside `keep`, by default round where it starts,
     *  or inside the home's light where no shade in range stands in the
     *  open. */
    const shoot = async (
        isGoing: () => boolean,
        keep?: { x: number; z: number; radius: number },
    ) => {
        const keeper = me();
        if (!keeper || readGunInHand(keeper) !== WeaponId.Revolver)
            await input.press(["Digit1"]);
        const hand = readHands(world)[WeaponId.Revolver];
        const { magazine, roundSeconds } = revolver.rounds;
        const stepWithin = keep ?? { ...feet(), radius: stepKeep };
        const stepsTaken = new Map<Entity, number>();
        /** Walks up to each creature behind cover, three at the most,
         *  before the run ends naming it blocked. */
        const walkUps = new Map<Entity, number>();
        /** The game seconds until which a creature whose crosshair line
         *  met cover is passed over for another. */
        const coveredUntil = new Map<Entity, number>();
        /** Shots in a row that took nothing from each creature, so the
         *  third names what the crosshair met and where the creature
         *  stands. */
        const missesInRow = new Map<Entity, number>();
        /** The creature a stand past `keep` was taken for, in the home's
         *  light: the keeper walks back inside `keep` once it falls. */
        let wideFor: Entity | null = null;
        /** The game seconds of the last bandage pressed. */
        let bandagedAt = -Infinity;
        /** Set once the fight noted a down or a missing character. */
        let isDownNoted = false;
        /** What the last pass did, and when the fight last noted itself. */
        let pass = "none";
        let notedAt = clock();
        /** A shot the room has not answered yet. */
        interface PendingShot {
            id: number;
            target: Entity;
            /** Its name on the miss line, `nameOf`'s. */
            label: string;
            targetKey: string;
            point: Point;
            pressed: {
                at: Point;
                keeper: { x: number; z: number };
            };
            /** The creature's health at the press. */
            before: number;
            /** Real milliseconds. */
            pressedAt: number;
        }
        const pending: PendingShot[] = [];
        /** Settles each pending shot the room has answered or that is out
         *  of time, each from its own reading alone: refused, unanswered
         *  with the creature's health as it was, or fell, which claims no
         *  hit and resets the run of misses. The first miss of a stage,
         *  and every third in a row at one creature, names what the shot
         *  met and what the page saw of it. */
        const resolvePending = () => {
            const readings = pending.map((shotAt) => ({
                shotAt,
                shot: aim().shots.find((sent) => sent.id === shotAt.id),
                ageSeconds: (performance.now() - shotAt.pressedAt) / 1000,
            }));
            const outcomes = judgeShots(
                readings.map(({ shotAt, shot, ageSeconds }) => ({
                    isRefused: !!shot?.refused,
                    healthBefore: shotAt.before,
                    healthNow: shotAt.target.isAlive()
                        ? (shotAt.target.get(HealthTrait)?.current ?? 0)
                        : 0,
                    ageSeconds,
                })),
                verdictSeconds,
            );
            readings.forEach(({ shotAt, shot, ageSeconds }, index) => {
                const outcome = outcomes[index];
                if (outcome === "pending") return;
                pending.splice(pending.indexOf(shotAt), 1);
                const { target, pressed } = shotAt;
                if (outcome === "fell") {
                    missesInRow.delete(target);
                    return;
                }
                const inRow = (missesInRow.get(target) ?? 0) + 1;
                missesInRow.set(target, inRow);
                if (tally.missed++ !== 0 && inRow % 3 !== 0) return;
                if (!shot) return;
                const met = shot.crosshair.hit;
                const stands =
                    target.get(TransformTrait)?.position ?? pressed.at;
                const was = pressed.at;
                const { point, label, targetKey } = shotAt;
                //  A target, or the cover and the point it met it at.
                const metName = met
                    ? `${met.key ? nameMet(world, met.key, me()) : "nothing named"}${met.zone ? ` (${met.zone})` : ""}${met.isTarget ? "" : `, as cover at (${met.at.map((part) => part.toFixed(1)).join(", ")})`}`
                    : "";
                note(
                    `${describeMissRun({ inRow, kind: label, id: shot.id, away: Math.hypot(was.x - pressed.keeper.x, was.z - pressed.keeper.z), outcome, ageSeconds, health: target.get(HealthTrait)?.current ?? 0 })}; the crosshair met ${met ? `${metName}, ${met.distance.toFixed(1)} m from the camera` : "nothing"}; ${describeMiss(shot, met?.key === targetKey, ageSeconds)}; at the press it stood at (${was.x.toFixed(1)}, ${was.y.toFixed(1)}, ${was.z.toFixed(1)}), the aim at (${point.x.toFixed(1)}, ${point.y.toFixed(1)}, ${point.z.toFixed(1)}), the keeper at (${pressed.keeper.x.toFixed(1)}, ${pressed.keeper.z.toFixed(1)}); ${ageSeconds.toFixed(1)} s later it stands at (${stands.x.toFixed(1)}, ${stands.y.toFixed(1)}, ${stands.z.toFixed(1)})`,
                );
            });
        };
        while (isGoing()) {
            resolvePending();
            //  Every 20 s, where the fight stands, so a fight that fires
            //  nothing says why.
            if (clock() - notedAt >= 20) {
                notedAt = clock();
                const near = listShades()
                    .filter(({ away }) => away < 30)
                    .slice(0, 4)
                    .map(
                        ({ shade, away }) =>
                            `${nameOf(shade)} ${away.toFixed(1)} m at health ${Math.round(shade.get(HealthTrait)?.current ?? 0)}`,
                    );
                const now = readHands(world)[WeaponId.Revolver];
                const character = me();
                const inHand = character ? readGunInHand(character) : undefined;
                note(
                    `the fight: ${near.join(", ") || "no creature within 30 m"}; ${inHand ?? "no gun"} in hand, ${now.loaded} loaded${now.reload === null ? "" : ", reloading"}; the last pass: ${pass}`,
                );
            }
            //  A character the page does not hold reads as no health, which
            //  is no down: only a character's own health counts.
            const held = me()?.get(HealthTrait)?.current;
            if (held !== undefined) lowestHealth = Math.min(lowestHealth, held);
            if (wideFor && !wideFor.isAlive()) {
                isAiming = false;
                //  Kept until the walk arrives, so a failed one tries again.
                if (
                    await walk(stepWithin.x, stepWithin.z, stepWithin.radius, 6)
                )
                    wideFor = null;
                pass = "walked back inside the keep";
                continue;
            }
            if (health() <= 0) {
                if (!isDownNoted) {
                    isDownNoted = true;
                    note(
                        held === undefined
                            ? "the page holds no character"
                            : "the keeper is down",
                    );
                }
                pass = "down";
                await wait(150);
                continue;
            }
            //  Hurt, a bandage from the bag by quick use, as the first card's
            //  bandage step says: one at a time, and the revolver drawn
            //  again only after the use, since a draw during it ends it.
            const self = me();
            if (
                self &&
                health() < bandageBelow &&
                (health() < bandageInReachBelow ||
                    !listShades().some(
                        ({ shade, away }) =>
                            away < bandageClearDistance &&
                            (shade.get(HealthTrait)?.current ?? 0) > 0,
                    )) &&
                readGameSeconds(world) - bandagedAt > bandageSeconds &&
                countItem(self, BenchItem.Bandage) > 0
            ) {
                const held = countItem(self, BenchItem.Bandage);
                const hurt = Math.round(health());
                isAiming = false;
                //  Q takes the bandage in hand, and the button held uses it.
                await input.press(["KeyQ"]);
                await wait(200);
                await input.hold(["MouseLeft"]);
                //  Counted once a bandage left the bag at the use's end,
                //  which reaches the page a moment after its own use ends.
                //  A press the room refused, or a use a fall ended unspent,
                //  leaves the bag as it was a second past the last use the
                //  page showed, and tries again a second later. Waited in
                //  game seconds, as the use runs, so a slowed room's use
                //  takes as long here as there.
                const gameClock = () => readGameSeconds(world);
                const pressedAt = gameClock();
                let lastUseAt = pressedAt;
                let isUsed = false;
                for (;;) {
                    await wait(100);
                    const now = me();
                    isUsed = !!now && countItem(now, BenchItem.Bandage) < held;
                    if (isUsed) break;
                    if (now && readHealInUse(now) !== null)
                        lastUseAt = gameClock();
                    if (gameClock() - lastUseAt > 1) break;
                    const waited = gameClock() - pressedAt;
                    if (
                        waited >
                        healRows[HealItem.Bandage].useSeconds +
                            bandageSlackSeconds
                    )
                        throw new Error(
                            `A bandage pressed at ${Math.round(pressedAt)} s still runs ${Math.round(waited)} s on.`,
                        );
                }
                await input.release(["MouseLeft"]);
                bandagedAt = isUsed
                    ? gameClock()
                    : gameClock() - bandageSeconds + 1;
                note(
                    isUsed
                        ? `bandaged at health ${hurt}`
                        : `held a bandage at health ${hurt}, and no bandage left the bag`,
                );
                const after = me();
                if (after && readGunInHand(after) !== WeaponId.Revolver)
                    await input.press(["Digit1"]);
                pass = "bandaged";
                continue;
            }
            if (hand.loaded === 0 && hand.reload === null) {
                await input.press(["KeyR"]);
                await wait(magazine * roundSeconds * 1000 + 150);
                pass = "reloaded";
                continue;
            }
            //  The nearest in range whose line was not met short of it
            //  lately, as a player turns to one in the open.
            const inRange = listShades().filter(
                ({ away }) => away < revolverRange,
            );
            const open = inRange.filter(
                ({ shade }) => (coveredUntil.get(shade) ?? -1) < clock(),
            );
            const target = (open[0] ?? inRange[0])?.shade;
            const at = target?.get(TransformTrait)?.position;
            if (!at || hand.reload !== null) {
                pass = at ? "waited out a reload" : "no creature in range";
                await wait(150);
                continue;
            }
            isAiming = true;
            const kind = target?.get(ShadeTrait)?.kind ?? ShadeKind.Shade;
            //  Where the body stands as drawn: the chest, then lower, as a
            //  draining common crouches below a standing one's chest.
            const targetKey = target ? dumpKey(world, target) : "";
            let point = { x: at.x, y: at.y, z: at.z };
            for (const share of aimShares) {
                //  Where it stands now, not where it stood when chosen.
                const readPoint = () => {
                    const live = target?.get(TransformTrait)?.position ?? at;
                    point = {
                        x: live.x,
                        y: live.y + shadeCapsules[kind].height * share,
                        z: live.z,
                    };
                    return point;
                };
                await aimAt(readPoint);
                if (aim().crosshair.hit?.key === targetKey) break;
            }
            //  Cover short of the creature on the crosshair's line, which
            //  the room's judge meets too: a player steps beside it rather
            //  than firing into it.
            const crosshair = aim().crosshair;
            const met = crosshair.hit;
            const reach = Math.hypot(
                point.x - crosshair.origin[0],
                point.y - crosshair.origin[1],
                point.z - crosshair.origin[2],
            );
            const shadeKeys = new Set(
                world.query(shades).map((shade) => dumpKey(world, shade)),
            );
            const stepped = stepsTaken.get(target) ?? 0;
            if (
                target &&
                met &&
                met.distance < reach - 0.3 &&
                !shadeKeys.has(met.key ?? "")
            ) {
                //  A step within the post's reach first; then another
                //  creature in the open; with none, a step anywhere in the
                //  home's light, which the next round's aim judges by the
                //  crosshair's own line.
                const others = open.filter(({ shade }) => shade !== target);
                const findStand = (keep: {
                    x: number;
                    z: number;
                    radius: number;
                }) =>
                    findClearStand(world, {
                        from: feet(),
                        target,
                        aimAt: point,
                        eyeRise,
                        readHeight: height,
                        keep,
                    });
                const lightKeep = others.length === 0 ? readLightKeep() : null;
                const near =
                    stepped < stepsPerTarget ? findStand(stepWithin) : null;
                const wide =
                    !near && lightKeep && stepped < stepsPerTarget
                        ? findStand(lightKeep)
                        : null;
                const stand = near ?? wide;
                if (wide) wideFor = target;
                if (stand) {
                    stepsTaken.set(target, stepped + 1);
                    tally.steps++;
                    isAiming = false;
                    await walk(stand.x, stand.z, stepArrival, 4);
                    pass = "stepped beside cover";
                    continue;
                }
                if (others.length > 0) {
                    coveredUntil.set(target, clock() + coverSeconds);
                    isAiming = false;
                    pass = "passed over a creature behind cover";
                    continue;
                }
                //  At a camp, walk toward a guard when sidesteps fail to
                //  clear its line. Check its range again after aiming.
                const standsAt = target.get(TransformTrait)?.position;
                const awayNow = standsAt
                    ? Math.hypot(standsAt.x - feet().x, standsAt.z - feet().z)
                    : Infinity;
                if (!target.isAlive() || awayNow >= revolverRange) {
                    pass = "the creature behind cover fell or moved";
                    continue;
                }
                const walkedUp = walkUps.get(target) ?? 0;
                if (standsAt && !keep && walkedUp < stepsPerTarget) {
                    walkUps.set(target, walkedUp + 1);
                    const share =
                        1 -
                        coverApproachDistance /
                            Math.max(awayNow, coverApproachDistance);
                    isAiming = false;
                    await walk(
                        feet().x + (standsAt.x - feet().x) * share,
                        feet().z + (standsAt.z - feet().z) * share,
                        1,
                        Math.max(8, awayNow),
                    );
                    stepsTaken.delete(target);
                    pass = "walked up to a creature behind cover";
                    continue;
                }
                //  The walk-ups spent with the cover still on the line: the
                //  run names the creature, where firing into the cover would
                //  stall it.
                if (!keep)
                    throw new RunEnd(
                        `a ${nameOf(target)} ${Math.hypot(at.x - feet().x, at.z - feet().z).toFixed(1)} m off stands behind cover that ${stepsPerTarget} walks up to it did not clear`,
                    );
            }
            const before = target?.get(HealthTrait)?.current ?? 0;
            const lastShot = aim().shots.at(-1)?.id ?? -1;
            //  Where the creature and the keeper stood at the press, which
            //  the miss line sets beside where the creature stands when the
            //  answer is in: a gap far past its run is the page's copy
            //  jumping.
            const fromAt = target.get(TransformTrait)?.position ?? at;
            const pressed = {
                at: { x: fromAt.x, y: fromAt.y, z: fromAt.z },
                keeper: feet(),
            };
            const pressedAt = performance.now();
            await input.hold(["MouseLeft"]);
            await input.release(["MouseLeft"]);
            isAiming = false;
            await wait(revolver.cycleSeconds * 1000 + 50);
            //  The shot this press sent, by its number: a press that sent
            //  none, such as one that ended a sprint, is no miss.
            const shot = aim().shots.find((sent) => sent.id > lastShot);
            if (!shot) {
                pass = "pressed, and the page sent no shot";
                continue;
            }
            tally.shots++;
            pass = "fired";
            //  The room's answer can arrive after the cycle, so the shot
            //  waits among the pending, and the fight goes on.
            pending.push({
                id: shot.id,
                target,
                label: nameOf(target),
                targetKey,
                point,
                pressed,
                before,
                pressedAt,
            });
            resolvePending();
        }
        //  The answers already in, such as a refusal that came during a
        //  reload, are read once more; the shots still unanswered are
        //  dropped, since no later damage says whose they were.
        resolvePending();
        pending.length = 0;
    };

    let plot: { x: number; z: number } | undefined;
    const lantern = () =>
        world.query(lanterns).find((entity) => {
            const at = entity.get(TransformTrait)!.position;
            return plot && Math.hypot(at.x - plot.x, at.z - plot.z) < 1;
        });
    const level = () =>
        lantern()?.get(LanternTrait)?.group?.get(GroupTrait)?.level;
    const post = () => ({ x: (plot?.x ?? 0) - 1.5, z: plot?.z ?? 0 });

    /** Rings the bell at the post and defends the night it calls until it
     *  ends, firing the revolver. */
    const ringAndHold = async () => {
        enter("walking to the bell");
        await walkFar(post().x, post().z, 1.5);
        const home = lantern();
        if (!home) throw new RunEnd("the home's lantern left the page");
        const rung = await startPageNight(world, home);
        if (rung.status !== CommandStatus.Accepted)
            throw new RunEnd(describeStartFailure(rung));
        //  The first bell's time is its acceptance's, after the walk.
        if (ringSeconds < 0) ringSeconds = clock();
        note(`rang the bell at level ${level() ?? "?"}`);
        enter("holding the night");
        //  The home's own night, never another home's in the same query.
        const readSiege = () =>
            world
                .query(sieges)
                .map((siege) => siege.get(SiegeTrait))
                .find((record) => record?.lantern === lantern());
        for (let tries = 0; tries < 40 && !readSiege(); tries++)
            await wait(250);
        const opened = readSiege();
        if (!opened)
            throw new RunEnd("the bell's night never reached the page");
        if (opened)
            note(
                `the night: the ward's, ${opened.duskAtSeconds >= 0 ? "on its own dusk" : "on the world's clock"}, to level ${opened.level}, flame ${Math.round(opened.flame)} of ${Math.round(opened.fullFlame)}`,
            );
        tally = newTally(opened?.flame ?? 0);
        /** Writes the timeline's line for the stage that ends now. */
        const noteStageEnd = (name: string) => {
            const flame = readSiege()?.flame ?? 0;
            note(
                `${name} ended: came ${listKinds(tally.came)}; killed ${listKinds(tally.killed)}; cleared at its end ${listKinds(tally.cleared)}; ${Math.round(tally.damage)} damage dealt in ${tally.shots} shots and ${tally.steps} sidesteps; flame ${Math.round(tally.flame)} to ${Math.round(flame)}, ${seen.size} standing`,
            );
            tally = newTally(flame);
        };
        //  Set where the page draws too few frames to fight: the shots stop
        //  and the run ends on it.
        let starved: string | null = null;
        //  Its end past the deadline is read after the night's loop, or
        //  dropped where that loop ended the run first.
        const shooting = shoot(() => !starved && !isOver(readSiege()?.stage), {
            x: plot?.x ?? feet().x,
            z: plot?.z ?? feet().z,
            radius: postReach - postReachMargin,
        }).catch((error: unknown) => error);
        let stage = "";
        let markAt = clock();
        //  The shots counted when the revolver last fired, for the note a
        //  stage writes once where it fires nothing for 15 s at a target.
        let lastShots = 0;
        //  The page's animation frames through the night, counted here:
        //  the scope's engine state is read once a script.
        let animationFrames = 0;
        let isCounting = true;
        const countFrame = () => {
            animationFrames++;
            if (isCounting) requestAnimationFrame(countFrame);
        };
        requestAnimationFrame(countFrame);
        //  Where the page stood as the stretch with no shot began.
        //  On the wall's clock: a page or a room starved of time runs its
        //  game clock and its hand's clock slow together, so only the wall
        //  shows it.
        const markPage = (): PageMark => ({
            at: performance.now() / 1000,
            frames: animationFrames,
            pageSeconds: readPageSeconds(),
        });
        let lastShot = markPage();
        //  The stretch's marks, one a pass, the oldest the newest at least
        //  `stallSeconds` old, which the starved verdict reads from.
        const recentMarks: PageMark[] = [lastShot];
        let stallNoted = "";
        /** The night's last stage the loop read: the room takes a held
         *  night's record away seconds after its end, while the fight's
         *  loops below finish. */
        let lastStage = "gone";
        try {
            for (let tries = 0; tries < 2 * 900; tries++) {
                const record = readSiege();
                if (!record) break;
                lastStage = record.stage;
                const key = `${record.stage} ${record.wave}`;
                //  Departures count in the stage they stood in, arrivals in the
                //  stage they came to.
                readDepartures(isOver(record.stage));
                if (key !== stage && stage) noteStageEnd(stage);
                const standing = readArrivals();
                if (key !== stage) {
                    stage = key;
                    markAt = clock();
                    note(
                        `${record.stage}, wave ${record.wave} of ${record.waves}, flame ${Math.round(record.flame)}, health ${Math.round(health())}`,
                    );
                    if (record.stage === "wave") note(describeWaveLeft(record));
                } else if (record.stage === "wave" && clock() - markAt >= 20) {
                    markAt = clock();
                    const nearest = listShades()[0]?.away;
                    note(
                        `flame ${Math.round(record.flame)}, health ${Math.round(health())}, ${standing} standing, the nearest ${nearest === undefined ? "none" : `${nearest.toFixed(1)} m`} off`,
                    );
                }
                const inRange = listShades().some(
                    ({ away }) => away < revolverRange,
                );
                if (tally.shots !== lastShots || !inRange) {
                    lastShots = tally.shots;
                    lastShot = markPage();
                    recentMarks.length = 0;
                    recentMarks.push(lastShot);
                } else {
                    const hand = readHands(world)[WeaponId.Revolver];
                    const keeper = me();
                    const now = markPage();
                    recentMarks.push(now);
                    while (
                        recentMarks.length > 2 &&
                        now.at - recentMarks[1].at >= stallSeconds
                    )
                        recentMarks.shift();
                    const stall = readFightStall(
                        lastShot,
                        now,
                        {
                            gun: keeper
                                ? (readGunInHand(keeper) ?? "nothing")
                                : "no character",
                            loaded: hand.loaded,
                            isReloading: hand.reload !== null,
                            isAiming,
                        },
                        recentMarks[0],
                    );
                    //  Noted once a stage, and read on every pass, so a page
                    //  that starves after an earlier stall still ends the run.
                    if (stall && stallNoted !== stage) {
                        stallNoted = stage;
                        note(stall.line);
                    }
                    if (stall?.isStarved) {
                        starved = `the hand's clock ran too slow to fight, a page starved of frames or a room slowed far down: ${stall.line}`;
                        break;
                    }
                }
                if (isOver(record.stage)) break;
                await wait(500);
            }
        } finally {
            //  The frame count stops on every way out, the deadline's too.
            isCounting = false;
        }
        const shot = await shooting;
        if (shot instanceof Error) throw shot;
        if (starved) throw new RunEnd(starved);
        readDepartures(true);
        if (stage) noteStageEnd(stage);
        const end = readSiege()?.stage ?? lastStage;
        note(`the night ended ${end}`);
        if (end !== "held") throw new RunEnd(`the night ended ${end}`);
        await continueCard();
        return opened?.level;
    };
    /** Continues past the held night's result card on Space, the jump's
     *  key, once it has stood its moment, as a player does: the card holds
     *  every other key while it stands. */
    const continueCard = async () => {
        const isCardUp = () =>
            document.documentElement.dataset.llCard === OpenCardKind.Held;
        for (let tries = 0; tries < 60 && !isCardUp(); tries++) await wait(250);
        if (!isCardUp()) throw new RunEnd("no result card after the night");
        for (let presses = 0; presses < 3 && isCardUp(); presses++) {
            await wait(continueAfterMs + 200);
            await input.press(["Space"]);
            for (let tries = 0; tries < 10 && isCardUp(); tries++)
                await wait(100);
        }
        if (isCardUp()) throw new RunEnd("the result card never took Space");
        note("continued past the night's result card");
    };

    /** The home's point, once planted. */
    const homePoint = () => {
        if (!plot) throw new RunEnd("no home");
        return { x: plot.x, y: 0, z: plot.z };
    };
    /** The leading step's key on the first card, or a run end. */
    const expectStep = async (key: string) => {
        await expectCard("first-night");
        const leading = readLeading()?.steps.find((step) => !step.isComplete);
        if (leading?.key !== key)
            throw new RunEnd(
                `${leading?.key ?? "nothing"} leads where ${key} should`,
            );
    };
    /** The first card's steps before the bell: a tree's wood, then 2
     *  bandages crafted at the lantern. */
    const makeBandages = async () => {
        const plantedAt = clock();
        await expectStep(Material.Wood);
        await gather(NodeKind.MarkedTree, Material.Wood, 6, homePoint());
        enter("walking to the bench");
        await walkFar(post().x, post().z, 1.5);
        await expectStep(BenchItem.Bandage);
        enter("making 2 bandages");
        const held = bag(BenchItem.Bandage);
        const bandages = await send("lanterns.craft", {
            item: BenchItem.Bandage,
            count: 2,
        });
        if (bandages.status !== "accepted")
            throw new RunEnd(`the bandages refused: ${bandages.reason ?? ""}`);
        //  Done when both are in the bag, however slow the room runs: the
        //  deadline ends the run if they never come.
        while (bag(BenchItem.Bandage) < held + 2) await wait(250);
        note(
            `made 2 bandages, ${(clock() - plantedAt).toFixed(0)} s after the plant`,
        );
    };
    /** The plant, on the nearest claimable ground 10 m of woods past
     *  every other land, then the first bell before any build. */
    const plantAndHold = async () => {
        await expectCard("first-night");
        enter("choosing the plot");
        const others = world
            .query(lanterns)
            .map((each) => each.get(TransformTrait)!.position);
        const from = feet();
        const plots: { x: number; z: number; away: number }[] = [];
        for (let x = Math.round(from.x) - 80; x <= from.x + 80; x += 4)
            for (let z = Math.round(from.z) - 80; z <= from.z + 80; z += 4) {
                if (findGroundRefusal(x, z, surface)) continue;
                if (others.some((o) => Math.hypot(x - o.x, z - o.z) < 52))
                    continue;
                plots.push({ x, z, away: Math.hypot(x - from.x, z - from.z) });
            }
        plots.sort((a, b) => a.away - b.away);
        for (const candidate of plots.slice(0, 8)) {
            await walk(candidate.x - 4, candidate.z, 2);
            const planted = await send("lanterns.plant", {
                x: candidate.x,
                z: candidate.z,
            });
            if (planted.status === "accepted") {
                plot = candidate;
                break;
            }
            await wait(600);
        }
        if (!plot) throw new RunEnd("no plot");
        note(`planted at (${plot.x}, ${plot.z})`);
        await makeBandages();

        //  The bell, before any build: the first card leads with it.
        await expectStep("bell");
        await ringAndHold();
    };
    /** The first build and the first shelter: their wood from the pieces'
     *  rows, the chest and the kiln in the light, then a floor east of
     *  the lantern, three walls, a doorway, a gable roof and a crafting
     *  table under it, which the card's roof step asks for. */
    const buildFirst = async () => {
        await expectCard("level-3", "build-wood");
        const home = homePoint();
        const firstPieces = [HomePiece.Chest, HomePiece.Kiln];
        const shelter = listFirstShelter(home);
        const wood = [...firstPieces, ...shelter.map(({ piece }) => piece)]
            .flatMap((piece) =>
                Object.values(pieceRows[piece].facings[Facing.Wood].cost),
            )
            .reduce((sum, each) => sum + (each ?? 0), 0);
        await gather(NodeKind.MarkedTree, Material.Wood, wood, home);
        enter("walking home to build");
        await walkFar(post().x, post().z, 1.5);
        enter("placing the chest and the kiln");
        const cellX = Math.round((home.x - 6) / 2);
        const cellZ = Math.round(home.z / 2);
        for (const piece of firstPieces) {
            let isPlaced = false;
            for (const [dx, dz] of [
                [0, 0],
                [0, 2],
                [0, -2],
                [-2, 0],
                [2, 2],
                [2, -2],
            ] as const) {
                const x = cellX + dx;
                const z = cellZ + dz;
                const placed = await send("building.place", {
                    piece,
                    x,
                    y: Math.round(height(x * 2, z * 2) / 0.5),
                    z,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                });
                await wait(300);
                if (placed.status === "accepted") {
                    isPlaced = true;
                    break;
                }
            }
            if (!isPlaced) throw new RunEnd(`no cell took the ${piece}`);
        }
        note("built the chest and the kiln");
        enter("building the shelter");
        //  The floor at the first of the hammer's levels the room takes,
        //  and the rest on it.
        const [floor, ...rest] = shelter;
        let level: number | null = null;
        for (const each of listFirstFloorLevels(floor, height)) {
            const placed = await send("building.place", {
                piece: floor.piece,
                x: floor.cell[0],
                y: each,
                z: floor.cell[2],
                quarterTurns: floor.quarterTurns,
                variant: Facing.Wood,
            });
            await wait(300);
            if (placed.status === "accepted") {
                level = each;
                break;
            }
        }
        if (level === null)
            throw new RunEnd("no level took the shelter's floor");
        for (const piece of rest) {
            const placed = await send("building.place", {
                piece: piece.piece,
                x: piece.cell[0],
                y: piece.cell[1] + level,
                z: piece.cell[2],
                quarterTurns: piece.quarterTurns,
                variant: Facing.Wood,
            });
            await wait(300);
            if (placed.status !== "accepted")
                throw new RunEnd(
                    `the shelter's ${piece.piece} refused: ${placed.reason ?? placed.status}`,
                );
        }
        note("built the shelter and its crafting table");
        //  At the table, the room judges the place before the bag: a craft
        //  of the rounds with no charcoal yet answers short of materials
        //  only where the table stands under its roof and makes them.
        const table = shelter.find(
            ({ piece }) => piece === HomePiece.CraftingTable,
        );
        if (!table) throw new RunEnd("the shelter holds no crafting table");
        const [tableX, , tableZ] = readPieceCentre(table);
        enter("walking to the crafting table");
        await walkFar(tableX, tableZ, 1.5);
        const rounds = await send("lanterns.craft", {
            item: BenchItem.RevolverCharcoalRounds,
            count: 1,
        });
        if (rounds.reason !== "not-enough")
            throw new RunEnd(
                `the table took no rounds order as a place: ${rounds.reason ?? rounds.status}`,
            );
        note("the covered table makes the rounds, short only of charcoal");
    };
    /** The first trip's camp, as the tracker chooses it: band 1's burnt
     *  camp nearest the home, the lower id on a tie. */
    const findCampSite = () => {
        const home = lantern()?.get(TransformTrait)?.position ?? plot;
        return home && findFirstCamp(readLandmarkSites(world), home);
    };
    /** The chest the camp `siteId` stands once its guards fall, or none
     *  while they stand. */
    const findCampChest = (siteId: string) =>
        world
            .query(landmarkChests)
            .find((chest) => chest.get(LandmarkChestTrait)?.site === siteId);
    /** Whether the camp `siteId` is cleared: its state resetting, or its
     *  chest standing. */
    const isCampCleared = (siteId: string) =>
        readSiteState(world, siteId)?.state === SiteState.Resetting ||
        findCampChest(siteId) !== undefined;
    /** Opens the chest the cleared camp `siteId` stands, for its embers. */
    const takeCampChest = async (siteId: string) => {
        enter("opening the camp's chest");
        const findChest = () => findCampChest(siteId);
        for (let tries = 0; tries < 40 && !findChest(); tries++)
            await wait(250);
        const chest = findChest();
        const at = chest?.get(TransformTrait)?.position;
        if (!chest || !at)
            throw new RunEnd("no chest stands at the cleared camp");
        await walkFar(at.x, at.z, 1.5);
        const before = bag(Material.Ember);
        //  A click names the chest, as a player's click on it does.
        const sent = await send("behaviours.interact", {
            target: chest,
            clicked: true,
        });
        for (
            let tries = 0;
            tries < 40 && bag(Material.Ember) <= before;
            tries++
        )
            await wait(250);
        const paid = bag(Material.Ember) - before;
        note(
            `the camp's chest (${sent.reason ?? sent.status}): ${before} to ${bag(Material.Ember)} embers`,
        );
        //  The camp's chest is the trip's income the rise counts on.
        //  Its sure embers, or five times them on a hoard.
        const floor = sitePay.camp[1].sure.find(
            (stack) => stack.item === Material.Ember,
        )?.count;
        //  A camp in the PvP zone pays 2.5 times, rounded either way.
        const allowed =
            typeof floor === "number"
                ? [1, 5].flatMap((times) => {
                      const sure = times * floor;
                      return [
                          sure,
                          Math.floor(sure * 2.5),
                          Math.ceil(sure * 2.5),
                      ];
                  })
                : [];
        if (!allowed.includes(paid))
            throw new RunEnd(
                `the camp's chest paid ${paid} embers, none of ${allowed.join(", ")}: ${sent.reason ?? sent.status}`,
            );
        return paid;
    };
    /** The first trip: band 1's camp the card names. `isAfterBuild` for a
     *  run that built the chest and the kiln itself. */
    const takeTheCamp = async (isAfterBuild: boolean) => {
        //  After the build the kiln's charcoal leads, with the first win's
        //  sulfur in the bag for the rounds. The run takes the camp first,
        //  whose clearing marks the charcoal and the rounds done, as a
        //  player who skips them meets it: the burn and the craft are
        //  test/hud/starterChain.test.ts's. A run from the trip's stand,
        //  whose rounds are made, meets the camp leading.
        if (isAfterBuild) {
            await expectCard("level-3", Material.Charcoal);
            const sulfur = readNightRow(2).drop.sulfur ?? 0;
            if (bag(Material.Sulfur) < sulfur)
                throw new RunEnd(
                    `the first win left ${bag(Material.Sulfur)} sulfur in the bag, not the ${sulfur} its rounds take`,
                );
        } else await expectCard("level-3", "camp");
        const camp = readLeading()?.steps.find((step) => step.at)?.at;
        if (!camp) throw new RunEnd("the trip names no camp");
        const site = findCampSite();
        if (!site) throw new RunEnd("the world stands no burnt camp");
        //  The card copies the site's own point, so they differ by no more
        //  than a float32's rounding.
        if (
            Math.abs(site.middle.x - camp.x) > 0.01 ||
            Math.abs(site.middle.z - camp.z) > 0.01
        )
            throw new RunEnd(
                `the card points at (${camp.x}, ${camp.z}), off the camp ${site.id} at (${site.middle.x}, ${site.middle.z})`,
            );
        //  The camp's guards are the guards' own bench's to size: this
        //  check proves the cards' order and the camp's pay, so the trip
        //  runs invulnerable through the play check's own command.
        await send("playtest.invulnerable", { on: true });
        let offStatus = "unsent";
        try {
            enter("walking to the camp");
            if (!(await walkFar(camp.x, camp.z, 16)))
                throw new RunEnd("never reached the camp");
            note(
                `reached the camp at (${Math.round(camp.x)}, ${Math.round(camp.z)})`,
            );
            //  The fight ends on the camp's own state, never on what walks
            //  near: the targeting reads the creatures' distances.
            const isGuarded = () => !isCampCleared(site.id);
            enter("clearing the camp's guards");
            await shoot(isGuarded);
            note("cleared the camp's guards");
            const paid = await takeCampChest(site.id);
            //  Read before the walk home.
            const banked = () => {
                const player = readLocalPlayer(world);
                return player ? readBanked(player) : -1;
            };
            const bankedBefore = banked();
            if (bankedBefore < 0)
                throw new RunEnd("the page holds no player to bank for");
            enter("walking home from the camp");
            if (!(await walkFar(post().x, post().z, 2)))
                throw new RunEnd("never got home from the camp");
            //  The player banks the haul by hand in the home's light, as Bank
            //  all does, once the combat mark clears, 30 s after the camp's
            //  last fight at the most. The trip is done on the bank itself,
            //  the chest's pay added to the player's banked embers, never on
            //  a card the page has not read.
            enter("banking the camp's haul");
            const walkedInAt = clock();
            while (banked() < bankedBefore + paid) {
                if (clock() - walkedInAt > combatMarkSeconds + 30)
                    throw new RunEnd(
                        `the haul never banked: ${Math.round(clock() - walkedInAt)} s in the light, ${banked()} embers banked from ${bankedBefore}, ${paid} to bank`,
                    );
                await send("gathering.bank", { slot: -1 });
                await wait(500);
            }
            note(
                `the haul banked by ${Math.round(clock() - walkedInAt)} s after reaching home: ${banked()} embers banked, the purse at ${purse()}`,
            );
        } finally {
            //  Sent before its answer's first pause, so a run past its
            //  deadline still turns it off; the act's own error stands.
            await send("playtest.invulnerable", { on: false }).then(
                (sent) => {
                    offStatus = sent.reason ?? sent.status;
                },
                () => undefined,
            );
            if (offStatus !== "accepted")
                note(
                    `the trip's invulnerability did not turn off: ${offStatus}`,
                );
        }
        //  A keeper left invulnerable would hold the next night falsely.
        if (offStatus !== "accepted")
            throw new RunEnd(
                `the trip's invulnerability did not turn off: ${offStatus}`,
            );
        note("home from the camp");
    };
    /** Seconds until the group's `allowance` rings again: a rise to 2 or 3
     *  never waits and a replay below level 4 frees at the nightfall after
     *  the last replay; from the night to level 4, one hold a night,
     *  either, frees at the nightfall after the last. */
    const readAllowanceWait = (
        allowance: "riseHeldAtSeconds" | "replayHeldAtSeconds",
    ) => {
        const group = lantern()?.get(LanternTrait)?.group?.get(GroupTrait);
        if (!group) return 0;
        const level =
            allowance === "riseHeldAtSeconds" ? group.level + 1 : group.level;
        const now = readUnixSeconds(world);
        const freeAt = readHoldFreeAtSeconds(
            group,
            { level, isRise: allowance === "riseHeldAtSeconds" },
            now,
        );
        return freeAt === null ? 0 : freeAt - now;
    };
    /** Rings and holds the night `expected` calls, then checks the bell
     *  called it. */
    const ringFor = async (expected: number, why: string) => {
        const called = await ringAndHold();
        if (called !== expected)
            throw new RunEnd(
                `${why} called the night to level ${called ?? "?"}, not ${expected}`,
            );
    };
    /** The night to level 3: its stake's wood from fresh trees, and its
     *  embers from the nights' pots and the camp's chest. A bag short of
     *  the embers holds a replay for its pot first. The rise never waits,
     *  and the day's first replay never does either. */
    const riseToThree = async () => {
        /** Whether an ended night still holds the home's bell. */
        const isSettling = () => {
            const home = lantern();
            return !!home && isNightSettling(world, home);
        };
        await expectCard("level-3");
        const stake = readRiseCost(3);
        const embers = stake[Material.Ember] ?? 0;
        const wood = stake[Material.Wood] ?? 0;
        for (;;) {
            await gather(NodeKind.MarkedTree, Material.Wood, wood, homePoint());
            const next = readRiseStep({
                embers: purse(),
                needed: embers,
                replayWait: readAllowanceWait("replayHeldAtSeconds"),
                riseWait: readAllowanceWait("riseHeldAtSeconds"),
                isSettling: isSettling(),
            });
            if (next.step === "settle") {
                enter("waiting for the ended night to settle");
                while (isSettling()) await wait(1000);
                continue;
            }
            if (next.step === "short")
                throw new RunEnd(
                    `the first session paid ${next.held} of the ${next.needed} embers the night to level 3 stakes`,
                );
            if (next.step === "replay") {
                note(`${purse()} of ${embers} embers: a replay first`);
                await ringFor(2, "a bag short of the stake");
                continue;
            }
            if (next.step === "wait") {
                enter("waiting for the rise's allowance");
                note(`the rise rings again in ${Math.ceil(next.seconds)} s`);
                while (readAllowanceWait("riseHeldAtSeconds") > 0)
                    await wait(5000);
                continue;
            }
            await ringFor(3, "a bag holding the stake");
            break;
        }
        await expectCard("rifle");
    };

    try {
        if (startIndex > 0) {
            //  The home the State action planted: the local player's
            //  group's.
            const local = readLocalPlayer(world);
            const account = local ? readPlayerId(local) : "";
            const own = world
                .query(lanterns)
                .find((each) =>
                    each
                        .get(LanternTrait)
                        ?.group?.get(GroupTrait)
                        ?.members.includes(account),
                );
            const at = own?.get(TransformTrait)?.position;
            if (!at) throw new RunEnd("no home of the player's group stands");
            plot = { x: at.x, z: at.z };
        }
    } catch (error) {
        if (!(error instanceof RunEnd)) throw error;
        return {
            end: error.message,
            seconds: 0,
            ringSeconds: -1,
            cards,
            lowestHealth: 100,
            level: undefined,
            log,
        };
    }
    const playActs = async () => {
        //  Walks are the room's, so the run reads no route on the page;
        //  the line says whether the page built its navmesh all the same.
        const character = me();
        if (character)
            note(
                `the page's navmesh is ${isClientNavMeshSkipped(world, { entity: character }) ? "skipped" : "not skipped"}`,
            );
        //  The ground's key, which a shot's line meets past its target.
        const ground = world.queryFirst(grounds);
        if (ground) note(`the ground is ${dumpKey(world, ground)}`);
        stopBefore(startIndex);
        if (startIndex === 0) await plantAndHold();
        stopBefore(1);
        act = "first-build";
        if (startIndex <= 1) await buildFirst();
        stopBefore(2);
        act = "first-trip";
        if (startIndex <= 2) await takeTheCamp(startIndex <= 1);
        stopBefore(3);
        act = "level-3";
        await riseToThree();
    };
    try {
        //  Raced against the deadline, so an await that never pauses, such
        //  as a key press the page never answers, still ends the run. The
        //  loser's later rejection is dropped.
        const acts = playActs();
        acts.catch(() => undefined);
        await Promise.race([acts, deadline.expire()]);
    } catch (error) {
        if (!(error instanceof RunEnd || error instanceof SessionOutOfTime))
            throw error;
        note(error.message);
        return {
            end: error.message,
            seconds: Math.round(clock()),
            ringSeconds: Math.round(ringSeconds),
            cards,
            lowestHealth: Math.round(lowestHealth),
            level: level(),
            log,
        };
    } finally {
        deadline.stop();
    }
    return {
        end: "level 3",
        seconds: Math.round(clock()),
        ringSeconds: Math.round(ringSeconds),
        cards,
        lowestHealth: Math.round(lowestHealth),
        level: level(),
        log,
    };
};
