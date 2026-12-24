import { useFrame } from "@react-three/fiber";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import {
    Hud,
    Text,
    useWorld,
    onTraitChange,
    WelcomesTrait,
    useEvent,
    useMenu,
    useParticles,
    readTrait,
    type Tick,
} from "@spawnite/engine";
import { CargoMovedEvent } from "@spawnite/engine/carrying";
import { useIsSquashShown } from "./tapSquash";
import { WorkerWelcome, useNewWorker } from "./WorkerWelcome";
import { useLiveReducedMotion } from "@spawnite/ui";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Vector3, type Vector2Like } from "three";
import { useStore } from "zustand";
import { BoatTrait } from "../dock/boat";
import { Coin } from "../hud/Coin";
import { Sheet, useHud } from "../hud/hudStore";
import { batchGap, combineSale, describeGoods } from "../hud/useEarnings";
import { VisibleVisit } from "../hud/VisibleVisit";
import { PavilionTrait } from "../juice/pavilion";
import { StandTrait } from "../juice/stand";
import { FruitStandTrait } from "../juice/stationUsers";
import {
    CounterTrait,
    OpeningStep,
    OpeningStepPaidEvent,
    TreePlantedEvent,
    SocketTrait,
    TreasuryReceiptEvent,
    type TreasuryReceipt,
} from "../juice/stations";
import {
    boatLoadSpot,
    counterSpot,
    fruitStandSpot,
    pavilionCrateSpot,
    plateau,
    sockets,
    spoutSpot,
    tastingStandSpot,
    type Spot,
} from "../land/layout";

interface PlantedTree {
    tick: Tick;
    spot: Spot;
}

interface Payment {
    tick: Tick;
    spot: Spot | null;
    receipt: TreasuryReceipt;
    gift?: OpeningStep;
}

interface Burst extends Payment {
    id: number;
    at: number;
    start: Vector2Like;
    end: Vector2Like | null;
    arc: number;
}

export function RewardEffects() {
    const covered = useHud((state) => state.sheet !== Sheet.None);
    const menu = useStore(useMenu, (state) => state.open);
    const worker = useNewWorker();
    return (
        <VisibleVisit>
            {worker && !covered && !menu && <WorkerWelcome worker={worker} />}
            {!covered && !menu && <Payments />}
        </VisibleVisit>
    );
}

