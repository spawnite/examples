import { CustomMatch } from "@spawnite/engine/matches";
import { isCourtResultOpen } from "../lobby/matchRoom";
import {
    Landscape,
    type LookPick,
    ShadowUpdate,
    useHeadless,
    Views,
} from "@spawnite/engine";
import { LobbyMenu, OffUnderMenu } from "../hud/LobbyMenu";
import { MatchChat } from "../hud/MatchChat";
import { MatchEnd, OffAtMatchEnd } from "../hud/MatchEnd";
import { lazy, memo, Suspense } from "react";
import { PlayCursor } from "../hud/PlayCursor";
import { PracticeHud } from "../hud/PracticeHud";
import { SetHud } from "../hud/SetIcon";
import { MatchHud } from "../hud/match/MatchHud";
import { NamesSetting } from "../hud/match/NamesSetting";
import { MeterHud } from "../hud/match/MeterPlate";
import { BallViews } from "../views/ball/BallViews";
import { CarViews } from "../views/car/CarViews";
import { ScreenSky } from "../views/venue/CourtSky";
import { CourtSounds } from "../views/court/CourtSounds";
import { CourtView } from "../views/court/CourtView";
import { CourseView } from "../views/practice/CourseView";
import { LessonMarks } from "../views/practice/LessonMarks";
import { EndCards } from "../views/effects/EndCards";
import { EndStands } from "../views/court/EndStands";
import { Effects } from "../views/effects/Effects";
import {
    CourtNight,
    courtHour,
    useCourtMoonPath,
} from "../views/light/CourtNight";
import { useCourtLightMask } from "../views/light/courtLightMask";
import { useBeachScreen } from "../views/venue/useSceneWhere";
import { pickCourtLook } from "../views/light/courtLook";
import { VenueScreen } from "../views/venue/venueScreens";
import { Shore } from "../views/venue/Shore";
import { Venue } from "../views/venue/Venue";
import { CourtLoadHold } from "../views/court/CourtLoadHold";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins and products.
export { game } from "../game";
export { products } from "../products";

/** The Rank page's and the results' proof route, `?proof=<state>`, in
 *  development alone: no player's build carries it. */
//  `import.meta.env` is the bundler's: a loader without it reads no proof.
const ScreenProof = import.meta.env?.DEV
    ? lazy(() => import("../hud/proof/ScreenProof"))
    : null;

/** The court: the arena the room stands from the tuning record,
 *  on a beach, with each area's views mounted from its own file. */
export function Court() {
    return <CourtScene />;
}

/** The scene's body, a component of its own, since the scene's loader
 *  may call `Court` as a plain function. */
function CourtScene() {
    // The room runs every court and has no local player to frame.
    return useHeadless() ? (
        <NightCourt look={pickCourtLook(VenueScreen.Match)} />
    ) : (
        <PlayerCourt />
    );
}

function PlayerCourt() {
    const screen = useBeachScreen();
    return <NightCourt look={pickCourtLook(screen)} />;
}

// Prepare the match sky, post-processing and sun terms at load so
// entering setup can reuse the lit shaders across the scene.
const preloadLooks = [pickCourtLook(VenueScreen.Match)];

// The menu reads every phase of play. Keep the rest of the scene
// stable while those phases share the same light and camera settings.
const NightCourt = memo(function NightCourt({ look }: { look: LookPick }) {
    const lightMask = useCourtLightMask();
    const moonPath = useCourtMoonPath();
    return (
        //  The map's flat ground holds the cars up unseen; the dunes draw
        //  over it.
        <Landscape
            map="court"
            look={look}
            preloadLooks={preloadLooks}
            startHour={courtHour}
            moonPath={moonPath}
            //  The 8 m near slice keeps the roll cage's shadow sharp on
            //  the chase car. Both slices update as the cars turn so the
            //  shadow stays on the moving body across the split.
            shadowSplit={8}
            farCascadeUpdate={ShadowUpdate.EveryFrame}
            lightMask={lightMask}
            ground={false}
            //  The bots drive in the room on the ball's flight, and nothing
            //  on the page routes: the page keeps no navmesh to rebake as
            //  the cars come to rest and move.
            navMesh={{ buildOnClient: false }}
        >
            <CustomMatch isEndedFor={isCourtResultOpen} />
            <Views>
                <CourtNight />
                <ScreenSky />
                <CourtView />
                <EndStands />
                <Shore />
                <Venue />
                <CourtLoadHold />
                <Effects />
                <EndCards />
                <CarViews />
                <BallViews />
                <CourtSounds />
                <CourseView />
                <LessonMarks />
                <OffUnderMenu>
                    <OffAtMatchEnd>
                        <PracticeHud />
                        <SetHud />
                    </OffAtMatchEnd>
                </OffUnderMenu>
                <OffAtMatchEnd>
                    <MatchHud />
                </OffAtMatchEnd>
                <OffUnderMenu>
                    <OffAtMatchEnd>
                        <MeterHud />
                    </OffAtMatchEnd>
                </OffUnderMenu>
                <MatchEnd />
                <MatchChat />
                <NamesSetting />
                <LobbyMenu />
                <PlayCursor />
                {ScreenProof ? (
                    <Suspense fallback={null}>
                        <ScreenProof />
                    </Suspense>
                ) : null}
            </Views>
        </Landscape>
    );
});
