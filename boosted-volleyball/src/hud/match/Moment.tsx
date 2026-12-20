import type { CSSProperties } from "react";
import { Text } from "@spawnite/engine";
import { Side } from "../../rules/sides";
import type { ServeCall } from "../scoreboard";

//  The dead ball: beside the scoring team's digits, a POINT slab with one
//  caption, the scorer or the fault, MATCH on the winning point's, then
//  the serve's call to every player and the local server's serve line
//  with a gold count until the serve. Before the match's first serve, a
//  line while a player's page is still loading, then a 3, 2, 1 under the
//  score with the serving side beside it, then GO! in gold.

/** What stands by the score, or null in play. */
export type MomentShown =
    | {
          kind: "point";
          side: Side;
          /** The scorer's name, or null for a fault's point or a bot's. */
          scorer: string | null;
          /** The fault, such as "Double touch", or the point's words. */
          words: string;
          /** POINT, or MATCH on the point that wins it. */
          slab: "POINT" | "MATCH";
      }
    | {
          kind: "serve";
          /** "YOUR SERVE" for the local server alone, or null. */
          words: string | null;
          /** The countdown's seconds, or null once it ends. */
          count: number | null;
          /** Said to every player over the serve, such as MATCH POINT. */
          call: ServeCall | null;
      }
    | {
          /** The first serve's count has yet to start: a player's page is
           *  still loading, and every car is held. */
          kind: "waiting";
      }
    | {
          /** The count before the match's first serve: 3, 2 and 1, then
           *  GO! as the serve goes live. */
          kind: "count";
          beat: string;
          /** Who serves, beside the 3, 2 and 1: "YOUR SERVE" for the
           *  local server, the server's name, or TEAMMATE SERVES, to the
           *  server's teammate, and the side's word to the other side.
           *  Null with GO!. */
          serve: { side: Side; words: string } | null;
          /** GO! on the page whose car serves: drawn only while the held
           *  ball stands clear of it, which the page reads each frame. */
          isServerPage?: boolean;
      };

/** The count's start beat, drawn in its own colour. */
export const goBeat = "GO!";

const slabClass: Record<Side, string> = {
    [Side.Orange]: "is-orange",
    [Side.Blue]: "is-blue",
};

export function Moment({ moment }: { moment: MomentShown | null }) {
    if (!moment) return null;
    if (moment.kind === "count") {
        const style: CSSProperties & Record<"--column", number> = {
            "--column": moment.beat === goBeat ? 5 : Number(moment.beat) - 1,
        };
        return (
            <Text as="div" key="count" className="ss-count">
                {/* Keyed on the number, so each beat lands anew. */}
                <Text
                    as="div"
                    key={moment.beat}
                    style={style}
                    className={`ss-count-beat${moment.beat === goBeat ? " is-go" : ""}${moment.isServerPage ? " is-server-page" : ""}`}
                >
                    {moment.beat}
                </Text>
                {moment.serve && (
                    <Text
                        as="div"
                        className={`ss-count-serve ${slabClass[moment.serve.side]}`}
                    >
                        <Text>{moment.serve.words}</Text>
                    </Text>
                )}
            </Text>
        );
    }
    if (moment.kind === "waiting")
        return (
            <Text as="div" key="waiting" className="ss-moment">
                <Text as="div" className="ss-serve-line">
                    <Text className="ss-serve-word">WAITING FOR PLAYERS</Text>
                </Text>
            </Text>
        );
    if (moment.kind === "serve")
        return (
            <Text as="div" key="serve" className="ss-moment">
                {moment.call && (
                    <Text
                        as="div"
                        className={`ss-call${moment.call.isGold ? " is-gold" : ""}`}
                    >
                        <Text>{moment.call.words}</Text>
                    </Text>
                )}
                {moment.words && (
                    <Text as="div" className="ss-serve-line">
                        <Text className="ss-serve-word">{moment.words}</Text>
                        {moment.count !== null && (
                            <Text key={moment.count} className="ss-serve-count">
                                {moment.count}
                            </Text>
                        )}
                    </Text>
                )}
            </Text>
        );
    return (
        <Text as="div" key="point" className="ss-moment">
            <Text as="div" className={`ss-slab ${slabClass[moment.side]}`}>
                <Text>{moment.slab}</Text>
            </Text>
            <Text as="div" className={`ss-caption ${slabClass[moment.side]}`}>
                <Text>
                    {moment.scorer ? (
                        <>
                            <Text className="ss-caption-name">
                                {moment.scorer}
                            </Text>{" "}
                            {moment.words}
                        </>
                    ) : (
                        moment.words
                    )}
                </Text>
            </Text>
        </Text>
    );
}
