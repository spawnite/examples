import { Align, Gap, Row, Stack, Text } from "@spawnite/engine";
import type { WorkersCount } from "./WorkersChip";
import { IslandPicture } from "./IslandPicture";
import { SpokenAs } from "./SpokenAs";

export interface WorkersTallyProps {
    count: WorkersCount;
}

/** On wood, in the boat order's sheet: how many of the island's
 *  workers wait for a tap, and who is busy on what, the player's own
 *  islander first, each in its sender's colour with its job's picture. */
export function WorkersTally({
    count: { workers, busyWorkers, busy },
}: WorkersTallyProps) {
    return (
        <Text
            as="div"
            className="island-wood island-outlined flex w-max flex-col items-start px-2 py-0.5"
        >
            <Row gap={Gap.ExtraSmall}>
                <IslandPicture
                    picture="island-worker"
                    label=""
                    className="size-[1.4em]"
                />
                <Text
                    as="span"
                    tabular
                    className="text-[1.05em] whitespace-nowrap"
                >
                    <SpokenAs
                        words={`${workers - busyWorkers} of ${workers} workers free`}
                    >
                        {`${workers - busyWorkers}/${workers} free`}
                    </SpokenAs>
                </Text>
            </Row>
            {busy.length > 0 && (
                <Stack gap={Gap.None} align={Align.Start}>
                    {busy.map(({ name, job, picture, colour }) => (
                        <Row key={name} gap={Gap.ExtraSmall}>
                            <Text
                                as="span"
                                className="size-[0.7em] shrink-0 rounded-full"
                                style={{ backgroundColor: colour }}
                            >
                                {null}
                            </Text>
                            <IslandPicture
                                picture={picture}
                                label={job}
                                className="size-[1.2em]"
                            />
                            <Text
                                as="span"
                                className="text-[0.8em] whitespace-nowrap"
                            >
                                {name}
                            </Text>
                        </Row>
                    ))}
                </Stack>
            )}
        </Text>
    );
}
