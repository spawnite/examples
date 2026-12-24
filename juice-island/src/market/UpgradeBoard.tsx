import { Button, ButtonVariant, Icon, Modal, Text } from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import { CloseButton } from "../hud/CloseButton";
import { Coin } from "../hud/Coin";
import { islandModal } from "../hud/islandModal";
import { siteNames } from "./guidance/offers";
import { showSpot } from "./guidance/shown";
import { marketSites, marketSpots, type MarketSpot } from "./layout";
import { findNextUpgrade, readUpgrade, Upgrade, upgradeCount } from "./hut";
import {
    findOffer,
    MarketSite,
    remainingPrice,
    type Market,
    type Offer,
} from "./market";

type Hold = (upgrade: Upgrade, level: number, held: boolean) => void;
export interface BoardProps {
    market: Market;
    nearby: boolean;
    onHold: Hold;
}

interface PriceProps {
    upgrade: Upgrade;
    level: number;
    left: number;
    onHold: Hold;
}

const labels = {
    [Upgrade.Tree]: "Trees",
    [Upgrade.Display]: "Displays",
    [Upgrade.Press]: "Press",
    [Upgrade.Cashier]: "Cashier",
};

function Price({ left }: Pick<PriceProps, "left">) {
    return (
        <Text className="island-ink text-[1em] inline-flex items-center gap-1">
            <Coin className="size-6" />
            <Text className="island-ink text-[1em]">
                {left.toLocaleString("en")}
            </Text>
        </Text>
    );
}

function usePriceDescription(left?: number) {
    const button = useRef<HTMLButtonElement>(null);
    // Button animates a new face on each label change. Keep a friend's
    // deposits in the description so the same offer counts down in place.
    useEffect(() => {
        if (left === undefined)
            button.current?.removeAttribute("aria-description");
        else
            button.current?.setAttribute(
                "aria-description",
                `${left} coins remaining`,
            );
    }, [left]);
    return button;
}

function HoldPrice({ upgrade, level, left, onHold }: PriceProps) {
    const button = usePriceDescription(left);
    const [down, setDown] = useState(false);
    useEffect(() => {
        const target = button.current;
        if (!target) return;
        let timer: number | undefined;
        let start: PointerEvent | undefined;
        function release() {
            if (timer === undefined) return;
            window.clearInterval(timer);
            timer = undefined;
            start = undefined;
            onHold(upgrade, level, false);
            setDown(false);
        }
        function begin() {
            if (timer !== undefined) return;
            const send = () => onHold(upgrade, level, true);
            send();
            timer = window.setInterval(send, 120);
            setDown(true);
        }
        // A Button exposes its element. A free Tap would leave the modal
        // for a HUD slot and release a keyboard press immediately.
        const listeners = new AbortController();
        const options = { signal: listeners.signal };
        target.addEventListener(
            "contextmenu",
            (event) => event.preventDefault(),
            options,
        );
        target.addEventListener(
            "pointerdown",
            (event) => {
                if (event.button !== 0 || timer !== undefined) return;
                start = event;
                target.setPointerCapture?.(event.pointerId);
                begin();
            },
            options,
        );
        target.addEventListener(
            "pointermove",
            (event) => {
                if (!start || event.pointerId !== start.pointerId) return;
                const { clientX: x, clientY: y } = event;
                const bounds = target.getBoundingClientRect();
                if (
                    Math.hypot(x - start.clientX, y - start.clientY) > 10 ||
                    x < bounds.left ||
                    x >= bounds.right ||
                    y < bounds.top ||
                    y >= bounds.bottom
                )
                    release();
            },
            options,
        );
        for (const name of [
            "pointerup",
            "pointercancel",
            "lostpointercapture",
            "blur",
        ])
            target.addEventListener(name, release, options);
        target.addEventListener(
            "keydown",
            (event) => {
                if (event.key === " " || event.key === "Enter") {
                    event.preventDefault();
                    if (!event.repeat) begin();
                }
            },
            options,
        );
        target.addEventListener(
            "keyup",
            (event) => {
                if (event.key === " " || event.key === "Enter") release();
            },
            options,
        );
        window.addEventListener("blur", release, options);
        document.addEventListener(
            "visibilitychange",
            () => {
                if (document.hidden) release();
            },
            options,
        );
        return () => {
            listeners.abort();
            release();
        };
    }, [onHold, upgrade, level]);
    return (
        <Button
            variant={ButtonVariant.Plain}
            ref={button}
            onPress={() => button.current?.blur()}
            label={`Hold to upgrade ${labels[upgrade]}`}
            className="market-hold relative grid min-h-12 w-[5.6em] touch-pan-y place-items-center overflow-hidden rounded-2xl border-[3px] border-[#47281c] bg-[#ffcb35] text-[#47281c] shadow-[0_3px_#854f21] select-none focus-visible:outline-4 focus-visible:outline-[#00585b]"
        >
            {down && (
                <Text
                    as="span"
                    aria-hidden
                    className="absolute inset-0 origin-left bg-[#ade451] motion-safe:animate-[market-hold_450ms_linear_both]"
                >
                    {null}
                </Text>
            )}
            <Text as="span" className="relative text-[1em]">
                <Price left={left} />
            </Text>
        </Button>
    );
}

