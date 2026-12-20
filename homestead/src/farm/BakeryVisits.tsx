import {
    Counter,
    Row,
    Stack,
    Text,
    useEntity,
    useEvent,
} from "@spawnite/engine";
import { useState } from "react";
import { readCount } from "./countLooks";
import { BakeryVisitedEvent, bakeryMissLines, BakeryMiss } from "./customers";
import { houseRules } from "./houses";
import type { FarmItem } from "./items";
import type { VillagerJob } from "./jobs";
import { ItemCounters } from "./NightReport";
import { coinName } from "./Pickups";
import type { BakeryVisits } from "./tally";
import { TradeCard } from "./TradeCard";

//  The village bakery's customers as the player sees them: who came
//  today, what each took and what the bakery earned, under the crate's
//  counts and on the night card, and the pastry each carries away.

/** The name of the villager whose job is `job`, from their house. */
export const readCustomerName = (job: VillagerJob) =>
    Object.values(houseRules).find((house) => house.job === job)?.villager ??
    job;

/** A miss's line: a light red that reads on the farm's dark plate, on
 *  the crate's card and the night card alike. */
const missClass = "text-[#ff9e8a]";

/** Each miss's count of `visits`, with its line. */
const listMisses = (visits: BakeryVisits) =>
    Object.values(BakeryMiss).flatMap((miss) => {
        const count = visits.missed[miss] ?? 0;
        return count > 0 ? [{ miss, count }] : [];
    });

/** One customer's line: their name, the pastries they took and the
 *  coins those paid, and why they took none where a visit found
 *  nothing. */
function CustomerLine({
    job,
    visits,
}: {
    job: VillagerJob;
    visits: BakeryVisits;
}) {
    const name = readCustomerName(job);
    return (
        <Stack gap="xs" align="center">
            <Row gap="sm" align="center">
                <Text size="sm" className="font-semibold">
                    {name}
                </Text>
                <ItemCounters
                    counts={visits.bought}
                    says={`${name} bought`}
                    size="sm"
                />
                {visits.coins > 0 && (
                    <Counter
                        {...readCount(coinName)}
                        label={`Coins ${name} paid`}
                        value={`+${visits.coins}`}
                        size="sm"
                    />
                )}
            </Row>
            {listMisses(visits).map(({ miss, count }) => (
                <Text key={miss} size="sm" className={missClass}>
                    {`${count > 1 ? `${count} visits` : "Left"} with nothing: ${bakeryMissLines[miss]}`}
                </Text>
            ))}
        </Stack>
    );
}

/** The day's customers, a line each, or nothing before the first
 *  visit. */
export function BakeryVisitsList({
    bakery,
}: {
    bakery: Partial<Record<VillagerJob, BakeryVisits>>;
}) {
    const customers = Object.entries(bakery) as [VillagerJob, BakeryVisits][];
    return customers.map(([job, visits]) => (
        <CustomerLine key={job} job={job} visits={visits} />
    ));
}

/** Seconds a customer carries their pastry in hand after buying it, as
 *  far as the next stop's first steps. */
const carrySeconds = 20;

/** The pastry a customer carries from the crate, in their hand. */
export function CarriedPastry() {
    const villager = useEntity();
    const [carried, setCarried] = useState<{
        key: number;
        item: FarmItem;
    } | null>(null);
    useEvent(
        BakeryVisitedEvent,
        ({ record }) => {
            const { item } = record;
            if (item)
                setCarried((last) => ({ key: (last?.key ?? 0) + 1, item }));
        },
        { entity: villager },
    );
    if (!carried) return null;
    return (
        <TradeCard
            key={carried.key}
            item={carried.item}
            at={villager}
            showSeconds={0}
            hideSeconds={carrySeconds}
            onHidden={() => setCarried(null)}
        />
    );
}
