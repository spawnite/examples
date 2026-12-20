import {
    Panel,
    readTrait,
    Slot,
    Text,
    useCharacter,
    useWorldRead,
} from "@spawnite/engine";
import { CarrierTrait, readCargo } from "@spawnite/engine/carrying";
import { domAnimation, LazyMotion, m } from "motion/react";
import { readFruitKind } from "../juice/hoppers";
import { IslandPicture } from "./IslandPicture";
import { useIsPhone } from "./useIsPhone";

/** The fruit in the player's own basket and what it holds, "6/18" beside
 *  the basket, lit once full, as Burger Please shows its carry stack's
 *  count. Shown while the basket holds fruit, above the level chip on a
 *  phone and under it beside the coins, so the level chip never moves as
 *  this one comes and goes. */
export function BasketChip() {
    const islander = useCharacter();
    const isPhone = useIsPhone();
    const basket = useWorldRead(() => {
        const capacity =
            islander && readTrait(islander, CarrierTrait)?.capacity;
        if (!islander || !capacity) return null;
        const held = readCargo(islander).filter(({ cargo }) =>
            readFruitKind(cargo),
        ).length;
        return held > 0 ? { held, capacity } : null;
    });
    if (!basket) return null;
    const { held, capacity } = basket;
    return (
        <Panel
            slot={{ base: Slot.BottomLeft, sm: Slot.TopRight }}
            order={isPhone ? 0 : 2}
            className="island-hud"
        >
            <LazyMotion features={domAnimation}>
                <m.div
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 22 }}
                    style={{ transformOrigin: "left center" }}
                >
                    <Text
                        as="div"
                        tabular
                        aria-label={`Basket: ${held} of ${capacity} fruit`}
                        className={`island-wood island-parchment flex w-max items-center gap-1 px-2 py-0.5 text-[0.95em] ${held >= capacity ? "island-button-sun" : ""}`}
                    >
                        <IslandPicture
                            picture="picker-big-basket"
                            label=""
                            className="size-[1.4em]"
                        />
                        {held}/{capacity}
                    </Text>
                </m.div>
            </LazyMotion>
        </Panel>
    );
}
