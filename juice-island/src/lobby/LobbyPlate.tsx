import { Html } from "@react-three/drei";
import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { ClockBadge } from "../hud/ClockBadge";
import { FaceBadge } from "../hud/FaceBadge";
import { readPreviewLevel } from "./islandPreview";
import { LobbyRow, type LobbyIsland } from "./lobbyIslands";
import { miniatureScale, readIslandMiddle } from "./miniatureGround";
import { fullIslandLevel } from "../land/shores";
import { pickedRise, type MiniatureSpot } from "./Miniatures";
import { useTapIsland } from "./useSail";

/** Metres of the island its plate floats up, high enough that the full
 *  island's fall shows under it. */
const plateHeight = 16;
/** Metres the full island's plate floats behind its origin, over its far
 *  shore. */
const fullPlateBehind = 34;
/** Metres a smaller island's plate stands behind the middle of its land,
 *  among its palms. */
const plateBehind = 4;

/** Where an island's plate stands, in metres from the island's origin. */
export interface PlatePlace {
    height: number;
    z: number;
    /** Whether the plate's foot stands there, so each line it gains grows
     *  it up, rather than its middle. */
    isOnFoot: boolean;
}

/** Where the plate of an island at `level` stands. A smaller island leaves
 *  open sea between its land and its row's banner, so its plate stands on
 *  its foot and grows into that sea, off the land. The full island fills
 *  its slot up to the banner, so its plate stands by its middle. */
export function readPlatePlace(level: number): PlatePlace {
    if (level >= fullIslandLevel)
        return { height: plateHeight, z: -fullPlateBehind, isOnFoot: false };
    const [, middleZ] = readIslandMiddle(level);
    return {
        height: plateHeight,
        z: middleZ - plateBehind,
        isOnFoot: true,
    };
}

/** What sets how far a plate moves from where it stands. */
export interface PlateShiftOptions {
    level: number;
    /** Whether its island takes less than two slots, whose banner stands
     *  a name of three lines behind it on a phone. */
    isSmall: boolean;
    isPicked: boolean;
    /** Whether it says who is on the island. */
    hasStatus: boolean;
}

/** How far down a plate moves from where it stands, in em of its lettering:
 *  what keeps its top off the banner's words on a phone. On a small
 *  island the name alone fills the sea behind the land, so the lines past
 *  it hang over the palms. */
export function readPlateShift({
    level,
    isSmall,
    isPicked,
    hasStatus,
}: PlateShiftOptions): number {
    if (readPlatePlace(level).isOnFoot)
        return isSmall ? (isPicked ? 2 : 0) + (hasStatus ? 1 : 0) : 0;
    if (isSmall) return 0.5 + (isPicked ? 1 : 0) + (hasStatus ? 0.5 : 0);
    return isPicked ? 0.5 : 0;
}

interface LobbyPlateProps {
    /** The island as the lobby draws it, whose land the plate stands
     *  over. */
    miniature: MiniatureSpot;
    row: LobbyRow;
    island: LobbyIsland;
}

/** An island's name plate: a face badge on a friend's island, green while
 *  the friend is on, a clock on Recent, its name, and who is on it; on the
 *  picked island, a gold line saying a tap sails. */
export function LobbyPlate({ miniature, row, island }: LobbyPlateProps) {
    const tapIsland = useTapIsland();
    const { x, z, scale, preview, isPicked } = miniature;
    const isSmall = scale < 2 * miniatureScale;
    const level = readPreviewLevel(preview);
    const [middleX] = readIslandMiddle(level);
    const place = readPlatePlace(level);
    const line =
        island.friendOn !== null
            ? "on now"
            : island.playerCount > 0
              ? `${island.playerCount} on`
              : null;
    const shift = readPlateShift({
        level,
        isSmall,
        isPicked,
        hasStatus: line !== null,
    });
    return (
        <>
            <Html
                position={[
                    x + middleX * scale,
                    (place.height + (isPicked ? pickedRise : 0)) * scale,
                    z + place.z * scale,
                ]}
                center
                className="pointer-events-none"
                zIndexRange={[20, 10]}
            >
                <Button
                    variant={ButtonVariant.Plain}
                    onPress={() => tapIsland(island)}
                    style={{
                        translate: `0 calc(${place.isOnFoot ? "-50%" : "0%"} + ${shift}em)`,
                    }}
                    className={`island-hud island-wood island-outlined island-cream ${isPicked ? "island-plate-picked" : ""} pointer-events-auto flex min-w-0 items-center gap-1.5 rounded-[0.7em] px-2.5 py-0.5 text-[0.82em] whitespace-nowrap`}
                >
                    <PlateBadge island={island} row={row} />
                    <Text
                        as="span"
                        className="flex flex-col items-center leading-tight"
                    >
                        {/*  Three islands abreast on a phone leave a guest's
                             name a line for each of its words. */}
                        <Text
                            as="span"
                            className={`${isSmall ? "line-clamp-3" : "line-clamp-2"} w-max text-center text-balance break-words whitespace-normal`}
                            style={{ maxWidth: readNameWidth(scale) }}
                        >
                            {markBreaks(island.name)}
                        </Text>
                        {line !== null && (
                            <Text as="span" className="text-[0.75em]">
                                {line}
                            </Text>
                        )}
                        {isPicked && (
                            <Text
                                as="span"
                                className="island-plate-cue island-pop text-[0.8em]"
                            >
                                Tap to sail
                            </Text>
                        )}
                    </Text>
                </Button>
            </Html>
        </>
    );
}

/** The widest a plate's name runs before it takes a second line: one line
 *  for any name the platform gives a guest, or on a phone the share of the
 *  screen its island's slots take, less the board's edges, so neighbours'
 *  plates keep apart, and at most what Create new leaves beside a large
 *  island. */
function readNameWidth(scale: number) {
    const share = Math.min(44, (27 * scale) / miniatureScale);
    return `min(16em, ${share}vw)`;
}

/** `name` with a zero-width space before each capital inside a word, where
 *  a line may break: a guest's name, two words run together, wraps between
 *  them. */
function markBreaks(name: string) {
    return name.replace(/(?<=\p{Ll})(?=\p{Lu})/gu, "\u200b");
}

interface PlateBadgeProps {
    island: LobbyIsland;
    row: LobbyRow;
}

/** The plate's badge: the friend on the island or else its owner on a
 *  friend's island, a clock on a recent one, and none on the player's
 *  own, as the picked frames badge them. */
function PlateBadge({ island, row }: PlateBadgeProps) {
    if (row === LobbyRow.Recent) return <ClockBadge />;
    if (row !== LobbyRow.Friends) return null;
    if (island.friendOn !== null)
        return (
            <FaceBadge
                seed={island.friendOn.playerId}
                name={island.friendOn.name}
                isOn
            />
        );
    if (island.ownerName === null) return null;
    return (
        <FaceBadge
            seed={island.ownerPlayerId ?? island.ownerName}
            name={island.ownerName}
            isOn={false}
        />
    );
}
