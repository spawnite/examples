import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Hud, Stack, Text, useWorld, WelcomesTrait } from "@spawnite/engine";
import {
    createQuery,
    findCharacter,
    HealthTrait,
    readGameSeconds,
    readLocalPlayer,
    readUnixSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../night/siege";
import { playPineCallCue } from "../sound/pineCallCues";
import {
    bellFreshSeconds,
    createHearingStart,
    stepHearingStart,
} from "../sound/wardNight";
import { readPostSpot } from "./bell";
import {
    createHeardPine,
    PineCallCue,
    readCallSeconds,
    readShownCall,
    stepPineCalls,
    type PineCall,
    type ShownCall,
} from "./calls";
import { PineBossTrait, PineEventTrait } from "./eventTrait";
import { pineDarkRadius } from "./rules";

//  The Pine's fight announced to a player in its dark: a stage's start, the
//  Warden's rise, each wind-up of its strike and each strike stopped, the
//  gap that offers its kneel, its drop into the kneel and its rise, each
//  one line over play in the home night's banner, `calls.ts`'s words, with
//  the bell rung as the siege is called, a bell stroke at each stage and a
//  deep sound at each drop.

const pines = createQuery(PineEventTrait, SiegeTrait, TransformTrait);
const bosses = createQuery(PineBossTrait, HealthTrait);

/** The Pine's calls on the HUD, and their sounds. */
export function PineCalls() {
    const world = useWorld();
    const heard = useMemo(() => createHeardPine(), []);
    const start = useMemo(() => createHearingStart(), []);
    const [call, setCall] = useState<PineCall | null>(null);
    const shown = useRef<ShownCall>({ call: null, atSeconds: 0 });
    const banner = useRef<HTMLDivElement>(null);
    const sought = useRef({ node: null as HTMLDivElement | null, at: -1 });
    const show = (next: PineCall | null, atSeconds: number) => {
        if (shown.current.call === next) return;
        shown.current = { call: next, atSeconds };

        setCall(next);
    };
    useFrame(() => {
        const now = readGameSeconds(world);
        const isBaseline = stepHearingStart(
            start,
            world.get(WelcomesTrait)?.count ?? 0,
        );
        const siege = world.queryFirst(pines);
        const pine = siege?.get(PineEventTrait);
        const record = siege?.get(SiegeTrait);
        const center = siege?.get(TransformTrait)?.position;
        const player = readLocalPlayer(world);
        const feet = (player && findCharacter(world, player))?.get(
            TransformTrait,
        )?.position;
        const boss = world.queryFirst(bosses);
        const kneel = boss?.get(PineBossTrait);
        const isStanding = (boss?.get(HealthTrait)?.current ?? 0) > 0;
        const seen =
            pine && record && pine.end === ""
                ? {
                      isNear:
                          !!center &&
                          !!feet &&
                          Math.hypot(feet.x - center.x, feet.z - center.z) <=
                              pineDarkRadius,
                      isWave: record.stage === SiegeStage.Wave,
                      wave: record.wave,
                      waves: record.waves,
                      wavesDone: pine.wavesDone,
                      hasBoss: !!kneel && isStanding,
                      kneels: kneel?.kneels ?? 0,
                      kneelEndsAtSeconds: kneel?.kneelEndsAtSeconds ?? -1,
                      blowAtSeconds:
                          boss?.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1,
                      isFreshRing:
                          record.stage === SiegeStage.Ready &&
                          record.rungAtSeconds >= 0 &&
                          readUnixSeconds(world) - record.rungAtSeconds <=
                              bellFreshSeconds,
                  }
                : null;
        const { cues, call: next } = stepPineCalls(
            heard,
            seen,
            now,
            isBaseline,
        );
        const at = boss?.get(TransformTrait)?.position;
        for (const cue of cues)
            playPineCallCue(
                cue,
                cue === PineCallCue.Drop ? at : readPostSpot(world),
            );
        if (next) show(next, now);
        //  A stream's start or the event's end takes down the line shown.
        else if (!seen || isBaseline) show(null, now);
        //  Its seconds and its fade run on the game's clock: the fade is
        //  held, and sought to where the line stands each frame.
        const line = readShownCall(shown.current, now);
        if (!line) show(null, now);
        //  Sought as a line mounts and as the game's time moves, so a held
        //  world writes nothing more.
        else if (
            banner.current &&
            (banner.current !== sought.current.node ||
                line.elapsedSeconds !== sought.current.at)
        ) {
            sought.current = {
                node: banner.current,
                at: line.elapsedSeconds,
            };
            banner.current.style.animationDuration = `${readCallSeconds(line.call)}s`;
            banner.current.style.animationDelay = `${-line.elapsedSeconds}s`;
        }
    });
    if (!call) return null;
    return (
        <Hud>
            <Stack
                role="status"
                aria-label="The Pine's call"
                className="ll-cleared ll-pine-call"
                //  Each call its own, so its rise plays once.
                key={call.key}
                ref={banner}
            >
                <Text className="ll-cleared-title">{call.title}</Text>
                {call.line && (
                    <Text className="ll-strip-small">{call.line}</Text>
                )}
            </Stack>
        </Hud>
    );
}
