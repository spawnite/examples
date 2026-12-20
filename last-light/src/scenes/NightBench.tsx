import { useMemo } from "react";
import {
    CharacterSpawn,
    defineGame,
    Impacts,
    Landscape,
    Particles,
    Views,
    SunDiscSource,
} from "@spawnite/engine";
import { shadeEffects } from "../effects/shadeBursts";
import { shotImpacts } from "../weapons/impactSounds";
import { requireGameMap } from "../lantern/valley";
import { ForestDressing } from "../forest/ForestDressing";
import { ForestGatherTrees } from "../gathering/GatherTrees";
import type { LanternLevel } from "../lantern/lantern";
import { game as exampleGame } from "../game";
import {
    areBenchGaugesOn,
    nightBench,
    placeBenchLanterns,
    readBenchWaveLimit,
    readNightBenchStart,
    readNightDefenders,
} from "../night/bench";
import { readBenchGun } from "../night/benchGun";
import {
    createNightClockProps,
    forestSunLightDirectionPath,
    forestSunPath,
    nightPhases,
} from "../night/clock";
import { ForestDark, forestMoonPaths } from "./forestLooks";
import { FixtureLantern } from "../night/FixtureLantern";
import { Night } from "../night/Night";
import { createNightMask } from "../night/NightViews";
import { bagSlots } from "../inventory/hotbar";

//  A room, `spawnite simulate` and `spawnite play bench` load this file
//  alone, so it exports the game it runs: the example's, with the bench's
//  rule that rings every bell at once.
/** The environment a room or a simulate gives: none on a page. */
const env: Record<string, string | undefined> =
    typeof process === "undefined" ? {} : process.env;
/** Sieges the bench runs at once, `NIGHT_SIEGES`: the loop page's 20
 *  without it. */
const sieges = Number(env.NIGHT_SIEGES ?? 20);
/** The level every lantern stands at, `NIGHT_LEVEL`: 11 without it, so
 *  each night is the top one, waves of 6 to 11 shades for one defender,
 *  which fill the alive cap. */
const level = Number(env.NIGHT_LEVEL ?? 11) as LanternLevel;

export { bot, timeline } from "../night/bench";
export const game = defineGame({
    name: exampleGame.name,
    start: exampleGame.start,
    //  The game's room, so a bench's room seats as many and culls by the
    //  same radius as the game's own.
    room: exampleGame.room,
    //  The game's worlds, so its room holds one as the game's own do and
    //  the saves the game keeps per world have a record to go to.
    worlds: exampleGame.worlds,
    plugins: [
        ...exampleGame.plugins,
        //  `NIGHT_LEVEL` stands the lanterns at a level,
        //  `NIGHT_HOLD_FLAMES=0` lets the shades drain them, and
        //  `NIGHT_DEFEND=1` kills every creature as it comes out, and
        //  `BENCH_GUN` names the gun every bot fires, the revolver where
        //  left out.
        nightBench({
            holdFlames: env.NIGHT_HOLD_FLAMES !== "0",
            defend: env.NIGHT_DEFEND === "1",
            gun: readBenchGun(),
            //  Opened at the bells, every bell waits for the room's
            //  `NIGHT_DEFENDERS` bots to stand at their posts.
            waitForPosts: readNightDefenders(),
            //  `BENCH_GAUGES=0` takes no census and counts no shots, as
            //  its lean timeline reads none.
            gauges: areBenchGaugesOn() ? undefined : false,
            //  `BENCH_WAVE_LIMIT=1` keeps the home waves' time limit.
            nightKnobs: { isWaveLimit: readBenchWaveLimit() },
        }),
    ],
});

/** The bench of sieges: the forest edge opening at dusk, or at the
 *  night's start where `NIGHT_START=night` asks, `NIGHT_SIEGES`
 *  stand-in lanterns 60 m apart inside the line, every bell rung as the
 *  night's window opens. A room's bots walk to a lantern each and defend
 *  it. */
export function NightBench() {
    requireGameMap("forest-edge");
    const mask = useMemo(() => createNightMask(), []);
    return (
        <Landscape
            map="forest-edge"
            sunPath={forestSunPath}
            sunLightDirectionPath={forestSunLightDirectionPath}
            //  The disc stands where the held light comes from.
            sunDiscSource={SunDiscSource.LightDirection}
            moonPath={forestMoonPaths[ForestDark.Ordinary]}
            {...createNightClockProps(readNightBenchStart())}
            dayPhases={nightPhases}
            lightMask={mask}
        >
            <Night />
            {placeBenchLanterns(sieges).map(([x, z]) => (
                <FixtureLantern
                    key={`${x},${z}`}
                    position={[x, 0, z]}
                    level={level}
                />
            ))}
            <CharacterSpawn position={[0, 6, 0]} bagSlots={bagSlots} />
            <ForestDressing />
            <ForestGatherTrees />
            {/* A creature's hit and death and a shot's impact, so the bench
                pays for them. */}
            <Views>
                <Particles effects={shadeEffects} />
            </Views>
            <Impacts surfaces={shotImpacts} />
        </Landscape>
    );
}
