import { Align, Gap, Modal, Stack } from "@spawnite/engine";
import { BoatOrderCard } from "./BoatOrderCard";
import { CloseButton } from "./CloseButton";
import { WorkersChip } from "./WorkersChip";
import { Sheet, useHud } from "./hudStore";
import { islandModal } from "./islandModal";
import { RushCard } from "./RushCard";
import { ToolChip } from "./ToolChip";

/** What the island's work stands at, on request from the More sheet's Boat
 *  order row: the boat's order with its clock, the weather, the fair and
 *  the trail, a rush while one runs, the workers and the tool they hold.
 *  None of it stands on the island at rest; each shows here, on its world
 *  object, or in the status line as it changes. */
export function StatusSheet() {
    const isOpen = useHud((state) => state.sheet === Sheet.Status);
    const close = useHud((state) => state.close);
    return (
        <Modal
            {...islandModal}
            open={isOpen}
            title="Boat order"
            onClose={close}
        >
            <CloseButton onPress={close} />
            <Stack
                gap={Gap.Small}
                align={Align.Start}
                className="w-[min(28em,75vw)] min-w-0"
            >
                <BoatOrderCard />
                <RushCard />
                <WorkersChip />
                <ToolChip />
            </Stack>
        </Modal>
    );
}
