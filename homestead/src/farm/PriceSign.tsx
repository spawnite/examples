import {
    Counter,
    Interact,
    InteractChoiceTrait,
    type Position,
    useEntity,
    usePlayer,
    useTrait,
    useWorldRead,
    Views,
    WalletTrait,
} from "@spawnite/engine";
import { useMemo, useRef } from "react";
import {
    shapeSignpost,
    signpostFields,
    signpostProportions,
} from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import { readCount, readCountClass } from "./countLooks";
import { readFoot } from "./guide";
import { isPlayerNear } from "./nearPlayer";
import { ThingTag } from "./ThingTag";
import { coinName } from "./Pickups";
import {
    farmPromptClass,
    readFarmPromptHeight,
    useIsAtOtherPress,
} from "./prompt";
import {
    PricedPrompt,
    readPriceCount,
    readPricedWord,
    shortPromptClass,
} from "./PricedPrompt";

//  Hay Day's land sign carries its own price, and a locked plot's and the
//  house for sale's signs here carry theirs on the board's face.

const signLook = signpostFields.parse({ boards: 1 });

/** Metres within which a farmer's press reaches the sign. */
const signReach = 1.4;

//  On the board's own face the price reads as the sign's price. Over the
//  post's top it would stand beside the arrow, a tag in the air.
//  ponytail: the board's own turn by the seed, up to 0.35 radians, is
//  left out. It moves the board's middle up to 20 cm, mostly in depth,
//  less than the plate's own width on the screen. A board anchor the kit
//  returns with its shape would lift it.
/** Where the price stands in the sign's own frame: on its arrow board's
 *  middle, the board running out along +x from the post. */
const pricePlace: Position = [
    signpostProportions.boardLength / 2,
    signpostProportions.firstBoard,
    0,
];

//  A price twelve metres off tells a player nothing, so it shows as the
//  forge's offers do, to a player close by: at the farm's opening zoom a
//  walk past reads it a few strides before the press's prompt takes over
//  at `signReach`. Stardew Valley's and Hay Day's shop prices show only
//  at the shop.
/** Metres from the sign within which its price shows over its board. */
const priceReach = 6;
/** Metres past `priceReach` a shown price keeps, so a player who stops
 *  at the limit, or a step that sways over it, never flickers it. */
const priceLeaveMargin = 1;

/** What `SignLook` takes: the price, whether the player's press goes to
 *  the sign now, where its prompt carries the price instead, and the
 *  sign's seed and turn. */
export interface SignLookProps extends Required<
    Pick<PriceSignProps, "price" | "seed" | "yawRadians">
> {
    isPressed: boolean;
}

/** The sign's post and board, and its price on the board while the
 *  player is near: the coins held over it, faint, while the wallet is
 *  short. */
export function SignLook({
    price,
    isPressed,
    seed,
    yawRadians,
}: SignLookProps) {
    const coins = useTrait(usePlayer(), WalletTrait)?.coins ?? 0;
    const isShort = coins < price;
    const isAtOther = useIsAtOtherPress();
    const sign = useEntity();
    const wasNearRef = useRef(false);
    const isNear = useWorldRead((world) => {
        const place = readFoot(sign);
        const reach = wasNearRef.current
            ? priceReach + priceLeaveMargin
            : priceReach;
        wasNearRef.current = !!place && isPlayerNear(world, { place, reach });
        return wasNearRef.current;
    });
    const parts = useMemo(
        () =>
            shapeSignpost({
                fields: signLook,
                seed,
                readGroundHeight: () => 0,
            }),
        [seed],
    );
    return (
        <>
            <group rotation={[0, yawRadians, 0]}>
                {parts.map(({ texture, geometry }) => (
                    <KitMesh
                        key={texture.name}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
                {isNear && !isPressed && !isAtOther && (
                    <ThingTag
                        position={pricePlace}
                        className={`${farmPromptClass} px-1.5 py-1${isShort ? ` ${shortPromptClass}` : ""}`}
                    >
                        <Counter
                            {...readCount(coinName)}
                            value={readPriceCount(coins, price)}
                            size="sm"
                            className={
                                isShort
                                    ? readCountClass(coins, price)
                                    : undefined
                            }
                        />
                    </ThingTag>
                )}
            </group>
        </>
    );
}

/** What `PriceSign` takes: the word its press reads, its price, and the
 *  post's seed and turn about its foot. */
export interface PriceSignProps {
    word: string;
    price: number;
    /** @defaultValue 43, a locked plot's sign */
    seed?: number;
    /** @defaultValue 0 */
    yawRadians?: number;
}

/** A sign that sells something for its price, inside its entity: its
 *  post, its price on its board, and its press's prompt. The entity's
 *  trait says what a press buys. */
export function PriceSign({
    word,
    price,
    seed = 43,
    yawRadians = 0,
}: PriceSignProps) {
    const sign = useEntity();
    const player = usePlayer();
    const isPressed =
        useTrait(player, InteractChoiceTrait)?.interactable === sign;
    const coins = useTrait(player, WalletTrait)?.coins ?? 0;
    return (
        <>
            <Interact
                prompt={readPricedWord(word, coins, price)}
                radius={signReach}
            />
            <PricedPrompt
                word={word}
                price={price}
                promptHeight={readFarmPromptHeight(signReach)}
            />
            <Views>
                <SignLook
                    price={price}
                    isPressed={isPressed}
                    seed={seed}
                    yawRadians={yawRadians}
                />
            </Views>
        </>
    );
}
