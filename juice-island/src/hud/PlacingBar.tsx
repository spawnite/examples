import { useEffect, useRef } from "react";
import {
    Button,
    ButtonVariant,
    CommandStatus,
    Hud,
    Panel,
    pressAction,
    Slot,
    Text,
    useCommandResults,
} from "@spawnite/engine";
import {
    building,
    BuildTool,
    BuildToolMode,
    buildRefusalLines,
    useBuildTool,
} from "@spawnite/engine/building";
import { palm } from "../land/building";
import { Placing, useHud } from "./hudStore";
import { useStoredPalms } from "./useStoredPalms";

//  While the shop's Place holds a palm, Move decor picks one up, Store
//  decor puts one away or Take out holds a stored one: the building kit's
//  ghost follows the pointer, R turns it and a click sets it down, a new
//  palm paid from the treasury as it stands. A phone taps to aim, and the
//  confirm button and Turn beside Done do what the click and R do. One
//  Place buys one palm, so the next goes back through the shop and its
//  question; Take out stays until the storage is empty. A line at the
//  bottom says why a ghost may not stand, and Done ends it.

/** The touch button that does what a click does, for each placing. */
const confirmLabels: Record<Exclude<Placing, Placing.None>, string> = {
    [Placing.Palm]: "Place",
    [Placing.Move]: "Move",
    [Placing.Store]: "Store",
    [Placing.Retrieve]: "Take out",
};

/** The build tool for `placing`, each mode with what it takes. */
function PlacingBuildTool({ placing, onDone }: PlacingToolProps) {
    switch (placing) {
        case Placing.Palm:
            return (
                <BuildTool
                    mode={BuildToolMode.Place}
                    piece={palm}
                    onCancel={onDone}
                />
            );
        case Placing.Retrieve:
            return (
                <BuildTool
                    mode={BuildToolMode.Retrieve}
                    piece={palm}
                    onCancel={onDone}
                />
            );
        case Placing.Move:
            return <BuildTool mode={BuildToolMode.Move} onCancel={onDone} />;
        case Placing.Store:
            return (
                <BuildTool
                    mode={BuildToolMode.Remove}
                    store
                    onCancel={onDone}
                />
            );
    }
}

/** Why the aimed piece may not stand, as the player reads it, or null. */
function RefusalLine() {
    const { refusal, detail } = useBuildTool();
    if (!refusal) return null;
    return (
        <Panel
            slot={Slot.Bottom}
            className="island-hud island-parchment px-4 py-1.5"
        >
            <Text className="island-ink">
                {detail ?? buildRefusalLines[refusal]}
            </Text>
        </Panel>
    );
}

/** The newest place command sent since placing began, by its request id,
 *  which the results keep past their own short list. */
function useNewestPlace() {
    const results = useCommandResults(building.commands.place);
    const start = useRef(results.at(-1)?.requestId ?? 0);
    const newest = results.at(-1);
    return newest && newest.requestId > start.current ? newest : null;
}

export function PlacingBar() {
    const placing = useHud((state) => state.placing);
    const place = useHud((state) => state.place);
    if (placing === Placing.None) return null;
    return (
        <PlacingTool
            key={placing}
            placing={placing}
            onDone={() => place(Placing.None)}
        />
    );
}

interface PlacingToolProps {
    placing: Exclude<Placing, Placing.None>;
    onDone: () => void;
}

function PlacingTool({ placing, onDone }: PlacingToolProps) {
    const newest = useNewestPlace();
    //  One Place buys one palm: the tool goes as soon as a palm is sent, so
    //  a second click cannot buy another, ends once the room takes it, and
    //  comes back for another try where the room refuses it.
    const isBuying = placing === Placing.Palm && newest !== null;
    const isBought = isBuying && newest.status === CommandStatus.Accepted;
    const isSending = isBuying && newest.status === CommandStatus.Pending;
    //  Take out ends once the storage is empty, whoever took the last one.
    const storedPalms = useStoredPalms();
    const isEmptied = placing === Placing.Retrieve && storedPalms === 0;
    useEffect(() => {
        if (isBought || isEmptied) onDone();
    }, [isBought, isEmptied, onDone]);
    return (
        <>
            <Hud>
                <Panel
                    slot={Slot.Right}
                    order={1}
                    className="island-hud flex flex-col gap-2"
                >
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => pressAction(building.actions.place)}
                        className="island-button island-button-sun island-outlined hidden min-w-[6em] text-[1.3em] pointer-coarse:flex"
                    >
                        {confirmLabels[placing]}
                    </Button>
                    {placing !== Placing.Store && (
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={() => pressAction(building.actions.rotate)}
                            className="island-button island-button-cream island-outlined hidden min-w-[6em] text-[1.3em] pointer-coarse:flex"
                        >
                            Turn
                        </Button>
                    )}
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onDone}
                        className="island-button island-button-go island-outlined min-w-[6em] text-[1.3em]"
                    >
                        Done
                    </Button>
                </Panel>
                <RefusalLine />
            </Hud>
            {!isSending && !isBought && (
                <PlacingBuildTool placing={placing} onDone={onDone} />
            )}
        </>
    );
}
