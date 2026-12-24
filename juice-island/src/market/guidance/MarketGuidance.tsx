import { useFrame } from "@react-three/fiber";
import {
    cosine,
    measureLength,
    isMotionReduced,
    readField,
    readTrait,
    readUnixSeconds,
    TransformTrait,
    useCharacter,
    useEvent,
    useQuery,
    useScreenInsets,
    useSettings,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useMemo, useRef } from "react";
import { MathUtils } from "three";
import { createStallGrowth, jumps } from "../grove/growth";
import { readMarketColour } from "../controls/marketColour";
import { readThumb } from "../controls/thumb";
import { marketSpots, workRadius } from "../layout";
import {
    MarketAction,
    MarketLoadTrait,
    MarketMovedEvent,
    MarketPersonTrait,
    MarketSite,
    MarketTrait,
    isBuilt,
    type MarketMove,
} from "../market";
import { createMarks } from "./marks";
import type { ScreenMark } from "../screen";
import { drawGuidance } from "./drawGuidance";
import { readShownSpot } from "./shown";
import { paintPictures } from "./pictures";
import {
    createSignMotion,
    createCollectionLesson,
    findPayerId,
    isTillStaffed,
    readActiveLoad,
    readPayment,
    OfferSlot,
} from "./route";

const machines = [MarketSite.Press, MarketSite.Freezer];
const declineSeconds = 0.72;

function createPictures() {
    const pictures = paintPictures();
    if (!pictures) return null;
    const ground = createMarks(pictures, true);
    const front = createMarks(pictures, false);
    return {
        ground,
        front,
        readSignScale: createSignMotion(),
        needsCollection: createCollectionLesson(),
        dispose() {
            ground.dispose();
            front.dispose();
            pictures.map.dispose();
        },
    };
}

interface MarketGuidanceProps {
    requests: readonly ScreenMark[];
}
export function MarketGuidance({ requests }: MarketGuidanceProps) {
    const world = useWorld();
    const character = useCharacter();
    const insets = useScreenInsets();
    const [island] = useQuery(MarketTrait);
    const carriers = useQuery(MarketLoadTrait);
    const people = useQuery(MarketPersonTrait);
    const isStill = useSettings(isMotionReduced);
    const pictures = useMemo(() => createPictures(), []);
    const readGrowth = useMemo(() => createStallGrowth(), []);
    const feedbackRef = useRef<MarketMove | undefined>(undefined);
    const ageRef = useRef(0);
    const discardedRef = useRef(false);
    const thumbShareRef = useRef(0);
    useEffect(() => () => pictures?.dispose(), [pictures]);
    useEvent(MarketMovedEvent, ({ record }) => {
        if (!character || record.character !== character) return;
        if (record.action === MarketAction.Discard) discardedRef.current = true;
        if (
            record.action === MarketAction.Wrong ||
            record.action === MarketAction.Empty
        ) {
            feedbackRef.current = record;
            ageRef.current = 0;
        }
    });

    useFrame(({ camera, size, clock }, deltaSeconds) => {
        if (!pictures) return;
        const { ground, front } = pictures;
        const market = island && readTrait(island, MarketTrait);
        const load = character && readTrait(character, MarketLoadTrait);
        const position =
            character && readField(character, TransformTrait, "position");
        if (!market || !position || !load) {
            ground.mesh.visible = front.mesh.visible = false;
            return;
        }

        const loads = carriers.map((other) => readActiveLoad(world, other));
        const nowSeconds = readUnixSeconds(world);
        const payment = (slot: OfferSlot) => {
            const price = readPayment({
                market,
                loads,
                nowSeconds,
                slot,
            });
            if (!price) return;
            const payerId = findPayerId(world, carriers[price.payer]);
            const scale = pictures.readSignScale(price.site, clock.elapsedTime);
            return {
                ...price,
                scale: isStill ? 1 : scale,
                colour: payerId ? readMarketColour(world, payerId) : "#ffcb35",
            };
        };
        const thumb = readThumb();
        thumbShareRef.current = MathUtils.damp(
            thumbShareRef.current,
            thumb.isDown ? 1 : 0,
            14,
            deltaSeconds,
        );
        ageRef.current += deltaSeconds;
        if (ageRef.current >= declineSeconds) feedbackRef.current = undefined;
        const [binX, binZ] = marketSpots.compost;
        const distance = measureLength(position.x - binX, position.z - binZ);
        if (distance > workRadius) discardedRef.current = false;

        const collect = pictures.needsCollection(market.tillCoins);
        const waitingAtTill =
            market.stocked &&
            !market.sales &&
            people.some((person) =>
                readField(person, MarketPersonTrait, "isFirst"),
            );
        const shown = readShownSpot(
            { x: position.x, y: position.z },
            deltaSeconds,
        );
        drawGuidance({
            shown,
            requests,
            thumb: {
                x: thumb.x,
                y: thumb.y,
                side: thumb.side,
                share: thumbShareRef.current,
            },
            camera,
            size,
            insets,
            front,
            ground,
            payment: payment(OfferSlot.Main),
            alternate: payment(OfferSlot.Alternate),
            plot: payment(OfferSlot.Plot),
            runner: payment(OfferSlot.Runner),
            route: { market, load, collect, waitingAtTill },
            // A count waits for its machine instead of hanging over bare sand.
            risen: machines.filter((site) => {
                const stands = isBuilt(market, site);
                const height = readGrowth(site, stands, clock.elapsedTime);
                return height >= jumps[0].height || (stands && isStill);
            }),
            isStaffed: isTillStaffed({ carriers, loads, people }),
            x: position.x,
            z: position.z,
            preview:
                market.compost && distance < 2 && !discardedRef.current
                    ? load.goods.at(-1)
                    : undefined,
            feedback: feedbackRef.current,
            feedbackShare: ageRef.current / declineSeconds,
            pulse:
                isStill ||
                (market.stocked && !collect && !waitingAtTill && !shown)
                    ? 0
                    : (1 - cosine(clock.elapsedTime * 6)) / 2,
        });
    });

    if (!pictures) return null;
    return (
        <>
            <primitive object={pictures.ground.mesh} />
            <primitive object={pictures.front.mesh} />
        </>
    );
}
