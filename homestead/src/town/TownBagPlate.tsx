import {
    Button,
    ButtonVariant,
    Counter,
    Panel,
    PanelVariant,
    readLocalPlayer,
    readTrait,
    Slot,
    Text,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import { useState } from "react";
import { readCount } from "../farm/countLooks";
import { coinName } from "../farm/Pickups";
import {
    farmChipIconClasses,
    farmPromptClass,
    topLeftOrder,
    touchTargetClass,
} from "../farm/prompt";
import { cardButtonClass } from "../farm/WelcomeBack";
import { openFetch, useIsFetchOpen } from "./FetchPicker";
import { openSendHome, useIsSendHomeOpen } from "./SendHomePicker";
import {
    readOwnBag,
    readSendingLine,
    TownBagStatus,
    TownBagStatusTrait,
} from "./townBag";

/** What the town bag's plate shows: the coins once the bag is open, or
 *  where it stands until then. */
function readPlate(world: World) {
    const player = readLocalPlayer(world);
    const status = player && readTrait(player, TownBagStatusTrait)?.status;
    const bag = readOwnBag(world);
    return {
        status,
        coins: bag?.coins ?? 0,
        sending: bag && readSendingLine(bag),
    };
}

/** What the plate reads while the bag is not open. A guest carries no
 *  bag, so the plate shows nothing. */
const statusLines: Partial<Record<TownBagStatus, string>> = {
    [TownBagStatus.Opening]: "Opening your town bag",
    [TownBagStatus.Closed]: "Your town bag didn't open",
};

/** The bag's menu under its coins: each way goods move between the bag
 *  and the farm. */
const menuRows = [
    { label: "Send to the farm", onPress: openSendHome },
    { label: "Fetch from the farm", onPress: openFetch },
];

/** What the plate shows: what `readPlate` reads from the world, and
 *  whether a picker that moves goods shows, which keeps the menu shut so
 *  one move runs at a time. */
export type BagPlateProps = ReturnType<typeof readPlate> & {
    isMoving: boolean;
};

/** The coins the player's town bag carries, on the farm's wooden plate at
 *  the top left, under the menu's tiles; a press opens the bag's
 *  menu while the bag is open. */
export function TownBagPlate() {
    const isFetchOpen = useIsFetchOpen();
    const isSendHomeOpen = useIsSendHomeOpen();
    return (
        <BagPlate
            {...useWorldRead(readPlate)}
            isMoving={isFetchOpen || isSendHomeOpen}
        />
    );
}

/** The plate itself, drawn from plain props. */
export function BagPlate({ status, coins, sending, isMoving }: BagPlateProps) {
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    if (!status || status === TownBagStatus.Guest) return null;
    const line = statusLines[status];
    return (
        <Panel
            slot={Slot.TopLeft}
            order={topLeftOrder.bag}
            variant={PanelVariant.Bare}
            className={`${farmPromptClass} w-max items-start gap-0.5 px-3 py-1 max-sm:px-2`}
        >
            {line ? (
                <Text className="text-[#fff1cf]">{line}</Text>
            ) : (
                //  The bag's plate is where its coins and goods leave for
                //  the farm, as Hay Day's barn opens from its own count.
                <Button
                    variant={ButtonVariant.Plain}
                    label="Town bag"
                    className={touchTargetClass}
                    pressed={isMenuOpen && !isMoving}
                    onPress={() => setIsMenuOpen(!isMenuOpen)}
                >
                    <Counter
                        {...readCount(coinName)}
                        value={coins}
                        size="lg"
                        classNames={farmChipIconClasses}
                    />
                </Button>
            )}
            {!line &&
                isMenuOpen &&
                !isMoving &&
                menuRows.map(({ label, onPress }) => (
                    <Button
                        key={label}
                        variant={ButtonVariant.Plain}
                        onPress={() => {
                            setIsMenuOpen(false);
                            onPress();
                        }}
                        className={`${cardButtonClass} mt-1 w-full`}
                    >
                        {label}
                    </Button>
                ))}
            {/* Under the coins the player reads before leaving. */}
            {!line && sending && (
                <Text size="sm" className="text-[#fff1cf]">
                    {sending}
                </Text>
            )}
        </Panel>
    );
}
