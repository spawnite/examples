import {
    addTrait,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    isPlayingAlone,
    Phase,
    readEvents,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { countDown } from "../combat/hitFeel";
import { SkillName, SkillStruckEvent } from "../combat/skillHits";
import {
    SwingName,
    swings,
    SwordStruckEvent,
    TrainingPostTrait,
} from "../combat/swordplay";
import { runAlone } from "./alone";

//  Hades' training dummy in the House and Elden Ring's practice dummies
//  (from memory) teach a weapon by letting the player hit something that
//  cannot hurt back. The glade's post teaches attacking as a goal: one cut
//  landed on it, then the sword's string of three cuts, each pressed
//  inside the last one's window, then each of the sword's skills once.
//  The hayknot dummy beside it teaches moving out of a hit.

/** The sword's string the post asks for, one pip each: the opening cut
 *  and the two the left button chains from it. A press after the chain's
 *  window opens the string again. */
export const postChain: readonly SwingName[] = [
    SwingName.Diagonal,
    SwingName.RisingDiagonal,
    SwingName.Sweep,
];

/** The string asked for in words, a cut for each of the post's pips,
 *  which the glade's shut gate says. */
export const postStringWords = `Land ${postChain.length} quick cuts in a row`;

/** Seconds the post holds its goal after the string lands, so its
 *  reward reads before the dummy's lesson starts. */
export const postRestSeconds = 1.5;

/** On the world: the string's place the last cut landed on the post
 *  reached, 0 before any cut, whether the whole string has landed, the
 *  seconds of its rest left, and whether each of the bench card's sword
 *  skills has struck it. */
export const PostTrainingTrait = defineTrait("postTraining", {
    chainCuts: 0,
    isComboLanded: false,
    restSeconds: 0,
    isTripleSlashLanded: false,
    isSpinLanded: false,
    isDashCutLanded: false,
});

/** The trait's flag for each skill the bench's card shows for the sword,
 *  in the card's order. */
export const postSkillFlags = {
    [SkillName.TripleSlash]: "isTripleSlashLanded",
    [SkillName.Spin]: "isSpinLanded",
    [SkillName.DashCut]: "isDashCutLanded",
} as const;

/** A skill the post counts. */
export type PostSkill = keyof typeof postSkillFlags;

const isPostSkill = (skill: SkillName): skill is PostSkill =>
    skill in postSkillFlags;

/** The sword's skills the post asks for: none, since the glade, where
 *  the post stands, keeps the skills off, and the farm teaches them in
 *  its fights. */
export const postSkills: readonly PostSkill[] = [];

/** The post's training as a goal reads it. */
export interface PostTraining {
    /** The string's place reached: 0 before any cut, full once the
     *  string landed. */
    chainCuts: number;
    isComboLanded: boolean;
    /** The skills that struck the post, in the card's order. */
    skills: PostSkill[];
}

/** The post's training on `world`, or none landed before its trait. */
export function readPostTraining(world: World): PostTraining {
    const held = world.get(PostTrainingTrait);
    const isComboLanded = held?.isComboLanded ?? false;
    return {
        chainCuts: isComboLanded ? postChain.length : (held?.chainCuts ?? 0),
        isComboLanded,
        skills: (Object.keys(postSkillFlags) as PostSkill[]).filter(
            (skill) => !!held?.[postSkillFlags[skill]],
        ),
    };
}

/** The trait's record for `training`, as a load sets it back. */
export const readPostTrainingRecord = ({
    chainCuts,
    isComboLanded,
    skills,
}: PostTraining) => ({
    chainCuts,
    isComboLanded,
    isTripleSlashLanded: skills.includes(SkillName.TripleSlash),
    isSpinLanded: skills.includes(SkillName.Spin),
    isDashCutLanded: skills.includes(SkillName.DashCut),
});

/** The string's last cut landing on the post the event names, which its
 *  reward plays from. */
export const PostStringLandedEvent = defineEvent("postStringLanded");

/** Whether the post's goal is met: every cut and every skill asked, and
 *  the string's rest over. */
export function isPostTrained(world: World) {
    const { isComboLanded, skills } = readPostTraining(world);
    return (
        isComboLanded &&
        (world.get(PostTrainingTrait)?.restSeconds ?? 0) <= 0 &&
        postSkills.every((skill) => skills.includes(skill))
    );
}

//  The chain only reaches its second and third moves from a press inside
//  the last one's 0.35 s window, so the move that lands says how fast the
//  presses came, and a slow press lands the opening cut again.
/** The string's place after a blow of `name` lands on the post, from
 *  `cuts`: a move of the string its place, any other cut the string's
 *  start, and the spin skill or no swing the place kept. */
export function readChainCuts(cuts: number, name: SwingName | undefined) {
    if (name === undefined || name === SwingName.Spin) return cuts;
    return postChain.indexOf(name) + 1 || 1;
}

/** Marks `skill` landed on the post, where the post asks for it and it
 *  has not landed yet. */
function markPostSkill(step: AuthoritativeStep, skill: SkillName) {
    if (!isPostSkill(skill)) return;
    const flag = postSkillFlags[skill];
    if (!step.world.get(PostTrainingTrait)?.[flag])
        setTrait(step, step.world, PostTrainingTrait, { [flag]: true });
}

/** Counts each sword blow and skill that strikes a training post. The
 *  spin is a swing of the sword's own, so it strikes as a sword blow. */
function countPostTraining(step: AuthoritativeStep) {
    const { world } = step;
    const held = world.get(PostTrainingTrait);
    if (!held) return;
    let { chainCuts, isComboLanded } = held;
    let restSeconds = countDown(held.restSeconds, step.deltaSeconds);
    for (const { record, entity } of readEvents(step, SwordStruckEvent)) {
        if (!entity?.has(TrainingPostTrait)) continue;
        const name = swings[record.swing - 1]?.name;
        if (name === SwingName.Spin) markPostSkill(step, SkillName.Spin);
        if (isComboLanded) continue;
        chainCuts = readChainCuts(chainCuts, name);
        isComboLanded = chainCuts >= postChain.length;
        if (!isComboLanded) continue;
        restSeconds = postRestSeconds;
        emitEvent(step, PostStringLandedEvent, { entity });
    }
    if (
        chainCuts !== held.chainCuts ||
        isComboLanded !== held.isComboLanded ||
        restSeconds !== held.restSeconds
    )
        setTrait(step, world, PostTrainingTrait, {
            chainCuts,
            isComboLanded,
            restSeconds,
        });
    for (const { record, entity } of readEvents(step, SkillStruckEvent))
        if (entity?.has(TrainingPostTrait)) markPostSkill(step, record.skill);
}

/** The glade's training post as a goal: what has landed on it. */
export const postTraining = definePlugin(() => ({
    name: "post-training",
    setup(world, writer) {
        if (!isPlayingAlone(world)) return;
        addTrait(writer, world, PostTrainingTrait);
    },
    systems: [
        defineSystem({
            name: "countPostTraining",
            phase: Phase.Rules,
            description:
                "Counts the sword's cuts and skills landed on the glade's training post, which the guide's post goal reads.",
            run: runAlone(countPostTraining),
        }),
    ],
}));
