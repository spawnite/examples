import {
    CommandStatus,
    commandRefusalLines,
    readLocalCharacter,
    readLocalPlayer,
    readTrait,
    Pause,
    save,
    SaveStatus,
    sendCommand,
    useSaveStatus,
    useWorld,
    useWorldRead,
    type RefusalLines,
    type World,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { PackPicker, PackStage, lastLoadLine } from "../town/PackPicker";
import type { TradeStock } from "../town/trade";
import { farm } from "./farm.plugin";
import {
    DoorRefusal,
    doorCheckSeconds,
    readTravellingStock,
    TownNoteTrait,
    townDoor,
} from "./townDoor";
import { TownDoorTrait } from "./townDoorTrait";

//  Every trip to town opens the picker, so the player sees what goes. The page saves first and presses the door
//  once the save reads saved, because the platform takes the send only
//  from a commit it holds.

/** Whether the picker shows. */
const useTownDoor = create<{ isOpen: boolean }>()(() => ({ isOpen: false }));

/** Opens the farm's door to town, from the signpost or the menu. */
export const openTownDoor = () => useTownDoor.setState({ isOpen: true });
const closeTownDoor = () => useTownDoor.setState({ isOpen: false });

/** Seconds the picker waits for the page's save before it gives up. */
const saveWaitSeconds = 45;

const roadClosedLine = "The road to town is closed. Try again.";
/** While a settle has no answer, so where the load stands is unknown. */
export const noAnswerLine =
    "Still on its way. Check your connection, or reload the page.";
/** While the page's save brings back a load that never left. */
export const comingBackLine =
    "Your goods are coming back. If this stays, reload the page.";
const unsavedLine = "Your farm didn't save. Try again.";

/** What each refusal of the door reads; an empty line reads none. */
const doorLines: RefusalLines = {
    ...commandRefusalLines,
    [DoorRefusal.OnItsWay]: lastLoadLine,
    [DoorRefusal.GoodsGone]: "Your bag no longer holds that",
    [DoorRefusal.EmptyLoad]: "",
    [DoorRefusal.NoCharacter]: "",
    [DoorRefusal.Unsaved]: "",
    [DoorRefusal.RoadClosed]: roadClosedLine,
};

const emptyStock: TradeStock = { goods: [], coins: 0 };

/** The goods that travel and the coins the local character holds. */
function readFarmStock(world: World): TradeStock {
    const character = readLocalCharacter(world);
    return character ? readTravellingStock(world, character) : emptyStock;
}

/** The line the local player's door holds the picker with: past its
 *  reads with no answer, or once its load never left. */
const readDoorLine = (world: World) => {
    const player = readLocalPlayer(world);
    const door = player && readTrait(player, TownDoorTrait);
    if (door?.isUnsent) return comingBackLine;
    return door?.isSettling ? noAnswerLine : null;
};

/** Where the local player's last load stands. */
function readDoorStage(world: World): PackStage {
    const player = readLocalPlayer(world);
    if (player?.has(TownDoorTrait)) return PackStage.Sending;
    if (player?.has(TownNoteTrait)) return PackStage.Waiting;
    return PackStage.Packing;
}

/** The farm's picker of what goes to town. A view. */
export function TownDoorPicker() {
    const world = useWorld();
    const isOpen = useTownDoor((state) => state.isOpen);
    const bag = useWorldRead(readFarmStock);
    const doorStage = useWorldRead(readDoorStage);
    const doorLine = useWorldRead(readDoorLine);
    const { status } = useSaveStatus();
    const [pack, setPack] = useState<TradeStock>(emptyStock);
    const [line, setLine] = useState<string | null>(null);
    const [isGoing, setIsGoing] = useState(false);
    const [isPressing, setIsPressing] = useState(false);
    //  Set after a press the platform refused for an older commit, until
    //  the save status leaves saved for the next save.
    const [isWaitingSave, setIsWaitingSave] = useState(false);
    const isUnsent = doorLine === comingBackLine;
    const stage = isUnsent
        ? PackStage.Returning
        : isGoing && doorStage === PackStage.Packing
          ? PackStage.Sending
          : doorStage;

    //  Everything starts packed, so a player who carries the whole farm
    //  presses once, and takes out only what stays.
    useEffect(() => {
        setPack(isOpen ? readFarmStock(world) : emptyStock);
        setLine(null);
    }, [isOpen, world]);

    useEffect(() => {
        if (status !== SaveStatus.Saved) setIsWaitingSave(false);
    }, [status]);

    //  Presses the door once the page's save reads saved, and again at
    //  the next saved where the platform held an older commit.
    useEffect(() => {
        if (!isGoing || isPressing || isWaitingSave) return;
        if (status !== SaveStatus.Saved) return;
        setIsPressing(true);
        void sendCommand(world, townDoor.commands.pack, {
            items: pack.goods.map(({ item }) => item),
            counts: pack.goods.map(({ count }) => count),
            coins: pack.coins,
        }).then((result) => {
            setIsPressing(false);
            if (result.status !== CommandStatus.Refused) {
                setIsGoing(false);
                return;
            }
            if (result.reason === DoorRefusal.Unsaved) {
                setIsWaitingSave(true);
                save();
                return;
            }
            setIsGoing(false);
            setLine(doorLines[result.reason] || null);
        });
    }, [isGoing, isPressing, isWaitingSave, status, pack, world]);

    useEffect(() => {
        if (!isGoing) return;
        const timer = setTimeout(() => {
            setIsGoing(false);
            setLine(unsavedLine);
        }, saveWaitSeconds * 1000);
        return () => clearTimeout(timer);
    }, [isGoing]);

    //  The farm stands still while a load is on its way, so the view asks:
    //  while the door waits, and while the open picker shows a load on its
    //  way, whose read at the load may have gone unanswered.
    //  A load that never left has nothing more to ask, and each check
    //  would step the paused farm for nothing.
    const isAsking =
        (doorStage === PackStage.Sending && doorLine !== comingBackLine) ||
        (isOpen && doorStage === PackStage.Waiting);
    useEffect(() => {
        if (!isAsking) return;
        const timer = setInterval(
            () => void sendCommand(world, townDoor.commands.checkDoor, {}),
            doorCheckSeconds * 1000,
        );
        return () => clearInterval(timer);
    }, [isAsking, world]);

    const go = () => {
        setLine(null);
        if (
            stage === PackStage.Waiting ||
            (pack.goods.length === 0 && pack.coins === 0)
        ) {
            closeTownDoor();
            void sendCommand(world, farm.commands.goToTown, {});
            return;
        }
        save();
        setIsGoing(true);
    };

    //  From the press on Go until the answer, and while a load that never
    //  left comes back, the farm stands still, so no good moves twice.
    const isHeld =
        isOpen &&
        (stage === PackStage.Sending || stage === PackStage.Returning);
    return (
        <>
            {isHeld && <Pause title="Sending to town" />}
            <PackPicker
                open={isOpen}
                title="Take to town"
                bag={bag}
                pack={pack}
                onPackChange={setPack}
                stage={stage}
                goLabel="Go to town"
                emptyLabel="Go with nothing"
                line={doorLine ?? line}
                onGo={go}
                onCancel={closeTownDoor}
            />
        </>
    );
}
