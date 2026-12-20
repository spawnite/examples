import { Panel, Slot, Text } from "@spawnite/engine";
import { SignInButton } from "./SignInButton";
import { describeLastDay, useIslandExpiresAt } from "./trialIsland";

/** Under the treasury on a trial island: its last day, and Sign in to
 *  keep it. A phone's top row is full, so there it stands bottom left, the
 *  date over the button. Nothing on an island kept for good. */
export function KeepIslandLine() {
    const expiresAt = useIslandExpiresAt();
    if (expiresAt === null) return null;
    return (
        <Panel
            slot={{ base: Slot.BottomLeft, sm: Slot.TopRight }}
            className="island-hud items-start max-sm:-order-1 sm:order-1 sm:items-end"
        >
            <Text
                as="div"
                className="island-wood flex shrink-0 items-center gap-2 p-1 max-sm:flex-col max-sm:gap-1"
            >
                <Text
                    as="span"
                    tabular
                    className="island-parchment whitespace-nowrap px-2 py-0.5 text-[0.9em]"
                >
                    Until {describeLastDay(expiresAt)}
                </Text>
                <SignInButton>Sign in to keep it</SignInButton>
            </Text>
        </Panel>
    );
}
