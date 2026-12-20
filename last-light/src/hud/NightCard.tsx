import {
    Hud,
    isMotionReduced,
    Panel,
    Slot,
    Stack,
    Text,
    useSettings,
    useWorldRead,
} from "@spawnite/engine";
import { nightCardWords, readNightCardState } from "./nightCardState";

//  The card before the first wave of a player's first night, over the
//  dark's arrival: the night's name, then its four lines one after
//  another, as Darkest Dungeon's narrator and Hades' boon titles
//  stand a few words alone over the scene. Its look is the `ll-night-card`
//  classes in src/styles.css.

/** The card while it shows on this page, or nothing. */
export function NightCard() {
    const state = useWorldRead(readNightCardState);
    const isStill = useSettings(isMotionReduced);
    if (!state) return null;
    return (
        <Hud>
            <Panel slot={Slot.Center} className="ll-night-card-slot">
                <Stack
                    role="group"
                    aria-label={nightCardWords.title}
                    aria-live="polite"
                    data-leaving={state.isLeaving ? "" : undefined}
                    className={
                        isStill ? "ll-night-card ll-still" : "ll-night-card"
                    }
                >
                    <Text className="ll-night-card-title">
                        {nightCardWords.title}
                    </Text>
                    {/* Every line holds its place from the start, hidden
                        until it comes in, so a line that comes in moves
                        nothing above it. */}
                    <Stack className="ll-night-card-lines">
                        {state.words.map((line, index) => (
                            <Text
                                key={line}
                                className={
                                    index < state.lines
                                        ? "ll-night-card-line ll-shown"
                                        : "ll-night-card-line"
                                }
                            >
                                {line}
                            </Text>
                        ))}
                    </Stack>
                </Stack>
            </Panel>
        </Hud>
    );
}
