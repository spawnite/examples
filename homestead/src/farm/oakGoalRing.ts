import { createQuery, findEntity, type World } from "@spawnite/engine/core";
import { createRef } from "react";
import {
    GatherableKind,
    GatherableMachine,
    GatherableTrait,
} from "../kits/diorama-village";
import { isOnGlade, readFelledOaks } from "./gladeGoals";
import { veilingMoments } from "./GladeThought";
import { GuideStep, readGuideStep, readShownGuideStep } from "./guide";
import { isGladeThoughtOwed, isMomentWaiting } from "./moments";

/** The chain's goal plate, which the ring stands round. */
export const chainPlateRef = createRef<HTMLElement>();

const gatherables = createQuery(GatherableTrait);

/** Whether a glade oak has taken a swing. */
const isOakStruck = (world: World) =>
    readFelledOaks(world) > 0 ||
    !!findEntity(
        world,
        gatherables,
        (spot) =>
            spot.get(GatherableTrait)?.kind === GatherableKind.Tree &&
            GatherableMachine.read(spot).context.hits > 0,
    );

/** Whether another of the glade's lessons speaks now, or a thought is
 *  owed: a thought's line, or a tip that dims the glade. */
const isLessonSpeaking = (world: World) =>
    isGladeThoughtOwed(world, readGuideStep(world)) ||
    veilingMoments.some((moment) => isMomentWaiting(world, moment));

//  The axe pulled, the next thing to do is the plate's "Chop 2 oaks", so
//  the plate takes a ring, as Hay Day's hand points at the next button,
//  until the first swing lands on an oak, the player's own answer to it.
//  `HudRings` draws it, after the HUD's other rings.
/** Whether the plate is rung: on the glade, the oaks' step shown, which
 *  the axe pulled opens, and no oak swung at yet, once no other lesson
 *  speaks, so one lesson asks for the eye at a time. */
export const isOakGoalRung = (world: World) =>
    isOnGlade(world) &&
    readShownGuideStep(world) === GuideStep.FellOaks &&
    !isOakStruck(world) &&
    !isLessonSpeaking(world);
