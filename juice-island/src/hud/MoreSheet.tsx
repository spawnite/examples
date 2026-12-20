import {
    Button,
    ButtonVariant,
    Heading,
    Modal,
    openShop,
    readUnixSeconds,
    Text,
    usePlayer,
    useWorldDirectory,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import { readJuicery } from "../juice/stations";
import { isRecipeBoardOpen, readIslandLevel } from "../juice/upgrades";
import { IslandFeature, isFeatureOpenAt } from "../land/levels";
import { readJuiceryView } from "../views/viewReads";
import { isDockBoardOpen } from "../dock/dockBoard";
import {
    calculateFairWindow,
    findFairTheme,
    findFairThemeById,
    readFestival,
} from "../dock/festival";
import { openLobby } from "../lobby/lobbyStore";
import { sailBy } from "../lobby/useSail";
import { isChoosingBoat } from "./BoatOrderCard";
import { CloseButton } from "./CloseButton";
import { useIsOwner, useIsVisitor } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { useIsland } from "./islandIdentity";
import { islandModal } from "./islandModal";
import { SunTag } from "./SunTag";

//  The island's destinations, on a sheet the HUD's More button opens, as
//  Hay Day's and Township's phones hold theirs behind one button beside
//  the shop. The engine's menu, which Escape opens, keeps its own rows
//  alone. Each row opens its
//  sheet in one more tap, and a row whose sheet has not opened yet, or
//  one the player may not use, stands out of the sheet.

/** "2d 4h", "4h 12m" or "12m": the time left in two units at most, a
 *  minute at the least. */
export function formatFairLeft(seconds: number) {
    const minutes = Math.max(1, Math.floor(seconds / 60));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    return `${minutes}m`;
}

/** The fair's row, "Lime Fair: 2d 4h left", read to the minute so the
 *  sheet draws again once a minute, or null while none is on the island. */
function readFairRow(world: World) {
    const fair = readFestival(world)?.fair;
    if (!fair) return null;
    const theme = findFairThemeById(fair.theme) ?? findFairTheme(fair.number);
    const now = readUnixSeconds(world);
    const left = calculateFairWindow(now).closesAtSeconds - now;
    return `${theme.name}: ${formatFairLeft(left)} left`;
}

/** Where a row of the sheet leads. */
export enum Destination {
    BoatOrder = "boat-order",
    NextBoat = "next-boat",
    Tasks = "tasks",
    Recipes = "recipes",
    Fair = "fair",
    Book = "book",
    Passport = "passport",
    Looks = "looks",
    Invite = "invite",
    Crew = "crew",
    Islands = "islands",
    Home = "home",
    MakeIsland = "make-island",
}

export interface MoreRow {
    destination: Destination;
    label: string;
    /** Whether the row's sheet is new to the player, as the recipe board
     *  is until first opened, which the row and the More button mark. */
    isNew: boolean;
}

export interface MoreGroup {
    title: string;
    rows: MoreRow[];
}

/** What the sheet's rows read off the island and the player. */
export interface MoreState {
    /** Whether the island's level opens the dock, whose boat order the
     *  sheet shows, and the rest of the island, whose bottle book it
     *  opens. */
    isDockOpen: boolean;
    isIslandOpen: boolean;
    /** Whether the crew chooses the next boat's order now. */
    isChoosing: boolean;
    isTasksOpen: boolean;
    isRecipesOpen: boolean;
    hasSeenRecipes: boolean;
    /** The fair's row while one is on. */
    fair: string | null;
    /** Whether the player owns the island, whose passport it is. */
    isOwner: boolean;
    /** Whether the player only visits, so chooses no boat. */
    isVisitor: boolean;
    /** The name of the visitor's own island, the way home leads to. */
    homeName: string | null;
    /** Whether a visitor with no island may make one. */
    isMakingAllowed: boolean;
}

function row(destination: Destination, label: string, isNew = false) {
    return { destination, label, isNew };
}

/** The sheet's groups in order, each with the rows the player may use
 *  now, and no group left empty. */
export function readMoreGroups(state: MoreState): MoreGroup[] {
    const groups: [string, (MoreRow | false | null)[]][] = [
        [
            "Orders",
            [
                state.isDockOpen && row(Destination.BoatOrder, "Boat order"),
                state.isChoosing &&
                    !state.isVisitor &&
                    row(Destination.NextBoat, "Next boat"),
                state.isTasksOpen && row(Destination.Tasks, "Tasks"),
            ],
        ],
        [
            "Making",
            [
                state.isRecipesOpen &&
                    row(Destination.Recipes, "Recipes", !state.hasSeenRecipes),
                state.fair !== null && row(Destination.Fair, state.fair),
            ],
        ],
        [
            "Collection",
            [
                state.isIslandOpen && row(Destination.Book, "Bottle book"),
                state.isOwner && row(Destination.Passport, "Passport"),
                row(Destination.Looks, "Outfits and boats"),
            ],
        ],
        [
            "People",
            [
                row(Destination.Invite, "Invite friends"),
                row(Destination.Crew, "Crew and island"),
            ],
        ],
        [
            "Travel",
            [
                row(Destination.Islands, "Other islands"),
                state.homeName !== null &&
                    row(Destination.Home, `Go home to ${state.homeName}`),
                state.isMakingAllowed &&
                    row(Destination.MakeIsland, "Make your island"),
            ],
        ],
    ];
    return groups
        .map(([title, rows]) => ({
            title,
            rows: rows.filter((each): each is MoreRow => !!each),
        }))
        .filter((group) => group.rows.length > 0);
}

/** Whether the recipe board opened and the player has not looked yet,
 *  which the More button and its Recipes row mark New. */
export function useIsRecipesNew() {
    const isOpen = useWorldRead((world) =>
        isRecipeBoardOpen(readJuicery(world)),
    );
    const hasSeen = useHud((state) => state.hasSeenRecipes);
    return isOpen && !hasSeen;
}

/** The sheet's groups as the island and the player stand now. */
export function useMoreGroups() {
    const island = useIsland();
    const home = island?.isVisiting ? island.home : null;
    const level = readIslandLevel(useWorldRead(readJuiceryView));
    return readMoreGroups({
        isDockOpen: isFeatureOpenAt(level, IslandFeature.Dock),
        isIslandOpen: isFeatureOpenAt(level, IslandFeature.Island),
        isChoosing: useWorldRead(isChoosingBoat),
        isTasksOpen: useWorldRead(isDockBoardOpen),
        isRecipesOpen: useWorldRead((world) =>
            isRecipeBoardOpen(readJuicery(world)),
        ),
        hasSeenRecipes: useHud((state) => state.hasSeenRecipes),
        fair: useWorldRead(readFairRow),
        isOwner: useIsOwner(),
        isVisitor: useIsVisitor(usePlayer()),
        homeName: home?.name ?? null,
        isMakingAllowed:
            !!island?.isVisiting && !home && island.isCreationAllowed,
    });
}

/** Opens a row's destination, in place of the sheet. */
function useGo() {
    const hud = useHud();
    const worlds = useWorldDirectory();
    const home = useIsland()?.home;
    return (destination: Destination) => {
        const go: Record<Destination, () => void> = {
            [Destination.BoatOrder]: hud.openStatus,
            [Destination.NextBoat]: hud.openOffers,
            [Destination.Tasks]: hud.openTasks,
            [Destination.Recipes]: () => hud.openRecipes(),
            [Destination.Fair]: hud.openFair,
            [Destination.Book]: hud.openBook,
            [Destination.Passport]: hud.openPassport,
            //  The engine's shop, which sells for Spawnites.
            [Destination.Looks]: () => {
                hud.close();
                openShop();
            },
            [Destination.Invite]: () => hud.openInvite(),
            [Destination.Crew]: hud.openMenu,
            [Destination.Islands]: () => {
                hud.close();
                openLobby();
            },
            //  As the lobby sails: a refusal opens the lobby, the one place
            //  its line shows.
            [Destination.Home]: () => {
                hud.close();
                if (!home) return;
                sailBy(() => worlds.join({ worldId: home.id }));
            },
            [Destination.MakeIsland]: () => hud.openInvite(true),
        };
        go[destination]();
    };
}

export interface MoreListProps {
    groups: MoreGroup[];
    onChoose: (destination: Destination) => void;
}

/** The groups under their names, two rows to a line, so the whole sheet
 *  stands on a phone held upright without a scroll. */
export function MoreList({ groups, onChoose }: MoreListProps) {
    return (
        <Text as="div" className="flex w-[min(24em,84vw)] flex-col gap-2">
            {groups.map((group) => (
                <Text as="section" key={group.title} aria-label={group.title}>
                    <Heading
                        level={3}
                        className="island-ink mb-1 text-[0.95em]"
                    >
                        {group.title}
                    </Heading>
                    <Text as="div" className="grid grid-cols-2 gap-1.5">
                        {group.rows.map((each) => (
                            <Button
                                key={each.destination}
                                variant={ButtonVariant.Plain}
                                onPress={() => onChoose(each.destination)}
                                label={
                                    each.isNew
                                        ? `${each.label}: new`
                                        : each.label
                                }
                                className="island-button island-button-cream relative min-h-11 text-[0.95em] text-balance"
                            >
                                {each.label}
                                {each.isNew && (
                                    <SunTag
                                        label="New"
                                        className="absolute -top-2 -right-1"
                                    />
                                )}
                            </Button>
                        ))}
                    </Text>
                </Text>
            ))}
        </Text>
    );
}

/** The More sheet, in the HUD's wood and parchment. */
export function MoreSheet() {
    const isOpen = useHud((state) => state.sheet === Sheet.More);
    const close = useHud((state) => state.close);
    const groups = useMoreGroups();
    const go = useGo();
    return (
        <Modal {...islandModal} open={isOpen} title="More" onClose={close}>
            <CloseButton onPress={close} />
            <MoreList groups={groups} onChoose={go} />
        </Modal>
    );
}
