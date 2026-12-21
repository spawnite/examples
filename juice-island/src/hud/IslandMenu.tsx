import {
    Button,
    ButtonVariant,
    Heading,
    Modal,
    readUnixSeconds,
    Text,
    useHeldWorld,
    useWorldDirectory,
    useWorldRead,
    WorldStanding,
    type PlayerId,
} from "@spawnite/engine";
import { useState } from "react";
import { isFeatureOpen } from "../juice/upgrades";
import { readContributions, readIslandLog } from "../records/islandRecord";
import { IslandFeature } from "../land/levels";
import { readJuiceryView } from "../views/viewReads";
import { CloseButton } from "./CloseButton";
import { CrewAvatar } from "./CrewAvatar";
import { CrewCard } from "./CrewCard";
import {
    standingWords,
    useCrew,
    useIsOwner,
    useSelfId,
    type CrewMember,
    type CrewRead,
} from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { useIsland } from "./islandIdentity";
import { describeEntry, formatAgo } from "./islandLog";
import { islandModal } from "./islandModal";
import { IslandNameForm } from "./IslandNameForm";

//  The island's menu, from the More sheet's Crew and island row: the crew, each
//  with the member's standing and bottles loaded here, a ring that opens
//  the member's card, the owner's Promote beside a visitor and Remove
//  beside each, as a Clash of Clans clan's members list holds
//  the leader's controls, and under them the helpers who loaded bottles
//  here and left. It also holds the log of the last fifty purchases,
//  moves and first sales, newest first, and the owner's Rename.

enum MenuTab {
    Crew = "crew",
    Log = "log",
}

const menuTabs = [
    { tab: MenuTab.Crew, label: "Crew" },
    { tab: MenuTab.Log, label: "Log" },
];

interface CrewRowProps {
    member: CrewMember;
    bottles: number;
    /** Whether the page's own player owns the island and this row is
     *  someone else's. */
    isManaged: boolean;
    onChoose: () => void;
}

function MenuCrewRow({ member, bottles, isManaged, onChoose }: CrewRowProps) {
    const held = useHeldWorld();
    const worlds = useWorldDirectory();
    return (
        <Text
            as="li"
            className="island-parchment flex flex-wrap items-center gap-2 px-2 py-1.5"
        >
            <CrewAvatar member={member} onPress={onChoose} />
            <Text as="div" className="flex min-w-[5em] flex-1 flex-col">
                <Text as="span" className="island-ink truncate text-[1.1em]">
                    {member.name}
                </Text>
                <Text as="span" className="island-ink text-[0.8em] opacity-75">
                    {standingWords[member.standing]}
                </Text>
            </Text>
            <Text
                as="span"
                className="island-ink flex items-center gap-0.5 text-[1.1em]"
            >
                <IslandPicture
                    picture="juice-bottle"
                    label="Bottles loaded"
                    className="size-[1.5em]"
                />
                {bottles}
            </Text>
            {isManaged && (
                <Text
                    as="div"
                    className="flex flex-wrap justify-end gap-1 max-sm:basis-full"
                >
                    {/*  The world promotes a visitor in its room alone. */}
                    {member.standing === WorldStanding.Visitor &&
                        member.player !== null && (
                            <Button
                                variant={ButtonVariant.Plain}
                                label={`Promote ${member.name}`}
                                onPress={() =>
                                    held &&
                                    void worlds.promoteMember(
                                        held.id,
                                        member.playerId,
                                    )
                                }
                                className="island-button island-button-cream text-[0.85em]"
                            >
                                Promote
                            </Button>
                        )}
                    <Button
                        variant={ButtonVariant.Plain}
                        label={`Remove ${member.name}`}
                        onPress={() =>
                            held &&
                            void worlds.removeMember(held.id, member.playerId)
                        }
                        className="island-button island-button-cream text-[0.85em]"
                    >
                        Remove
                    </Button>
                </Text>
            )}
        </Text>
    );
}

interface CrewListProps {
    read: CrewRead;
    onChoose: (playerId: string) => void;
}

