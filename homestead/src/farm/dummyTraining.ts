import {
    addTrait,
    createQuery,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    isPlayingAlone,
    Phase,
    readEach,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { countDown } from "../combat/hitFeel";
import {
    dummyWakeSeconds,
    HayknotAct,
    HayknotTrait,
    HayknotVariant,
    type HayknotState,
} from "../combat/hayknots";
import { runAlone } from "./alone";
import { isPostTrained, postRestSeconds } from "./postTraining";

//  Hades' and Hollow Knight's first foes (from memory) teach a tell as a
//  blow to step out of. The glade's hayknot dummy is that lesson as a goal:
//  step out of its lash during the tell, and the miss lands it. A strike
//  neither lands nor blocks it.

/** Seconds the dummy holds its goal after the dodge lands, as the post
 *  does after its string, so the reward reads before the road opens. */
export const dummyRestSeconds = postRestSeconds;

/** On the world: whether a lash of the glade's hayknot dummy at the
 *  player missed, and the seconds of its rest left. */
export const DummyTrainingTrait = defineTrait("dummyTraining", {
    isDodgeLanded: false,
    restSeconds: 0,
});

/** The miss that lands the dodge, on the dummy the event names, which its
 *  reward plays from. */
export const DummyDodgedEvent = defineEvent("dummyDodged");

/** Whether the dummy's goal is met: a lash at the player missed, and its
 *  rest over. */
export function isDummyTrained(world: World) {
    const held = world.get(DummyTrainingTrait);
    return !!held?.isDodgeLanded && held.restSeconds <= 0;
}

const knots = createQuery(HayknotTrait);

/** Whether `knot` is the dummy, recovering from a lash at the player
 *  that missed. A tell that is no lure's starts only at a player in its
 *  reach, so a lash at nobody never reaches here. */
function isDummyDodged(knot: HayknotState) {
    return (
        knot.variant === HayknotVariant.Dummy &&
        knot.act === HayknotAct.Recover &&
        !knot.isStruck &&
        !knot.isLureSwing
    );
}

/** Marks the dodge landed as the dummy recovers from a lash at the player
 *  that missed, then counts its rest down. */
function countDummyTraining(step: AuthoritativeStep) {
    const { world } = step;
    const held = world.get(DummyTrainingTrait);
    if (!held) return;
    if (held.isDodgeLanded) {
        const restSeconds = countDown(held.restSeconds, step.deltaSeconds);
        if (restSeconds !== held.restSeconds)
            setTrait(step, world, DummyTrainingTrait, { restSeconds });
        return;
    }
    readEach(world, knots, ([knot], entity) => {
        if (!isDummyDodged(knot)) return;
        setTrait(step, world, DummyTrainingTrait, {
            isDodgeLanded: true,
            restSeconds: dummyRestSeconds,
        });
        emitEvent(step, DummyDodgedEvent, { entity });
    });
}

/** Keeps the dummy resting until the post's goal and its rest are done,
 *  so its lesson starts as the player walks into its reach, and again
 *  once the dodge lands, so it never strikes a player who beat it. */
function wakeDummy(step: AuthoritativeStep) {
    const { world } = step;
    const isResting =
        !isPostTrained(world) || !!world.get(DummyTrainingTrait)?.isDodgeLanded;
    readEach(world, knots, ([knot], entity) => {
        if (knot.variant !== HayknotVariant.Dummy) return;
        if (knot.isResting === isResting) return;
        setTrait(
            step,
            entity,
            HayknotTrait,
            //  Held still as it wakes, so a player already beside it sees it
            //  stir before its first tell.
            isResting
                ? { isResting }
                : { isResting, pauseSeconds: dummyWakeSeconds },
        );
    });
}

/** The glade's hayknot dummy as a goal: whether its lash at the player
 *  missed. */
export const dummyTraining = definePlugin(() => ({
    name: "dummy-training",
    setup(world, writer) {
        if (!isPlayingAlone(world)) return;
        addTrait(writer, world, DummyTrainingTrait);
    },
    systems: [
        defineSystem({
            name: "wakeDummy",
            phase: Phase.Rules,
            description:
                "Keeps the glade's hayknot dummy resting until the breaking dummy's goal and its rest are done, and again once its dodge lands.",
            run: runAlone(wakeDummy),
        }),
        defineSystem({
            name: "countDummyTraining",
            phase: Phase.Rules,
            description:
                "Marks the glade's dodge goal met when the hayknot dummy recovers from a lash at the player that missed, then counts its rest down.",
            run: runAlone(countDummyTraining),
        }),
    ],
}));