function Payments() {
    const [shown, setShown] = useState<Burst[]>([]);
    const nextRef = useRef(0);
    const pendingRef = useRef<Payment[]>([]);
    const plantedRef = useRef<PlantedTree | null>(null);
    const particles = useParticles();
    const motion = useIsSquashShown();
    const world = useWorld();
    const puffedRef = useRef(new Map<number, Tick>());
    useEffect(
        () =>
            onTraitChange(world, WelcomesTrait, () => {
                // Clear before draining receipts that travelled with the new snapshot.
                pendingRef.current = [];
                plantedRef.current = null;
                puffedRef.current.clear();
                setShown([]);
            }),
        [world],
    );
    useEvent(TreePlantedEvent, ({ tick, record }) => {
        const [x, z] = sockets[record.socket].spot;
        plantedRef.current = { tick, spot: [x, plateau, z] };
    });
    useEvent(OpeningStepPaidEvent, ({ tick, record }) => {
        // The first bottle sale already sends coins from the counter.
        if (record.opening === OpeningStep.BottleSold) return;
        const tree = plantedRef.current;
        const spot =
            record.opening === OpeningStep.BottlePressed
                ? spoutSpot(0)
                : tree?.tick === tick
                  ? tree.spot
                  : null;
        if (spot)
            pendingRef.current.push({
                tick,
                spot,
                gift: record.opening,
                receipt: { coins: record.coins, count: 0, cargo: "", unit: 0 },
            });
    });
    useEvent(TreasuryReceiptEvent, ({ tick, record }) => {
        pendingRef.current.push({
            tick,
            spot: record.count ? null : boatLoadSpot,
            receipt: { ...record },
        });
    });
    // The room pays before emitting a move per item. A folded update can
    // drop those moves, so a sale has no location until a move confirms it.
    useEvent(CargoMovedEvent, ({ tick, record: { from, to, cargo } }) => {
        const tree = from && readTrait(from, SocketTrait);
        if (
            motion &&
            tree &&
            to &&
            puffedRef.current.get(tree.socket) !== tick
        ) {
            puffedRef.current.set(tree.socket, tick);
            const [x, z] = sockets[tree.socket].spot;
            particles.spawn(meleePuff, {
                at: { x, y: plateau + 0.5, z },
                scale: 2.5,
            });
        }
        const payment = pendingRef.current.at(-1);
        if (!to || !payment || payment.tick !== tick || payment.spot) return;
        if (payment.receipt.cargo && payment.receipt.cargo !== cargo) return;
        if (to.has(BoatTrait)) payment.spot = boatLoadSpot;
        else if (to.has(CounterTrait)) payment.spot = counterSpot;
        else if (to.has(FruitStandTrait)) payment.spot = fruitStandSpot;
        else if (to.has(PavilionTrait)) payment.spot = pavilionCrateSpot;
        else if (to.has(StandTrait)) payment.spot = tastingStandSpot;
    });
    useFrame(({ camera, size }) => {
        if (!pendingRef.current.length) return;
        const target = document
            .querySelector(".island-treasury-coin")
            ?.getBoundingClientRect();
        const end = target && {
            x: target.left + target.width / 2,
            y: target.top + target.height / 2,
        };
        const at = Date.now();
        const bursts = pendingRef.current.map((payment): Burst => {
            const burst = { ...payment, id: nextRef.current++, at };
            if (!payment.spot) {
                return {
                    ...burst,
                    start: {
                        x: (target?.left ?? size.left + size.width) - 16,
                        y: end?.y ?? size.top + 30,
                    },
                    end: null,
                    arc: 0,
                };
            }
            const point = new Vector3(...payment.spot);
            point.y += 1.25;
            point.project(camera);
            const x =
                point.z > 1 ? size.width / 2 : size.width * (0.5 + point.x / 2);
            const y =
                point.z > 1 ? size.height : size.height * (0.5 - point.y / 2);
            // Keep the amount below the Buy marker and the loading badge,
            // even when the camera follows a worker to the dock.
            const belowBadge =
                payment.spot === counterSpot ||
                payment.spot === fruitStandSpot ||
                payment.spot === boatLoadSpot
                    ? 76
                    : 0;
            const start = {
                x: size.left + Math.max(74, Math.min(size.width - 74, x)),
                y:
                    size.top +
                    Math.max(
                        Math.min(185, size.height * 0.42),
                        Math.min(size.height - 90, y + belowBadge),
                    ),
            };
            return {
                ...burst,
                start,
                end: end ?? null,
                // Curve around the label over the stall. A narrow screen
                // can leave room for the arc on only one side.
                arc: start.x - size.left > size.width - 135 ? -92 : 92,
            };
        });
        pendingRef.current = [];
        setShown((previous) => {
            let active = previous;
            for (const burst of bursts) {
                const last = active.find(
                    (item) =>
                        item.spot === burst.spot &&
                        item.gift === burst.gift &&
                        Boolean(item.receipt.count) ===
                            Boolean(burst.receipt.count),
                );
                const receipt =
                    last && burst.at - last.at <= batchGap
                        ? combineSale(last.receipt, burst.receipt)
                        : burst.receipt;
                active = [
                    ...active.filter((item) => item !== last),
                    { ...burst, receipt },
                ].slice(-4);
            }
            return active;
        });
    });
    if (!shown.length) return null;
    return (
        <Hud>
            <LazyMotion features={domAnimation}>
                {shown.map((burst, index) => (
                    <CoinBurst
                        key={burst.id}
                        burst={burst}
                        stacked={shown
                            .slice(0, index)
                            .some(
                                (other) =>
                                    Math.abs(other.start.x - burst.start.x) <
                                        140 &&
                                    Math.abs(other.start.y - burst.start.y) <
                                        68,
                            )}
                        remove={setShown}
                    />
                ))}
            </LazyMotion>
        </Hud>
    );
}

