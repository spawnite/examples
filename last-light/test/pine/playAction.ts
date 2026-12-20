import { createDevtoolsActionContext } from "@spawnite/engine/testing";
import { sendCommand } from "@spawnite/engine";
import { playtestActions } from "../../src/devtools/playtestActions";
import { formatPlaytestActionName } from "@spawnite/devtools";
import type { NightScene } from "../night/scene";

//  The Play tools' actions run on a test's room, as the Play tools run
//  them: each send followed by a step, as a page's would be.

/** Runs the Play tools action named `name` on `night`'s world and answers
 *  its line. */
export async function runPlayAction(night: NightScene, name: string) {
    const action = playtestActions.find(
        (each) => formatPlaytestActionName(each) === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    const context = createDevtoolsActionContext(night.world, {
        send: (handle, payload, ...options) => {
            const sent = sendCommand(night.world, handle, payload, ...options);
            night.step(0.6);
            return sent;
        },
    });
    return await action.run(context);
}
