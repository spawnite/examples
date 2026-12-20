import type { PlaytestAction } from "@spawnite/devtools";
import { commandRefusalLines, CommandStatus } from "@spawnite/engine/core";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import { balls } from "../ball/balls";
import { FeedBallRefusal, PlaceBallRefusal } from "../ball/refusals";
import { readBallHold } from "../ball/ball";
import { findSideAt, Side } from "../rules/sides";
import { tuningDefaults } from "../tuning/defaults";
import { setLanternDev } from "../views/set/setLantern";
import { setRangeDev, type SetRangeOutcome } from "../views/set/SetRangeView";
import type { DevtoolsSeam } from "./seam";

//  The ball's tools for a play check: hold it where a hit starts, toss a
//  set by the net, drop a slow ball onto the car to set, or feed a fast
//  ball across the net. Each sends the creator's
//  `placeBall`, so it works in the room as well as alone.

/** Throws with the refusal's line where `result` did not land. */
function requireAccepted(
    result: Awaited<ReturnType<DevtoolsActionContext["send"]>>,
) {
    if (result.status === CommandStatus.Accepted) return;
    if (
        result.status === CommandStatus.Refused &&
        result.reason === PlaceBallRefusal.DrillHolds
    )
        throw new Error(
            "The drill in play would move a held ball: switch to free play, which holds it on the free-play hold.",
        );
    if (
        result.status === CommandStatus.Refused &&
        result.reason === PlaceBallRefusal.OutsideCourt
    )
        throw new Error(
            "The ball would meet a wall, its curve or the net wall there: place it further in.",
        );
    if (result.status === CommandStatus.Refused)
        throw new Error(
            commandRefusalLines[
                result.reason as keyof typeof commandRefusalLines
            ] ?? `The court refused it: ${result.reason}.`,
        );
    throw new Error("The court did not answer: run it again.");
}

/** Places the ball at `at`, moving at `velocity`, or held with none. */
async function placeBall(
    context: DevtoolsActionContext,
    at: { x: number; y: number; z: number },
    velocity = { x: 0, y: 0, z: 0 },
) {
    requireAccepted(
        await context.send(balls.commands.placeBall, {
            ...at,
            vx: velocity.x,
            vy: velocity.y,
            vz: velocity.z,
            atHold: false,
        }),
    );
}

/** The side of the net `x` lies on, as a player names it. */
function readSideName(x: number) {
    return findSideAt(x) === Side.Orange ? "orange" : "blue";
}

/** The toss: from 3 m short of the net on the orange side, straight up. */
const tossFrom = { x: -3, y: 2, z: 0 };
const tossVelocity = { x: 0, y: 6, z: 0 };

/** The feed: from the blue side, over the net toward orange. */
const feedFrom = { x: 8, y: 4, z: 0 };
const feedVelocity = { x: -14, y: 5, z: 0 };

const ballActions: PlaytestAction[] = [
    {
        name: "Hold the ball",
        group: "Ball",
        run: async (context) => {
            //  The room resolves the free-play hold as the arena stands.
            requireAccepted(
                await context.send(balls.commands.placeBall, {
                    x: 0,
                    y: 0,
                    z: 0,
                    vx: 0,
                    vy: 0,
                    vz: 0,
                    atHold: true,
                }),
            );
            const at = readBallHold(tuningDefaults);
            return `The ball waits on the free-play hold, straight ahead of the practice spawn, ${Math.abs(at.x)} m from the net on the ${readSideName(at.x)} side and ${at.y} m up at the default tuning: drive into it, or jump and roll into it. Practice spawn x and Serve ball height move it, on Rebuild arena.`;
        },
    },
    {
        name: "Toss a set",
        group: "Ball",
        run: async (context) => {
            await placeBall(context, tossFrom, tossVelocity);
            //  The apex under the default gravity, before drag.
            const apex =
                tossFrom.y +
                (tossVelocity.y * tossVelocity.y) /
                    (2 * tuningDefaults.ballGravity);
            return `The ball rises from ${Math.abs(tossFrom.x)} m short of the net on the ${readSideName(tossFrom.x)} side to about ${apex.toFixed(1)} m at the default gravity, and falls back: meet it on the way down.`;
        },
    },
    {
        name: "Feed a slow ball to the car",
        group: "Ball",
        run: async (context) => {
            const result = await context.send(balls.commands.feedSlowBall, {});
            if (
                result.status === CommandStatus.Refused &&
                result.reason === FeedBallRefusal.NoCar
            )
                throw new Error("You drive no car yet: join the court first.");
            if (
                result.status === CommandStatus.Refused &&
                result.reason === FeedBallRefusal.InMatch
            )
                throw new Error(
                    "A match plays the ball here: feed one in a practice room with no match running.",
                );
            if (
                result.status === CommandStatus.Refused &&
                result.reason === FeedBallRefusal.NoRoom
            )
                throw new Error(
                    "No slow feed fits between your car and the roof, or under the fastest ball the set takes: drive down, raise the roof, or raise Fastest ball it takes.",
                );
            requireAccepted(result);
            return "A slow ball drops toward your car's roof. Press F as it comes. The hex band shows how far you can reach.";
        },
    },
    {
        name: "Feed a fast ball",
        group: "Ball",
        run: async (context) => {
            await placeBall(context, feedFrom, feedVelocity);
            const speed = Math.sqrt(
                feedVelocity.x * feedVelocity.x +
                    feedVelocity.y * feedVelocity.y,
            );
            return `The ball comes over the net from the ${readSideName(feedFrom.x)} side at about ${Math.round(speed)} m/s: return it.`;
        },
    },
];

/** Starts a press's lantern on every car at once, for a cost proof, and
 *  shows or hides the band over the ball. */
const setLookActions: PlaytestAction[] = [
    ...[true, false].map((isShown): PlaytestAction => ({
        name: `Set range band ${isShown ? "on" : "off"}`,
        group: "Set look",
        run: () => {
            setLanternDev.isBandShown = isShown;
            return Promise.resolve(
                isShown
                    ? "A band marks where the expanding dome crosses the ball."
                    : "The range band over the ball is hidden.",
            );
        },
    })),
    ...(["took", "nothing"] as const).map(
        (outcome: SetRangeOutcome): PlaytestAction => ({
            name: `Set range every car ${outcome}`,
            group: "Set look",
            run: () => {
                setRangeDev.everyCar = outcome;
                return Promise.resolve(
                    `Every car on the page draws a press's lantern that ${outcome === "took" ? "took" : "found nothing"}, from its next frame.`,
                );
            },
        }),
    ),
];

/** The devtools the ball's area adds. That area owns this file. */
export const ballDevtools: DevtoolsSeam = {
    panels: [],
    playtestActions: [...ballActions, ...setLookActions],
};
