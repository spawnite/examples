import { DrillPanel } from "./DrillPanel";
import { playtestActions } from "./playtestActions";
import type { DevtoolsSeam } from "./seam";
import { TuningPanel } from "./TuningPanel";

/** The devtools the tuning tools' area adds. That area owns this file. */
export const practiceDevtools: DevtoolsSeam = {
    panels: [
        { title: "Tuning", id: "tuning", component: TuningPanel },
        { title: "Drills", id: "drills", component: DrillPanel },
    ],
    playtestActions,
};
