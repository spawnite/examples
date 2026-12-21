import { useFrame } from "@react-three/fiber";
import {
    findEntityWorld,
    Sound,
    useQuery,
    useTrait,
    useWorld,
    type Entity,
    type SoundHandle,
} from "@spawnite/engine";
import { readInput } from "@spawnite/engine/core";
import {
    startTransition,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { CarTrait } from "../../car/car";
import { driving } from "../../car/inputs";
import {
    carReach,
    engineFiles,
    engineStart,
    playThruster,
    thrusterFiles,
} from "../../sound/courtSounds";
import { engineLevel, otherCarLevel } from "../../sound/cues";
import {
    createEngineSound,
    engineLoops,
    readBoostEdge,
    readBoostVolume,
    readEngineDetune,
    readEngineGains,
    readEnginePedal,
    readEnginePitches,
    readFiring,
    readHeardEngineLoops,
    readLiftVolume,
    readThrusterEdge,
    stepEngineSound,
    type BoostHeard,
    type EngineGainOptions,
    type EngineLoop,
    type EnginePedalOptions,
    type EngineSoundStep,
} from "../../sound/engine";
import {
    createBoosterPlays,
    stepBoosterSounds,
    stopBoosterPlays,
    stopChangedBoosterPlays,
    type BoosterSoundsStep,
} from "../../sound/boosterPlays";
import { useBoostCandidate } from "../../sound/thrusters";
import { tuningDefaults } from "../../tuning/defaults";
import { TuningTrait } from "../../tuning/tuning";

//  A car's engine and boosters as `sound/engine.ts` reads them: the loops
//  its revs reach and the boost's and the lift's, set through their handles
//  each frame with no render, and each booster's start and tail as it fires
//  and stops.
//  The player's own is heard the same everywhere, outside any entity, and
//  another's from its car.

const loops = Object.keys(engineLoops) as EngineLoop[];

/** A draw of a standard normal. */
function drawNormal() {
    return (
        Math.sqrt(-2 * Math.log(1 - Math.random())) *
        Math.cos(2 * Math.PI * Math.random())
    );
}

/** A car's engine: whose, and whether it is the player's own. */
interface CarEngineProps {
    car: Entity;
    isOwn: boolean;
}

/** The engine of `car`, from the page's engine deadline on. */
export function CarEngine({ car, isOwn }: CarEngineProps) {
    const [isSettled, setSettled] = useState(false);
    useEffect(
        () =>
            //  A transition renders the loops in one pass, so they start in
            //  one commit.
            engineStart.wait(() => startTransition(() => setSettled(true))),
        [],
    );
    return isSettled ? <EngineLoops car={car} isOwn={isOwn} /> : null;
}

function EngineLoops({ car, isOwn }: CarEngineProps) {
    const world = useWorld();
    const tuning =
        useTrait(useQuery(TuningTrait)[0], TuningTrait) ?? tuningDefaults;
    const sound = useMemo(() => createEngineSound(), []);
    const detune = isOwn ? 1 : readEngineDetune(car);
    const heard = useMemo(() => readHeardEngineLoops(detune), [detune]);
    //  The pitch each loop starts at, its first sample's included, so the
    //  loops leave phase 0 together at the one firing rate.
    const startPitches = useMemo(
        () =>
            readEnginePitches(
                readFiring(sound, detune),
                {} as Record<EngineLoop, number>,
            ),
        [sound, detune],
    );
    //  The engine sits under the boosters, and another car's under the
    //  player's own.
    const level = 10 ** ((engineLevel + (isOwn ? 0 : otherCarLevel)) / 20);
    const thrusters = thrusterFiles[useBoostCandidate((state) => state.heard)];
    const handles = useRef<Partial<Record<EngineLoop, SoundHandle>>>({});
    const holds = useMemo(
        () =>
            Object.fromEntries(
                loops.map((loop) => [
                    loop,
                    (handle: SoundHandle | null) => {
                        if (handle) handles.current[loop] = handle;
                        else delete handles.current[loop];
                    },
                ]),
            ) as Record<EngineLoop, (handle: SoundHandle | null) => void>,
        [],
    );
    const boostRef = useRef<SoundHandle>(null);
    const liftRef = useRef<SoundHandle>(null);
    //  What each frame reads and writes, made once, so a frame allocates
    //  nothing.
    const read = useMemo(() => {
        const gains = {} as Record<EngineLoop, number>;
        const pedal: EnginePedalOptions = {
            speed: 0,
            topSpeed: 0,
            throttle: null,
        };
        const step: EngineSoundStep = {
            speed: 0,
            isPedalDown: false,
            isBoosting: false,
            caps: { throttleTop: 0, boostTop: 0 },
            isLifting: false,
            seconds: 0,
            draw: 0,
        };
        const gainOptions: EngineGainOptions = { firing: 0, gains };
        const pitches = {} as Record<EngineLoop, number>;
        //  Whether each booster fired last frame, for its start and tail,
        //  and the newest boost start read, so a correction's replay of a
        //  press plays its start once.
        const was = { lift: false };
        const boostHeard: BoostHeard = { was: false, newest: -Infinity };
        const plays = createBoosterPlays();
        return {
            pitches,
            gains,
            pedal,
            step,
            gainOptions,
            was,
            boostHeard,
            plays,
        };
    }, []);
    //  The boosters' frame, written each frame. A new candidate makes it
    //  again, keeping the plays held.
    const boosters = useMemo<BoosterSoundsStep>(
        () => ({
            frame: {
                edges: { boost: null, lift: null },
                shares: { boost: 0, lift: 0 },
            },
            files: thrusters,
            isOwn,
            plays: read.plays,
            sink: {
                loops: { boost: null, lift: null },
                play: (url, volume) =>
                    playThruster({ car, url, isOwn, volume }),
            },
        }),
        [car, isOwn, read, thrusters],
    );
    //  A new candidate ends the starts and tails of each booster whose files
    //  it changes, in the commit, before a frame plays the new one's. The
    //  view's removal ends both.
    const playedPair = useRef(thrusters);
    useLayoutEffect(() => {
        stopChangedBoosterPlays({
            plays: read.plays,
            before: playedPair.current,
            after: thrusters,
        });
        playedPair.current = thrusters;
    }, [read, thrusters]);
    useLayoutEffect(() => () => stopBoosterPlays(read.plays), [read]);
    useFrame((_, frameSeconds) => {
        //  A restart can reuse the car's slot before React unmounts its loops.
        if (findEntityWorld(car) !== world) return;
        const state = car.get(CarTrait);
        if (!state) return;
        const { pedal, step, gainOptions } = read;
        const speed = state.velocity.length();
        pedal.speed = speed;
        pedal.topSpeed = tuning.throttleTopSpeed;
        //  Another car's input never reaches this page.
        pedal.throttle = isOwn ? readInput(car, driving.inputs.throttle) : null;
        step.speed = speed;
        step.isPedalDown = readEnginePedal(state, pedal);
        step.isBoosting = state.isBoosting;
        step.isLifting = state.isLifting;
        step.caps.throttleTop = tuning.throttleTopSpeed;
        step.caps.boostTop = tuning.boostTopSpeed;
        //  A frame after a stall eases as one of a tenth of a second.
        step.seconds = Math.min(frameSeconds, 0.1);
        step.draw = drawNormal();
        stepEngineSound(sound, step);
        gainOptions.firing = readFiring(sound, detune);
        readEnginePitches(gainOptions.firing, read.pitches);
        readEngineGains(sound, gainOptions);
        for (let index = 0; index < heard.length; index += 1) {
            const loop = heard[index];
            const handle = handles.current[loop];
            handle?.setPitch(read.pitches[loop]);
            handle?.setVolume(read.gains[loop] * level);
        }
        //  Each booster's loop, and its start as it fires and its tail as it
        //  stops, from the candidate its loops play.
        boosters.frame.shares.boost = readBoostVolume(sound);
        boosters.frame.shares.lift = readLiftVolume(sound);
        boosters.frame.edges.boost = readBoostEdge(
            read.boostHeard,
            state.isBoosting,
            state.boostStartSeconds,
        );
        boosters.frame.edges.lift = readThrusterEdge(
            read.was.lift,
            state.isLifting,
        );
        boosters.sink.loops.boost = boostRef.current;
        boosters.sink.loops.lift = liftRef.current;
        stepBoosterSounds(boosters);
        read.was.lift = state.isLifting;
    });
    const placed = isOwn ? {} : { minDistance: carReach };
    return (
        <>
            {heard.map((loop) => (
                <Sound
                    key={loop}
                    url={engineFiles[loop]}
                    loop
                    volume={0}
                    pitch={startPitches[loop]}
                    {...placed}
                    ref={holds[loop]}
                />
            ))}
            <Sound
                key={thrusters.boost.loop}
                url={thrusters.boost.loop}
                loop
                volume={0}
                {...placed}
                ref={boostRef}
            />
            <Sound
                key={thrusters.lift.loop}
                url={thrusters.lift.loop}
                loop
                volume={0}
                {...placed}
                ref={liftRef}
            />
        </>
    );
}
