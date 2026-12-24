import { useFrame } from "@react-three/fiber";
import { useState, useRef, useCallback } from "react";
import {
    Button,
    ButtonVariant,
    Hud,
    MenuButton,
    Modal,
    Panel,
    PanelVariant,
    Slot,
    Text,
    TextChatButton,
    openShop,
    useCharacter,
    useCoarsePointer,
    useWorld,
    TransformTrait,
    readField,
    sendCommand,
} from "@spawnite/engine";

import { marketSpots, buyRadius } from "./layout";
import { markets } from "./markets";
import { Friends } from "./Friends";
import { UpgradeBoard } from "./UpgradeBoard";
import { hasUpgradeButton, pressDuration, type Upgrade } from "./hut";
import { salePrices } from "./goods";
import { Coin } from "../hud/Coin";
import { CloseButton } from "../hud/CloseButton";
import { islandModal } from "../hud/islandModal";
import {
    isBuilt,
    marketFactor,
    MarketSite,
    freezerSeconds,
    type Market,
} from "./market";
import { useMarket } from "./useMarket";

export function MarketHud() {
    const market = useMarket();
    const world = useWorld();
    const character = useCharacter();
    const [nearby, setNearby] = useState(false);
    const last = useRef(false);
    const isTouch = useCoarsePointer();
    const hold = useCallback(
        (upgrade: Upgrade, level: number, held: boolean) => {
            void sendCommand(world, markets.commands.holdUpgrade, {
                upgrade,
                level,
                held,
            });
        },
        [world],
    );
    useFrame(() => {
        const position =
            character && readField(character, TransformTrait, "position");
        const [x, z] = marketSpots.basket;
        const near =
            !!position &&
            Math.hypot(position.x - x, position.z - z) <= buyRadius;
        if (near !== last.current) {
            last.current = near;
            setNearby(near);
        }
    });
    return (
        <Hud>
            {market && (
                <Panel slot={Slot.TopRight} className="island-hud items-end">
                    <Wallet market={market} />
                </Panel>
            )}
            {isTouch ? <CornerButtons /> : <LooksButton />}
            {market && <Friends market={market} />}
            {market && hasUpgradeButton(market) && (
                <Panel
                    slot={Slot.TopLeft}
                    order={1}
                    className="island-hud items-start"
                >
                    <UpgradeBoard
                        market={market}
                        nearby={nearby}
                        onHold={hold}
                    />
                </Panel>
            )}
        </Hud>
    );
}

/** The engine's menu and chat buttons in the island's carved wood. */
function CornerButtons() {
    const wood = "island-wood island-outlined size-12 text-white";
    return (
        <Panel
            slot={Slot.TopLeft}
            order={-1}
            variant={PanelVariant.Bare}
            className="flex-row gap-2"
        >
            <MenuButton className={wood} />
            <TextChatButton className={wood} />
        </Panel>
    );
}

/** The way into the engine's shop beside a mouse. On touch the Menu button
 * holds its Shop row, and the corner has no room for a fourth button. */
export function LooksButton() {
    return (
        <Panel slot={Slot.TopLeft} order={2} className="island-hud items-start">
            <Button
                variant={ButtonVariant.Plain}
                className="island-wood island-outlined flex h-12 w-[144px] text-white"
                classNames={{
                    icon: "gap-1 w-full items-center justify-center",
                }}
                onPress={() => openShop()}
            >
                <Text
                    as="span"
                    className="island-outlined text-[17px] leading-4"
                >
                    Outfits and boats
                </Text>
            </Button>
        </Panel>
    );
}

interface WalletProps {
    market: Market;
}

const format = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const short = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
});

