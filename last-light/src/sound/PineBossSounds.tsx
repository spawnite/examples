import { useFrame } from "@react-three/fiber";
import { useEvent, useWorld, WelcomesTrait } from "@spawnite/engine";
import { CastingTrait, SpellLandedEvent } from "@spawnite/engine/abilities";
import {
    createQuery,
    findCharacter,
    HealthTrait,
    readGameSeconds,
    readLocalPlayer,
    TransformTrait,
} from "@spawnite/engine/core";
import { useMemo } from "react";
import { pineBossSlam } from "../night/claw";
import { SiegeShadeTrait } from "../night/siege";
import { PineBossTrait, PineEventTrait } from "../pine/eventTrait";
import { PineEnd, pineDarkRadius, timedWaves } from "../pine/rules";
import { BossCue, createHeardBoss, stepHeardBoss } from "./pineBoss";
import { playBossCue } from "./pineBossCues";
import { createHearingStart, stepHearingStart } from "./wardNight";

//  The Pine's boss heard on every page that holds the Pine's event and its
//  boss, from their records each frame (`pineBoss.ts`).

const pines = createQuery(PineEventTrait);
const bosses = createQuery(PineBossTrait, HealthTrait);

/** The Pine's boss's sounds. */
export function PineBossSounds() {
    const world = useWorld();
    const heard = useMemo(() => createHeardBoss(), []);
    const start = useMemo(() => createHearingStart(), []);
    useEvent(SpellLandedEvent, ({ record }) => {
        if (record.ability === pineBossSlam.name)
            playBossCue(BossCue.Slam, record.at);
    });
    useFrame(() => {
        const isBaseline = stepHearingStart(
            start,
            world.get(WelcomesTrait)?.count ?? 0,
        );
        const event = world.queryFirst(pines);
        const pine = event?.get(PineEventTrait);
        const center = event?.get(TransformTrait)?.position;
        const local = readLocalPlayer(world);
        const feet = (local && findCharacter(world, local))?.get(
            TransformTrait,
        )?.position;
        const boss = world.queryFirst(bosses);
        const record = boss?.get(PineBossTrait);
        const isStanding = (boss?.get(HealthTrait)?.current ?? 0) > 0;
        const seen = pine
            ? {
                  isNear:
                      !!center &&
                      !!feet &&
                      Math.hypot(feet.x - center.x, feet.z - center.z) <=
                          pineDarkRadius,
                  isCalled: pine.wavesDone >= timedWaves,
                  boss: boss && record && isStanding ? boss.id() : null,
                  kneels: record?.kneels ?? 0,
                  isKneeling: (record?.kneelEndsAtSeconds ?? -1) >= 0,
                  //  Its slam's tell, or its strike's wind-up on the tree.
                  isTelling:
                      boss?.get(CastingTrait)?.ability === pineBossSlam.name ||
                      (boss?.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1) >
                          readGameSeconds(world),
                  isHeld: pine.end === PineEnd.Held,
              }
            : null;
        const at = boss?.get(TransformTrait)?.position;
        for (const cue of stepHeardBoss(heard, seen, isBaseline))
            playBossCue(cue, at && { x: at.x, y: at.y, z: at.z });
    });
    return null;
}
