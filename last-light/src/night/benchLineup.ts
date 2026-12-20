import {
    ChaseMode,
    ChaseTrait,
    createQuery,
    cosine,
    measureLength,
    readEach,
    readGameSeconds,
    spawn,
    HealthTrait,
    TargetableTrait,
    setTrait,
    sine,
    destroy,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { DeepShadeTrait } from "../deep/population";
import { ashenSpeeds, runner } from "./table";
import { gameMap, valleySpawn } from "../lantern/valley";
import { readSceneSetting } from "../scenes/sceneTime";
import { readGroundHeight } from "./ground";
import { readLanternLights, type LanternLight } from "./lanterns";
import {
    bandHealth,
    ShadeKind,
    createShadeTraits,
    readShadeScale,
    shadeCapsules,
    ShadeTrait,
} from "./shades";
import { SiegeShadeTrait } from "./siege";

export const shades = createQuery(ShadeTrait, TransformTrait);

/** The siege view's crowd: `count` shades at the siege peak, 52 alive for
 *  eight defenders, and `elites` casters and breakers behind them, standing
 *  in rows down the spawn's view and walking in on the spawn's lantern,
 *  so a page draws and a profile times a siege's creatures in one place
 *  every run. */
export interface ShadeBenchOptions {
    count: number;
    /** Elites before the shades: casters and breakers in turn. */
    elites: number;
    /** Metres ahead of the spawn a still lineup stands, one creature of
     *  each kind across the view, or 0 for none: a watcher and a caster
     *  facing the spawn, a shade side-on, a shade facing away and a
     *  breaker, for a sheet of each body at one distance. */
    lineup: number;
    /** How the lineup moves, read with the rest before anything stands:
     *  the runners among the cost group's eight, and how a runner's group
     *  runs, as `readLineupMoves` reads them. */
    lineupMoves: LineupMoves;
    /** The kind the creature shot list stands at each of `rangeMetres`
     *  from the spawn, or null for none. */
    ranges: RangeKind | null;
    /** Seconds of the room's clock before the crowd stands, so a profile
     *  meets each kind's first creature in play rather than under the
     *  loading screen; 0 stands it at once. */
    afterSeconds: number;
    /** Where the rows start and the way they run, as the scene's spawn
     *  stands and faces. */
    from: { x: number; z: number };
    facing: number;
}

/** The crowd the page's `?shades=` and `?elites=` and the room's
 *  `SCENE_SHADES` and `SCENE_ELITES` name, both alike, since the page and
 *  its room run one game: from the spawn of the map the rules read, the
 *  valley's facing its Pine and the forest edge's down its slope. None
 *  where neither names one. */
export function readShadeBench(): ShadeBenchOptions | undefined {
    const count = readBenchCount("shades", "SCENE_SHADES", 52);
    const elites = readBenchCount("elites", "SCENE_ELITES", 26);
    const lineup = readLineup();
    const ranges = readRangeKind();
    if (count === 0 && elites === 0 && lineup === 0 && ranges === null)
        return undefined;
    const isValley = gameMap === "valley";
    return {
        count,
        elites,
        lineup,
        ranges,
        lineupMoves:
            lineup > 0
                ? readLineupMoves(
                      readSceneSetting("lineupGroup", "SCENE_LINEUP_GROUP")
                          ?.value,
                  )
                : standingLineup,
        afterSeconds: readBenchAfter(),
        ...(readLineupAt() ?? {
            from: isValley
                ? { x: valleySpawn.position[0], z: valleySpawn.position[2] }
                : { x: 0, z: 0 },
            facing: isValley ? valleySpawn.facing : (200 * Math.PI) / 180,
        }),
    };
}

/** The place the rows start from and the way they run where the page's
 *  `?lineupAt=` or the room's `SCENE_LINEUP_AT` names one, as x, z and
 *  degrees, such as the creature shot list's Deep away from the spawn;
 *  null where neither does. */
function readLineupAt(): Pick<ShadeBenchOptions, "from" | "facing"> | null {
    const setting = readSceneSetting("lineupAt", "SCENE_LINEUP_AT");
    if (!setting) return null;
    //  Number("") is 0, so an empty part is refused before it is read.
    const words = setting.value.split(",").map((word) => word.trim());
    const parts = words.map(Number);
    if (
        parts.length !== 3 ||
        words.some((word) => word === "") ||
        !parts.every(Number.isFinite) ||
        Math.abs(parts[2]) > 360
    )
        throw new Error(
            `${setting.name} names where the lineup stands from as x,z,degrees, the degrees within 360, such as ${setting.isAddress ? "?lineupAt=-369.4,-1014.9,90" : "SCENE_LINEUP_AT=-369.4,-1014.9,90"}.`,
        );
    const [x, z, degrees] = parts;
    return { from: { x, z }, facing: (degrees * Math.PI) / 180 };
}

/** A count of the crowd's creatures a setting names, 0 where it names
 *  none, refused past the most the bench stands. */
function readBenchCount(query: string, env: string, example: number) {
    const setting = readSceneSetting(query, env);
    if (!setting) return 0;
    const count = Number(setting.value);
    if (!Number.isInteger(count) || count < 1 || count > mostBenchShades)
        throw new Error(
            `${setting.name} stands a whole number of creatures from 1 to ${mostBenchShades}, the most the herd draws: give one such as ${setting.isAddress ? `?${query}=${example}` : `${env}=${example}`}.`,
        );
    return count;
}

/** The seconds the page's `?benchAfter=` and the room's
 *  `SCENE_BENCH_AFTER` hold the crowd back, 0 where neither names one. */
function readBenchAfter() {
    const setting = readSceneSetting("benchAfter", "SCENE_BENCH_AFTER");
    if (!setting) return 0;
    const seconds = Number(setting.value);
    if (!(seconds >= 0 && seconds <= mostBenchAfter))
        throw new Error(
            `${setting.name} holds the crowd back a number of seconds from 0 to ${mostBenchAfter}: give one such as ${setting.isAddress ? "?benchAfter=40" : "SCENE_BENCH_AFTER=40"}.`,
        );
    return seconds;
}

/** The longest the crowd waits: ten minutes. */
const mostBenchAfter = 600;

/** The lineup's distance the page's `?lineup=` and the room's
 *  `SCENE_LINEUP` name, 0 where neither names one. */
function readLineup() {
    const setting = readSceneSetting("lineup", "SCENE_LINEUP");
    if (!setting) return 0;
    const metres = Number(setting.value);
    if (!(metres >= 3 && metres <= mostLineup))
        throw new Error(
            `${setting.name} stands the lineup a number of metres from 3 to ${mostLineup} ahead of the spawn: give one such as ${setting.isAddress ? "?lineup=25" : "SCENE_LINEUP=25"}.`,
        );
    return metres;
}

/** The farthest the lineup stands: the night's 60 m read. */
const mostLineup = 80;

/** The kinds a player meets at night, as the creature shot list names
 *  them: `SCENE_LINEUP_KIND` and the page's `?lineupKind=`. */
export enum RangeKind {
    Common = "common",
    FlameBiter = "flame-biter",
    Runner = "runner",
    Thrower = "thrower",
    Heavy = "heavy",
    Watcher = "watcher",
}

/** Metres from the spawn the ranges lineup stands its kind at: the shot
 *  list's near, middle and far frames. */
export const rangeMetres = [3, 10, 25] as const;

/** Radians off the spawn's line each of `rangeMetres` stands, at least 60
 *  degrees apart, past half a 16:9 frame's width at the play camera's
 *  field of view, so the camera turned on one leaves the other two out.
 *  The far one stands at 160 degrees, on the valley's open ground before
 *  the camp's wall, where no trunk stands between it and the camera. */
const rangeBearings = [0, Math.PI / 3, (8 * Math.PI) / 9] as const;

/** The kind `SCENE_LINEUP_KIND` names, or null where none is named. It
 *  stands the ranges lineup alone, so it refuses a lineup or a group
 *  beside it, which it would leave unread. */
function readRangeKind(): RangeKind | null {
    const setting = readSceneSetting("lineupKind", "SCENE_LINEUP_KIND");
    if (!setting) return null;
    const kinds: readonly string[] = Object.values(RangeKind);
    if (!kinds.includes(setting.value))
        throw new Error(
            `${setting.name} names a kind the ranges lineup stands: one of ${kinds.join(", ")}, such as ${setting.isAddress ? "?lineupKind=common" : "SCENE_LINEUP_KIND=common"}.`,
        );
    for (const [query, env] of [
        ["lineup", "SCENE_LINEUP"],
        ["lineupGroup", "SCENE_LINEUP_GROUP"],
    ] as const) {
        const beside = readSceneSetting(query, env);
        if (beside)
            throw new Error(
                `${setting.name} stands the ranges lineup alone at ${rangeMetres.join(", ")} m: leave out ${beside.name}, or give ${setting.isAddress ? "?lineupKind" : "SCENE_LINEUP_KIND"} on its own.`,
            );
    }
    return setting.value as RangeKind;
}

/** Where one of the ranges lineup stands: its metres from the spawn, its
 *  place, and its turn, facing the spawn. */
export interface RangePlace {
    metres: number;
    x: number;
    z: number;
    turn: number;
}

/** The ranges lineup's places from `from`, the spawn, facing `facing`:
 *  each of `rangeMetres` on its own bearing, turned to face the spawn. */
export function placeRanges(
    from: Pick<RangePlace, "x" | "z">,
    facing: number,
): RangePlace[] {
    return rangeMetres.map((metres, index) => {
        const angle = facing + rangeBearings[index];
        return {
            metres,
            x: from.x - sine(angle) * metres,
            z: from.z - cosine(angle) * metres,
            turn: angle + Math.PI,
        };
    });
}

/** The lineup's kinds across the view, each with its turn from facing the
 *  spawn, in radians: a watcher, a caster, a shade side-on, a shade
 *  facing away and a breaker. */
const lineupKinds: readonly [ShadeKind, number][] = [
    [ShadeKind.Watcher, 0],
    [ShadeKind.Caster, 0],
    [ShadeKind.Shade, Math.PI / 2],
    [ShadeKind.Shade, Math.PI],
    [ShadeKind.Breaker, 0],
];
/** The Ashen's stills' group instead, on a room's `SCENE_LINEUP_GROUP=1`:
 *  one facing the spawn, one side-on, and two more for a group. */
const ashenGroup: readonly [ShadeKind, number][] = [
    [ShadeKind.Shade, 0],
    [ShadeKind.Shade, Math.PI / 2],
    [ShadeKind.Shade, 0.4],
    [ShadeKind.Shade, -0.5],
];
/** The runner's stills' group instead, on a room's
 *  `SCENE_LINEUP_GROUP=runner`: a runner beside three commons, all facing
 *  the spawn, the runner second from the right. */
const runnerGroup: readonly [ShadeKind, number][] = [
    [ShadeKind.Shade, 0],
    [ShadeKind.Shade, 0],
    [ShadeKind.Shade, 0.3],
    [ShadeKind.Shade, -0.3],
];
const runnerAt = 1;
/** The runners' cost group instead, on `SCENE_LINEUP_GROUP=runners`: eight
 *  in a file of lanes, the first `SCENE_LINEUP_RUNNERS` of them runners, 4
 *  by default, the rest commons. */
const costGroupSize = 8;
/** Degrees to the left of the spawn's line each of the runner's group
 *  stands, so each keeps its place on the screen at every distance, on
 *  the forest edge's open slope. */
const runnerAngles = [14, 5, -5, -14];

/** Which lineup stands: one creature of each kind, the Ashen's kinds on
 *  `SCENE_LINEUP_GROUP=1`, the runner beside three commons on `runner`,
 *  or the runners' cost group of eight on `runners`. */
export enum LineupGroup {
    Plain = "plain",
    Ashen = "ashen",
    Runner = "runner",
    Runners = "runners",
}

/** How a runner's group runs: across the view on `SCENE_LINEUP_RUN=1`, at
 *  the spawn on `in`, or back and forth on `loop`. */
export enum LineupRun {
    Across = "across",
    In = "in",
    Loop = "loop",
}

/** The lineup and how it moves, read once: its group, the runners among
 *  the cost group's eight, and its run. JSON, as a plugin's options are. */
export interface LineupMoves {
    group: LineupGroup;
    costRunners: number;
    run: LineupRun | null;
}

/** The plain lineup, standing: what a bench with no lineup carries. */
export const standingLineup: LineupMoves = {
    group: LineupGroup.Plain,
    costRunners: 0,
    run: null,
};

/** The groups `SCENE_LINEUP_GROUP` names. A name it does not know stands
 *  the plain lineup, as every lineup setting before the groups did. */
const lineupGroups: ReadonlyMap<string, LineupGroup> = new Map([
    ["1", LineupGroup.Ashen],
    ["runner", LineupGroup.Runner],
    ["runners", LineupGroup.Runners],
]);

/** How the lineup of `group`, a room's `SCENE_LINEUP_GROUP`, moves: the
 *  runners among the cost group's eight and how a runner's group runs,
 *  each refused where the group has none, so a setting never goes unread.
 *  Read with the crowd's settings where a lineup stands, so a game with
 *  none never reads them and a wrong one stands nothing. */
export function readLineupMoves(setting: string | undefined): LineupMoves {
    const group =
        (setting === undefined ? undefined : lineupGroups.get(setting)) ??
        LineupGroup.Plain;
    const isCost = group === LineupGroup.Runners;
    const isRunner = isCost || group === LineupGroup.Runner;
    const runners = readSceneSetting("lineupRunners", "SCENE_LINEUP_RUNNERS");
    if (runners && !isCost)
        throw new Error(
            `${runners.name} counts the runners of the cost group alone: give it beside ${runners.isAddress ? "?lineupGroup=runners" : "SCENE_LINEUP_GROUP=runners"}, or leave it out.`,
        );
    const run = readSceneSetting("lineupRun", "SCENE_LINEUP_RUN");
    if (run && run.value !== "0" && !isRunner)
        throw new Error(
            `${run.name} moves a runner's group alone: give it beside ${run.isAddress ? "?lineupGroup=runner" : "SCENE_LINEUP_GROUP=runner"} or runners, or leave it out.`,
        );
    return {
        group,
        costRunners: isCost ? readCostRunners() : 0,
        run: isRunner ? readLineupRun(isCost) : null,
    };
}

/** The runners among the cost group's eight, from `SCENE_LINEUP_RUNNERS`,
 *  4 where it names none. */
export function readCostRunners() {
    const setting = readSceneSetting("lineupRunners", "SCENE_LINEUP_RUNNERS");
    if (!setting) return 4;
    const runners = setting.value.trim() === "" ? NaN : Number(setting.value);
    if (!Number.isInteger(runners) || runners < 0 || runners > costGroupSize)
        throw new Error(
            `${setting.name} names how many of the eight are runners, a whole number from 0 to ${costGroupSize}: give one such as ${setting.isAddress ? "?lineupRunners=4" : "SCENE_LINEUP_RUNNERS=4"}.`,
        );
    return runners;
}

/** How the runner's groups move, from `SCENE_LINEUP_RUN`: undefined or
 *  "0" to stand, "1" across the view, "in" at the spawn, "loop" back and
 *  forth; the cost group, `isCost`, stands or loops. */
function readLineupRun(isCost: boolean): LineupRun | null {
    const setting = readSceneSetting("lineupRun", "SCENE_LINEUP_RUN");
    const run = setting?.value;
    if (run === undefined || run === "0") return null;
    const known = (isCost ? costRuns : lineupRuns).get(run);
    if (!known)
        throw new Error(
            `${setting?.name} moves ${isCost ? "the cost group with loop alone" : "the runner's group with 1, in or loop"}, or stands it with 0: give one such as ${setting?.isAddress ? "?lineupRun=loop" : "SCENE_LINEUP_RUN=loop"}.`,
        );
    return known;
}
/** The runs `SCENE_LINEUP_RUN` names for the runner's group, and the one
 *  the cost group takes. */
const lineupRuns: ReadonlyMap<string, LineupRun> = new Map([
    ["1", LineupRun.Across],
    ["in", LineupRun.In],
    ["loop", LineupRun.Loop],
]);
const costRuns: ReadonlyMap<string, LineupRun> = new Map([
    ["loop", LineupRun.Loop],
]);

/** Metres ahead of the spawn the group running in runs to. */
const lineupRunInTo = 2;
/** Metres each side of the spawn's line a looping lane reaches, the
 *  metres between two lanes, and the metres from a lane's end it turns
 *  at, past its chase's reach. */
const loopReach = 12;
const loopLane = 1.5;
const loopTurn = 2.5;

/** One looping creature, the ends of its lane and the end it runs to. */
export interface Looper {
    creature: Entity;
    ends: [Entity, Entity];
    at: number;
}

/** Each world's looping creatures, so two rooms in one process never turn
 *  each other's. */
const loopersByWorld = new WeakMap<World, Looper[]>();

/** Keeps `looper` among `world`'s looping creatures. */
export function keepLooper(world: World, looper: Looper) {
    const loopers = loopersByWorld.get(world) ?? [];
    loopersByWorld.set(world, loopers);
    loopers.push(looper);
}

/** Turns each looping creature of the step's world that reached its lane's
 *  end to the other, and forgets one that is gone with its lane's ends. */
export function turnLoopers(step: AuthoritativeStep) {
    const loopers = loopersByWorld.get(step.world);
    if (!loopers) return;
    for (let index = loopers.length - 1; index >= 0; index--) {
        const looper = loopers[index];
        const { creature, ends } = looper;
        if (!creature.isAlive()) {
            for (const end of ends) if (end.isAlive()) destroy(step, end);
            loopers.splice(index, 1);
            continue;
        }
        const chase = creature.get(ChaseTrait);
        const at = creature.get(TransformTrait)?.position;
        const end = ends[looper.at].isAlive()
            ? ends[looper.at].get(TransformTrait)?.position
            : undefined;
        if (!chase || !at || !end) continue;
        if (measureLength(at.x - end.x, at.z - end.z) > loopTurn) continue;
        looper.at = 1 - looper.at;
        setTrait(step, creature, ChaseTrait, {
            ...chase,
            target: ends[looper.at],
        });
    }
}
/** Metres left of the spawn's line the running group starts, and right of
 *  it the point it runs to. */
const lineupRunFrom = 14;
const lineupRunTo = 30;
/** Metres between two of the lineup. */
const lineupAcross = 3.5;
/** Metres to the left of the spawn's line each Ashen of the stills stands:
 *  the facing one 1.2 m right of the line and the group further right, so
 *  a keeper standing left of them leaves the right half of the frame to
 *  them. */
const ashenAcross = [-1.2, -2.8, -4.2, -5.8];

/** The most shades the bench stands: the herd's draw holds 256. */
const mostBenchShades = 256;

/** Shades a row of the crowd holds, and the metres between two, and
 *  between two rows: a pack's spacing, which a siege's lanes keep. */
const benchRow = 8;
const benchAcross = 1.8;
const benchDeep = 2.6;
/** Metres ahead of the spawn the first row stands. */
const benchAhead = 12;
/** Elites a row holds, and the metres between two and between two rows:
 *  room for a breaker's 1.9 m breadth, its 3.9 m length a little over a
 *  row's depth, as a pack crowds. The first row stands 6 m ahead, on
 *  the crest the spawn's camera sees, and the rows run past the light's
 *  rim, so some stand in light and some in the dark. */
const eliteRow = 6;
const eliteAhead = 6;
const eliteAcross = 2.6;
const eliteDeep = 3.2;
/** The kinds the elites stand as, in turn. A watcher
 *  would not stand still, since the night holds every watcher at its
 *  lantern's edge, and the lantern's own watchers stand there anyway. */
const eliteKinds = [ShadeKind.Caster, ShadeKind.Breaker];

/** Whether the crowd already stands: a shade of any kind but a watcher,
 *  which gathers on its own at every lit lantern a player stands near,
 *  and outside the Deep, whose creatures and camp guards the valley
 *  stands on its own. */
export function isCrowdStood(world: World) {
    let isStood = false;
    readEach(world, shades, ([shade], entity) => {
        if (shade.kind !== ShadeKind.Watcher && !entity.has(DeepShadeTrait))
            isStood = true;
    });
    return isStood;
}

/** Spawns the crowd once the lanterns stand, ahead of the spawn and
 *  facing it, each chasing the nearest lantern to its rim. */
export function standShades(
    step: AuthoritativeStep,
    options: ShadeBenchOptions,
) {
    const world = step.world;
    if (readGameSeconds(step) < options.afterSeconds) return;
    turnLoopers(step);
    //  The ranges lineup stands alone, once a world, still and draining
    //  nothing: once and not by the crowd's check, since a watcher never
    //  marks the crowd stood and a lineup of watchers would stand again
    //  every step.
    if (options.ranges) {
        if (!rangesStood.has(world)) {
            rangesStood.add(world);
            standRanges(step, options, options.ranges);
        }
        return;
    }
    if (isCrowdStood(world)) return;
    const lanterns = readLanternLights(world);
    const { from, count, elites, lineup } = options;
    const nearest = [...lanterns].sort(
        (a, b) =>
            measureLength(a.x - from.x, a.z - from.z) -
            measureLength(b.x - from.x, b.z - from.z),
    )[0];
    //  A lineup alone stands still and drains nothing, so it needs no
    //  lantern, as on the valley's spawn, where none stands until a player
    //  plants. Beside a crowd it waits for one, so it never stands first and
    //  holds the crowd back.
    if (!nearest) {
        if (lineup > 0 && count === 0 && elites === 0)
            standLineup(step, options, null);
        return;
    }
    for (let index = 0; index < count; index++)
        standCreature(step, options, nearest, {
            kind: ShadeKind.Shade,
            index,
            row: benchRow,
            across: benchAcross,
            deep: benchDeep,
            ahead: benchAhead,
            reach: nearest.radius + shadeCapsules[ShadeKind.Shade].radius + 1,
        });
    for (let index = 0; index < elites; index++)
        standCreature(step, options, nearest, {
            kind: eliteKinds[index % eliteKinds.length],
            index,
            row: eliteRow,
            across: eliteAcross,
            deep: eliteDeep,
            ahead: eliteAhead,
            reach: standReach,
        });
    if (lineup > 0) standLineup(step, options, nearest);
}

/** The worlds whose ranges lineup stood, so two rooms in one process
 *  each stand their own. */
const rangesStood = new WeakSet<World>();

/** The ranges lineup: one creature of `kind` at each of `rangeMetres`
 *  from the spawn, as `placeRanges` places them, still and facing it, for
 *  the creature shot list. */
function standRanges(
    step: AuthoritativeStep,
    { from, facing }: Pick<ShadeBenchOptions, "from" | "facing">,
    kind: RangeKind,
) {
    const shadeKind = rangeShadeKinds[kind];
    const isRunner = kind === RangeKind.Runner;
    const isFlameBiter = kind === RangeKind.FlameBiter;
    const health = crowdHealth[shadeKind];
    for (const { x, z, turn } of placeRanges(from, facing))
        spawn(step, {
            position: [x, readGroundHeight(step.world, x, z), z],
            rotation: [0, turn, 0],
            scale: isRunner ? runner.scale : readShadeScale(shadeKind),
            traits: [
                ...createShadeTraits(shadeKind, null, 1, { isRunner }),
                //  A flame-biter is a siege's common that burns green; it
                //  stands in no siege, as a page's copy holds none.
                ...(isFlameBiter
                    ? [SiegeShadeTrait({ isFlameBiter: true })]
                    : []),
                ...(health > 0
                    ? [HealthTrait({ current: health, maximum: health })]
                    : []),
                TargetableTrait,
            ],
        });
}

/** The night's kind each of the ranges lineup's kinds stands as. */
const rangeShadeKinds: Readonly<Record<RangeKind, ShadeKind>> = {
    [RangeKind.Common]: ShadeKind.Shade,
    [RangeKind.FlameBiter]: ShadeKind.Shade,
    [RangeKind.Runner]: ShadeKind.Shade,
    [RangeKind.Thrower]: ShadeKind.Caster,
    [RangeKind.Heavy]: ShadeKind.Breaker,
    [RangeKind.Watcher]: ShadeKind.Watcher,
};

/** The still lineup: each kind at `options.lineup` metres ahead of the
 *  spawn, across its view, turned as `lineupKinds` says, with no chase,
 *  so it stands as placed. */
function standLineup(
    step: AuthoritativeStep,
    { from, facing, lineup, lineupMoves }: ShadeBenchOptions,
    lantern: LanternLight | null,
) {
    const aheadX = -sine(facing);
    const aheadZ = -cosine(facing);
    const { group, costRunners, run } = lineupMoves;
    const isAshenGroup = group === LineupGroup.Ashen;
    const isCostGroup = group === LineupGroup.Runners;
    const isRunnerGroup = group === LineupGroup.Runner || isCostGroup;
    //  Across the spawn's view on `SCENE_LINEUP_RUN=1`, from the view's
    //  left to a point 30 m to its right; straight at the spawn on `in`,
    //  so the camera meets the runner head on with its trail behind it;
    //  back and forth in a lane each on `loop`, so a profile's whole
    //  recording sees their trails stream.
    const isLineupRunning = run === LineupRun.Across;
    const isLineupRunningIn = run === LineupRun.In;
    if (isCostGroup || (run === LineupRun.Loop && isRunnerGroup)) {
        loopLineup(step, { from, facing, lineup }, lantern, {
            isCostGroup,
            costRunners,
            isLooping: run === LineupRun.Loop,
        });
        return;
    }
    const kinds = isAshenGroup
        ? ashenGroup
        : isRunnerGroup
          ? runnerGroup
          : lineupKinds;
    //  The point the running group runs to, an entity of no trait but its
    //  place, since a chase follows an entity.
    const goalAcross = isLineupRunningIn ? 0 : -lineupRunTo;
    const goalAhead = isLineupRunningIn ? lineupRunInTo : lineup;
    const goalX = from.x + aheadX * goalAhead + aheadZ * goalAcross;
    const goalZ = from.z + aheadZ * goalAhead - aheadX * goalAcross;
    const goal =
        isLineupRunning || isLineupRunningIn
            ? spawn(step, {
                  position: [
                      goalX,
                      readGroundHeight(step.world, goalX, goalZ),
                      goalZ,
                  ],
                  traits: [],
              })
            : null;
    kinds.forEach(([kind, turn], index) => {
        const isRunner = isRunnerGroup && index === runnerAt;
        const across = isAshenGroup
            ? ashenAcross[index]
            : isLineupRunning
              ? lineupRunFrom + (index % 2) * 1.6
              : isRunnerGroup
                ? Math.tan((runnerAngles[index] * Math.PI) / 180) * lineup
                : (index - (kinds.length - 1) / 2) * lineupAcross;
        //  The running group runs in a loose file, a body's length apart.
        const ahead = lineup + (isLineupRunning ? (index - 1.5) * 1.8 : 0);
        const x = from.x + aheadX * ahead + aheadZ * across;
        const z = from.z + aheadZ * ahead - aheadX * across;
        const health = crowdHealth[kind];
        spawn(step, {
            position: [x, readGroundHeight(step.world, x, z), z],
            //  Facing the spawn is the spawn's own facing turned half round.
            rotation: [0, facing + Math.PI + turn, 0],
            scale: readShadeScale(kind),
            traits: [
                ...createShadeTraits(kind, lantern?.entity ?? null, 1, {
                    isRunner,
                }),
                ...(goal
                    ? [
                          ChaseTrait({
                              speed: isRunner
                                  ? runner.speed
                                  : ashenSpeeds.common,
                              reach: 1,
                              target: goal,
                              mode: ChaseMode.Direct,
                              orientToMovement: true,
                          }),
                      ]
                    : []),
                ...(health > 0
                    ? [HealthTrait({ current: health, maximum: health })]
                    : []),
                TargetableTrait,
            ],
        });
    });
}

/** The lineup in lanes: each of the group in a lane of its own across the
 *  view, `options.lineup` metres ahead of the spawn and on, at the lane's
 *  end, and where it loops chasing the other. */
function loopLineup(
    step: AuthoritativeStep,
    {
        from,
        facing,
        lineup,
    }: Pick<ShadeBenchOptions, "from" | "facing" | "lineup">,
    lantern: LanternLight | null,
    {
        isCostGroup,
        costRunners,
        isLooping,
    }: { isCostGroup: boolean; costRunners: number; isLooping: boolean },
) {
    const aheadX = -sine(facing);
    const aheadZ = -cosine(facing);
    const count = isCostGroup ? costGroupSize : runnerGroup.length;
    const placeAt = (ahead: number, across: number) => {
        const x = from.x + aheadX * ahead + aheadZ * across;
        const z = from.z + aheadZ * ahead - aheadX * across;
        return [x, readGroundHeight(step.world, x, z), z] as [
            number,
            number,
            number,
        ];
    };
    for (let index = 0; index < count; index++) {
        const isRunner = isCostGroup ? index < costRunners : index === runnerAt;
        const ahead = lineup + index * loopLane;
        const ends: [Entity, Entity] | null = isLooping
            ? [
                  spawn(step, {
                      position: placeAt(ahead, -loopReach),
                      traits: [],
                  }),
                  spawn(step, {
                      position: placeAt(ahead, loopReach),
                      traits: [],
                  }),
              ]
            : null;
        const health = crowdHealth[ShadeKind.Shade];
        const creature = spawn(step, {
            position: placeAt(ahead, loopReach - (index % 2) * 3),
            rotation: [0, facing + Math.PI, 0],
            scale: readShadeScale(ShadeKind.Shade),
            traits: [
                ...createShadeTraits(
                    ShadeKind.Shade,
                    lantern?.entity ?? null,
                    1,
                    { isRunner },
                ),
                ...(ends
                    ? [
                          ChaseTrait({
                              speed: ashenSpeeds.common,
                              reach: 1,
                              target: ends[0],
                              //  By its route, round the trunks a straight
                              //  line runs into.
                              mode: ChaseMode.Route,
                              orientToMovement: true,
                          }),
                      ]
                    : []),
                ...(health > 0
                    ? [HealthTrait({ current: health, maximum: health })]
                    : []),
                TargetableTrait,
            ],
        });
        if (ends) keepLooper(step.world, { creature, ends, at: 0 });
    }
}

/** Where one creature of the crowd stands in its rows, and what it is. */
interface CrowdPlace {
    kind: ShadeKind;
    index: number;
    /** Creatures a row holds, the metres between two and between two
     *  rows, and the metres ahead of the spawn the first row stands. */
    row: number;
    across: number;
    deep: number;
    ahead: number;
    /** Metres from the lantern its chase stops at. */
    reach: number;
}

/** A chase's reach past any lantern's light, so an elite stands where it
 *  spawns, as a rim's watchers and casters stand. */
const standReach = 1000;

/** Spawns one creature of the crowd at its place in its rows, chasing
 *  `lantern` to its rim. */
function standCreature(
    step: AuthoritativeStep,
    { from, facing }: ShadeBenchOptions,
    lantern: LanternLight,
    place: CrowdPlace,
) {
    const world = step.world;
    //  A facing turns the engine's forward, -z, about the upright.
    const aheadX = -sine(facing);
    const aheadZ = -cosine(facing);
    const row = Math.floor(place.index / place.row);
    const across =
        ((place.index % place.row) - (place.row - 1) / 2) * place.across;
    //  Every other row shifted half a place, as a pack spreads.
    const shift = (row % 2) * place.across * 0.5;
    const ahead = place.ahead + row * place.deep;
    const x = from.x + aheadX * ahead + aheadZ * (across + shift);
    const z = from.z + aheadZ * ahead - aheadX * (across + shift);
    const health = crowdHealth[place.kind];
    spawn(step, {
        position: [x, readGroundHeight(world, x, z), z],
        scale: readShadeScale(place.kind),
        traits: [
            ...createShadeTraits(place.kind, lantern.entity),
            ChaseTrait({
                speed: ashenSpeeds.common,
                reach: place.reach,
                target: lantern.entity,
                mode: ChaseMode.Route,
                orientToMovement: true,
            }),
            HealthTrait({ current: health, maximum: health }),
            TargetableTrait,
        ],
    });
}

/** Each kind's health in the crowd: band 2's, and none for a watcher,
 *  which a hit folds back into the dark. */
const crowdHealth: Readonly<Record<ShadeKind, number>> = {
    [ShadeKind.Shade]: 30,
    [ShadeKind.Watcher]: 0,
    [ShadeKind.Caster]: bandHealth[2].caster,
    [ShadeKind.Breaker]: bandHealth[2].breaker,
    [ShadeKind.Guardian]: bandHealth[2].guardian,
    [ShadeKind.Warden]: bandHealth[2].warden,
};
