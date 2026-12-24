import { useFrame, type Size } from "@react-three/fiber";
import {
    Hud,
    isMotionReduced,
    Text,
    useEvent,
    useMenu,
    useScreenInsets,
    useSettings,
} from "@spawnite/engine";
import { LazyMotion, domAnimation, m } from "motion/react";
import { useRef, useState } from "react";
import { Vector3, type Camera } from "three";
import { Coin } from "../../hud/Coin";
import { ledge } from "../stand/anchors";
import {
    MarketProduct,
    MarketAction,
    MarketMovedEvent,
    type MarketMove,
} from "../market";
import type { MarketInsets } from "../screen";
import { drawOrange, drawBottle, drawLime, drawPop } from "../stand/pictures";
import { saleSeconds } from "../stand/transfers";
import { readSaleTier } from "./sale";
import "./sale.css";

type Sale = Pick<MarketMove, "count" | "product" | "coins">;
interface Receipt extends Sale {
    left: number;
    top: number;
}

interface View {
    camera: Camera;
    size: Size;
    insets: MarketInsets;
}

// Read the tray once, when the money lands. Walking back to the till
// shouldn't move a sale that's already under the wallet.
function placeSale(
    sale: Sale,
    { camera, size, insets }: View,
): Receipt | undefined {
    const point = new Vector3().fromArray(ledge).project(camera);
    const across = (size.width * (1 + point.x)) / 2;
    const down = (size.height * (1 - point.y)) / 2;
    const right = size.width - insets.right;
    if (
        across >= insets.left &&
        across <= right &&
        down >= insets.top &&
        down <= size.height - insets.bottom
    )
        return;
    const wallet = document
        .querySelector(".market-wallet")
        ?.getBoundingClientRect();
    // Leave the 21px tab for money waiting at the till.
    const left = wallet
        ? wallet.left + wallet.width / 2
        : size.left + right - 103;
    const top = (wallet ? wallet.bottom : size.top + insets.top + 90) + 58;
    return { ...sale, left, top };
}

export function SalePop() {
    const covered = useMenu((state) => state.open || state.settingsOpen);
    return covered ? null : <Register />;
}

function Register() {
    const insets = useScreenInsets();
    const reduced = useSettings(isMotionReduced);
    const [receipt, setReceipt] = useState<Receipt>();
    const pendingRef = useRef<Sale | null>(null);
    const elapsedRef = useRef(0);
    useEvent(MarketMovedEvent, ({ record }) => {
        const { action, count, product, coins } = record;
        if (action !== MarketAction.Sell || !coins) return;
        if (receipt) setReceipt(undefined);
        pendingRef.current = { count, product, coins };
        elapsedRef.current = 0;
    });
    useFrame(({ camera, size }, delta) => {
        const sale = pendingRef.current;
        if (!sale) return;
        const before = elapsedRef.current;
        const elapsed = (elapsedRef.current += delta);
        if (elapsed >= saleSeconds + 1.35) {
            pendingRef.current = null;
            setReceipt(undefined);
        } else if (before < saleSeconds && elapsed >= saleSeconds) {
            setReceipt(placeSale(sale, { camera, size, insets }));
        }
    });
    if (!receipt) return null;
    const { count, product, coins, left, top } = receipt;
    const label =
        (product === MarketProduct.Pop ? "ice pop" : product) +
        (count === 1 ? "" : "s");
    const tier = readSaleTier(coins);
    return (
        <Hud>
            <LazyMotion features={domAnimation}>
                <m.output
                    aria-label={`Sold ${count} ${label} for ${coins} coins`}
                    className="market-sale"
                    style={{ left, top }}
                    initial={reduced ? false : { scale: 0.75 }}
                    animate={
                        reduced
                            ? undefined
                            : {
                                  scale: [0.75, 1.06, 1, 1, 0.94],
                                  opacity: [1, 1, 1, 1, 0],
                              }
                    }
                    transition={{
                        duration: 1.32,
                        times: [0, 0.1, 0.19, 0.84, 1],
                    }}
                >
                    <m.canvas
                        aria-hidden
                        width={100}
                        height={100}
                        ref={painters[product]}
                    />
                    <Text className="market-sold-count">{count}</Text>
                    <Text className="market-sold-price">+{coins}</Text>
                    <SaleCoins tier={tier} reduced={reduced} />
                </m.output>
            </LazyMotion>
        </Hud>
    );
}

function paintProduct(draw: (context: CanvasRenderingContext2D) => void) {
    return (canvas: HTMLCanvasElement | null) => {
        const context = canvas?.getContext("2d");
        if (context) draw(context);
    };
}
const painters = {
    [MarketProduct.Lime]: paintProduct(drawLime),
    [MarketProduct.Orange]: paintProduct(drawOrange),
    [MarketProduct.Bottle]: paintProduct(drawBottle),
    [MarketProduct.Pop]: paintProduct(drawPop),
};

interface SaleCoinsProps {
    tier: number;
    reduced: boolean;
}

function SaleCoins({ tier, reduced }: SaleCoinsProps) {
    return (
        <Text className="market-sold-gold">
            {[2, 1].map(
                (layer) =>
                    layer <= tier && (
                        <m.span
                            key={layer}
                            className="absolute inset-0"
                            style={{
                                left: 4 * layer,
                                top: -5 * layer,
                                width: "100%",
                                height: "100%",
                            }}
                            initial={
                                reduced ? false : { x: -8, y: 8, scale: 0.6 }
                            }
                            animate={
                                reduced
                                    ? undefined
                                    : {
                                          x: [-8, 2, 0],
                                          y: [8, -8, 0],
                                          scale: [0.6, 1.04, 1],
                                      }
                            }
                            transition={{
                                duration: 0.24,
                                delay: layer * 0.06,
                            }}
                        >
                            <Coin className="size-full" />
                        </m.span>
                    ),
            )}
            <Coin className="relative size-full" />
        </Text>
    );
}
