import { Button, Text, useWorld, useWorldRead } from "@spawnite/engine";
import { readDevtoolsActionContext } from "@spawnite/engine/devtools";
import { useMemo, useState } from "react";
import { readArena } from "../arena/arena";
import { MachineFeedLimit, readMachineSet } from "../bots/machine";
import { useHitHistory } from "../hud/hitHistory";
import {
    DrillKind,
    isDrillSpawnEditable,
    readDrill,
    readDrillMachineFeed,
    readDrillResets,
    readSmashSetFromNet,
} from "../practice/drills";
import { tuningDefaults, type TuningKey } from "../tuning/defaults";
import { readAppliedKey, readTuningRevision } from "../tuning/tuning";
import { readDrillPanelActions } from "./playtestActions";

//  The Drills panel: the drill in play and its spawn, the practice's
//  steps as buttons, and the last ten hits of every car with the tuning
//  revision each came under, so a tuning session compares hits after the
//  readout has gone.

const drillNames: Record<DrillKind, string> = {
    [DrillKind.FreePlay]: "Free play",
    [DrillKind.Smash]: "Smash",
    [DrillKind.Dig]: "Dig",
    [DrillKind.WallRead]: "Wall read",
    [DrillKind.Serve]: "Serve",
    [DrillKind.Hang]: "Hanging ball",
};

const feedLimitLabels: Record<MachineFeedLimit, string> = {
    [MachineFeedLimit.Floor]: "the floor",
    [MachineFeedLimit.Net]: "the net",
    [MachineFeedLimit.Roof]: "the roof",
    [MachineFeedLimit.TopEdge]: "the angled top edge",
    [MachineFeedLimit.EndWall]: "the end wall",
    [MachineFeedLimit.SideWall]: "the side wall",
    [MachineFeedLimit.CornerWall]: "the corner wall",
    [MachineFeedLimit.SpeedCap]: "the speed cap",
    [MachineFeedLimit.BankAngle]: "the bank angle",
};

function describeFeedBlock(limit: MachineFeedLimit) {
    if (limit === MachineFeedLimit.BankAngle)
        return "No bank can reach the spawn line.";
    if (limit === MachineFeedLimit.SpeedCap)
        return "The feed needs more speed than the ball's speed cap.";
    return `The feed needs more clearance from ${feedLimitLabels[limit]}.`;
}

/** The tuning keys the machine's set reads. */
const setKeys = [
    "ballRadius",
    "ballGravity",
    "ballDrag",
    "ballSpeedCap",
    "setRise",
    "machineLaunchHeight",
] as const satisfies readonly TuningKey[];

/** The smash drill's set as the machine launches it on the court as it
 *  stands, solved again only when one of its inputs changes. */
function useMachineSet() {
    const inputs = useWorldRead((world) => {
        const { drill, spawnX } = readDrill(world);
        if (drill !== DrillKind.Smash) return null;
        const court = readArena(world);
        if (!court) return null;
        const sign: -1 | 1 = spawnX <= 0 ? -1 : 1;
        const set: Partial<Record<TuningKey, number>> = {};
        for (const key of setKeys) set[key] = readAppliedKey(world, key);
        //  The shot under way's distance from the net, Deep's included.
        set.drillSetFromNet = readSmashSetFromNet(world, spawnX);
        return { sign, court, set };
    });
    return useMemo(
        () =>
            inputs &&
            readMachineSet(
                { ...tuningDefaults, ...inputs.set },
                inputs.sign,
                inputs.court,
            ),
        [inputs],
    );
}

export function DrillPanel() {
    const world = useWorld();
    const actions = useMemo(() => readDrillPanelActions(world), [world]);
    const { drill, feed, resets, revision } = useWorldRead((world) => {
        const drill = readDrill(world);
        return {
            drill,
            feed: readDrillMachineFeed(world, drill),
            resets: readDrillResets(world),
            revision: readTuningRevision(world).revision,
        };
    });
    const set = useMachineSet();
    const hits = useHitHistory();
    const [note, setNote] = useState("");
    return (
        <Text as="div" className="flex flex-col gap-2 text-xs">
            <Text tabular>
                {`${drillNames[drill.drill]} · spawn (${drill.spawnX.toFixed(1)}, ${drill.spawnZ.toFixed(1)}) · ${resets} resets · tuning rev ${revision}`}
            </Text>
            <Text as="div" className="flex flex-wrap gap-2">
                {actions
                    .filter(
                        ({ name }) =>
                            name !== "Set spawn here" ||
                            isDrillSpawnEditable(drill.drill),
                    )
                    .map(({ name, run }) => (
                        <Button
                            key={name}
                            onPress={() =>
                                void Promise.resolve()
                                    .then(() =>
                                        run(readDevtoolsActionContext()),
                                    )
                                    .then((said) => setNote(said ?? ""))
                                    .catch((error: unknown) =>
                                        setNote(
                                            error instanceof Error
                                                ? error.message
                                                : String(error),
                                        ),
                                    )
                            }
                        >
                            {name}
                        </Button>
                    ))}
            </Text>
            {set && (
                <Text tabular>
                    {`Set ${Math.abs(set.position.x).toFixed(1)} m from the net, ${set.position.y.toFixed(1)} m up to ${set.apex.toFixed(1)} m${set.limits.length > 0 ? `, held by the ${set.limits.join(", the ")}` : ""}`}
                </Text>
            )}
            {drill.lastFeedBlock && (
                <Text>{`The last attempt held the ball. ${describeFeedBlock(drill.lastFeedBlock)}`}</Text>
            )}
            {feed && feed.blockedBy === null && (
                <Text tabular>
                    {`Next attempt: ${feed.speed.toFixed(1)} m/s at ${feed.angleDegrees.toFixed(1)}° from ${feed.position.y.toFixed(1)} m, side target ${feed.targetZ.toFixed(1)} m, every ${feed.intervalSeconds.toFixed(1)} s.`}
                </Text>
            )}
            {feed?.blockedBy && (
                <Text>{`The next attempt would hold the ball. ${describeFeedBlock(feed.blockedBy)} Adjust the Practice sliders.`}</Text>
            )}
            {feed && (feed.limits.length > 0 || feed.isWidestDrive) && (
                <Text>{`Next attempt limited by ${[
                    ...feed.limits.map((limit) => feedLimitLabels[limit]),
                    ...(feed.isWidestDrive
                        ? ["the drive's widest angle, 60°"]
                        : []),
                ].join(", ")}.`}</Text>
            )}
            <Text>
                The down arrow, Backspace or the d-pad down resets the drill.
            </Text>
            {note && <Text>{note}</Text>}
            {hits.map(({ words, revision, count }) => (
                <Text as="div" tabular key={count}>
                    {`${words.grade} ${words.speed} · ${words.details.join(" · ")} · tuning rev ${revision}`}
                </Text>
            ))}
        </Text>
    );
}
