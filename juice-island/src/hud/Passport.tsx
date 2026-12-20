import { Modal, Text, usePlayer, useWorldRead } from "@spawnite/engine";
import { readStamps } from "../records/islandRecord";
import { shortDate } from "./islandLog";
import { CloseButton } from "./CloseButton";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";

//  The passport at the player's own dock: a round stamp for each island
//  the player helped load a boat on, in the order the player earned
//  them, from the player's game-wide record.

/** Each stamp's tilt, as if pressed by hand, the same on every open. */
const tilts = [-8, 5, -3, 9, -6, 2];

export function Passport() {
    const isOpen = useHud((state) => state.sheet === Sheet.Passport);
    const close = useHud((state) => state.close);
    const player = usePlayer();
    const stamps = useWorldRead(() => (player ? readStamps(player) : []));
    return (
        <Modal {...islandModal} open={isOpen} title="Passport" onClose={close}>
            <CloseButton onPress={close} />
            {stamps.length === 0 ? (
                <Text className="island-ink px-6 py-4 text-center">
                    No stamps yet
                </Text>
            ) : (
                <Text
                    as="ul"
                    aria-label="Stamps"
                    className="flex max-h-[55vh] w-[min(30em,86vw)] flex-wrap justify-center gap-3 overflow-y-auto p-2"
                >
                    {stamps.map((stamp, index) => (
                        <Text
                            as="li"
                            key={stamp.world}
                            className="flex w-[7.5em] flex-col items-center gap-0.5 rounded-full border-[0.2em] border-dashed border-[var(--island-sun-edge)] p-2 text-center"
                            style={{
                                rotate: `${tilts[index % tilts.length]}deg`,
                            }}
                        >
                            <IslandPicture
                                picture="palm"
                                label=""
                                className="size-[2.6em]"
                            />
                            <Text
                                as="span"
                                className="island-ink-sun line-clamp-2 text-[0.9em] leading-tight"
                            >
                                {stamp.name}
                            </Text>
                            <Text
                                as="span"
                                className="island-ink text-[0.7em] opacity-70"
                            >
                                {shortDate.format(stamp.atSeconds * 1000)}
                            </Text>
                        </Text>
                    ))}
                </Text>
            )}
        </Modal>
    );
}
