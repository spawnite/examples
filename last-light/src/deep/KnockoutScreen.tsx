import {
    Align,
    Button,
    closeShop,
    formatHudLength,
    Panel,
    Slot,
    Stack,
    Text,
} from "@spawnite/engine";
import { useEffect } from "react";
import { playType, PlayType } from "../hud/type";
import type { DownedScreen } from "./knockoutRead";

//  The knockout as a screen of its own, low in the middle under the body
//  the camera frames, over the grey grade KnockoutFrame lays: the title in
//  the danger red, the clock large, where the player stands again, how a
//  friend helps, the bag, and the way out. Only the downed player's own
//  keys show: the revive's is the rescuer's. The Division 2's downed screen
//  stands its wait and its killer there, and Valheim writes its death large
//  over the world with no plate.

export interface KnockoutScreenProps {
    screen: DownedScreen;
    onGiveUp: () => void;
}

/** What the local player sees while knocked out. */
export function KnockoutScreen({ screen, onGiveUp }: KnockoutScreenProps) {
    //  The knockout takes the screen back from the engine's shop, which
    //  stands over the HUD, so the clock and Give up show at once.
    useEffect(() => closeShop(), []);
    return (
        <Panel slot={Slot.Bottom} freeCursor className="ll-knockout">
            <Stack
                aria-label="Knocked out"
                align={Align.Center}
                className="hud-shadow text-center"
                style={{ gap: formatHudLength(4), width: formatHudLength(560) }}
            >
                <Text
                    className="hud-label"
                    style={playType(PlayType.Headline, "var(--hud-danger)")}
                >
                    {screen.title}
                </Text>
                {screen.downer && (
                    <Text
                        className="hud-label"
                        style={playType(PlayType.Body, "var(--hud-ink-muted)")}
                    >
                        {screen.downer}
                    </Text>
                )}
                <Text
                    className="hud-number ll-knockout-clock"
                    style={{ ...playType(PlayType.Title), lineHeight: 1 }}
                >
                    {screen.clock}
                </Text>
                <Text
                    className="hud-label"
                    style={playType(PlayType.Body, "var(--hud-ink-muted)")}
                >
                    {screen.place}
                </Text>
                <Text
                    className="ll-knockout-rescue font-(family-name:--hud-font)"
                    style={playType(PlayType.Lead)}
                >
                    {screen.rescue}
                </Text>
                {screen.crafts && (
                    <Text
                        className="font-(family-name:--hud-font)"
                        style={playType(PlayType.Body, "var(--hud-accent)")}
                    >
                        {screen.crafts}
                    </Text>
                )}
                {screen.bag && (
                    <Text
                        className="font-(family-name:--hud-font)"
                        style={playType(PlayType.Body, "var(--hud-accent)")}
                    >
                        {screen.bag}
                    </Text>
                )}
                {screen.canGiveUp && (
                    <Button
                        onPress={onGiveUp}
                        className="hud-label ll-knockout-way min-w-[calc(var(--hud-unit)*160)]"
                    >
                        Give up
                    </Button>
                )}
            </Stack>
        </Panel>
    );
}
