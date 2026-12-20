import {
    Button,
    ButtonVariant,
    Heading,
    Modal,
    Text,
    useHeldWorld,
    useWorldDirectory,
    WorldDirectoryStatus,
    type WorldDirectory,
    type WorldId,
    type WorldInfo,
} from "@spawnite/engine";
import { Fragment, useState } from "react";
import { IslandNoticeLine, islandsReload } from "../lobby/IslandListNotice";
import { sailBy } from "../lobby/useSail";
import { CloseButton } from "./CloseButton";
import { standingWords } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { nameIsland, useSelfName } from "./islandIdentity";
import { islandModal } from "./islandModal";
import { IslandNameForm } from "./IslandNameForm";
import { SignInButton } from "./SignInButton";
import { useIslandExpiresAt } from "./trialIsland";

//  The + ring's sheet: this island's invite link in the app's share sheet, a friend
//  invited by name, and the player's other islands, the ones shared with
//  the player, the ones the player visited lately, each with whose it is
//  and the player's standing there, Browse and a new island, named first.
//  Every verb is the platform's, which asks the player in its own sheet
//  where it must. A trial island admits its owner alone and issues no
//  invite, so there the sheet offers Sign in in the invites' place. A page
//  the app serves no islands, as one it kept through the player's sign-in,
//  offers a reload in their place, since each verb would do nothing.

/** Why the platform refused the last island pressed, and the list it was
 *  pressed in, since an island can stand in two. */
interface RowRefusal {
    heading: string;
    id: WorldId;
    line: string;
}

interface IslandListProps {
    heading: string;
    worlds: WorldInfo[];
    refusal: RowRefusal | null;
    onJoin: (id: WorldId) => void;
}

/** Whose island a row is, and the player's standing there. */
function describeIsland(world: WorldInfo) {
    if (world.isPrimaryOwner) return "Yours";
    const whose = world.ownerName === null ? "Public" : `${world.ownerName}'s`;
    return `${whose} · ${standingWords[world.standing]}`;
}

function IslandList({ heading, worlds, refusal, onJoin }: IslandListProps) {
    if (worlds.length === 0) return null;
    return (
        <>
            <Heading level={3} className="island-ink mt-1">
                {heading}
            </Heading>
            {worlds.map((world) => (
                <Fragment key={world.id}>
                    {/*  Over its row, where the press was: under the last
                         row a phone held sideways shows, it would stand
                         past the sheet's edge. */}
                    {refusal?.id === world.id &&
                        refusal.heading === heading && (
                            <Text
                                as="output"
                                className="island-ink text-[0.85em]"
                            >
                                {refusal.line}
                            </Text>
                        )}
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => onJoin(world.id)}
                        className="island-button island-button-cream w-full"
                        classNames={{ icon: "flex-col items-start" }}
                    >
                        <Text as="span" className="block">
                            {world.name}
                        </Text>
                        <Text
                            as="span"
                            className="block text-[0.75em] opacity-80"
                        >
                            {describeIsland(world)} · {world.playerCount}{" "}
                            playing
                        </Text>
                    </Button>
                </Fragment>
            ))}
        </>
    );
}

interface PlayerIslandsProps {
    directory: WorldDirectory;
    /** The island the page plays in. */
    here: WorldId | null;
    onClose: () => void;
}

/** The player's islands, those shared with them and those visited lately.
 *  A press joins one. A refusal shows over its row, beside the islands
 *  left to choose, and leaves the player where they are; it goes with the
 *  sheet. The island here needs no join: the sheet closes over it. */
function PlayerIslands({ directory, here, onClose }: PlayerIslandsProps) {
    const worlds = useWorldDirectory();
    const [refusal, setRefusal] = useState<RowRefusal | null>(null);
    const onJoin = (heading: string, id: WorldId) => {
        if (id === here) {
            onClose();
            return;
        }
        setRefusal(null);
        sailBy(
            () => worlds.join({ worldId: id }),
            (line) => setRefusal({ heading, id, line }),
        );
    };
    const lists = [
        { heading: "Your islands", worlds: directory.mine },
        { heading: "Shared with you", worlds: directory.shared },
        { heading: "Recent", worlds: directory.recent },
    ];
    return lists.map((list) => (
        <IslandList
            key={list.heading}
            {...list}
            refusal={refusal}
            onJoin={(id) => onJoin(list.heading, id)}
        />
    ));
}

export function InviteSheet() {
    const isOpen = useHud((state) => state.sheet === Sheet.Invite);
    const close = useHud((state) => state.close);
    const worlds = useWorldDirectory();
    const here = useHeldWorld()?.id ?? null;
    const directory =
        worlds.status === WorldDirectoryStatus.Ready ? worlds.directory : null;
    const selfName = useSelfName();
    const isNaming = useHud((state) => state.isNaming);
    const setNaming = useHud((state) => state.setNaming);
    const isTrial = useIslandExpiresAt() !== null;
    const isUnavailable = worlds.status === WorldDirectoryStatus.Unavailable;
    return (
        <Modal
            {...islandModal}
            open={isOpen}
            title="Invite friends"
            onClose={close}
            actions={
                !isUnavailable && (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => void worlds.browsePlaces()}
                        className="island-button island-button-cream"
                    >
                        Browse islands
                    </Button>
                )
            }
        >
            <CloseButton onPress={close} />
            <Text
                as="div"
                className="flex w-[min(24em,80vw)] flex-col items-stretch gap-2"
            >
                {/*  First while it stands, so a press of New island or the
                     menu's Make your island shows it without a scroll. */}
                {isNaming && directory?.rules.isCreationAllowed && (
                    <IslandNameForm
                        initial={nameIsland(selfName)}
                        action="Create"
                        onSubmit={(name) =>
                            worlds.create({
                                name,
                                settings: { visitorsBuild: false },
                            })
                        }
                        onDone={() => setNaming(false)}
                    />
                )}
                {here && isTrial && (
                    <SignInButton>Sign in to invite friends</SignInButton>
                )}
                {isUnavailable && <IslandNoticeLine {...islandsReload} />}
                {here && !isTrial && !isUnavailable && (
                    <>
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={() =>
                                void worlds.shareWorld(here, {
                                    codeKind: "invite",
                                })
                            }
                            className="island-button island-button-go island-outlined"
                        >
                            Share the invite link
                        </Button>
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={() => void worlds.inviteFriends(here)}
                            className="island-button island-button-sun island-outlined"
                        >
                            Invite a friend by name
                        </Button>
                    </>
                )}
                {directory && (
                    <>
                        <PlayerIslands
                            directory={directory}
                            here={here}
                            onClose={close}
                        />
                        {directory.rules.isCreationAllowed && !isNaming && (
                            <Button
                                variant={ButtonVariant.Plain}
                                onPress={() => setNaming(true)}
                                className="island-button island-button-cream"
                            >
                                New island ({directory.rules.worldsLeft} left)
                            </Button>
                        )}
                    </>
                )}
            </Text>
        </Modal>
    );
}
