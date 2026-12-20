import {
    Button,
    ButtonVariant,
    Modal,
    readTrait,
    Text,
    useHeldWorld,
    useWorldDirectory,
    useWorldRead,
    WorldStanding,
    type World,
} from "@spawnite/engine";
import { SoldTrait } from "../juice/stations";
import { CloseButton } from "./CloseButton";
import { CrewAvatar } from "./CrewAvatar";
import { standingWords, useIsOwner, type CrewMember } from "./crew";
import { islandModal } from "./islandModal";

interface CrewCardProps {
    /** The person whose card is open, or null. */
    member: CrewMember | null;
    onClose: () => void;
}

/** The bottles `member` sold since joining, or null while the
 *  member is away. */
function readSold(world: World, member: CrewMember | null) {
    if (!member?.player) return null;
    return readTrait(member.player, SoldTrait)?.bottles ?? 0;
}

/** A crew member's card, over the island menu: the member's name,
 *  standing and sales this session, with Remove for the owner. */
export function CrewCard({ member, onClose }: CrewCardProps) {
    const sold = useWorldRead((world) => readSold(world, member));
    const isOwner = useIsOwner();
    const held = useHeldWorld();
    const worlds = useWorldDirectory();
    //  The owner removes a member from the member's card; nobody
    //  removes the owner.
    const isRemovalAllowed =
        isOwner && member?.standing === WorldStanding.Member;
    return (
        <Modal
            {...islandModal}
            open={member !== null}
            title={member?.name ?? ""}
            onClose={onClose}
            actions={
                isRemovalAllowed && member && held ? (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => {
                            void worlds.removeMember(held.id, member.playerId);
                            onClose();
                        }}
                        className="island-button island-button-cream"
                    >
                        Remove from the island
                    </Button>
                ) : undefined
            }
        >
            <CloseButton onPress={onClose} />
            {member && (
                <Text
                    as="div"
                    className="flex min-w-[14em] flex-col items-center gap-2"
                >
                    <CrewAvatar member={member} onPress={() => undefined} />
                    <Text className="island-ink text-[1.1em]">
                        {standingWords[member.standing]}
                    </Text>
                    <Text className="island-ink text-[0.95em]">
                        {sold === null
                            ? "Away from the island"
                            : `Sold ${sold} ${sold === 1 ? "bottle" : "bottles"} this visit`}
                    </Text>
                </Text>
            )}
        </Modal>
    );
}
