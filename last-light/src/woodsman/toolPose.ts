import {
    defineHeldPose,
    Hand,
    HoldPlacement,
    HumanoidPart,
    registerClip,
    type HeldItemPlacement,
} from "@spawnite/engine";
import { Tool } from "../gathering/tool";
import { keeperToolHolds } from "./fittedHolds";

//  The hatchet and the pick as the player equips them, as Rust's tools
//  are: the hotbar's item in hand, carried at his side through every gait
//  and swung by the click. Each clip is keyed on his rig by
//  scripts/woodsman/chop.py and pick.py from the fitted hold.

/** Each tool's clips: the equip that brings it to hand, the unequip that
 *  puts it away, and the one frame its carry stands on. */
export const toolClips: Record<
    Tool,
    { equip: string; unequip: string; carry: string }
> = {
    [Tool.Axe]: {
        equip: "axe-equip",
        unequip: "axe-stow",
        carry: "axe-carry",
    },
    [Tool.Pick]: {
        equip: "pick-equip",
        unequip: "pick-unequip",
        carry: "pick-carry",
    },
};

/** Seconds each tool's equip and unequip take, as the scripts key them:
 *  the hatchet's from his belt and back, the pick's raised from his
 *  hanging hand and lowered to it. */
export const toolEquipSeconds: Record<Tool, number> = {
    [Tool.Axe]: 0.7,
    [Tool.Pick]: 0.4,
};

/** Seconds into each tool's equip his hand takes it, and into its
 *  unequip it leaves his hand: the hatchet's hand closes on the haft at
 *  0.26 s of its equip and opens at 0.44 s of its stow, and out of his
 *  hand it is out of sight. The pick is in his hand through both. */
export const toolTakenSeconds: Record<Tool, number> = {
    [Tool.Axe]: 0.26,
    [Tool.Pick]: 0,
};
export const toolLetGoSeconds: Record<Tool, number> = {
    [Tool.Axe]: 0.44,
    [Tool.Pick]: 0.4,
};

/** Seconds the hatchet hand's fingers take to open once the stow's let-go
 *  takes the haft from it. The release eases before its start mark, so it
 *  starts this long after the let-go and the fist holds the haft until it
 *  leaves: started at the let-go, the fingers stood open off a haft still
 *  at the thigh. */
const toolOpenSeconds = 0.2;

for (const tool of Object.values(Tool)) {
    const { equip, unequip, carry } = toolClips[tool];
    const file = tool === Tool.Axe ? "axe" : "pick";
    //  The hatchet comes to his hand only at its equip's grab and leaves
    //  it at its stow's let-go, so his hand opens before and after as the
    //  clip keys it rather than gripping a haft he does not hold. The pick
    //  is in his hand through both.
    const hasGrabDelay = toolTakenSeconds[tool] > 0;
    registerClip(equip, `assets/forest/keeper-${file}-equip.vrma`, {
        lengthSeconds: toolEquipSeconds[tool],
        marks: {
            taken: toolTakenSeconds[tool],
            carried: toolEquipSeconds[tool],
        },
        ...(hasGrabDelay && {
            releases: [{ hand: Hand.Right, until: "taken" }],
        }),
    });
    registerClip(
        unequip,
        `assets/forest/keeper-${file}-${tool === Tool.Axe ? "stow" : "unequip"}.vrma`,
        {
            lengthSeconds: toolEquipSeconds[tool],
            marks: {
                stowed: toolLetGoSeconds[tool],
                ...(hasGrabDelay && {
                    opened: toolLetGoSeconds[tool] + toolOpenSeconds,
                }),
            },
            ...(hasGrabDelay && {
                releases: [
                    {
                        hand: Hand.Right,
                        from: "opened",
                        fadeSeconds: toolOpenSeconds,
                    },
                ],
            }),
        },
    );
    registerClip(carry, `assets/forest/keeper-${file}-carry.vrma`, {
        lengthSeconds: 1 / 30,
    });
}

//  The carrying arm takes the pose whole and 0.2 of the gait's arm swing,
//  as the lowered revolver's does, so the tool rides the stride on a
//  hanging arm; the chest and the head keep the gait's own motion.
const carried = { locomotionAdditive: 1 };
const carryParts = {
    [HumanoidPart.Spine]: carried,
    [HumanoidPart.Head]: carried,
    [HumanoidPart.RightArm]: { override: 1, locomotionAdditive: 0.2 },
    [HumanoidPart.RightHand]: { override: 1, locomotionAdditive: 0 },
};

/** Each tool's held pose: its carry in every gait. Provisional for the
 *  play check. */
export const keeperToolPoses: Record<
    Tool,
    ReturnType<typeof defineHeldPose>
> = {
    [Tool.Axe]: defineHeldPose("keeper-hatchet", {
        states: ["lowered"],
        priority: 20,
        clips: { lowered: toolClips[Tool.Axe].carry },
        parts: carryParts,
        spineAimShare: { lowered: 0.3 },
    }),
    [Tool.Pick]: defineHeldPose("keeper-pick", {
        states: ["lowered"],
        priority: 20,
        clips: { lowered: toolClips[Tool.Pick].carry },
        parts: carryParts,
        spineAimShare: { lowered: 0.3 },
    }),
};

/** Each tool's hold in his hand: its held pose, hung from his right hand
 *  by the fitted placement, its arm left to the pose under the camera's
 *  lock, as a carried tool points at nothing. */
export const keeperToolItemHolds: Record<
    Tool,
    HeldItemPlacement & {
        heldPose: ReturnType<typeof defineHeldPose>;
        placement: HoldPlacement;
        hand: Hand;
        aim: false;
    }
> = {
    [Tool.Axe]: {
        ...keeperToolHolds[Tool.Axe],
        heldPose: keeperToolPoses[Tool.Axe],
        placement: HoldPlacement.Hand,
        hand: Hand.Right,
        aim: false,
    },
    [Tool.Pick]: {
        ...keeperToolHolds[Tool.Pick],
        heldPose: keeperToolPoses[Tool.Pick],
        placement: HoldPlacement.Hand,
        hand: Hand.Right,
        aim: false,
    },
};
