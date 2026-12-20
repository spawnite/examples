import {
    Align,
    Button,
    ButtonVariant,
    Gap,
    Panel,
    restartGame,
    Slot,
    Stack,
    Text,
} from "@spawnite/engine";
import { IslandListWait, useIslandListWait } from "./islandListWait";

interface IslandNotice {
    line: string;
    action: string;
}

/** Where the app serves the page no islands: a page kept through the
 *  player's sign-in, which reads them again once it reloads, or an app
 *  older than the page, which a reload does not change. */
export const islandsReload: IslandNotice = {
    line: "Your islands aren't showing right now.",
    action: "Reload game",
};

/** What the lobby says over its empty sea while the island list is late
 *  or unavailable. */
const notices: Partial<Record<IslandListWait, IslandNotice>> = {
    [IslandListWait.Late]: {
        line: "The island list is slow to load.",
        action: "Try again",
    },
    [IslandListWait.Unavailable]: islandsReload,
};

/** A notice's line, with the button that loads the game again. */
export function IslandNoticeLine({ line, action }: IslandNotice) {
    return (
        <Stack gap={Gap.Small} align={Align.Center}>
            <Text as="output" className="island-wood island-outlined px-3 py-1">
                {line}
            </Text>
            <Button
                variant={ButtonVariant.Plain}
                onPress={restartGame}
                className="island-button island-button-go island-outlined pointer-events-auto px-3 py-1"
            >
                {action}
            </Button>
        </Stack>
    );
}

/** The notice over the lobby's sea when its island list is late or
 *  unavailable. */
export function IslandListNotice() {
    const notice = notices[useIslandListWait()];
    if (notice === undefined) return null;
    return (
        <Panel slot={Slot.Center} className="island-hud">
            <IslandNoticeLine {...notice} />
        </Panel>
    );
}
