import {
    Align,
    Bar,
    Button,
    ButtonVariant,
    Gap,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import { BoatState } from "../dock/boat";
import { weathers } from "../weather/weather";
import type { BoatOrderView, WeatherLine } from "./BoatOrderCard";
import { Coin } from "./Coin";
import { offerNames } from "./islandLog";
import { IslandPicture } from "./IslandPicture";

//  The boat order split into chips a glance reads one at a time, as Hay
//  Day's and Township's corners keep each count on its own piece: the
//  boat with what a full load pays and its clock, a chip per juice with
//  the bottles loaded, then the weather's window, the crew's choice of
//  the next boat, the fair and the trail.

/** A row of chips, as wide as its chips up to the sheet's pane, past
 *  which it wraps. */
const chipRow = "w-max max-w-full flex-wrap";

export interface OrderChipsProps {
    order: BoatOrderView;
    /** The status under the bonus: "Sails in 4:05", or null with no clock. */
    status: string | null;
    weather: WeatherLine | null;
    /** The fair's line while one is on. */
    fair: string | null;
    /** The mangrove trail's finds left this tide. */
    findsLeft: number;
    onShowBoat: () => void;
    onChoose: () => void;
}

export function OrderChips({
    order,
    status,
    weather,
    fair,
    findsLeft,
    onShowBoat,
    onChoose,
}: OrderChipsProps) {
    const isAway = order.state === BoatState.Away;
    return (
        <Stack gap={Gap.ExtraSmall} align={Align.Start}>
            <Row gap={Gap.ExtraSmall} className={chipRow}>
                {/*  A press shows the moored boat, as Hay Day's
                         help icon moves the view to its boat. */}
                <Button
                    variant={ButtonVariant.Plain}
                    disabled={isAway}
                    onPress={onShowBoat}
                    className="island-parchment island-chip min-w-0"
                >
                    <Row gap={Gap.ExtraSmall}>
                        {/*  Its name starts the button's,
                                 before the bonus and the clock. */}
                        <IslandPicture
                            picture="boat"
                            label="Boat order"
                            className="size-[1.7em]"
                        />
                        <Stack gap={Gap.None} align={Align.Start}>
                            <Text
                                as="span"
                                tabular
                                className="island-ink flex items-center gap-0.5 text-[1.05em]"
                            >
                                {`+${order.bonus}`}
                                <Coin className="size-[1.1em]" />
                            </Text>
                            {status !== null && (
                                <Text
                                    as="span"
                                    tabular
                                    className="island-ink-sun text-[0.75em]"
                                >
                                    {status}
                                </Text>
                            )}
                        </Stack>
                    </Row>
                </Button>
                {order.rows.map(({ picture, label, loaded, asked, isHot }) => (
                    <Text
                        as="div"
                        key={picture}
                        className="island-parchment island-chip"
                    >
                        <IslandPicture
                            picture={picture}
                            label={label}
                            className="size-[1.7em]"
                        />
                        <Stack gap={Gap.None} align={Align.Stretch}>
                            <Text
                                as="span"
                                tabular
                                className={`text-[1.15em] ${!isAway && loaded >= asked ? "island-ink-go" : "island-ink"}`}
                            >
                                {isAway ? `×${asked}` : `${loaded}/${asked}`}
                            </Text>
                            {!isAway && (
                                <Bar
                                    label={`${loaded} of ${asked} bottles loaded`}
                                    value={loaded}
                                    maximum={asked}
                                    classNames={{
                                        track: "island-track h-[0.35em] w-full",
                                        fill: "island-fill",
                                    }}
                                />
                            )}
                        </Stack>
                        {isHot && (
                            <Text
                                as="span"
                                className="island-ink-sun flex items-center text-[0.85em]"
                            >
                                <IslandPicture
                                    picture="weather-heat"
                                    label={`Hot: sells for ${weathers.heat.multiplier} times its price`}
                                    className="size-[1.3em]"
                                />
                                {`×${weathers.heat.multiplier}`}
                            </Text>
                        )}
                    </Text>
                ))}
                {weather && (
                    <Text as="div" className="island-parchment island-chip">
                        <IslandPicture
                            picture={weather.picture}
                            label=""
                            className="size-[1.5em]"
                        />
                        <Text
                            as="span"
                            tabular
                            className="island-ink text-[0.8em] whitespace-nowrap"
                        >
                            {weather.text}
                        </Text>
                    </Text>
                )}
            </Row>
            {(order.chosen || fair || findsLeft > 0) && (
                <Row gap={Gap.ExtraSmall} className={chipRow}>
                    {order.chosen && (
                        <Text as="div" className="island-parchment island-chip">
                            <Text
                                as="span"
                                className="island-ink text-[0.85em] whitespace-nowrap"
                            >
                                {offerNames[order.chosen]}
                            </Text>
                            <Button
                                variant={ButtonVariant.Plain}
                                label="Choose the next boat"
                                onPress={onChoose}
                                className="island-button island-button-go island-outlined px-2 py-0.5 text-[0.85em]"
                            >
                                Choose
                            </Button>
                        </Text>
                    )}
                    {fair && (
                        <Text as="div" className="island-parchment island-chip">
                            <IslandPicture
                                picture="flag"
                                label=""
                                className="size-[1.4em]"
                            />
                            <Text
                                as="span"
                                tabular
                                className="island-ink text-[0.8em] whitespace-nowrap"
                            >
                                {fair}
                            </Text>
                        </Text>
                    )}
                    {findsLeft > 0 && (
                        <Text as="div" className="island-parchment island-chip">
                            <IslandPicture
                                picture="mangrove-trail"
                                label="Mangrove trail"
                                className="size-[1.4em]"
                            />
                            <Text
                                as="span"
                                tabular
                                className="island-ink text-[0.8em] whitespace-nowrap"
                            >
                                {`${findsLeft} ${findsLeft === 1 ? "find" : "finds"} left`}
                            </Text>
                        </Text>
                    )}
                </Row>
            )}
        </Stack>
    );
}
