import type { ComponentType } from "react";
import { RailTab, railOrder } from "../../lobby/homeRail";
import type { HomeModel } from "../../lobby/useHome";
import { GaragePage } from "../garage/GaragePage";
import { ShopPage } from "../shop/ShopPage";
import { RankScreen } from "../rank/RankScreen";

//  The screen each rail destination draws under the rail, beside Home's
//  own. Registering a screen here adds its tab to the rail.

/** What the home hands a destination's screen: its model, which holds the
 *  presses the home owns, and the way back to Home. */
export interface RailScreenProps {
    home: HomeModel;
    onBack: () => void;
}

/** A screen for each destination that has one. */
export type RailScreens = Readonly<
    Partial<
        Record<Exclude<RailTab, RailTab.Home>, ComponentType<RailScreenProps>>
    >
>;

/** The built screens, by destination. */
export const railScreens: RailScreens = {
    [RailTab.Garage]: GaragePage,
    [RailTab.Shop]: ShopPage,
    [RailTab.Rank]: RankScreen,
};

/** Home and each mounted screen, from left to right. */
export const shownRailTabs = railOrder.filter(
    (tab) => tab === RailTab.Home || railScreens[tab] !== undefined,
);

/** The destinations the player can reach by stepping along the rail. */
export const openRailTabs: ReadonlySet<RailTab> = new Set(shownRailTabs);