/** What each of the market's own purchases does, once the board is open. */
const benefits: Partial<Record<MarketSite, string>> = {
    [MarketSite.SecondTree]: "Grows more limes",
    [MarketSite.Cashier]: "Serves customers for you",
    [MarketSite.Rack]: "Sells juice",
    [MarketSite.Press]: "Turns limes into juice",
    [MarketSite.Basket]: "Carry 5 at a time",
    [MarketSite.Runner]: "Keeps your stands full",
};
const siteLabels: Partial<Record<MarketSite, string>> = siteNames;

/** The market's purchases that open the hut. */
const marketSize = 9;

interface ShowMeProps {
    /** What the arrow points at, for a screen reader. */
    name: string;
    spot: MarketSpot;
    onShow: () => void;
}

/** Closes the board and points the market's arrow at `spot`. */
function ShowMe({ name, spot, onShow }: ShowMeProps) {
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`Show me: ${name}`}
            onPress={() => {
                showSpot(spot);
                onShow();
            }}
            className="island-button island-button-sun island-outlined min-h-11 shrink-0 px-[0.7em]! text-[1em]"
        >
            Show me
        </Button>
    );
}

interface WalkUpsProps {
    offers: readonly Offer[];
    market: Market;
    onShow: () => void;
}

/** What the player can buy now, each by standing on its mat. */
function WalkUps({ offers, market, onShow }: WalkUpsProps) {
    return (
        <>
            <Text as="div" className="island-ink-go text-[1em]">
                Stand on a mat in the market to buy
            </Text>
            {offers.map(({ site }) => {
                const name = siteLabels[site] ?? "";
                return (
                    <Text
                        as="div"
                        key={site}
                        className="island-ink flex items-center justify-between gap-2 py-2 text-[1em]"
                    >
                        <Text as="div" className="island-ink text-[1em]">
                            <Text
                                as="strong"
                                className="island-ink flex flex-wrap items-center gap-x-2 text-[1.1em]"
                            >
                                {name}
                                <Price left={remainingPrice(market, site)} />
                            </Text>
                            <Text as="div" className="island-ink text-[.94em]">
                                {benefits[site]}
                            </Text>
                        </Text>
                        <ShowMe
                            name={name}
                            spot={marketSites[site]}
                            onShow={onShow}
                        />
                    </Text>
                );
            })}
        </>
    );
}

