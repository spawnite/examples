import {
    createQuery,
    destroy,
    readEach,
    readGameSecondsAfter,
    readPlayerId,
    findCharacter,
    readUnixSeconds,
    setTrait,
    teleport,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { NightPhase, readNightClock } from "../night/clock";
import { readLanternLights, ringBell } from "../night/lanterns";
import { isInCircle } from "../night/list";
import { isPineHoldingBells } from "../night/pineHold";
import { readBellClock, readBellNight } from "../night/night.plugin";
import {
    callSiege,
    destroySiege,
    destroySiegeCreatures,
    findSiege,
    isDefender,
    isRunning,
    readHelpedNight,
    readSiegeClock,
    SiegeStage,
    SiegeTrait,
} from "../night/siege";
import {
    LanternTrait,
    readLanternLight,
    resumeFuelClock,
} from "../lantern/lantern";
import { nightBackstopSeconds, waveLimit } from "../night/table";
import { NightRole } from "../night/record";
import { spawnLantern } from "../lantern/lanterns.plugin";
import { findPlayerGroup } from "../group/group";
import { foundGroup } from "../group/membership";
import { PlaytestRefusal } from "./playtest";

//  The ward night on call, for a creator's playtest:
//  the bell rung through the game's own siege start, and a wave brought
//  on. Each acts on the sender's home alone.

const sieges = createQuery(SiegeTrait);

/** The night of `home` that is under way, or null. */
export function findRunningNight(world: World, home: Entity): Entity | null {
    let found: Entity | null = null;
    readEach(world, sieges, ([record], siege) => {
        if (record.lantern === home && isRunning(siege)) found = siege;
    });
    return found;
}

/** Rings `home`'s bell for the bell's night, as the bench's bell does: the
 *  night's siege start calls it at the nightfall, the planter's stake and
 *  sparks choosing a rising or a repeat night. A night of tonight that
 *  ended and settled goes first, as the dawn takes it, so the bell rings
 *  again after a held night; one the siege start already called, still
 *  before its first wave, is this bell's own. A home whose planter stands
 *  outside the circle starts none. Answers why not, or null. */
export function ringHomeBell(
    step: AuthoritativeStep,
    home: Entity,
):
    | PlaytestRefusal.HomeDark
    | PlaytestRefusal.BellShut
    | PlaytestRefusal.PineHoldsBells
    | PlaytestRefusal.AlreadyRung
    | PlaytestRefusal.PlanterAway
    | null {
    const world = step.world;
    if (!readLanternLight(world, home)?.isLit) return PlaytestRefusal.HomeDark;
    //  The siege start lists the planter wherever they stand, so a planter
    //  away is refused here, before the page moves the clock for the shut
    //  window or the night that stood here goes.
    const light = readLanternLights(step).find(({ entity }) => entity === home);
    if (
        !light ||
        (light.planter !== "" && !isInCircle(world, light, light.planter))
    )
        return PlaytestRefusal.PlanterAway;
    const night = readBellNight(world);
    const clock = readBellClock(world);
    //  The night's own window alone, a ward night's dusk too: the siege
    //  start calls a rung bell at the nightfall, so the night stands now.
    if (
        night === undefined ||
        !clock?.isBellOpen ||
        clock.phase !== NightPhase.Night
    )
        return PlaytestRefusal.BellShut;
    const siege = findSiege(world, home, night);
    const record = siege?.get(SiegeTrait);
    if (siege && record) {
        if (isRunning(siege))
            return record.stage === SiegeStage.Ready
                ? null
                : PlaytestRefusal.AlreadyRung;
        //  Its settlement pays it on the step it ends: wait for that.
        if (!record.isSettled) return PlaytestRefusal.AlreadyRung;
    }
    //  The tools keep the rule a player's ring keeps.
    if (isPineHoldingBells(world)) return PlaytestRefusal.PineHoldsBells;
    if (siege) destroySiege(step, siege);
    ringBell(step, home, night);
    return null;
}

/** Seconds from the press to the end of the wave's time limit, so its
 *  countdown shows 5 s after it. */
const shownTimerSeconds = waveLimit.shownSeconds + 5;

/** Brings the time limit of `siege`'s wave under way to
 *  `shownTimerSeconds` from now, whether or not its room keeps a limit,
 *  so the countdown and a loss to it can be checked in seconds. Answers
 *  why not, or null. */
export function showWaveTimer(
    step: AuthoritativeStep,
    siege: Entity,
): PlaytestRefusal.NoWave | null {
    const record = siege.get(SiegeTrait);
    if (record?.stage !== SiegeStage.Wave) return PlaytestRefusal.NoWave;
    setTrait(step, siege, SiegeTrait, {
        ...record,
        waveEndsAtSeconds: readGameSecondsAfter(step, shownTimerSeconds),
    });
    return null;
}

/** Brings on `siege`'s next wave now: a ready or a gap ends at once, and a
 *  wave under way comes apart into a gap that ends at once. A ward night
 *  waits for the nightfall, which no press moves. Answers why not, or
 *  null. */
export function openNextWave(
    step: AuthoritativeStep,
    siege: Entity,
):
    | PlaytestRefusal.NoNight
    | PlaytestRefusal.LastWave
    | PlaytestRefusal.BeforeNightfall
    | null {
    const record = siege.get(SiegeTrait);
    if (!record) return PlaytestRefusal.NoNight;
    //  As the siege's own advance holds a ward night's lead, on the
    //  night's own clock, a first bell's dusk included.
    const clock = readNightClock(step.world);
    if (
        record.stage === SiegeStage.Ready &&
        clock &&
        readSiegeClock(step, record, clock).phase === NightPhase.Dusk
    )
        return PlaytestRefusal.BeforeNightfall;
    if (record.stage === SiegeStage.Wave) {
        if (record.wave >= record.waves) return PlaytestRefusal.LastWave;
        destroySiegeCreatures(step, siege);
        setTrait(step, siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Gap,
            wavesCleared: record.wave,
            shadesLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            stageEndAtSeconds: readGameSecondsAfter(step, 0),
        });
        return null;
    }
    setTrait(step, siege, SiegeTrait, {
        ...record,
        stageEndAtSeconds: readGameSecondsAfter(step, 0),
    });
    return null;
}

