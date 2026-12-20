import { upgrade } from "@spawnite/assets/sounds";
import { Circle } from "lucide-react";
import {
    Icon,
    Image,
    InputPrompt,
    InputType,
    isMotionReduced,
    Text,
    TransformTrait,
    useCoarsePointer,
    useEvent,
    useParticles,
    usePreferredInput,
    useSettings,
    useWorld,
    useWorldRead,
    type Entity,
    type Position,
} from "@spawnite/engine";
import effectWoodChips from "../combat/particles/wood-chips.json";
import { swordplay } from "../combat/swordplay";
import { particles, useOneShots, WorldTag } from "../kits/diorama-village";
import { DummyDodgedEvent } from "./dummyTraining";
import { drawPicture } from "./goalPictures";
import {
    postChain,
    postSkills,
    PostStringLandedEvent,
    readPostTraining,
} from "./postTraining";
import { usePetalFall } from "./petalFall";
import { farmPromptClass } from "./prompt";
import { attackPicture } from "./SwordClick";

/** The breaking dummy's goal picture: a sack on a post in its felt
 *  hat, its one arm out. */
export const postPicture = drawPicture(
    `<rect x="14" y="21" width="4" height="9" fill="#a9713f"/><path d="M11 17 L5 22" stroke-width="5"/><path d="M11 17 L5 22" stroke="#e0a85c" stroke-width="2"/><rect x="10" y="15" width="12" height="9" rx="3" fill="#e0a85c"/><rect x="10" y="7" width="12" height="9" rx="4" fill="#e0a85c"/><path d="M14 11.5 V12 M18 11.5 V12" stroke-linecap="round"/><rect x="12" y="2" width="8" height="5" rx="1" fill="#8a5230"/><rect x="7" y="6" width="18" height="3" rx="1" fill="#8a5230"/>`,
);

/** What `PostPips` and `PostPrompt` take: the dummy's foot. */
export interface PostGoalProps {
    position: Position;
}

/** What `PostPips` takes: the dummy's foot and the goal's tone's card
 *  classes. */
export interface PostPipsProps extends PostGoalProps {
    className: string;
}

//  A call over the dummy would hide the pieces it loses. So the call and
//  the pips stand beside it, off its east side, the call above that point
//  and the pips under it, as a press prompt sits beside a trunk.
/** The point beside the dummy the call and the pips meet at, from its
 *  foot: clear of its sack, at its hat's height. */
const besidePost = { east: 0.7, up: 1.42 } as const;

//  A pane at its point is centred by a translate, which these replace.
/** The call's plate, its left edge and its foot on the point, 2 px off. */
const callBesideClass = "translate-x-[2px] -translate-y-[calc(100%+2px)]";

/** The pips' plate, its left edge and its top on the point, 2 px off. */
const pipsBesideClass = "translate-x-[2px] translate-y-[2px]";

/** The point beside the dummy at `position`. */
const readBesidePost = (position: Position): Position => [
    position[0] + besidePost.east,
    position[1] + besidePost.up,
    position[2],
];

//  The pips show, so the player sees each
//  cut count and how many the dummy still asks for.
/** Whether the dummy's pips show. */
const isPostPipsShown = true;

//  The guide shows the pips only while the dummy is the goal, so full pips
//  stand through the string's rest alone, the reward's last beat.
/** The pips' plate once the string lands: it hops. */
const landedPipsClass = "animate-bounce";

/** The dummy's progress, small beside it while `isPostPipsShown`: a pip
 *  for each cut of the string, filled up to the place the last cut
 *  reached, then one for each skill asked, filled once landed. */
export function PostPips({ position, className }: PostPipsProps) {
    const world = useWorld();
    const training = useWorldRead(() => readPostTraining(world));
    const pips = [
        ...postChain.map((_, index) => ({
            name: `cut-${index + 1}`,
            isLanded: index < training.chainCuts,
        })),
        ...postSkills.map((skill) => ({
            name: skill,
            isLanded: training.skills.includes(skill),
        })),
    ];
    const isStill = useSettings(isMotionReduced);
    if (!isPostPipsShown) return null;
    return (
        <WorldTag
            position={readBesidePost(position)}
            className={`${farmPromptClass} ${className} ${pipsBesideClass} flex-row items-center gap-1 px-1.5 py-1 ${training.isComboLanded && !isStill ? landedPipsClass : ""}`}
        >
            {pips.map(({ name, isLanded }, index) => (
                <Icon
                    key={name}
                    name={Circle}
                    className={`size-2 text-inherit stroke-[5] [filter:none] ${isLanded ? "fill-current" : ""} ${index === postChain.length ? "ml-1" : ""}`}
                />
            ))}
        </WorldTag>
    );
}

