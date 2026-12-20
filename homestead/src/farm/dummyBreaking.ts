import {
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    Phase,
    playClip,
    readEach,
    readEvents,
    setTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { countDown } from "../combat/hitFeel";
import { SwordStruckEvent } from "../combat/swordplay";
import { StruckTrait } from "../kits/diorama-village/struck";
import { runAlone } from "./alone";
import { readPostTraining } from "./postTraining";

/** The stages the breaking dummy comes apart in before it bursts: its hat,
 *  its arm, its sack and its head. */
export const damageStages = 4;

/** Seconds after the last cut the dummy waits before it pulls itself
 *  together: long enough that a slow player sees what each cut took. */
export const dummyMendSeconds = 2.5;

/** The clip that squashes the heap at a cut with no piece left to lose. */
export const joltClip = "jolt";

/** On the glade's breaking dummy, beside the `StruckTrait` every breakable
 *  prop keeps its damage in: the seconds until it pulls itself together. */
export const BreakingDummyTrait = defineTrait("breakingDummy", {
    mendSeconds: 0,
});

const dummies = createQuery(BreakingDummyTrait, StruckTrait);

/** Takes a piece off the dummy at each cut that lands, bursts it as the
 *  lesson's string lands, and mends it once the cuts have stopped. It
 *  stays burst past the lesson, and on a save loaded there. */
function breakDummies(step: AuthoritativeStep) {
    const { world } = step;
    const isBroken = readPostTraining(world).isComboLanded;
    for (const { entity } of readEvents(step, SwordStruckEvent)) {
        const struck = entity?.get(StruckTrait);
        if (!struck || !entity?.has(BreakingDummyTrait)) continue;
        if (struck.stage === damageStages && !isBroken)
            playClip(step, entity, joltClip);
        setTrait(step, entity, StruckTrait, {
            hits: struck.hits + 1,
            stage: Math.min(struck.stage + 1, damageStages),
        });
        setTrait(step, entity, BreakingDummyTrait, {
            mendSeconds: dummyMendSeconds,
        });
    }
    readEach(world, dummies, ([dummy, struck], entity) => {
        if (struck.isBroken) return;
        if (isBroken) {
            setTrait(step, entity, StruckTrait, { isBroken });
            return;
        }
        if (struck.stage === 0) return;
        const mendSeconds = countDown(dummy.mendSeconds, step.deltaSeconds);
        setTrait(step, entity, BreakingDummyTrait, { mendSeconds });
        if (mendSeconds <= 0) setTrait(step, entity, StruckTrait, { stage: 0 });
    });
}

/** The glade's dummy that comes apart as the player cuts it. */
export const breakingDummy = definePlugin(() => ({
    name: "breaking-dummy",
    systems: [
        defineSystem({
            name: "breakDummies",
            phase: Phase.Rules,
            description:
                "Takes a piece off the glade's dummy at each cut that lands, bursts it at the string's last and mends it once the cuts stop.",
            run: runAlone(breakDummies),
        }),
    ],
}));
