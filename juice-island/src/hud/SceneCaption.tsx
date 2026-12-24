import {
    Panel,
    Slot,
    Text,
    useLoading,
    usePlayer,
    useTrait,
} from "@spawnite/engine";
import {
    TutorialsTrait,
    useCompleteTutorial,
    type Tutorial,
    type TutorialPageEnd,
} from "@spawnite/engine/tutorials";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { islandIntroTutorial, lobbyIntroTutorial } from "../controls/tutorials";
import { useIslandSeconds } from "../views/islandSeconds";
import { useIsIslandCovered } from "./useIsIslandCovered";

//  Each scene's caption: one short line the first time the player meets
//  the island and the lobby, so the first seconds say what the place is
//  for before a hand points at what to do. It takes no tap.

/** Seconds the island's caption stands before it goes for good. */
const islandCaptionSeconds = 5;

/** What the island is for. */
const islandCaptionLine = "Grow fruit, press juice, sell bottles";
/** What the lobby is for, and how to make an island. */
export const lobbyCaptionLine = "Sail to an island or create one";

/** Whether the room says `tutorial`'s caption is due for the page's
 *  player. */
export function useIsCaptionDue(tutorial: Tutorial<TutorialPageEnd>) {
    const progress = useTrait(usePlayer(), TutorialsTrait);
    return !!progress?.eligible.includes(tutorial.name);
}

/** When a caption first showed, and in which tutorials run. */
interface CaptionStart {
    run: number;
    at: number;
}

interface IslandCaptionProps {
    hasGoal: boolean;
}

/** The opening goal explains the island to the player who can act on
 *  it. Visitors and later arrivals get the timed introduction. */
export function IslandCaption({ hasGoal }: IslandCaptionProps) {
    const isDue = useIsCaptionDue(islandIntroTutorial);
    const isLoading = useLoading((state) => state.covered);
    const isCovered = useIsIslandCovered();
    if (!isDue || (hasGoal ? isLoading : isCovered)) return null;
    return <IslandIntroduction hasGoal={hasGoal} />;
}

function IslandIntroduction({ hasGoal }: IslandCaptionProps) {
    const complete = useCompleteTutorial(islandIntroTutorial);
    const run = useTrait(usePlayer(), TutorialsTrait)?.run;
    const now = useIslandSeconds();
    const [start, setStart] = useState<CaptionStart | null>(null);
    if (run !== undefined && start?.run !== run) setStart({ run, at: now });
    const isDone =
        hasGoal ||
        (start?.run === run &&
            start !== null &&
            now - start.at >= islandCaptionSeconds);
    const sent = useRef<number | undefined>(undefined);
    useEffect(() => {
        if (!isDone || run === undefined || sent.current === run) return;
        sent.current = run;
        void complete();
    }, [isDone, run, complete]);
    if (isDone) return null;
    return (
        <Panel
            slot={Slot.Center}
            className="island-hud pointer-events-none -translate-y-[24vh] items-center"
        >
            <CaptionLine line={islandCaptionLine} />
        </Panel>
    );
}

/** The lobby's caption, at the lobby's foot, which stands the whole first
 *  visit, until `useEndLobbyCaption` completes it as the lobby closes. */
export function LobbyCaption() {
    const isDue = useIsCaptionDue(lobbyIntroTutorial);
    if (!isDue) return null;
    return (
        <Panel
            slot={Slot.Bottom}
            className="island-hud pointer-events-none items-center"
        >
            <CaptionLine line={lobbyCaptionLine} />
        </Panel>
    );
}

/** Completes the lobby's caption as the lobby goes from open to closed,
 *  whether the player closes it, sails or makes an island. Called from
 *  the HUD that outlives the lobby, since React's development build mounts
 *  a component twice and an unmount would end it as it opens. */
export function useEndLobbyCaption(isLobbyOpen: boolean) {
    const isDue = useIsCaptionDue(lobbyIntroTutorial);
    const complete = useCompleteTutorial(lobbyIntroTutorial);
    const wasOpen = useRef(isLobbyOpen);
    useEffect(() => {
        if (wasOpen.current && !isLobbyOpen && isDue) void complete();
        wasOpen.current = isLobbyOpen;
    }, [isLobbyOpen, isDue, complete]);
}

interface CaptionLineProps {
    line: string;
}

/** A caption's parchment line, which grows from its middle as it comes. */
function CaptionLine({ line }: CaptionLineProps) {
    return (
        <LazyMotion features={domAnimation}>
            <m.div
                initial={{ scale: 0.4 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 520, damping: 22 }}
            >
                <Text
                    as="output"
                    className="island-parchment block w-max max-w-[min(26em,86vw)] rounded-full px-4 py-2 text-center text-[1.15em] text-balance"
                >
                    {line}
                </Text>
            </m.div>
        </LazyMotion>
    );
}
