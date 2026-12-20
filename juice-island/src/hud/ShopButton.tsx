import type { Ref } from "react";
import { Button, ButtonVariant, Panel, Slot, Text } from "@spawnite/engine";
import { useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";

/** The crate of fruit that opens the shop, in the bottom right corner on
 *  every screen with the More button above it: under the thumb, and the
 *  shop is what a player opens most, as in Hay Day and Township. */
export function ShopButton() {
    const openShop = useHud((state) => state.openShop);
    const setShopButton = useHud((state) => state.setShopButton);
    return <ShopCrate ref={setShopButton} onPress={() => openShop()} />;
}

export interface ShopCrateProps {
    onPress: () => void;
    ref?: Ref<HTMLButtonElement>;
}

/** The crate of fruit with the word Shop under it, which opens the shop,
 *  in its place in the corner. */
export function ShopCrate({ onPress, ref }: ShopCrateProps) {
    return (
        <Panel slot={Slot.BottomRight} order={3} className="island-hud">
            <Button
                ref={ref}
                variant={ButtonVariant.Plain}
                label="Shop"
                onPress={onPress}
                className="island-wood p-1.5 text-[1em]"
                classNames={{ icon: "flex-col items-center" }}
            >
                <IslandPicture
                    picture="shop-crate"
                    label=""
                    className="size-[4.2em]"
                />
                <Text
                    as="span"
                    className="island-button island-caption island-button-sun island-outlined -mt-2 text-[1.2em]"
                >
                    Shop
                </Text>
            </Button>
        </Panel>
    );
}