export function Wallet({ market }: WalletProps) {
    const [open, setOpen] = useState(false);
    const { coins, tillCoins, lastMinute, rate, players } = market;
    const trees = isBuilt(market, MarketSite.SecondTree)
        ? 2
        : isBuilt(market, MarketSite.Tree)
          ? 1
          : 0;
    const press = isBuilt(market, MarketSite.Press);
    const pressSeconds = pressDuration[market.pressLevel - 1];
    const factor = marketFactor(players);
    const close = () => setOpen(false);
    return (
        <>
            <Button
                variant={ButtonVariant.Plain}
                classNames={{ icon: "w-full items-center gap-1" }}
                className="island-wood market-wallet relative flex h-[74px] w-[min(174px,52vw)] cursor-pointer touch-manipulation items-center px-1 text-[16px] transition-transform active:scale-95 focus-visible:outline-4 focus-visible:outline-white motion-reduce:transition-none"
                onPress={() => setOpen(true)}
            >
                <Text className="sr-only">
                    Wallet, {format.format(coins)} coins, {rate} per minute
                </Text>
                <Coin className="size-[min(56px,15vw)] shrink-0 -rotate-12 drop-shadow-[0_2px_0_#733914]" />
                <Text
                    as="span"
                    aria-hidden
                    className="island-parchment flex h-[60px] min-w-0 grow flex-col items-center justify-center tabular-nums"
                >
                    <Text
                        as="span"
                        key={coins}
                        className="text-[clamp(22px,7.8vw,30px)] leading-[30px] motion-safe:animate-[market-coin_220ms_ease-out]"
                    >
                        {(coins >= 10000 ? short : format).format(coins)}
                    </Text>

                    <Text
                        as="span"
                        className="text-[clamp(15px,4.5vw,18px)] leading-[20px] text-[#006653]"
                    >
                        {rate}/min
                    </Text>
                </Text>
                {tillCoins > 0 && (
                    <Text
                        as="span"
                        className="absolute -bottom-[21px] right-2 rounded-b-xl border-2 border-t-0 border-[#47281c] bg-[#00585b] px-3 pb-0.5 text-[15px] leading-5 text-white tabular-nums"
                    >
                        {format.format(tillCoins)} at till
                    </Text>
                )}
            </Button>
            <Modal
                {...islandModal}
                title="Island wallet"
                open={open}
                onClose={close}
            >
                <CloseButton onPress={close} />
                <Text
                    as="div"
                    className="island-ink grid w-[min(72vw,21rem)] grid-cols-[1fr_auto] items-baseline gap-x-2 gap-y-2 py-2 text-[clamp(15px,4vw,18px)] leading-tight tabular-nums"
                >
                    <Text className="island-ink text-[1em]">Available</Text>
                    <Text className="island-ink text-right text-[1em]">
                        {format.format(coins)} coins
                    </Text>
                    <Text className="island-ink text-[1em]">At the till</Text>
                    <Text className="island-ink text-right text-[1em]">
                        {format.format(tillCoins)} coins
                    </Text>
                    <Text className="island-ink text-[1em]">
                        Last 60 seconds
                    </Text>
                    <Text className="island-ink text-right text-[1em]">
                        {format.format(lastMinute)} coins
                    </Text>
                    <Text className="island-ink text-[1em]">Average</Text>
                    <Text className="island-ink text-right text-[1em]">
                        {format.format(lastMinute / 60)} coins/s
                    </Text>
                    <Text
                        as="span"
                        className="island-ink-go col-span-2 border-t-2 border-[#c99a5e] pt-2 text-[1em]"
                    >
                        Sale prices
                    </Text>
                    <Text className="island-ink text-[1em]">Limes</Text>
                    <Text className="island-ink text-right text-[1em]">
                        {salePrices.lime} per lime
                    </Text>
                    <Text className="island-ink text-[1em]">Juice</Text>
                    <Text className="island-ink text-right text-[1em]">
                        {salePrices.bottle} per bottle
                    </Text>
                    {isBuilt(market, MarketSite.PopCase) && (
                        <>
                            <Text className="island-ink text-[1em]">
                                Ice pops
                            </Text>
                            <Text className="island-ink text-right text-[1em]">
                                {salePrices.pop} per pop
                            </Text>
                        </>
                    )}
                    {isBuilt(market, MarketSite.OrangeBin) && (
                        <>
                            <Text className="island-ink text-[1em]">
                                Oranges
                            </Text>
                            <Text className="island-ink text-right text-[1em]">
                                {salePrices.orange} per orange
                            </Text>
                        </>
                    )}
                    {!!trees && (
                        <>
                            <Text
                                as="span"
                                className="island-ink-go col-span-2 border-t-2 border-[#c99a5e] pt-2 text-[1em]"
                            >
                                At full supply
                            </Text>

                            <Text className="island-ink text-[1em]">Grove</Text>
                            <Text className="island-ink text-right text-[1em]">
                                {format.format(16 * trees * factor)} limes/min
                            </Text>
                        </>
                    )}
                    {press && (
                        <>
                            <Text className="island-ink text-[1em]">Press</Text>
                            <Text className="island-ink text-right text-[1em]">
                                {format.format((60 / pressSeconds) * factor)}{" "}
                                bottles/min
                            </Text>
                        </>
                    )}
                    {isBuilt(market, MarketSite.Freezer) && (
                        <>
                            <Text className="island-ink text-[1em]">
                                Freezer
                            </Text>
                            <Text className="island-ink text-right text-[1em]">
                                {format.format((60 / freezerSeconds) * factor)}{" "}
                                pops/min
                            </Text>
                        </>
                    )}
                    {!!market.orangeTrees && (
                        <>
                            <Text className="island-ink text-[1em]">
                                Orchard
                            </Text>
                            <Text className="island-ink text-right text-[1em]">
                                {format.format(
                                    16 * market.orangeTrees * factor,
                                )}{" "}
                                oranges/min
                            </Text>
                        </>
                    )}
                </Text>
            </Modal>
        </>
    );
}
