import {
    Bar,
    Hud,
    isMotionReduced,
    Panel,
    PanelVariant,
    Row,
    Slot,
    Stack,
    Text,
    useSettings,
    type RespawnScreenProps,
} from "@spawnite/engine";
import { farmPromptClass } from "../../farm/prompt";

//  The engine's RespawnScreen dims the whole page under "Back in 3" in the
//  loading screen's look. Hades and Stardew Valley keep their own look for
//  a fall, and a farm player watches the character through the wait, so
//  the farm's wait is one of its plates at the bottom, over no veil.
/** The wait after the player's character falls, for `<Game
 *  respawnScreen>`: the farm's plate at the bottom of the screen. */
export function FallScreen(props: RespawnScreenProps) {
    return (
        <Hud>
            <FallCard {...props} />
        </Hud>
    );
}

/** The plate: what comes next and its count of whole seconds, over a
 *  straw line that empties as the wait runs out. */
function FallCard({ seconds, secondsLeft }: RespawnScreenProps) {
    const isStill = useSettings(isMotionReduced);
    return (
        <Panel
            slot={Slot.Bottom}
            variant={PanelVariant.Bare}
            className="pointer-events-none items-center"
        >
            <Stack
                role="timer"
                aria-label="Back on your feet"
                gap="sm"
                className={`${farmPromptClass} px-5 py-3 max-sm:mb-28 [text-shadow:0_2px_0_#1a0f08]`}
            >
                <Row gap="sm" align="center">
                    <Text className="whitespace-nowrap font-semibold text-inherit">
                        {"Back on your feet in "}
                    </Text>
                    <Text
                        tabular
                        className="font-display text-3xl leading-none text-[#ffe08a]"
                    >
                        {Math.ceil(secondsLeft)}
                    </Text>
                </Row>
                {/*  The count already says the time with reduced motion on,
                     so the line that slides away is left out. */}
                {!isStill && (
                    <Bar
                        label="Time left"
                        value={secondsLeft}
                        maximum={seconds}
                        color="#c99a4a"
                        hitFeedback={false}
                        classNames={{
                            track: "h-1.5 w-full rounded-full bg-[#1a0f08]/70",
                            fill: "rounded-full",
                        }}
                    />
                )}
            </Stack>
        </Panel>
    );
}
