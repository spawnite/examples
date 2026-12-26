import {
    Entity,
    Image,
    Interact,
    InteractPrompt,
    Row,
    Text,
    useCharacter,
    useEntity,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { useItemCount } from "@spawnite/engine/inventory";
import { useEffect, useRef, useState } from "react";
import { villagePlaces } from "../maps/villagePlaces";
import { FarmVillager } from "../views/Characters";
import { noPicture, readCount, readCountClass } from "./countLooks";
import { giverLooks } from "./givers";
import {
    harbourOrder,
    HarbourOrderRefusedEvent,
    HarbourOrderTrait,
    isHarbourOrderOffered,
} from "./harbourRoad";
import { PromptKey, shakeRefused } from "./PricedPrompt";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";
import { HarbourGiver } from "./requests";

//  Stardew Valley's boat and Hay Day's dock each wait on goods a face of
//  the next place asks for. Merrow, the harbourmaster who orders the
//  crews' bread on the harbour's board, comes up the road for one large
//  order once the village runs itself, and his prompt counts what the
//  bag holds of it; a press short of it says how many more at the
//  prompt.

/** A refused press, as the prompt shows it: the goods it lacked. */
interface OrderRefusal {
    short: number;
}

/** Seconds a refused press's "more" stands in the prompt's count. */
const refusedSeconds = 1.6;

/** The prompt's count: the bag's over the order's, such as 6/10, or how
 *  many more a refused press lacked, such as 4 more, while `short`
 *  stands. */
export const readOrderCountWords = (held: number, short: number | null) =>
    short === null ? `${held}/${harbourOrder.count}` : `${short} more`;

/** The order's prompt: the key, the word, the pudding and the bag's
 *  count over the order's, short in colour until it holds them all. A
 *  press turned away shakes it, and its count reads how many more for a
 *  moment. */
function OrderPrompt() {
    const held = useItemCount(harbourOrder.item);
    const character = useCharacter();
    const shakeRef = useRef<HTMLDivElement>(null);
    //  One record a refused press, so a second press short by the same
    //  count starts its own moment.
    const [refusal, setRefusal] = useState<OrderRefusal | null>(null);
    useEvent(
        HarbourOrderRefusedEvent,
        ({ record }) => {
            if (record.by !== character) return;
            shakeRefused(shakeRef.current);
            setRefusal({ short: record.short });
        },
        { entity: useEntity() },
    );
    useEffect(() => {
        if (!refusal) return;
        const timer = setTimeout(() => setRefusal(null), refusedSeconds * 1000);
        return () => clearTimeout(timer);
    }, [refusal]);
    const look = readCount(harbourOrder.item);
    return (
        <InteractPrompt
            className={farmPressPromptClass}
            promptHeight={readFarmPromptHeight(kitPressReach)}
        >
            <Row ref={shakeRef} gap="xs" className="items-center">
                <PromptKey />
                Fill
                <Image
                    src={look.image ?? noPicture}
                    label={look.label}
                    className="size-5 [image-rendering:pixelated]"
                />
                <Text
                    as="span"
                    className={`tabular-nums ${readCountClass(held, harbourOrder.count)}`}
                >
                    {readOrderCountWords(held, refusal?.short ?? null)}
                </Text>
            </Row>
        </InteractPrompt>
    );
}

/** Merrow at the village's gate to the harbour with his large order,
 *  while the order is offered: from the step Elsie holds her job and the
 *  cart has run, until the order fills and the road opens. */
export function HarbourMerchant() {
    const world = useWorld();
    const isOffered = useWorldRead(() => isHarbourOrderOffered(world));
    if (!isOffered) return null;
    return (
        <>
            <Entity
                name="the harbour's order"
                position={villagePlaces.harbourOrder}
                traits={[HarbourOrderTrait()]}
            >
                <Interact prompt="Fill the order" radius={kitPressReach} />
                <OrderPrompt />
            </Entity>
            <FarmVillager
                name={HarbourGiver.Merrow}
                {...giverLooks[HarbourGiver.Merrow]}
                position={villagePlaces.harbourMerchant}
                facing={villagePlaces.harbourMerchantFacingRadians}
                wander={0}
            />
        </>
    );
}
