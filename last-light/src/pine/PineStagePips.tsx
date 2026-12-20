import { Row } from "@spawnite/engine";
import { readStagePips } from "./calls";

//  The Pine's three timed stages by its flame's bar: a filled pip for each
//  cleared, a lit one for the stage that runs, a hollow one for each to
//  come.

/** The stage pips on the Pine's line. */
export function PineStagePips(props: Parameters<typeof readStagePips>[0]) {
    const pips = readStagePips(props);
    return (
        <Row
            role="img"
            aria-label={`Stages: ${pips.join(", ")}`}
            className="ll-pine-pips"
        >
            {pips.map((pip, index) => (
                <Row key={index} className={`ll-pine-pip ll-pine-pip-${pip}`}>
                    {null}
                </Row>
            ))}
        </Row>
    );
}
