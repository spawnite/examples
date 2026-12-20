import { Button, ButtonVariant, Image, Row, Text } from "@spawnite/engine";
import type { GoalPiece } from "../kits/diorama-village";
import { useBillPieces, type Bill } from "./billPieces";

const pictureClass = "[image-rendering:pixelated]";

/** A cost the player holds enough of, in the farm's green. */
const coveredClass = "text-[#b9f08a]";

/** What `CostPiece` takes: one part of a bill, held against its need. */
type CostPieceProps = GoalPiece;

/** One part of a bill: its picture and what it takes, green once the
 *  player holds enough, a press opening a good's page where it is one. */
function CostPiece({ image, label, have, need, onPress }: CostPieceProps) {
    const isCovered = need !== undefined && (have ?? 0) >= need;
    const face = (
        <Row gap="xs">
            {image && (
                <Image
                    src={image}
                    label={label}
                    className={`size-5 ${pictureClass}`}
                />
            )}
            <Text
                size="sm"
                tabular
                className={`font-bold ${isCovered ? coveredClass : "text-inherit"}`}
            >
                {need}
            </Text>
        </Row>
    );
    if (!onPress) return face;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`${label}, ${Math.min(have ?? 0, need ?? 0)} of ${need}`}
            onPress={onPress}
            className="pointer-coarse:min-h-[44px]"
        >
            {face}
        </Button>
    );
}

/** What `BillCost` takes: the bill. */
export interface BillCostProps {
    bill: Bill;
}

//  Anno's and Stardew Valley's build menus give each part of a bill once,
//  its picture and what it takes, lit once the player holds enough.
/** A bill at a book line's right, each part once. */
export function BillCost({ bill }: BillCostProps) {
    const pieces = useBillPieces(bill);
    return (
        <Row gap="sm" className="shrink-0">
            {pieces.map((piece) => (
                <CostPiece key={piece.label} {...piece} />
            ))}
        </Row>
    );
}
