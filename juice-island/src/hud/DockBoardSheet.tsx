import { useState } from "react";
import {
    Bar,
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    readUnixSeconds,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    dockBoard,
    DockRefusal,
    findDockTaskRow,
    findNextStep,
    isDockTask,
    trackSteps,
    type DockPlace,
} from "../dock/dockBoard";
import { readDockBoardView } from "../views/viewReads";
import { CloseButton } from "./CloseButton";
import { useIsVisitor } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { readRefusalLine } from "./usePurchase";

//  The dock's task board, Township's three small tasks on a noticeboard
//  at the bar of the pavilion's sheet: each place's task with its count,
//  or when its next task comes, and the dock's track with each step
//  earned. A member or the owner chooses the task that counts; a visitor
//  reads the board and helps with it.

const refusalLines: Record<DockRefusal, string> = {
    [DockRefusal.Visitor]: "The crew chooses the task",
    [DockRefusal.Unopened]: "The board opens after the second boat",
    [DockRefusal.TaskChanged]: "That task has changed",
};

/** How long until a place refills: "in 7h 40m", "in 12m", "soon". */
export function formatRefill(atSeconds: number, nowSeconds: number) {
    const minutes = Math.ceil((atSeconds - nowSeconds) / 60);
    if (minutes <= 0) return "soon";
    const hours = Math.floor(minutes / 60);
    return hours > 0 ? `in ${hours}h ${minutes % 60}m` : `in ${minutes}m`;
}

/** "1 star", "3 stars". */
export function countStars(stars: number) {
    return `${stars} ${stars === 1 ? "star" : "stars"}`;
}

interface PlaceCardProps {
    place: DockPlace;
    isChosen: boolean;
    canChoose: boolean;
    nowSeconds: number;
    onChoose: () => void;
}

function PlaceCard({
    place,
    isChosen,
    canChoose,
    nowSeconds,
    onChoose,
}: PlaceCardProps) {
    if (!isDockTask(place))
        return (
            <Text
                as="li"
                className="island-parchment flex max-w-[9em] min-w-0 flex-1 flex-col items-center justify-center gap-1 p-1 text-center opacity-75"
            >
                <IslandPicture
                    picture="boat"
                    label=""
                    className="size-[3em] brightness-0 opacity-40"
                />
                <Text as="span" className="island-ink text-[0.9em]">
                    New task {formatRefill(place.refillsAtSeconds, nowSeconds)}
                </Text>
            </Text>
        );
    const row = findDockTaskRow(place.task);
    const name = row?.name ?? place.task;
    return (
        <Text
            as="li"
            aria-current={isChosen || undefined}
            className={`island-parchment flex max-w-[9em] min-w-0 flex-1 flex-col items-center gap-1 p-1 text-center ${isChosen ? "outline-3 outline-[var(--island-sun)]" : ""}`}
        >
            <IslandPicture
                picture={row?.picture ?? "boat"}
                label=""
                className="size-[3em]"
            />
            <Text as="span" className="island-ink leading-tight">
                {name}
            </Text>
            <Text as="span" tabular className="island-ink text-[0.9em]">
                {place.count} / {place.target}
            </Text>
            <Bar
                label={name}
                value={place.count}
                maximum={place.target}
                color="#7cc142"
                className="island-wood h-[0.6em] w-full overflow-hidden rounded-full"
            />
            {isChosen ? (
                <Text as="span" className="island-ink-sun text-[0.85em]">
                    Counting now
                </Text>
            ) : (
                canChoose && (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onChoose}
                        className="island-button island-button-go island-outlined w-full text-[0.95em]"
                    >
                        Choose
                    </Button>
                )
            )}
        </Text>
    );
}

export function DockBoardSheet() {
    const world = useWorld();
    const { sheet, close } = useHud();
    const isVisitor = useIsVisitor(usePlayer());
    const board = useWorldRead(readDockBoardView);
    //  The clock in whole seconds, so an open sheet counts each refill down.
    const nowSeconds = useWorldRead((world) =>
        Math.floor(readUnixSeconds(world)),
    );
    const [line, setLine] = useState<string | null>(null);
    if (!board) return null;
    const next = findNextStep(board.earned);

    function choose(place: number, draw: number) {
        setLine(null);
        void sendCommand(world, dockBoard.commands.chooseDockTask, {
            place,
            draw,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(refusalLines, result.reason));
        });
    }

    return (
        <Modal
            {...islandModal}
            open={sheet === Sheet.Tasks}
            title="Dock tasks"
            onClose={close}
        >
            <CloseButton onPress={close} />
            <Text
                as="div"
                className="flex max-h-[64vh] w-[min(30em,86vw)] flex-col items-center gap-2 overflow-y-auto p-2"
            >
                {board.places.length === 0 ? (
                    <Text as="p" className="island-ink">
                        The board opens once the second boat sails.
                    </Text>
                ) : (
                    //  The three tasks and the track's five steps share a
                    //  row each, narrower on a phone, so the sheet fits a
                    //  phone's height unscrolled.
                    <Text
                        as="ul"
                        aria-label="Tasks"
                        className="flex w-full justify-center gap-1.5"
                    >
                        {board.places.map((place, index) => (
                            <PlaceCard
                                key={
                                    isDockTask(place)
                                        ? `task-${place.draw}`
                                        : `refill-${place.refillsAtSeconds}`
                                }
                                place={place}
                                isChosen={board.chosen === index}
                                canChoose={!isVisitor}
                                nowSeconds={nowSeconds}
                                onChoose={() =>
                                    isDockTask(place) &&
                                    choose(index, place.draw)
                                }
                            />
                        ))}
                    </Text>
                )}
                {line && (
                    <Text as="output" className="island-ink-sun">
                        {line}
                    </Text>
                )}
                <Text as="section" className="flex w-full flex-col gap-1">
                    <Text as="h3" className="island-ink-sun text-[1.1em]">
                        The dock&apos;s track: {countStars(board.stars)}
                    </Text>
                    <Text as="ul" className="flex gap-1">
                        {trackSteps.map((step) => {
                            const isEarned = board.earned.includes(step.id);
                            return (
                                <Text
                                    as="li"
                                    key={step.id}
                                    className="island-parchment flex max-w-[5.6em] min-w-0 flex-1 flex-col items-center p-1 text-center"
                                >
                                    <IslandPicture
                                        picture={step.picture}
                                        label=""
                                        className={`size-[2.4em] ${isEarned ? "" : "brightness-0 opacity-40"}`}
                                    />
                                    <Text
                                        as="span"
                                        className="island-ink text-[0.8em] leading-tight"
                                    >
                                        {step.name}
                                    </Text>
                                    <Text
                                        as="span"
                                        className="island-ink text-[0.75em] opacity-75"
                                    >
                                        {isEarned
                                            ? "Earned"
                                            : countStars(step.stars)}
                                    </Text>
                                </Text>
                            );
                        })}
                    </Text>
                    <Text as="p" className="island-ink text-[0.85em]">
                        {next
                            ? `${countStars(next.stars - board.stars)} to the ${next.name.toLowerCase()}`
                            : "Dock complete"}
                    </Text>
                </Text>
            </Text>
        </Modal>
    );
}
