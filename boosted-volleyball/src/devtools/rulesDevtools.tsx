import { Button, Text, useQuery, useTrait, useWorld } from "@spawnite/engine";
import { CommandStatus, sendCommand } from "@spawnite/engine/core";
import { useState } from "react";
import { ArenaTrait } from "../arena/arena";
import { botDrivers } from "../bots/botDrivers";
import { readArenaNumbers } from "../arena/dimensions";
import { MatchTrait, readServeSpot } from "../rules/match";
import { rallies } from "../rules/rallies";
import { readServeFlight, solveServeLob } from "../rules/serve";
import { Side } from "../rules/sides";
import { tuningDefaults } from "../tuning/defaults";
import { TuningTrait } from "../tuning/tuning";
import type { DevtoolsSeam } from "./seam";

//  The rules' devtools: start and end a match from the panel or from
//  `spawnite play action`, and a warning when the sliders leave no
//  timeout lob that clears the net wall and lands on its mark under the
//  serve cap. The rules' area owns this file.

/** The Match panel: the match's phase and score, its two buttons and the
 *  lob's warning. */
function MatchPanel() {
    const world = useWorld();
    const match = useTrait(useQuery(MatchTrait)[0], MatchTrait);
    const tuning =
        useTrait(useQuery(TuningTrait)[0], TuningTrait) ?? tuningDefaults;
    const arena =
        useTrait(useQuery(ArenaTrait)[0], ArenaTrait) ??
        readArenaNumbers(tuning);
    const [answer, setAnswer] = useState("");
    //  The room's own solve: from the serve spot fitted to the applied
    //  arena, at the room's 60 Hz tick.
    const { isFull } = solveServeLob(
        readServeSpot(tuning, Side.Orange, arena),
        Side.Blue,
        tuning,
        readServeFlight(tuning, arena, 1 / 60),
    );

    return (
        <>
            <Text>
                {match
                    ? `Match: ${match.phase}, ${match.orange} : ${match.blue}`
                    : "No match record yet"}
            </Text>
            <Button
                onPress={() =>
                    void sendCommand(
                        world,
                        rallies.commands.startMatch,
                        {},
                    ).then((result) =>
                        setAnswer(describeResult(result, "Match started.")),
                    )
                }
            >
                Start match
            </Button>
            <Button
                onPress={() =>
                    void sendCommand(world, rallies.commands.endMatch, {}).then(
                        (result) =>
                            setAnswer(
                                describeResult(
                                    result,
                                    "Back to free practice.",
                                ),
                            ),
                    )
                }
            >
                End match
            </Button>
            {answer && <Text>{answer}</Text>}
            {!isFull && (
                <Text>
                    No timeout lob clears the net wall and lands on its mark
                    under the serve cap: the room serves the deepest one at the
                    cap.
                </Text>
            )}
        </>
    );
}

/** A match command's answer in a line: `accepted` where the room took it,
 *  or the room's refusal. */
function describeResult(
    result: { readonly status: CommandStatus; readonly reason?: unknown },
    accepted: string,
) {
    if (result.status === CommandStatus.Accepted) return accepted;
    if (result.status === CommandStatus.Refused)
        return `Refused: ${String(result.reason)}.`;
    return `No answer from the room: ${result.status}.`;
}

/** The devtools the rules' area adds. */
export const rulesDevtools: DevtoolsSeam = {
    panels: [{ title: "Match", component: MatchPanel }],
    playtestActions: [
        {
            name: "Start match",
            group: "Match",
            run: async ({ send }) =>
                describeResult(
                    await send(rallies.commands.startMatch, {}),
                    "A match started: orange and blue, idle cars in the empty seats.",
                ),
        },
        {
            name: "Play with bots",
            group: "Match",
            run: async ({ send }) =>
                describeResult(
                    await send(botDrivers.commands.playWithBots, {}),
                    "Bots joined: a partner on your half and a pair across the net. Start match to play them.",
                ),
        },
        {
            name: "Clear bots",
            group: "Match",
            run: async ({ send }) =>
                describeResult(
                    await send(botDrivers.commands.clearBots, {}),
                    "The bots went home.",
                ),
        },
        {
            name: "End match",
            group: "Match",
            run: async ({ send }) =>
                describeResult(
                    await send(rallies.commands.endMatch, {}),
                    "Back to free practice.",
                ),
        },
    ],
};
