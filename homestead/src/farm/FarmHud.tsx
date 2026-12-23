import { useFrame } from "@react-three/fiber";
import {
    Counter,
    Hud,
    Panel,
    PanelVariant,
    Row,
    Slot,
    useWallet,
    useWorld,
    useWorldRead,
    Views,
    WorldWaypointMarker,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { useFlyingAmount, usePickups } from "../kits/diorama-village";
import { readCount } from "./countLooks";
import { isFarmItem } from "./items";
import { RefusalNotices, RefusalSound, useCoinPulse } from "./Refusals";
import { ActSounds } from "./ActSounds";
import { coinName, pickupTargets, reputationName } from "./Pickups";
import {
    bottomOrder,
    bottomRightOrder,
    farmPromptClass,
    PlateLift,
    topRightOrder,
    useIsShortScreen,
    farmChipIconClasses,
} from "./prompt";
import { FarmCornerButtons } from "./FarmCornerButtons";
import { FarmMinimap } from "./FarmMinimap";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { FarmWorldMap } from "./worldMap/hud/FarmWorldMap";
import { GladeTitle } from "./GladeTitle";
import { RequestPanel } from "./RequestPanel";
import { ForgePanel } from "./ForgePanel";
import { SignpostPanel } from "./Signpost";
import { ShopPanel } from "./ShopPanel";
import { WorkshopPanel } from "./WorkshopPanel";
import { NightReport } from "./NightReport";
import { saleBeats, useSale } from "./SellingStall";
import { BagPanel, FarmBagButton } from "./BagPanel";
import { BookPanel } from "./BookPanel";
import { HudRings } from "./HudRings";
import { HorseRefusalSound } from "./HorseRefusal";
import { RideButton } from "./RideButton";
import { RouteEnd } from "./RouteEnd";
import { ParcelSheet } from "./ParcelCrate";
import { TownDoorPicker } from "./TownDoorPicker";
import { useIsWelcomeBackShown, WelcomeBack } from "./WelcomeBack";
import { useIsWelcomeShown, WelcomeCard } from "./WelcomeCard";
import { readReputation } from "./requests";

/** Runs a sale's count down over its seconds, each frame. */
function SaleRundown() {
    useFrame(() => {
        const { sale, left: was } = useSale.getState();
        if (!sale) return;
        const share =
            (performance.now() / 1000 - sale.startedAt) /
            saleBeats.rundownSeconds;
        const left = share >= 1 ? 0 : Math.ceil(sale.count * (1 - share));
        if (left !== was) useSale.setState({ left });
        if (share >= 1) useSale.setState({ sale: null });
    });
    return null;
}

/** Seconds the count stays after its last landing. */
const holdSeconds = 1.2;

/** What the run of goods landing in the farmer now is worth, counted up
 *  at the screen's bottom right over the bag's tile as each lands, gone a
 *  beat after the last. Stardew's "+1 Stone" notice stacks at the bottom
 *  left. Here it stands by the bag that counts the good, or at the bottom
 *  middle on a short screen, whose right column has no height for it. */
function HarvestCount() {
    const run = usePickups((state) => state.run);
    const isShortScreen = useIsShortScreen();
    //  The landing whose hold ran out, so the count hides until the next.
    const [spentAt, setSpentAt] = useState<number | null>(null);
    useEffect(() => {
        if (!run) return;
        const timer = setTimeout(
            () => setSpentAt(run.lastLandedAt),
            holdSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [run]);
    //  Coins land on their own count at the top right.
    const counted = run && isFarmItem(run.name) ? readCount(run.name) : null;
    if (!run || !counted || spentAt === run.lastLandedAt) return null;
    return (
        <Panel
            slot={isShortScreen ? Slot.Bottom : Slot.BottomRight}
            order={isShortScreen ? bottomOrder.count : bottomRightOrder.count}
            className={`${farmPromptClass} text-[#ffe08a]`}
        >
            <Counter
                image={counted.image}
                label={`${counted.label} taken`}
                value={`+${run.landed}`}
                size="sm"
            />
        </Panel>
    );
}

/** The reputation the requests have earned, less what is still flying in,
 *  so it rises as each rosette lands; none until the first is earned. */
function ReputationCount() {
    const world = useWorld();
    const reputation = useWorldRead(() => readReputation(world));
    const flying = useFlyingAmount(reputationName);
    if (reputation <= 0) return null;
    return (
        <Counter
            ref={pickupTargets.reputation}
            {...readCount(reputationName)}
            value={Math.max(0, reputation - flying)}
            size="lg"
            classNames={farmChipIconClasses}
            className="shrink-0"
        />
    );
}

/** The coins' plate: the map frame's width at most, 256 HUD units and
 *  12 px, or 124 px on an upright phone, its gaps and padding in px from
 *  `--farm-button`. A balance wider than the cap, at large text, widens
 *  the plate rather than spilling past it. On a short screen it keeps one
 *  line, since the column has no height for a second beside the map and
 *  the buttons, and `goalTrackerClass` stops short of that line. */
const coinsPlateClass =
    "w-max min-w-min max-w-[calc(var(--hud-unit)*256+12px)] flex-row flex-wrap items-center justify-end gap-x-[calc(var(--farm-button-padding)*0.75)] gap-y-[4px] px-[calc(var(--farm-button-padding)*0.75)] py-[4px] max-sm:max-w-[124px] [@media(max-height:480px)]:max-w-none [@media(max-height:480px)]:flex-nowrap";

//  Hay Day and Stardew Valley's phone keep the money at the top right, so
//  the counts stand under the map there and the top left keeps the goal
//  plate's width; the buttons stand near the thumb.
/** The coins, rising as their pickups land, and the reputation once
 *  earned, on the farm's wooden plate under the map at the top right. The
 *  plate is no wider than the map's frame, which `goalTrackerClass` keeps
 *  the goal plate clear of, so on an upright phone the reputation wraps
 *  under the coins. */
export function FarmCoins() {
    const coins = useWallet().coins - useFlyingAmount(coinName);
    const pulse = useCoinPulse();
    return (
        <Panel
            slot={Slot.TopRight}
            order={topRightOrder.coins}
            variant={PanelVariant.Bare}
            className={`${farmPromptClass} ${coinsPlateClass}`}
        >
            <Row ref={pulse.ref} className="shrink-0">
                <Counter
                    ref={pickupTargets.coins}
                    {...readCount(coinName)}
                    value={Math.max(0, coins)}
                    size="lg"
                    classNames={farmChipIconClasses}
                    className={pulse.isShort ? "text-[#ff9a7a]" : undefined}
                />
            </Row>
            <ReputationCount />
        </Panel>
    );
}

/** The bag's tile at the bottom right, under the thumb, the book's and
 *  the outfits' standing under the minimap. On a short screen the ride's
 *  button stands beside it, since the coins under the map leave the right
 *  column no height for a line of their own, and on an upright phone under
 *  it, where a row would reach into the bottom middle's column and lift
 *  the press points' panels over it. A touch screen's Attack button
 *  stands at the bottom centre, as `SwordClick` places it. */
export function FarmButtons() {
    const isShortScreen = useIsShortScreen();
    return (
        <Panel
            slot={Slot.BottomRight}
            order={bottomRightOrder.buttons}
            variant={PanelVariant.Bare}
            className="w-max flex-row items-center gap-3 max-sm:portrait:mb-2 max-sm:portrait:flex-col max-sm:portrait:gap-2"
        >
            <FarmBagButton />
            {isShortScreen && <RideButton inRow />}
        </Panel>
    );
}

/** The panels at a press point, which the welcome-back card hides while
 *  it stands, and the welcome card too. */
function PressPanels() {
    const isWelcomeShown = useIsWelcomeShown();
    if (useIsWelcomeBackShown() || isWelcomeShown) return null;
    return (
        <>
            <RequestPanel />
            <ShopPanel />
            <SignpostPanel />
            <ForgePanel />
            <WorkshopPanel />
        </>
    );
}

/** The farm's HUD: the map and the clock beside it at the top right, the
 *  book's and the outfits' tiles and the coins under them, the menu's and the chat's tiles over the goal plate at
 *  the top left, which on an upright phone at large text stands under the
 *  coins, the bag's tile at the bottom right with what just landed over it, the panels at a press
 *  point and the bag, a new glade's title card, and the rings that show
 *  the dash's button and the minimap as each first matters. */
export function FarmHud() {
    const isMinimapShown = useIsHudPieceShown(HudPiece.Minimap);
    const isCoinsShown = useIsHudPieceShown(HudPiece.Coins);
    const isShortScreen = useIsShortScreen();
    return (
        <>
            <Views>
                <SaleRundown />
                <RefusalSound />
                <RefusalNotices />
                <HorseRefusalSound />
                <ActSounds />
                <PlateLift />
            </Views>
            <Hud>
                {isMinimapShown && <FarmMinimap />}
                <HudRings />
                <FarmCornerButtons />
                <FarmWorldMap />
                {/*  Large enough to read at a glance from across the screen. */}
                <WorldWaypointMarker
                    size={44}
                    textSize={18}
                    className="text-[#ffd24a]"
                />
                {isCoinsShown && <FarmCoins />}
                <FarmButtons />
                <HarvestCount />
                {!isShortScreen && <RideButton />}
                <PressPanels />
                <BagPanel />
                <BookPanel />
                <RouteEnd />
                <GladeTitle />
                <WelcomeCard />
                <TownDoorPicker />
                <ParcelSheet />
                <WelcomeBack />
                <NightReport />
            </Hud>
        </>
    );
}