/** The words of the dummy's call, by whether a cut has landed and the
 *  input in hand. A pad's follow its attack button's glyph. */
const postCalls = {
    strike: {
        pointer: "Click to strike",
        touch: "Tap to strike",
        pad: "to strike",
    },
    string: { pointer: "Click fast", touch: "Tap fast", pad: "fast" },
} as const;

/** The dummy's call beside it, on the left button, a tap under a finger or
 *  a pad's attack button, by the input the player last used: a strike
 *  until a cut lands, then fast strikes until the string lands. */
export function PostPrompt({ position }: PostGoalProps) {
    const world = useWorld();
    const inputType = usePreferredInput();
    const isPad = inputType === InputType.Gamepad;
    //  The touch attack button shows on a coarse pointer alone.
    const isTouch = useCoarsePointer() && inputType === InputType.Touch;
    const call = useWorldRead(() => {
        const { chainCuts, isComboLanded } = readPostTraining(world);
        if (isComboLanded) return null;
        return chainCuts === 0 ? postCalls.strike : postCalls.string;
    });
    if (!call) return null;
    return (
        <WorldTag
            position={readBesidePost(position)}
            className={`${farmPromptClass} ${callBesideClass} flex-row items-center gap-1.5`}
        >
            {isPad && <InputPrompt input={swordplay.inputs.attack} />}
            {/*  A tap on the dummy swings nothing: the button's picture
                 says which tap. */}
            {isTouch && (
                <Image
                    src={attackPicture}
                    label="Attack"
                    className="size-5 [image-rendering:pixelated]"
                />
            )}
            <Text className="text-sm font-bold text-inherit">
                {isPad ? call.pad : isTouch ? call.touch : call.pointer}
            </Text>
        </WorldTag>
    );
}

/** The dummies' straw, the colour the reward's puff bursts in. */
export const postRewardColour = "#d9c27a";

/** Metres up its target a reward bursts from: the breaking
 *  dummy's sack, and the hayknot's straw tuft. */
const rewardHeight = 1;
const petalsHeight = 2.5;
/** The reward's petals: a short fall in the meadow's white and
 *  cornflower, about ten of each in the air at once. */
const rewardPetals = {
    colours: ["#efe6cf", "#b4c2ec"],
    rateMultiplier: 0.27,
    seconds: 1.5,
};

/** A lesson's reward at `entity`: a chime, a burst of straw and wood
 *  chips, and a small fall of the road's cheer's petals over it. Answers
 *  the burst and the sounds to mount. */
export function useLessonReward() {
    const effects = useParticles();
    const [play, sounds] = useOneShots();
    const fallPetals = usePetalFall();
    const reward = (entity: Entity | null | undefined) => {
        const at = entity?.get(TransformTrait)?.position;
        if (!at) return;
        const burst = { x: at.x, y: at.y + rewardHeight, z: at.z };
        play(upgrade);
        effects.spawn(particles.meleePuff, {
            at: burst,
            color: postRewardColour,
            count: 30,
            scale: 3,
        });
        effects.spawn(effectWoodChips, { at: burst, count: 24, scale: 1.4 });
        const { colours, ...fall } = rewardPetals;
        for (const color of colours)
            fallPetals({
                at: { x: at.x, y: at.y + petalsHeight, z: at.z },
                color,
                ...fall,
            });
    };
    return [reward, sounds] as const;
}

/** Each glade lesson's reward, once, at what it landed on: the breaking
 *  dummy at the string's third cut, the hayknot at the dodge's. */
export function LessonReward() {
    const [reward, sounds] = useLessonReward();
    useEvent(PostStringLandedEvent, ({ entity }) => reward(entity));
    useEvent(DummyDodgedEvent, ({ entity }) => reward(entity));
    return sounds;
}
