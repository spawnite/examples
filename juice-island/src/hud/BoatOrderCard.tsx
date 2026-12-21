import {
    Text,
    readTrait,
    readUnixSeconds,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import {
    BoatState,
    BoatTrait,
    boatRows,
    calculateBonus,
    calculateOffer,
    calculateOrder,
    findBoat,
    isOpeningBoat,
    isLoaded,
    isTimedOrder,
    readBonusShare,
    type BoatOffer,
    readSupply,
    readBoatsSailed,
} from "../dock/boat";
import { readJuicery } from "../juice/stations";
import { fruits } from "../juice/recipes";
import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import {
    findHeat,
    findNextWindow,
    findWeather,
    findWindowOn,
    nameFruit,
    Weather,
    IslandWeatherTrait,
    weathers,
} from "../weather/weather";
import { countFindsLeft, readTrail } from "../trail/trail";
import { TapKind } from "../controls/tap";
import { useHud } from "./hudStore";
import { describeFair } from "./FestivalSheet";
import { PictureLine } from "./PictureLine";
import { ChooseBoat, OrderChips } from "./OrderChips";

//  Under the goal: the dock's boat order, as Hay Day's boat shows each
//  crate's item and count: each juice it asks for with the bottles
//  loaded, the time left before it sails, and what a full load pays as it
//  leaves, each on its own chip. Between boats, the time until the next and what it will ask
//  for, as Hay Day's and Township's empty docks show, and from the
//  third boat on the crew's choice with a Choose button to the offers.

/** A juice the order asks for: its picture, and the bottles loaded and
 *  asked. */
export interface BoatOrderRow {
    picture: string;
    label: string;
    loaded: number;
    asked: number;
    /** Whether a hot afternoon raises its price now. */
    isHot: boolean;
}

/** The order as the chips show it, in whole seconds. */
export interface BoatOrderView {
    state: BoatState;
    isFull: boolean;
    sailed: number;
    /** The boat keeps its load until the next one starts sailing in. */
    departureBonus: number | null;
    rows: BoatOrderRow[];
    /** Seconds left: of a later boat's wait while moored, or until the next
     *  boat while none is in; null with no clock. */
    secondsLeft: number | null;
    bonus: number;
    /** The crew's choice for the next boat while the dock is empty from
     *  the third boat on, which the card names; null otherwise. */
    chosen: BoatOffer | null;
}

/** Whether the crew chooses the next boat's order now: from the third
 *  boat on, while the dock is empty. */
export function isChoosingBoat(world: World) {
    const entity = findBoat(world);
    const boat = entity && readTrait(entity, BoatTrait);
    return (
        !!boat && boat.state === BoatState.Away && !isOpeningBoat(boat.sailed)
    );
}

/** The order the card shows: between boats, the one the next will bring,
 *  the opening's from the presses that stand now, or the crew's choice
 *  among the posted offers. */
export function readBoatOrder(world: World): BoatOrderView | null {
    const entity = findBoat(world);
    const boat = entity && readTrait(entity, BoatTrait);
    if (!boat) return null;
    const away = Math.ceil(boat.arrivesAtSeconds - readUnixSeconds(world));
    const isFull = boat.state === BoatState.Moored && isLoaded(boat);
    const isAway = boat.state === BoatState.Away;
    const isChoosing = isChoosingBoat(world);
    const asks = !isAway
        ? boat.asks
        : !isChoosing
          ? calculateOrder(boat.sailed, readSupply(world))
          : (boat.offers[boat.chosen] ??
            calculateOffer(boat.chosen, boat.sailed, readSupply(world)));
    const heat = findHeat(world);
    const hotJuice = heat && fruits[heat.fruit].juice.name;
    return {
        state: boat.state,
        isFull,
        sailed: boat.sailed,
        departureBonus:
            isAway && boat.sailed > 0 && isLoaded(boat)
                ? calculateBonus(boat.asks, readBonusShare(boat.sailed - 1))
                : null,
        rows: boatRows.flatMap(({ picture, label, juice }, row) =>
            asks[row]
                ? [
                      {
                          picture,
                          label,
                          loaded: isAway ? 0 : (boat.loaded[row] ?? 0),
                          asked: asks[row],
                          isHot: juice.name === hotJuice,
                      },
                  ]
                : [],
        ),
        secondsLeft:
            boat.state === BoatState.Away
                ? boat.arrivesAtSeconds > 0
                    ? Math.max(0, away)
                    : null
                : boat.state === BoatState.Moored &&
                    !isFull &&
                    isTimedOrder(boat)
                  ? boat.waitLeftSeconds
                  : null,
        bonus: calculateBonus(asks, readBonusShare(boat.sailed)),
        chosen: isChoosing ? boat.chosen : null,
    };
}

/** Whether the card shows: once the island's level opens the dock, from
 *  the island's first pick, which brings juice within reach, or on an
 *  island whose boats sailed before the first pick was kept. */
export function isBoatOrderShown(world: World) {
    const juicery = readJuicery(world);
    if (!isFeatureOpen(juicery, IslandFeature.Dock)) return false;
    return !!juicery?.isFirstFruitPicked || readBoatsSailed(world) > 0;
}

/** `seconds` as minutes and seconds, such as 4:05. */
export function formatClock(seconds: number) {
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The boat chip's line under its bonus: when the next boat comes, that
 *  it is sailing in, or how long it waits; null for a boat that waits with
 *  no clock, which the chip leaves unsaid. */
function readStatus({
    state,
    secondsLeft,
    isFull,
}: BoatOrderView): string | null {
    if (isFull) return "Crew stacking crates";
    if (state === BoatState.Moored && secondsLeft === 0) return "Casting off";
    if (state === BoatState.Arriving) return "Sailing in";
    if (secondsLeft === null)
        return state === BoatState.Away ? "Next soon" : null;
    return `${state === BoatState.Away ? "Next in" : "Sails in"} ${formatClock(secondsLeft)}`;
}

export function describeLoadedBoat(bonus: number) {
    return `Loaded · +${bonus} on departure`;
}

/** A tap selects the berth, which can stay open across several orders. */
export function BoatOrderLine() {
    const order = useWorldRead(readBoatOrder);
    const openOffers = useHud((state) => state.openOffers);
    if (!order) return null;
    const row =
        order.state === BoatState.Moored && order.secondsLeft !== 0
            ? order.rows.find(({ loaded, asked }) => loaded < asked)
            : undefined;
    const first =
        order.sailed === 0 && !order.isFull ? order.rows[0] : undefined;
    const status = readStatus(order);
    return (
        <Text
            as="div"
            className="island-hud island-parchment island-ink px-3 py-1 text-center"
        >
            {row ? (
                <PictureLine
                    picture={row.picture}
                    value={`${row.loaded} / ${row.asked}`}
                    label={`${row.loaded} of ${row.asked} ${row.label} loaded`}
                />
            ) : order.isFull ? (
                <Text as="div" className="island-ink-go">
                    {describeLoadedBoat(order.bonus)}
                </Text>
            ) : null}
            {first && (
                <>
                    {!row && <Text as="div">{first.asked} lime bottles</Text>}
                    <Text as="div" className="island-ink-go">
                        +{order.bonus} for a full boat
                    </Text>
                </>
            )}
            {status && (
                <Text as="div" tabular className="island-ink">
                    {status}
                </Text>
            )}
            {order.chosen && <ChooseBoat onChoose={openOffers} />}
        </Text>
    );
}

export function BoatOrderCard() {
    const order = useWorldRead(readBoatOrder);
    const openOffers = useHud((state) => state.openOffers);
    const selectTrade = useHud((state) => state.selectTrade);
    const close = useHud((state) => state.close);
    const weather = useWorldRead(readWeatherLine);
    const findsLeft = useWorldRead((world) => countFindsLeft(readTrail(world)));
    const fair = useWorldRead(describeFair);
    const isShown = useWorldRead(isBoatOrderShown);
    if (!order || !isShown) return null;
    return (
        <OrderChips
            order={order}
            status={readStatus(order)}
            weather={weather}
            fair={fair}
            findsLeft={findsLeft}
            onShowBoat={() => {
                close();
                selectTrade({ kind: TapKind.Boat, index: 0 });
            }}
            onChoose={openOffers}
        />
    );
}

/** The weather's chip: its picture under the game's `assets/ui`
 *  and its words. */
export interface WeatherLine {
    picture: string;
    text: string;
}

const weatherPictures: Record<Weather, string> = {
    [Weather.Calm]: "weather-heat",
    [Weather.Rain]: "weather-rain",
    [Weather.Heat]: "weather-heat",
};

/** Whole minutes, rounded up, so the last minute reads 1 min. */
function formatMinutes(seconds: number) {
    return `${Math.max(1, Math.ceil(seconds / 60))} min`;
}

/** The window that is on, or the next one today or tomorrow, in real
 *  minutes, since no HUD teaches the island's hours; null before the
 *  room draws the island's seed. */
export function readWeatherLine(world: World): WeatherLine | null {
    //  A page's first frames come before the room's weather entity.
    const weather = findWeather(world);
    if (!weather || !readTrait(weather, IslandWeatherTrait)?.seed) return null;
    const now = readUnixSeconds(world);
    const on = findWindowOn(world);
    if (on) {
        const left = formatMinutes(on.endsAtSeconds - now);
        return {
            picture: weatherPictures[on.weather],
            text:
                on.weather === Weather.Rain
                    ? `Rain: ${left} left`
                    : on.hotFruit
                      ? `${nameFruit(on.hotFruit)} ×${weathers.heat.multiplier}: ${left} left`
                      : `Hot afternoon: ${left} left`,
        };
    }
    const next = findNextWindow(world);
    if (!next) return { picture: "weather-heat", text: "Clear skies" };
    const until = formatMinutes(next.startsAtSeconds - now);
    return {
        picture: weatherPictures[next.weather],
        text:
            next.weather === Weather.Rain
                ? `Rain in ${until}`
                : `Hot ${next.hotFruit ?? "afternoon"} in ${until}`,
    };
}
