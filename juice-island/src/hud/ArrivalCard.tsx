import {
    Heading,
    Panel,
    Slot,
    Text,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import { useIsIslandCovered } from "./useIsIslandCovered";
import { readBrand } from "../brand/brandRecord";
import { readHelpers } from "../juice/stations";
import { describeFair } from "./FestivalSheet";
import { useEffect, useRef } from "react";
import { playIslandName } from "../lobby/lobbyIslands";
import { useLobby } from "../lobby/lobbyStore";
import {
    findDockTaskRow,
    findNextStep,
    readChosenTask,
    readDockBoard,
} from "../dock/dockBoard";
import { countStars } from "./DockBoardSheet";
import { useSelfId } from "./crew";
import { useHud } from "./hudStore";
import { useIsland, type Island } from "./islandIdentity";
import { findWindowOn, nameFruit, Weather, weathers } from "../weather/weather";

/** Seconds the card stands before it goes. */
export const arrivalCardSeconds = 5;

/** The id of the world a room under `spawnite dev` or a playtest holds,
 *  where nobody has a standing. */
const developmentIslandId = "dev";

/** What the card says on an island: welcome home, or whose island the
 *  visitor is on and what a visitor does there, which the arrival markers
 *  then point at. */
function describeArrival(island: Island, hasWorkers: boolean) {
    //  Play's own name for a new island stands only until the game names it.
    if (island.isOwner)
        return {
            title:
                island.name === playIslandName
                    ? "Welcome home"
                    : `Welcome home to ${island.name}`,
            lines: [],
        };
    if (!island.isVisiting)
        return {
            title:
                island.id === developmentIslandId
                    ? "Welcome home"
                    : `Welcome back to ${island.name}`,
            lines: [],
        };
    return {
        title: `Visiting ${island.name}`,
        lines: island.isPublic
            ? [
                  "A public island",
                  "Pick, press and load with everyone here, and spend the treasury on trees, presses and helpers.",
              ]
            : [
                  island.ownerName === null
                      ? "A friend's island"
                      : `${island.ownerName}'s island`,
                  hasWorkers
                      ? "Pick fruit, press juice and load the boat. The crew spends the treasury."
                      : "The crew has no workers for you to send yet. Look around until it hires one.",
              ],
    };
}

/** The weather on now as a line of the card, or "" for none. */
export function describeWeatherOn(world: World) {
    const window = findWindowOn(world);
    if (!window) return "";
    if (window.weather === Weather.Rain)
        return `Raining: the orchards grow ${weathers.rain.multiplier} times as fast`;
    return window.hotFruit
        ? `A hot afternoon: ${nameFruit(window.hotFruit)} juice sells for ${weathers.heat.multiplier} times its price`
        : "A hot afternoon";
}

/** The dock's chosen task and the track's next step, as the card shows
 *  them: "At the dock: Sell bottles, 9 of 24. 2 stars to the awning". */
export function describeDockTask(world: World) {
    const chosen = readChosenTask(world);
    const row = chosen && findDockTaskRow(chosen.task);
    const board = readDockBoard(world);
    if (!chosen || !row || !board) return null;
    const next = findNextStep(board.earned);
    const reward = next
        ? ` ${countStars(next.stars - board.stars)} to the ${next.name.toLowerCase()}`
        : "";
    return `At the dock: ${row.name}, ${chosen.count} of ${chosen.target}.${reward}`;
}

/** On arriving: a parchment card under a wooden plaque for a few seconds,
 *  after Animal Crossing's Dodo Airlines arrival, once the loading cover
 *  lifts. Once for each island the room holds. */
export function ArrivalCard() {
    const island = useIsland();
    const isSeated = useSelfId() !== null;
    const isCovered = useIsIslandCovered();
    //  The card waits for the lobby, so it greets the island the player
    //  stays on.
    const isLobbyOpen = useLobby((state) => state.isOpen);
    const dockLine = useWorldRead(describeDockTask);
    const hasWorkers = useWorldRead(
        (world) => (readHelpers(world)?.workers ?? 0) > 0,
    );
    const weatherLine = useWorldRead(describeWeatherOn);
    const fairLine = useWorldRead(describeFair);
    const brandName = useWorldRead((world) => readBrand(world)?.name ?? "");
    const doneId = useHud((state) => state.greeted);
    const id = isSeated && !isLobbyOpen ? (island?.id ?? null) : null;
    const shown = useRef<typeof id>(null);
    const isTitleOnly =
        !island?.isVisiting && !dockLine && !fairLine && !brandName;
    useEffect(() => {
        if (id === null || doneId === id) return;
        // Let the hand retire a welcome the owner already saw. A card
        // with instructions needs a full reading after the interruption.
        if (isCovered) {
            if (isTitleOnly && shown.current === id)
                useHud.setState({ greeted: id });
            return;
        }
        shown.current = id;
        const timer = setTimeout(
            () => useHud.setState({ greeted: id }),
            arrivalCardSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [id, doneId, isCovered, isTitleOnly]);
    if (isCovered || island === null || id === null || doneId === id)
        return null;
    const arrival = describeArrival(island, hasWorkers);
    const { title } = arrival;
    //  A visitor learns what the weather does here; the crew has the boat
    //  card's line.
    const lines = [
        ...(brandName ? [`Home of ${brandName}`] : []),
        ...arrival.lines,
        ...(dockLine ? [dockLine] : []),
        ...(fairLine ? [fairLine] : []),
        ...(island.isVisiting && weatherLine ? [weatherLine] : []),
    ];
    const heading = (
        <Heading
            level={2}
            className="island-wood island-outlined px-6 py-1 text-[1.35em] whitespace-normal max-sm:text-[1.05em]"
        >
            {title}
        </Heading>
    );
    return (
        <Panel
            slot={Slot.Center}
            className="island-hud island-pop pointer-events-none -translate-y-[18vh] items-center"
        >
            {lines.length === 0 ? (
                <Text as="output" className="max-w-[86vw] text-center">
                    {heading}
                </Text>
            ) : (
                <Text
                    as="output"
                    className="island-framed flex max-w-[min(26em,86vw)] flex-col items-center gap-1 px-5 pt-1 pb-3 text-center whitespace-normal [&>h2]:-mt-[1.2em]"
                >
                    {heading}
                    {lines.map((line) => (
                        <Text key={line} as="span" className="island-ink">
                            {line}
                        </Text>
                    ))}
                </Text>
            )}
        </Panel>
    );
}
