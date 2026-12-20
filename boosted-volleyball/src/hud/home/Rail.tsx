import {
    InputType,
    Text,
    useFullscreen,
    usePreferredInput,
} from "@spawnite/engine";
import { railWords } from "../../lobby/homeContent";
import {
    BarPlate,
    MenuGlyph,
    MenuPress,
    MenuTab,
    SettingsButton,
} from "../kit/menu";
import { RailTab } from "../../lobby/homeRail";
import type { CSSProperties } from "react";
import { withModifiers } from "./modifiers";
import { useCornerRowEnd } from "./useCornerRowEnd";
import { shownRailTabs } from "./railScreens";

//  The top rail: the game's name, the destinations, and Settings at the
//  right. It holds navigation alone: each player's name and badge stand on
//  their car.

/** Each destination's name on the rail. */
const railLabels: Readonly<Record<RailTab, string>> = {
    [RailTab.Home]: railWords.home,
    [RailTab.Garage]: railWords.garage,
    [RailTab.Shop]: railWords.shop,
    [RailTab.Rank]: railWords.rank,
};

/** The rail with `current` chosen. A controller shows its shoulders
 *  beside the destinations. Q and E still step the same tabs.
 *  ponytail: the engine's pad route steps a `role=tablist`, which `Text`
 *  cannot carry, so the shoulders step the rail through the home's own
 *  keys. */
export function Rail({
    current,
    onTab,
    onSettings,
}: {
    current: RailTab;
    onTab: (tab: RailTab) => void;
    onSettings: () => void;
}) {
    const showBumpers =
        usePreferredInput() === InputType.Gamepad && shownRailTabs.length > 1;
    const cornerEnd = useCornerRowEnd();
    return (
        <Text as="header" className="ss-rail ss-k">
            <Text as="div" className="ss-rail-inner">
                <Text
                    as="div"
                    className="ss-rail-brand"
                    style={
                        { "--ss-corner-end": `${cornerEnd}px` } as CSSProperties
                    }
                >
                    <Text className="ss-rail-title">{railWords.title}</Text>
                </Text>
                <Text as="nav" className="ss-rail-tabs">
                    {showBumpers ? (
                        <RailKey hint={MenuPress.PreviousTab} />
                    ) : null}
                    {shownRailTabs.map((tab) => (
                        <MenuTab
                            key={tab}
                            label={railLabels[tab]}
                            isCurrent={tab === current}
                            onPress={() => onTab(tab)}
                        />
                    ))}
                    {showBumpers ? <RailKey hint={MenuPress.NextTab} /> : null}
                </Text>
                <Text as="div" className="ss-rail-controls">
                    <FullscreenButton />
                    <SettingsButton onPress={onSettings} />
                </Text>
            </Text>
        </Text>
    );
}

/** Fills the screen, or leaves it, beside Settings. None shows where the
 *  browser cannot fill the screen, as on iPhone Safari. */
function FullscreenButton() {
    const { isAvailable, isFullscreen, requestFullscreen, exitFullscreen } =
        useFullscreen();
    if (!isAvailable) return null;
    const label = isFullscreen
        ? railWords.exitFullscreen
        : railWords.fullscreen;
    return (
        <BarPlate
            onPress={() =>
                void (isFullscreen ? exitFullscreen() : requestFullscreen())
            }
            label={label}
            icon={
                <Text
                    className={withModifiers("ss-fill-icon", {
                        filled: isFullscreen,
                    })}
                >
                    {null}
                </Text>
            }
        />
    );
}

function RailKey({ hint }: { hint: MenuPress }) {
    return (
        <Text className="ss-rail-key">
            <MenuGlyph press={hint} />
        </Text>
    );
}
