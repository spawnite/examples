import { NewsRank, TopNews } from "./topSlots";
import { Gap, Icon, Row, Text, useWorldRead } from "@spawnite/engine";
import { readLocalPlayer } from "@spawnite/engine/core";
import { formatClock } from "./clock";
import { Material, materialNames } from "../gathering/resources";
import {
    formatBellWaitLine,
    placeReaderInRing,
    readStartState,
    readWindowFacts,
    readWindowNeeds,
    type WindowFacts,
    type WindowNeed,
} from "../lantern/windowState";
import { useLanternPanel } from "../lantern/LanternPanel";
import { findLocalHome } from "../night/homeNight";
import { NightBillTrait } from "../night/setup";

//  The night a home sets up, in one plain line under the time for a member
//  who is not at its lantern: the one kind it still needs, or that it needs
//  more materials, a spark named, then that it is ready, with how to start
//  it. What is in
//  already stands in the lantern's window. A home in line for its bell, and
//  an offered place, have a line of their own under the bar.

/** One thing the lantern still needs: how many are short of how many. */
export interface MissingNeed {
    key: Material | "spark";
    short: number;
    need: number;
}

/** The strip's words. */
export type AwayStripState =
    | { kind: "waiting"; line: string }
    | {
          kind: "setup";
          /** What the lantern still needs, none once the night is ready. */
          missing: readonly MissingNeed[];
          /** Whether the member stands in the ring to fight it. */
          isIn: boolean;
      };

/** The strip for `facts`, or null while there is no night to follow: none
 *  set up, fought already, nobody at the lantern to start it, or all of it
 *  in while the bell still waits on something else, which its own line or
 *  the lantern's window says. */
export function readAwayStrip(facts: WindowFacts): AwayStripState | null {
    if (facts.isFought) return null;
    const { bill, account, wait } = facts;
    if (wait)
        return wait.offeredSeconds > 0
            ? null
            : {
                  kind: "waiting",
                  line: formatBellWaitLine(wait.ahead + 1, {
                      isMissed: wait.isMissed,
                      isPineHeld: wait.isPineHeld,
                  }),
              };
    //  Judged as if the member stood in the ring, as the map's card and the
    //  tracker read it, so what they put in counts while they are away.
    const placed = { ...facts, bill: placeReaderInRing(bill, account) };
    const window = readWindowNeeds(placed);
    //  A replay stakes nothing: its boost is all it asks.
    const needs = window.pick.isRise
        ? window.needs
        : window.needs.filter(({ key }) => key === "boost");
    const inRing = bill.spots.filter(({ isIn }) => isIn);
    if (needs.length === 0 || bill.puts.length === 0 || inRing.length === 0)
        return null;
    const missing = listMissing(needs);
    if (missing.length === 0 && readStartState(placed).kind !== "ready")
        return null;
    return {
        kind: "setup",
        missing,
        isIn: inRing.some((spot) => spot.account === account),
    };
}

/** What is short of `needs`, in their order: the boost's embers count with
 *  the stake's, since the player brings both as one. */
function listMissing(needs: readonly WindowNeed[]): MissingNeed[] {
    const missing = new Map<MissingNeed["key"], MissingNeed>();
    for (const need of needs) {
        if (need.short <= 0) continue;
        const key = need.key === "boost" ? Material.Ember : need.key;
        const sum = missing.get(key) ?? { key, short: 0, need: 0 };
        missing.set(key, {
            key,
            short: sum.short + need.short,
            need: sum.need + need.need,
        });
    }
    return [...missing.values()];
}

/** What `need` is short of, in words: embers and sparks one by one, and
 *  the rest by amount, such as "127 more blackwood". */
function formatShort({ key, short }: MissingNeed) {
    if (key === "spark")
        return `${short} more ${short === 1 ? "spark" : "sparks"}`;
    const name = materialNames[key].displayName.toLowerCase();
    return key === Material.Ember && short !== 1
        ? `${short} more ${name}s`
        : `${short} more ${name}`;
}