export function UpgradeBoard({ market, nearby, onHold }: BoardProps) {
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);
    const built = market.built + Number(market.extraBuilt);
    const isLocked = market.built < marketSize;
    const left = marketSize - built;
    const canPay = !isLocked && nearby;
    const walkUps = [findOffer(market), findOffer(market, true)].filter(
        (offer) => !!offer,
    );
    const tracks = Object.values(Upgrade).map((upgrade) => ({
        upgrade,
        ...readUpgrade(market, upgrade),
    }));
    const progress = isLocked
        ? built
        : tracks.reduce((sum, track) => sum + track.level - 1, 0);
    const total = isLocked ? marketSize : upgradeCount;
    const next = findNextUpgrade(market);
    const offer = tracks.find((track) => track.upgrade === next);
    const complete = !isLocked && !offer;
    const benefit =
        offer &&
        (offer.upgrade === Upgrade.Tree || offer.upgrade === Upgrade.Display
            ? `+${offer.next - offer.current}`
            : `${offer.next}s`);
    const toggle = usePriceDescription(
        offer && !canPay ? offer.price - offer.paid : undefined,
    );
    const description = isLocked
        ? `Upgrades, ${built} of ${marketSize} built`
        : `Upgrades, ${progress} of ${total} complete`;
    return (
        <>
            <Button
                variant={ButtonVariant.Plain}
                ref={toggle}
                onPress={() => setOpen(true)}
                label={
                    offer && !canPay
                        ? `${description}, ${labels[offer.upgrade]} ${benefit}`
                        : description
                }
                className="island-wood market-progress flex h-12 w-[min(144px,44vw)] items-center justify-center text-[16px] text-white"
                classNames={{
                    icon: "flex w-full items-center justify-center gap-1",
                }}
            >
                <Icon
                    name="arrow-big-up"
                    className="size-6 shrink-0 fill-[#ffe968] text-[#47281c]"
                />
                {offer && !canPay ? (
                    <Text className="flex flex-col items-center text-[14px] leading-4 text-white">
                        <Text className="text-[1em]">
                            {labels[offer.upgrade]} {benefit}
                        </Text>
                        <Text className="flex items-center gap-1 text-[1em]">
                            <Coin className="size-4" />
                            <Text className="text-[1em]">
                                {offer.price - offer.paid}
                            </Text>
                        </Text>
                    </Text>
                ) : (
                    <Text className="text-[1em] text-white">
                        {complete
                            ? "Upgraded"
                            : canPay
                              ? "Upgrade"
                              : "Upgrades"}
                    </Text>
                )}
            </Button>
            <Modal
                {...islandModal}
                title="Upgrades"
                open={open}
                onClose={close}
            >
                <CloseButton onPress={close} />
                <Text
                    as="div"
                    className="island-ink w-[min(75vw,24rem)] py-1 text-[clamp(14px,4.2vw,18px)] leading-tight tabular-nums"
                >
                    <Text
                        as="div"
                        className="island-ink text-[1em] flex items-center justify-between gap-2"
                    >
                        <Text className="island-ink text-[1em]">
                            {isLocked ? "Market" : "Hut upgrades"} {progress}/
                            {total}
                        </Text>
                        <Text className="island-ink text-[1em] inline-flex items-center gap-1">
                            <Coin className="size-6" />
                            {market.coins.toLocaleString("en")}
                        </Text>
                    </Text>
                    <Text as="div" className="my-2 flex gap-1" aria-hidden>
                        {Array.from({ length: total }, (_, index) => (
                            <Text
                                as="span"
                                key={index}
                                className={`h-2 flex-1 rounded-full ${index < progress ? "bg-[#008b8c]" : "bg-[#d5b27d]"}`}
                            >
                                {null}
                            </Text>
                        ))}
                    </Text>
                    {isLocked ? (
                        <>
                            <WalkUps
                                offers={walkUps}
                                market={market}
                                onShow={close}
                            />
                            <Text
                                as="div"
                                className="island-ink mt-1 flex items-center gap-2 border-t-2 border-[#d5b27d] pt-2 text-[1em]"
                            >
                                <Icon
                                    name="lock"
                                    className="size-5 shrink-0 text-[#47281c]"
                                />
                                {left === 1
                                    ? "Buy 1 more thing in the market to unlock"
                                    : `Buy ${left} more things in the market to unlock`}
                            </Text>
                        </>
                    ) : (
                        <Text
                            as="div"
                            className="island-ink-go mb-2 flex items-center justify-between gap-2 text-[1em]"
                        >
                            {complete
                                ? "Fully upgraded"
                                : nearby
                                  ? "Hold a price to pay"
                                  : "Stand on the arrow mat at the hut to buy"}
                            {!complete && !nearby && (
                                <ShowMe
                                    name="Hut"
                                    spot={marketSpots.basket}
                                    onShow={close}
                                />
                            )}
                        </Text>
                    )}
                    {tracks.map(
                        ({ upgrade, level, price, paid, current, next }) => {
                            const bonus =
                                upgrade === Upgrade.Tree ||
                                upgrade === Upgrade.Display
                                    ? market.capacity - 4
                                    : 0;
                            const value =
                                upgrade === Upgrade.Tree
                                    ? "limes"
                                    : upgrade === Upgrade.Display
                                      ? "slots each"
                                      : upgrade === Upgrade.Press
                                        ? "s/cycle"
                                        : "s/bag";
                            return (
                                <Text
                                    as="div"
                                    key={upgrade}
                                    className={`island-ink text-[1em] grid grid-cols-[1fr_auto] items-center gap-x-1 ${isLocked ? "py-1 opacity-75" : "border-t-2 border-[#d5b27d] py-2"}`}
                                >
                                    <Text
                                        as="div"
                                        className="island-ink text-[1em]"
                                    >
                                        <Text
                                            as="strong"
                                            className="island-ink text-[1.1em]"
                                        >
                                            {upgrade === Upgrade.Tree
                                                ? "Tree capacity"
                                                : labels[upgrade]}
                                        </Text>
                                        <Text
                                            as="div"
                                            className="island-ink text-[1em]"
                                        >
                                            {price
                                                ? `${current + bonus} → ${next + bonus} ${value}`
                                                : `${current + bonus} ${value}`}
                                        </Text>
                                    </Text>
                                    {!price ? (
                                        <Text className="island-ink text-[1em]">
                                            Max
                                        </Text>
                                    ) : canPay ? (
                                        <HoldPrice
                                            key={level}
                                            upgrade={upgrade}
                                            level={level}
                                            left={price - paid}
                                            onHold={onHold}
                                        />
                                    ) : (
                                        <Price left={price - paid} />
                                    )}
                                    {(canPay || paid > 0) && (
                                        <Text
                                            as="div"
                                            className={`col-span-2 mt-1 flex items-center gap-2 text-[.86em] ${paid ? "" : "invisible"}`}
                                        >
                                            <Text
                                                aria-hidden
                                                className="h-2 flex-1 overflow-hidden rounded-full bg-[#d5b27d]"
                                            >
                                                <Text
                                                    className="block h-full bg-[#008b8c]"
                                                    style={{
                                                        width: `${(100 * paid) / Math.max(1, price)}%`,
                                                    }}
                                                >
                                                    {null}
                                                </Text>
                                            </Text>
                                            <Text className="island-ink text-[1em]">
                                                {paid} / {price} paid
                                            </Text>
                                        </Text>
                                    )}
                                </Text>
                            );
                        },
                    )}
                </Text>
            </Modal>
        </>
    );
}
