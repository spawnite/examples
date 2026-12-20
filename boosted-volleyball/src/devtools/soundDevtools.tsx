import { Button, Text } from "@spawnite/engine";
import {
    FlipCandidate,
    flipCandidateNames,
    HitCandidate,
    hitCandidateNames,
    JumpCandidate,
    jumpCandidateNames,
    useFlipCandidate,
    useHitCandidate,
    useJumpCandidate,
} from "../sound/movePicks";
import {
    BoostCandidate,
    boostCandidateNames,
    pickSeconds,
    useBoostCandidate,
} from "../sound/thrusters";
import type { DevtoolsSeam } from "./seam";

//  The sound's devtools: which candidate the boost and the lift play, and
//  which the flip, the jump and the ball's hit play, picked in play from the panel or from
//  `spawnite play action`. The sound's area owns this file.

const boosts = Object.values(BoostCandidate);
const flips = Object.values(FlipCandidate);
const jumps = Object.values(JumpCandidate);
const hits = Object.values(HitCandidate);

/** The Sound panel: the boost candidate playing, the one loading where a
 *  pick is not heard yet, and a button for each, then the flip's, the
 *  jump's and the hit's. */
function SoundPanel() {
    const candidate = useBoostCandidate((state) => state.candidate);
    const heard = useBoostCandidate((state) => state.heard);
    const pick = useBoostCandidate((state) => state.pick);
    const flip = useFlipCandidate((state) => state.candidate);
    const pickFlip = useFlipCandidate((state) => state.pick);
    const jump = useJumpCandidate((state) => state.candidate);
    const pickJump = useJumpCandidate((state) => state.pick);
    const hit = useHitCandidate((state) => state.candidate);
    const pickHit = useHitCandidate((state) => state.pick);
    return (
        <>
            <Text>{`Boost and lift: ${boostCandidateNames[heard]}`}</Text>
            {candidate !== heard && (
                <Text>{`Loading: ${boostCandidateNames[candidate]}`}</Text>
            )}
            {boosts.map((each) => (
                <Button key={each} onPress={() => pick(each)}>
                    {boostCandidateNames[each]}
                </Button>
            ))}
            <Text>{`Flip: ${flipCandidateNames[flip]}`}</Text>
            {flips.map((each) => (
                <Button key={each} onPress={() => pickFlip(each)}>
                    {flipCandidateNames[each]}
                </Button>
            ))}
            <Text>{`Jump: ${jumpCandidateNames[jump]}`}</Text>
            {jumps.map((each) => (
                <Button key={each} onPress={() => pickJump(each)}>
                    {jumpCandidateNames[each]}
                </Button>
            ))}
            <Text>{`Hit: ${hitCandidateNames[hit]}`}</Text>
            {hits.map((each) => (
                <Button key={each} onPress={() => pickHit(each)}>
                    {hitCandidateNames[each]}
                </Button>
            ))}
        </>
    );
}

/** The devtools the sound's area adds. */
export const soundDevtools: DevtoolsSeam = {
    panels: [{ title: "Sound", component: SoundPanel }],
    playtestActions: [
        ...boosts.map((each) => ({
            name: `Boost ${each}`,
            group: "Sound",
            run: () => {
                useBoostCandidate.getState().pick(each);
                return `The boost and the lift play the ${boostCandidateNames[each].toLowerCase()} in ${pickSeconds} s, once its files have had that long to load.`;
            },
        })),
        ...flips.map((each) => ({
            name: `Flip ${each}`,
            group: "Sound",
            run: () => {
                useFlipCandidate.getState().pick(each);
                return `The flip plays the ${flipCandidateNames[each].toLowerCase()}.`;
            },
        })),
        ...jumps.map((each) => ({
            name: `Jump ${each}`,
            group: "Sound",
            run: () => {
                useJumpCandidate.getState().pick(each);
                return `The jump plays the ${jumpCandidateNames[each].toLowerCase()}.`;
            },
        })),
        ...hits.map((each) => ({
            name: `Hit ${each}`,
            group: "Sound",
            run: () => {
                useHitCandidate.getState().pick(each);
                return `The ball's hit plays the ${hitCandidateNames[each].toLowerCase()} at each grade.`;
            },
        })),
    ],
};
