import {
    Counter,
    Hud,
    Panel,
    PanelVariant,
    Row,
    Slot,
    Text,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { ArrivalReportTrait } from "./arrival";
import { readCount } from "./countLooks";
import { FarmItem } from "./items";
import { GuideMoment, isMomentWaiting } from "./moments";
import { readMomentWords } from "./momentWords";
import { NightGoodsCounters, VillagerRows } from "./NightReport";
import { coinName } from "./Pickups";
import {
    farmPanelClass,
    GoalColumnCard,
    useGoalColumnPlace,
    useIsTopCrowded,
} from "./prompt";

//  Animal Crossing greets a return with what changed while the player was
//  gone; Stardew Valley's report waits for the night. This card stands at
//  the screen's top for a few seconds as the player walks onto a map that
//  ran on, in the night report's pictures and counts, and the play goes
//  on under it.

/** The card of what the map the player walked onto ran while they were
 *  away, until its seconds run. */
export function ArrivalReport() {
    return (
        <Hud>
            <ArrivalCard />
        </Hud>
    );
}

const lesson = readMomentWords(GuideMoment.Arrival, FarmItem.Wheat);

/** The card in the HUD: its title, what the map ran, and on the first
 *  card that shows work done away, the arrival's lesson, said here once so
 *  no lesson in the step row hides it. */
export function ArrivalCard() {
    const world = useWorld();
    const report = useTrait(world, ArrivalReportTrait);
    const isLesson = useWorldRead(() =>
        isMomentWaiting(world, GuideMoment.Arrival),
    );
    //  Where the top row has no room for a centred card, as on an upright
    //  phone or tablet, the card stands under the goal plate, at the
    //  plate's width, clear of the map and of the farmer in the middle. At
    //  large text on an upright phone it follows the plate under the coins,
    //  across the whole row.
    const isCrowded = useIsTopCrowded();
    const place = useGoalColumnPlace(GoalColumnCard.Arrival);
    if (!report?.map) return null;
    return (
        <Panel
            slot={isCrowded ? place.slot : Slot.Top}
            {...(isCrowded && { order: place.order })}
            variant={PanelVariant.Bare}
            className={isCrowded ? place.className : undefined}
        >
            <Row
                gap="lg"
                align="center"
                className={`${farmPanelClass} flex-wrap px-4 py-2 max-sm:gap-x-3 max-sm:px-3`}
            >
                <Text
                    size="lg"
                    className="basis-full font-display text-[#ffe08a]"
                >
                    While you were away
                </Text>
                {/*  Every coin the map made first, as the night report
                     leads; a selling villager's row then says their part. */}
                {report.coins > 0 && (
                    <Counter
                        {...readCount(coinName)}
                        label="Coins earned"
                        value={`+${report.coins}`}
                        size="base"
                    />
                )}
                <VillagerRows run={report.run} />
                <NightGoodsCounters run={report.run} />
                {isLesson && (
                    <Text size="sm" className="basis-full text-inherit">
                        {/*  The heading already says the time away, so
                             the lesson adds only what the maps did. */}
                        {lesson.gain}.
                    </Text>
                )}
            </Row>
        </Panel>
    );
}
