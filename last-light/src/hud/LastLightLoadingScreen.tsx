import {
    type GameLoadingScreenProps,
    LoadingScreen,
    type LoadingScreenOptions,
    LoadingStage,
    Text,
} from "@spawnite/engine";
import { type CSSProperties, memo } from "react";

/** The game's name over the loading screen and the Escape menu's pane,
 *  shorter than the store page's. */
export const gameTitle = "Last Light";

/** The loading screen's dressing: the name and a tip at a time over the
 *  store page's capture, as Valheim and Hunt: Showdown show their art under
 *  the name while a tip turns. The line under the name is the store page's
 *  tagline, which the page's own screen draws before the bundle, so the two
 *  screens draw the same words. */
const dressing = {
    title: gameTitle,
    tips: [
        "A lantern's light heals you, but not while its night is fought. Then only a bandage or a tonic does.",
        "Press E beside a knocked-out friend to get them up.",
        "Open your lantern and hold Start at any hour: its night comes at once. Hold the night to raise your lantern.",
        "Your lamp lights the ground around you. Creatures spot you from farther away while it burns.",
        "Press J to open your group: invite the players near you, or ask to join a home.",
        "Press Q to take a bandage in hand, then hold the left mouse button. A hit never stops it, and a sprint does.",
    ],
} satisfies LoadingScreenOptions;

/** Last Light's loading screen: the engine's own, with its art, words, tips
 *  and problems, and a plain bar over the words that fills with the load's
 *  `value`. */
export function LastLightLoadingScreen(props: GameLoadingScreenProps) {
    //  The value creeps on every frame while the shaders build: whole
    //  percents keep the screen from drawing again each frame.
    return (
        <LoadingWithBar
            {...props}
            value={Math.floor(props.value * 100) / 100}
        />
    );
}

//  ponytail: the engine has no bar option. Reuse its loading mark so
//  the stage, accessible label and fade stay with the indicator.
const LoadingWithBar = memo(function LoadingWithBar(
    props: GameLoadingScreenProps,
) {
    //  A join without a load has no estimate to show.
    const isJoining = props.stage === LoadingStage.Room && props.value === 0;
    return (
        <Text
            as="div"
            className={isJoining ? "ll-loading ll-loading-join" : "ll-loading"}
            //  CSSProperties omits the page shell's custom property.
            style={{ "--loading-progress": props.value } as CSSProperties}
        >
            <LoadingScreen {...dressing} {...props} />
        </Text>
    );
});