interface CoinBurstProps {
    burst: Burst;
    stacked: boolean;
    remove: React.Dispatch<React.SetStateAction<Burst[]>>;
}

const spray = [-1, 0.75, -0.3, 1, 0.15];

function CoinBurst({ burst, stacked, remove }: CoinBurstProps) {
    const { start, end, receipt, gift } = burst;
    const still = useLiveReducedMotion();
    useEffect(() => {
        const timer = setTimeout(
            () => remove((items) => items.filter((item) => item !== burst)),
            1750,
        );
        return () => clearTimeout(timer);
    }, [burst, remove]);
    if (!burst.spot) {
        return (
            <m.output
                data-coin-burst
                className="island-hud pointer-events-none fixed -translate-x-full -translate-y-1/2 whitespace-nowrap"
                style={{ left: start.x, top: start.y }}
            >
                <Text
                    as="span"
                    className="island-outlined text-[1.6em]"
                    style={{ color: "#ffdc56" }}
                >
                    +{receipt.coins}
                </Text>
            </m.output>
        );
    }
    const label = receipt.count ? describeGoods(receipt) : "Boat bonus";
    return (
        <m.div
            data-coin-burst
            className="island-hud pointer-events-none fixed"
            style={{ left: start.x, top: start.y }}
        >
            {!still &&
                end &&
                spray
                    .slice(0, 2 + Math.min(3, receipt.count))
                    .map((offset, index) => (
                        <m.span
                            key={offset}
                            aria-hidden
                            className="absolute -left-3 -top-3 size-6"
                            animate={{
                                x: [
                                    0,
                                    burst.arc * 0.72 + offset * 34,
                                    (end.x - start.x) * 0.42 +
                                        burst.arc +
                                        offset * 19,
                                    end.x - start.x,
                                ],
                                y: [
                                    0,
                                    -40 - index * 8,
                                    (end.y - start.y) * 0.68 - 26,
                                    end.y - start.y,
                                ],
                                scale: [0.35, 1.15, 1, 0.6],
                                opacity: [0, 1, 1, 0],
                            }}
                            transition={{
                                duration: 0.62,
                                delay: index * 0.045,
                                times: [0, 0.23, 0.62, 1],
                                ease: ["easeOut", "linear", "easeIn"],
                                opacity: {
                                    times: [0, 0.08, 0.88, 1],
                                    duration: 0.62,
                                    delay: index * 0.045,
                                },
                            }}
                        >
                            <Coin className="size-full" />
                        </m.span>
                    ))}
            {!gift && (
                <Text
                    as="div"
                    className="absolute text-[1em] -translate-x-1/2 -translate-y-1/2"
                    style={{ top: stacked ? -68 : 0 }}
                >
                    <m.output
                        className="island-outlined flex flex-col items-center whitespace-nowrap"
                        animate={
                            still
                                ? undefined
                                : {
                                      y: [12, 0, -8, -22],
                                      scale: [0.55, 1.12, 1, 1],
                                      opacity: [1, 1, 1, 0],
                                  }
                        }
                        transition={{
                            duration: 1.7,
                            times: [0, 0.12, 0.76, 1],
                        }}
                    >
                        <Text
                            as="span"
                            className="island-outlined flex items-center leading-none text-[clamp(28px,2em,40px)]"
                            style={{ color: "#ffdc56" }}
                        >
                            <Coin className="mr-1 size-[0.9em]" />+
                            {receipt.coins}
                        </Text>
                        <Text
                            as="span"
                            className="island-outlined text-[max(15px,1em)]"
                        >
                            {label}
                        </Text>
                    </m.output>
                </Text>
            )}
        </m.div>
    );
}