function CrewList({ read, onChoose }: CrewListProps) {
    const { crew, unplaced } = read;
    const contributions = useWorldRead((world) =>
        readContributions(world).map(({ playerId, name, bottles }) => ({
            playerId,
            name,
            bottles,
        })),
    );
    const isOwner = useIsOwner();
    const selfId = useSelfId();
    //  Those who loaded bottles here and are neither on the island nor
    //  in its crew, such as a visitor who left: one whose standing is
    //  still read waits.
    const helpers = contributions.filter(
        (each) =>
            !unplaced.has(each.playerId as PlayerId) &&
            !crew.some((member) => member.playerId === each.playerId),
    );
    return (
        <>
            <Text as="ul" aria-label="Crew" className="flex flex-col gap-1.5">
                {crew.map((member) => (
                    <MenuCrewRow
                        key={member.playerId}
                        member={member}
                        bottles={
                            contributions.find(
                                (each) => each.playerId === member.playerId,
                            )?.bottles ?? 0
                        }
                        isManaged={
                            isOwner &&
                            member.playerId !== selfId &&
                            member.standing !== WorldStanding.Owner
                        }
                        onChoose={() => onChoose(member.playerId)}
                    />
                ))}
            </Text>
            {read.canFetchMore && (
                <Button
                    variant={ButtonVariant.Plain}
                    disabled={read.isFetching}
                    onPress={read.fetchMore}
                    className="island-button island-button-cream self-center text-[0.9em]"
                >
                    {read.refusal === null ? "More crew" : "Try again"}
                </Button>
            )}
            {helpers.length > 0 && (
                <>
                    <Heading level={3} className="island-ink mt-2">
                        Helpers
                    </Heading>
                    <Text
                        as="ul"
                        aria-label="Helpers"
                        className="flex flex-col gap-1"
                    >
                        {helpers.map((helper) => (
                            <Text
                                as="li"
                                key={helper.playerId}
                                className="island-parchment flex items-center gap-2 px-2.5 py-1"
                            >
                                <Text
                                    as="span"
                                    className="island-ink flex-1 truncate"
                                >
                                    {helper.name}
                                </Text>
                                <Text
                                    as="span"
                                    className="island-ink flex items-center gap-0.5"
                                >
                                    <IslandPicture
                                        picture="juice-bottle"
                                        label="Bottles loaded"
                                        className="size-[1.3em]"
                                    />
                                    {helper.bottles}
                                </Text>
                            </Text>
                        ))}
                    </Text>
                </>
            )}
        </>
    );
}

function LogList() {
    //  Newest first.
    const entries = useWorldRead((world) =>
        readIslandLog(world)
            .map((entry) => ({ ...entry }))
            .reverse(),
    );
    //  The island's clock to the minute, the finest an age says.
    const nowSeconds = useWorldRead(
        (world) => Math.floor(readUnixSeconds(world) / 60) * 60,
    );
    if (entries.length === 0)
        return (
            <Text className="island-ink text-center">Nothing bought yet</Text>
        );
    return (
        <Text as="ul" aria-label="Log" className="flex flex-col gap-1">
            {entries.map((entry) => (
                <Text
                    as="li"
                    key={entry.id}
                    className="island-parchment flex items-baseline gap-2 px-2.5 py-1"
                >
                    <Text as="span" className="island-ink flex-1">
                        {describeEntry(entry)}
                    </Text>
                    <Text
                        as="span"
                        className="island-ink text-[0.8em] opacity-70"
                    >
                        {formatAgo(entry.atSeconds, nowSeconds)}
                    </Text>
                </Text>
            ))}
        </Text>
    );
}

export function IslandMenu() {
    const isOpen = useHud((state) => state.sheet === Sheet.Menu);
    const close = useHud((state) => state.close);
    const island = useIsland();
    const worlds = useWorldDirectory();
    const [tab, setTab] = useState(MenuTab.Crew);
    const [isRenaming, setRenaming] = useState(false);
    const openBrand = useHud((state) => state.openBrand);
    const isBrandOpen = isFeatureOpen(
        useWorldRead(readJuiceryView),
        IslandFeature.Island,
    );
    const read = useCrew();
    const { crew } = read;
    const [chosen, setChosen] = useState<string | null>(null);
    const shut = () => {
        setRenaming(false);
        setChosen(null);
        close();
    };
    return (
        <>
            <Modal
                {...islandModal}
                open={isOpen}
                title={island?.name ?? "The island"}
                onClose={shut}
            >
                <CloseButton onPress={shut} />
                <Text
                    as="div"
                    className="flex w-[min(28em,88vw)] flex-col gap-2"
                >
                    {island?.isOwner &&
                        (isRenaming ? (
                            <IslandNameForm
                                initial={island.name}
                                action="Rename"
                                onSubmit={(name) =>
                                    worlds.rename(island.id, name)
                                }
                                onDone={() => setRenaming(false)}
                            />
                        ) : (
                            <Button
                                variant={ButtonVariant.Plain}
                                onPress={() => setRenaming(true)}
                                className="island-button island-button-cream self-center text-[0.9em]"
                            >
                                Rename the island
                            </Button>
                        ))}
                    {isBrandOpen && (
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={openBrand}
                            className="island-button island-button-cream self-center text-[0.9em]"
                        >
                            The island&apos;s brand
                        </Button>
                    )}
                    <Text as="div" className="flex justify-center gap-1.5">
                        {menuTabs.map((each) => (
                            <Button
                                key={each.tab}
                                variant={ButtonVariant.Plain}
                                pressed={each.tab === tab}
                                onPress={() => setTab(each.tab)}
                                className="island-button island-button-wood island-outlined text-[0.95em]"
                            >
                                {each.label}
                            </Button>
                        ))}
                    </Text>
                    <Text as="div" className="max-h-[55vh] overflow-y-auto p-1">
                        {tab === MenuTab.Crew ? (
                            <CrewList read={read} onChoose={setChosen} />
                        ) : (
                            <LogList />
                        )}
                    </Text>
                </Text>
            </Modal>
            {/*  Beside the menu, not in it: the stack draws only its top
             modal, so the menu unmounts while the card is open, and shows
             again as the card closes. */}
            <CrewCard
                member={
                    (isOpen && crew.find((each) => each.playerId === chosen)) ||
                    null
                }
                onClose={() => setChosen(null)}
            />
        </>
    );
}
