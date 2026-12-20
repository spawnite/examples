import { Toggle } from "@spawnite/engine";
import { useStandingSetBands } from "../views/set/setCues";
import type { DevtoolsSeam } from "./seam";

//  The set's devtools: the reach's bands standing under the car whenever a
//  set is in reach, which players see only through a press's pulse.

function SetPanel() {
    const isShown = useStandingSetBands((state) => state.isShown);
    const show = useStandingSetBands((state) => state.show);
    return (
        <Toggle label="Standing reach bands" value={isShown} onChange={show} />
    );
}

export const setDevtools: DevtoolsSeam = {
    panels: [{ title: "Set", component: SetPanel }],
    playtestActions: [],
};
