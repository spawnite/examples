import { Image, Text } from "@spawnite/engine";
import type { GoalPiece } from "../kits/diorama-village";
import { isMilestone, type GuideStep } from "./guide";
import { isMilestoneMoment, type GuideMoment } from "./moments";

//  World of Warcraft and Genshin Impact draw the main story's marker in
//  gold and the side quests' in pale; the farm's everyday goals take a
//  chalk pale, and a milestone the coins' gold, with a star for a
//  player who cannot tell the two apart.
/** How a goal's marker and card are drawn: the everyday look, and
 *  the milestone's. */
export const guideTones = {
    everyday: {
        colour: "#f6ead0",
        cardClass: "",
        isStarred: false,
    },
    milestone: {
        colour: "#ffc23a",
        cardClass: "border-[#ffc23a] shadow-[0_0_10px_#ffc23a99]",
        isStarred: true,
    },
};

/** The look `step`'s goal is drawn in. */
export const readGuideTone = (step: GuideStep) =>
    isMilestone(step) ? guideTones.milestone : guideTones.everyday;

/** The look `moment`'s lesson is drawn in. */
export const readMomentTone = (moment: GuideMoment) =>
    isMilestoneMoment(moment) ? guideTones.milestone : guideTones.everyday;

/** The milestone's star, drawn beside its marker's picture and its
 *  card's pieces, 14 px in px as the picture beside it is. */
export function MilestoneStar() {
    return (
        <Text
            size="sm"
            className="text-[14px] leading-none text-[#ffc23a] [text-shadow:0_1px_0_#1a0f08]"
        >
            ★
        </Text>
    );
}

/** The one picture a mission's plate draws before its title: the piece
 *  where the step is done, or none where it has no picture. Its size is
 *  in px, so large text grows the title beside it alone. */
export function MissionIcon({ piece }: { piece: GoalPiece | undefined }) {
    if (!piece?.image) return null;
    return (
        <Image
            src={piece.image}
            label={piece.label}
            className="size-[24px] shrink-0 [image-rendering:pixelated]"
        />
    );
}

/** The marker's shape over a locked plot's sign, where its press is:
 *  metres over the sign's foot, clear of its board, and across its ring. */
export const signMarker = { height: 2.9, size: 1.6 };
