import {
    Hud,
    Panel,
    Slot,
    Tap,
    TouchButtonLayout,
    TouchControls,
    useCharacter,
    useCoarsePointer,
    useWorldRead,
    Views,
    type BoundTapProps,
} from "@spawnite/engine";
import {
    readLocalPlayer,
    readPlayerId,
    TransformTrait,
} from "@spawnite/engine/core";
import { readHealInUse } from "../deep/heals";
import { useIsDowned } from "../deep/isDowned";
import { homes } from "../home/home.plugin";
import { useHammer } from "../home/toolStore";
import { lanterns } from "../lantern/lanterns.plugin";
import { usePlantTool } from "../lantern/toolStore";
import { night } from "../night/night.plugin";
import { listTouchOrders, type NightOrder } from "../night/touchOrders";

//  Last Light on a phone, as survival builders such as Last Day on Earth
//  lay out many actions: the tools that change what the thumb does, the
//  hammer, the lantern to plant and the map, in a row of smaller buttons
//  above the thumb's buttons, and the thumb's buttons two to a row from
//  the corner, Jump first. They hold only what can act now: the tool in
//  hand's verbs, the lantern in reach, and each night order where it
//  could do something, none while a tool is in hand, as Fortnite's build
//  mode swaps its combat buttons out.

const buttons: Readonly<Record<NightOrder, BoundTapProps["input"]>> = {
    enrol: night.commands.enrol,
};
const orders = Object.keys(buttons) as NightOrder[];

export function TouchLayout() {
    //  Its panels show for a finger alone, so a page with a mouse draws
    //  none of it and renders none of it as play changes what it holds.
    const isCoarse = useCoarsePointer();
    return <Views>{isCoarse && <TouchHud />}</Views>;
}

/** The engine's buttons two to a row, the tools' row, and the night
 *  orders' buttons, on the page alone. */
function TouchHud() {
    const character = useCharacter();
    const isHammerOut = useHammer((state) => state.isHolding);
    const isLanternOut = usePlantTool((state) => state.isHolding);
    const isToolInHand = isHammerOut || isLanternOut;
    const isDowned = useIsDowned();
    //  A heal's use keeps the hands: no lantern to take out during one.
    const isHealing = useWorldRead(
        () => !!character && readHealInUse(character) !== null,
    );
    const shown = useWorldRead((world) => {
        const feet = character?.get(TransformTrait)?.position;
        const player = readLocalPlayer(world);
        if (!feet || !player || isToolInHand) return [];
        return listTouchOrders(world, {
            feet,
            account: readPlayerId(player),
        });
    });
    return (
        <Hud>
            {/*  Two of the engine's 4.5rem buttons and its 0.75rem gap.
                 ponytail: the engine draws its controls while the
                 character is down, which does nothing then, and on a short
                 screen they push the knockout screen off the top. An engine
                 option that hides them while the character is down would
                 lift this. */}
            <TouchControls
                hidden={isDowned}
                buttons={{
                    className: "w-[9.75rem]",
                    layout: TouchButtonLayout.Row,
                }}
            />
            {/*  Over the engine's row, a gap above it, which stands 4rem
                 in from the corner. The tools keep to the screen's edge,
                 since three of them at 150% text pass the row's width.
                 Knocked out, the map alone stays, in the corner. */}
            <Panel
                slot={Slot.BottomRight}
                order={-1}
                className={`${isDowned ? "" : "-mb-14 "}hidden flex-row gap-2 pointer-coarse:flex`}
            >
                {!isDowned && (
                    <Tap
                        input={homes.actions.hammer}
                        inline
                        className="size-14"
                    />
                )}
                {/*  Mounted through a heal, hidden, so the engine's grid
                     never draws the plant's own button in its place. */}
                {!isDowned && (
                    <Tap
                        input={lanterns.actions.plant}
                        inline
                        hidden={isHealing}
                        className="size-14"
                    />
                )}
                <Tap input={lanterns.actions.map} inline className="size-14" />
            </Panel>
            {orders
                .filter((order) => !shown.includes(order))
                .map((order) => (
                    <Tap key={order} input={buttons[order]} hidden />
                ))}
        </Hud>
    );
}
