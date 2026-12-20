import type { DevtoolsSeam } from "../../devtools/seam";
import { proofStates, setProofState } from "./proofState";

//  The proof route's states as playtest actions, "Proof rank-placed" and
//  the like, and "Proof off", for `spawnite play action` and a shot list.

export const proofDevtools: DevtoolsSeam = {
    panels: [],
    playtestActions: [
        ...proofStates.map((state) => ({
            name: `Proof ${state}`,
            group: "Screens",
            run: () => {
                setProofState(state);
                return `Drawing the ${state} proof.`;
            },
        })),
        {
            name: "Proof off",
            group: "Screens",
            run: () => {
                setProofState(null);
                return "The proof is off.";
            },
        },
    ],
};
