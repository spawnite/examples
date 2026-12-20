import type { ReactNode } from "react";
import { hintWords } from "../../lobby/homeContent";
import { isRankSelectShown } from "../../lobby/homeHints";
import {
    HomeMode,
    isOverPartyCap,
    readClosedReason,
} from "../../lobby/homeModes";
import { HomeLink, type HomeModel } from "../../lobby/useHome";
import { MenuFoot, useMenuBack } from "../kit/menu";
import type { RailScreenProps } from "../home/railScreens";
import { RankView, useRankPageView, type RankPlayAction } from "./RankPage";

//  The Rank page as the rail's destination: Play Ranked as the home's mode
//  column decides it and presses it, Back to Home on its button, Backspace
//  and the pad's B, and Select beside it while Play Ranked is open. Esc is
//  the platform's key alone.

/** Play Ranked as the home's column offers it, with the column's press and
 *  the reason Home gives where it is closed. */
export function readRankPlay(home: HomeModel): RankPlayAction {
    const ranked = home.column.buttons.find(
        (button) => button.mode === HomeMode.Ranked,
    );
    //  A lost link keeps the last search the room replicated, which the
    //  page can no longer cancel: the home shows Retry in its place.
    const isConnected = home.link === HomeLink.Connected;
    return {
        isEnabled: ranked?.isEnabled ?? false,
        reason: readClosedReason(home.column, HomeMode.Ranked),
        isOverCap: isOverPartyCap(home.facts.partySize),
        search:
            isConnected && home.facts.isSearching
                ? { isLeader: home.facts.isLeader }
                : null,
        press: () => home.pressMode(HomeMode.Ranked),
    };
}

/** What `RankScreenFrame` takes. */
export type RankScreenFrameProps = Pick<RailScreenProps, "onBack"> & {
    home: Pick<HomeModel, "link" | "strip">;
    /** Play Ranked's press, which Select presses too. */
    onPlay: () => void;
    canPlay: boolean;
    children: ReactNode;
};

/** Back and Select, with their buttons, round a Rank page, `children`.
 *  Select presses Play Ranked as the Enter key and the pad's South press
 *  it, by the same `onPlay`. */
export function RankScreenFrame({
    home,
    onBack,
    onPlay,
    canPlay,
    children,
}: RankScreenFrameProps) {
    useMenuBack(onBack);
    const isSelectShown = isRankSelectShown({
        canPlay,
        strip: home.link === HomeLink.Connected ? home.strip : null,
    });
    return (
        <>
            {children}
            <MenuFoot
                className="ss-rank-foot"
                backLabel={hintWords.back}
                onBack={onBack}
                select={
                    isSelectShown
                        ? { label: hintWords.select, onPress: onPlay }
                        : null
                }
            />
        </>
    );
}

/** The Rank destination under the home's rail. */
export function RankScreen({ home, onBack }: RailScreenProps) {
    const play = readRankPlay(home);
    const view = useRankPageView(play);
    return (
        <RankScreenFrame
            home={home}
            onBack={onBack}
            onPlay={play.press}
            canPlay={view.action.isEnabled}
        >
            <RankView view={view} onPlay={play.press} />
        </RankScreenFrame>
    );
}
