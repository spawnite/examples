import {
    Image,
    MenuButton,
    Panel,
    PanelVariant,
    Slot,
    TextChatButton,
} from "@spawnite/engine";
import { goalPictures } from "./goalPictures";
import { farmCornerTileClass, topLeftOrder } from "./prompt";

/** A tile's picture, crisp at the tile's size. */
const pictureClass =
    "size-[calc(var(--farm-corner-button)*2/3)] [image-rendering:pixelated]";

//  Stardew Valley's phone keeps its menu and journal at the top, and
//  Roblox players look for the menu at the top left: the engine's two
//  buttons stand there on the farm's own tiles, together, over the goal
//  plate.
/** The menu's and the chat's tiles at the top left: a gear opens the
 *  platform's menu, and on a touch screen a bubble the chat window, with
 *  what came while it was shut on its badge. With a mouse the chat's pane
 *  stands open, so only the gear shows. */
export function FarmCornerButtons() {
    return (
        <Panel
            slot={Slot.TopLeft}
            order={topLeftOrder.buttons}
            variant={PanelVariant.Bare}
            className="w-max flex-row gap-2"
        >
            <MenuButton className={farmCornerTileClass}>
                <Image
                    src={goalPictures.settings}
                    label=""
                    className={pictureClass}
                />
            </MenuButton>
            <TextChatButton
                className={farmCornerTileClass}
                badgeClassName="border-2 border-[#2a1a10] bg-[#c0392b]"
            >
                <Image
                    src={goalPictures.greeting}
                    label=""
                    className={pictureClass}
                />
            </TextChatButton>
        </Panel>
    );
}
