import { OrderKind } from "../workers/helpers";
import { LobbyHud } from "../lobby/LobbyHud";
import { useLobby } from "../lobby/lobbyStore";
import { useNameNewIsland } from "../lobby/useNameNewIsland";
import { Hud, TouchControls, useWorld } from "@spawnite/engine";
import { ArrivalCard } from "./ArrivalCard";
import { ArrivalPointers } from "./ArrivalPointers";
import { BoatOffers } from "./BoatOffers";
import { BoatPointer } from "./BoatPointer";
import { BottleBook } from "./BottleBook";
import { BasketChip } from "./BasketChip";
import { LevelChip } from "./LevelChip";
import { ChoreTutorialTargets } from "./ChoreTutorialTargets";
import { ChoreMarkers } from "./ChoreMarkers";
import { PlantTutorialTarget } from "./PlantTutorialTarget";
import { WalkTutorialTarget } from "./WalkTutorialTarget";
import { ZoomHint } from "./ZoomHint";
import { islandIntroTutorial } from "../controls/tutorials";
import {
    IslandCaption,
    useEndLobbyCaption,
    useIsCaptionDue,
} from "./SceneCaption";
import { useOpeningHints } from "./openingGoal";
import { NextMove, NextMoveMarker } from "./NextMove";
import { isGuideMarkerShown, useSpendRecordRetry } from "./OpeningGuide";
import { useBestMove } from "./bestMove";
import { DockBoardSheet } from "./DockBoardSheet";
import { FairBanner } from "./FairBanner";
import { BrandSheet } from "./BrandSheet";
import { FestivalSheet } from "./FestivalSheet";
import { Placing, useHud } from "./hudStore";
import { InviteSheet } from "./InviteSheet";
import { IslandChat } from "./IslandChat";
import { IslandMenu } from "./IslandMenu";
import { MoreButton } from "./MoreButton";
import { MoreSheet } from "./MoreSheet";
import { IslandToasts } from "./IslandToasts";
import { OpeningRewardToast } from "./OpeningRewardToast";
import { KeepIslandLine } from "./KeepIslandLine";
import { WeatherToast } from "./WeatherToast";
import { Passport } from "./Passport";
import { PavilionSheet } from "./PavilionSheet";
import { PlacingBar } from "./PlacingBar";
import { RecipeBoard } from "./RecipeBoard";
import { Shop } from "./Shop";
import { ShopButton } from "./ShopButton";
import { StatusLine } from "./StatusLine";
import { StatusSheet } from "./StatusSheet";

/** The island's HUD in its wood and parchment, the same on every screen
 *  at its own size. At rest it holds five things over the island: the
 *  engine's menu top left, the treasury top right, the button naming the
 *  next move under them, whose marker stands over its place in the world,
 *  the shop's crate bottom right, and the More button above it, whose
 *  sheet holds the island's destinations. The rest comes as it matters: a status line as the boat's
 *  load, a rush or a tool loan changes, the log's, the weather's and the
 *  fair's short toasts, a sheet on a tap, and the arrival card. While a
 *  piece is being placed, only the placing bar, the treasury and the
 *  toasts show. */
export function IslandHud() {
    useNameNewIsland();
    //  Here, above the lobby, so a refused record of a step seen goes
    //  again while the lobby shows over the live room.
    useSpendRecordRetry(useWorld());
    const isLobbyOpen = useLobby((state) => state.isOpen);
    useEndLobbyCaption(isLobbyOpen);
    const isPlacing = useHud((state) => state.placing !== Placing.None);
    //  A visitor the guide leads, on a public island, sees its marker
    //  rather than the arrival's, as the next move's marker reads it.
    const { step, goal, chore, isPlantTarget, isTeaching } = useOpeningHints();
    const isIntroDue = useIsCaptionDue(islandIntroTutorial);
    const canPoint = !isPlacing && (!!goal || !isIntroDue);
    const isGuided = isGuideMarkerShown(useBestMove(), step) || !!goal;
    //  The lobby's own buttons alone while it shows, over its sea.
    if (isLobbyOpen)
        return (
            <Hud>
                <LobbyHud />
                <TouchControls hidden />
            </Hud>
        );
    return (
        <>
            <Hud>
                <LevelChip hasGoal={!!goal} />
                <BasketChip />
                <KeepIslandLine />
                {/*  Through placing too, so no purchase goes untold. */}
                <IslandToasts />
                <WeatherToast />
                <OpeningRewardToast />
                <FairBanner />
                {!isPlacing && (
                    <>
                        <ShopButton />
                        <MoreButton />
                        <NextMove />
                        <StatusLine
                            isLoadShown={goal?.progress?.unit === "loaded"}
                        />
                        <ZoomHint />
                        <IslandCaption hasGoal={!!goal} />
                    </>
                )}
                <ArrivalCard />
                <Shop />
                <RecipeBoard />
                <BoatOffers />
                <PavilionSheet />
                <InviteSheet />
                <MoreSheet />
                <IslandMenu />
                <StatusSheet />
                <Passport />
                <BottleBook />
                <DockBoardSheet />
                <FestivalSheet />
                <BrandSheet />
                <IslandChat />
                {/*  None of the engine's round letter buttons: the island
                     draws its own, such as Place and Turn while placing. */}
                <TouchControls hidden />
            </Hud>
            <PlacingBar />
            <ArrivalPointers
                canPoint={canPoint}
                isHidden={isGuided || isTeaching}
            />
            {!isPlacing && (
                <BoatPointer
                    showHand={canPoint && (chore === OrderKind.Load || !goal)}
                />
            )}
            {canPoint && <NextMoveMarker />}
            {canPoint && isPlantTarget && <PlantTutorialTarget />}
            {canPoint && <WalkTutorialTarget />}
            {canPoint && <ChoreTutorialTargets chore={chore} />}
            {canPoint && !goal && <ChoreMarkers chore={chore} />}
        </>
    );
}