/** The account of the neighbour whose night a playtest helps: no player's,
 *  so the creator stands outside its group. */
export const playtestNeighbour = "playtest-neighbour";

/** The level of the neighbour's night: the start revolver's, so a refit
 *  in the creator's hand is held to it. */
export const helpedNightLevel = 2;

const lanterns = createQuery(LanternTrait);

/** The neighbour's home, planted by an earlier help, or null. */
function findNeighbourHome(world: World): Entity | null {
    let found: Entity | null = null;
    readEach(world, lanterns, ([record], lantern) => {
        if (record.planter === playtestNeighbour) found = lantern;
    });
    return found;
}

/** Stands the neighbour's home at `x`, `y`, `z` with no night rung, for
 *  a look at another group's land beside the creator, such as the plant
 *  tool's sign; one standing elsewhere moves there. Refused while a night
 *  of its runs. */
export function standNeighbourHome(
    step: AuthoritativeStep,
    x: number,
    y: number,
    z: number,
): PlaytestRefusal.NightUnderWay | null {
    const world = step.world;
    const nowSeconds = readUnixSeconds(step);
    const old = findNeighbourHome(world);
    const night = readBellNight(world);
    const siege = old && night !== undefined && findSiege(world, old, night);
    if (siege && isRunning(siege)) return PlaytestRefusal.NightUnderWay;
    if (old) destroy(step, old);
    spawnLantern(step, {
        group:
            findPlayerGroup(world, playtestNeighbour) ??
            foundGroup(
                step,
                { player: playtestNeighbour, name: "Neighbour" },
                nowSeconds,
            ),
        planter: playtestNeighbour,
        position: [x, y, z],
        nowSeconds,
    });
    return null;
}

/** Takes the neighbour's home off the map, with no packed lantern left:
 *  answers whether one stood. Refused while a night of its runs. */
export function clearNeighbourHome(
    step: AuthoritativeStep,
): PlaytestRefusal.NightUnderWay | boolean {
    const world = step.world;
    const old = findNeighbourHome(world);
    if (!old) return false;
    const night = readBellNight(world);
    const siege = night !== undefined && findSiege(world, old, night);
    if (siege && isRunning(siege)) return PlaytestRefusal.NightUnderWay;
    destroy(step, old);
    return true;
}

/** Stands a neighbour's home at `x`, `z`, or the one an earlier help
 *  planted, rings its night open at `helpedNightLevel` for the bell's
 *  night, enrols `player` on it as a helper through the night's own siege
 *  start and enrolment, and stands the player at its post. The home and
 *  its group stay in the world for the next help. Answers why not, or
 *  null. */
export function helpNeighbourNight(
    step: AuthoritativeStep,
    player: PlayerEntity,
    x: number,
    y: number,
    z: number,
):
    | PlaytestRefusal.BellShut
    | PlaytestRefusal.PineHoldsBells
    | PlaytestRefusal.HelpingAlready
    | PlaytestRefusal.NightUnderWay
    | null {
    const world = step.world;
    const account = readPlayerId(player);
    if (readHelpedNight(world, account) !== null)
        return PlaytestRefusal.HelpingAlready;
    const night = readBellNight(world);
    const clock = readBellClock(world);
    if (night === undefined || clock?.phase !== NightPhase.Night)
        return PlaytestRefusal.BellShut;
    if (isPineHoldingBells(world)) return PlaytestRefusal.PineHoldsBells;
    const nowSeconds = readUnixSeconds(step);
    const home =
        findNeighbourHome(world) ??
        spawnLantern(step, {
            group:
                findPlayerGroup(world, playtestNeighbour) ??
                foundGroup(
                    step,
                    { player: playtestNeighbour, name: "Neighbour" },
                    nowSeconds,
                ),
            planter: playtestNeighbour,
            position: [x, y, z],
            nowSeconds,
        });
    const light = readLanternLights(step).find(({ entity }) => entity === home);
    if (!light) return PlaytestRefusal.BellShut;
    //  A night that ended, or whose list the creator is not on, goes, so
    //  the creator always helps a night rung for them.
    const old = findSiege(world, home, night);
    if (old && !(isRunning(old) && isDefender(old, account))) {
        //  Its night ends here, so its tank's clock runs again.
        resumeFuelClock(step, home, nowSeconds, nightBackstopSeconds);
        destroySiegeCreatures(step, old);
        destroySiege(step, old);
    }
    const siege =
        (old?.isAlive() ? old : null) ??
        callSiege(step, light, {
            night,
            level: helpedNightLevel,
            stake: {},
            staker: "fixture",
            list: [{ account, role: NightRole.Helper }],
            isOpen: true,
        });
    if (!siege) return PlaytestRefusal.NightUnderWay;
    //  At the post of a home an earlier help planted, wherever it stands.
    const character = findCharacter(world, player);
    if (character)
        teleport(step, character, {
            position: new Vector3(light.x + 1.5, light.y, light.z),
        });
    return null;
}
