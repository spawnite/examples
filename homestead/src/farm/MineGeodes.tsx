import { useWorld, useWorldRead } from "@spawnite/engine";
import { Gatherable, GatherableKind } from "../kits/diorama-village";
import { geodeSpots, readRoomPoint } from "../maps/mineInsidePlaces";
import { readPromptImage } from "./countLooks";
import { FarmItem } from "./items";
import { MineFindsTrait } from "./mineFinds";
import { geodeRules } from "./mineInside";
import { MineRoom } from "./mineRooms";
import {
    farmPressPromptClass,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";

//  Stardew Valley's geodes turn up in the mine's rock, a different place
//  each floor; here each room holds one a day, on one of its geode spots
//  (call 10 a). Its shell stands broken open over glowing amethyst, so it
//  reads apart from an ore seam, and two swings split it.

/** Metres across a geode: a cell's width, so one on a ledge two cells
 *  wide leaves the other cell to walk. */
const geodeSize = 0.9;

/** `room`'s geode for the day, where the rules place it. A new day's
 *  geode mounts afresh, so nothing of yesterday's reaches it. */
function RoomGeode({ room }: { room: MineRoom }) {
    const world = useWorld();
    const geode = useWorldRead(
        () => world.get(MineFindsTrait)?.geodes[room] ?? null,
    );
    const spot = geodeSpots[room].find(({ id }) => id === geode?.spot);
    if (!geode || !spot) return null;
    return (
        <Gatherable
            key={`${spot.id}-${geode.placedOnDay}`}
            kind={GatherableKind.Boulder}
            position={readRoomPoint(room, spot.cell, spot.height)}
            rules={geodeRules}
            seed={907 + geode.placedOnDay}
            geode
            rockSize={geodeSize}
            promptClassName={farmPressPromptClass}
            promptHeight={readFarmPromptHeight(kitPressReach)}
            promptImage={readPromptImage(FarmItem.Amethyst)}
        />
    );
}

/** Each room's geode for the day. */
export function MineGeodes() {
    return Object.values(MineRoom).map((room) => (
        <RoomGeode key={room} room={room} />
    ));
}