/** The home's wait for its bell as a line of the top's news row, while a
 *  fought night holds the night row. */
export function AwayWaitNews() {
    const strip = useAwayStrip(true);
    if (strip?.kind !== "waiting") return null;
    return (
        <TopNews rank={NewsRank.Notice}>
            <AwayWaitLine line={strip.line} />
        </TopNews>
    );
}

/** The away strip's state for the local player, or null where none shows:
 *  the wait alone where `isWaitingOnly` or the lantern is in reach. */
export function useAwayStrip(isWaitingOnly: boolean) {
    const inReach = useLanternPanel((state) => state.inReach);
    const open = useLanternPanel((state) => state.lantern);
    return useWorldRead((world) => {
        const home = findLocalHome(world);
        if (!home || open === home) return null;
        const showOnlyWait = isWaitingOnly || inReach === home;
        if (showOnlyWait && !readLocalPlayer(world)?.get(NightBillTrait)?.wait)
            return null;
        const facts = readWindowFacts(world, home);
        const status = facts && readAwayStrip(facts);
        return !showOnlyWait || status?.kind === "waiting" ? status : null;
    });
}

/** The home's wait for its bell, on its plate. */
export function AwayWaitLine({ line }: { line: string }) {
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="Your home's night"
            className="ll-strip ll-strip-waiting"
        >
            <Icon name="timer" className="ll-strip-glyph ll-strip-lit" />
            <Text className="ll-strip-big ll-strip-lit">{line}</Text>
        </Row>
    );
}

/** The setup's line under the time: the one kind missing, such as
 *  "Tonight needs 127 more blackwood", or `writeSeveralNeeds` for two or
 *  more, then that it is ready with how to start it: the bell for a member
 *  in the ring, home for one outside it. The counts stand in the lantern's
 *  window. */
export function AwaySetupTag({
    setup: { missing, isIn },
}: {
    setup: Extract<AwayStripState, { kind: "setup" }>;
}) {
    const isReady = missing.length === 0;
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="Your home's night"
            className={isReady ? "ll-top-tag ll-top-lit" : "ll-top-tag"}
        >
            <Text>
                {missing.length > 1
                    ? writeSeveralNeeds(missing)
                    : !isReady
                      ? `Tonight needs ${formatShort(missing[0])}`
                      : isIn
                        ? readyLine
                        : "Tonight is ready: come home"}
            </Text>
        </Row>
    );
}

/** Two or more kinds short, named as one: the lantern's window lists them. */
export const severalNeedsLine = "Tonight needs more materials";

/** The line for two or more kinds short. A spark is no material, and a
 *  guardian's fight earns it, so it keeps its name beside the rest. */
function writeSeveralNeeds(missing: readonly MissingNeed[]) {
    const spark = missing.find(({ key }) => key === "spark");
    if (!spark) return severalNeedsLine;
    const sparks = spark.short === 1 ? "a spark" : `${spark.short} sparks`;
    return `Tonight needs ${sparks} and more materials`;
}

/** A night set up whole, for a player who can start it. */
export const readyLine = "Tonight is ready: ring the bell";

/** The place held for the player's home's night, and the seconds left on
 *  it, over the open map too. */
export function OfferLine({
    seconds,
    isInCircle,
}: {
    seconds: number;
    isInCircle: boolean;
}) {
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="A place is held for your home's night"
            className={isInCircle ? "ll-strip" : "ll-strip ll-strip-waiting"}
            style={{ visibility: "visible" }}
        >
            <Icon name="lantern" className="ll-strip-glyph ll-strip-lit" />
            <Text className="ll-strip-big">Your turn</Text>
            <Text className="ll-strip-sep">{null}</Text>
            <Text className="ll-strip-small">
                {isInCircle
                    ? "Start within"
                    : "Return to the ring and start within"}
            </Text>
            <Text className="ll-strip-big ll-strip-lit">
                {formatClock(seconds)}
            </Text>
        </Row>
    );
}
