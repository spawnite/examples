import {
    Button,
    ButtonVariant,
    Icon,
    Text,
    WorldStanding,
} from "@spawnite/engine";
import { readCrewColour, type CrewMember } from "./crew";

interface CrewAvatarProps {
    member: CrewMember;
    onPress: () => void;
}

/** One crew member's ring: the member's initial on the member's own
 *  colour, since no account has a picture yet, a green dot while
 *  the member is on the island, a crown on the owner and a map
 *  on a visitor. */
export function CrewAvatar({ member, onPress }: CrewAvatarProps) {
    const isHere = member.player !== null;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`${member.name}, ${member.standing}${isHere ? ", on the island" : ""}`}
            onPress={onPress}
            className="island-wood island-round relative size-[3.1em] p-[0.2em]"
        >
            <Text
                as="span"
                className="island-outlined flex size-full items-center justify-center rounded-full text-[1.3em]"
                style={{
                    backgroundColor: readCrewColour(member.playerId),
                    opacity: isHere ? 1 : 0.55,
                }}
            >
                {member.name.slice(0, 1).toUpperCase() || "?"}
            </Text>
            {isHere && (
                <Text
                    as="span"
                    className="absolute right-0 bottom-0 size-[0.85em] rounded-full border-2 border-white bg-[var(--island-go)]"
                >
                    {null}
                </Text>
            )}
            {member.standing === WorldStanding.Owner && (
                <Icon
                    name="crown"
                    className="absolute -top-[0.55em] left-1/2 size-[1em] -translate-x-1/2 fill-[var(--island-sun-light)] text-[var(--island-wood-edge)]"
                />
            )}
            {member.standing === WorldStanding.Visitor && (
                <Icon
                    name="map"
                    label="Visitor"
                    className="absolute -right-[0.2em] -bottom-[0.2em] size-[1.1em] rounded-full bg-[var(--island-parchment)] p-[0.1em] text-[var(--island-wood-edge)]"
                />
            )}
        </Button>
    );
}
