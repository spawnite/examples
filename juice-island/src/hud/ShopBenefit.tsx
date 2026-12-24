import { Text, useWorldRead } from "@spawnite/engine";
import { basketCapacity } from "../juice/cargo";
import { fruits, type FruitRow, IslandUpgrade } from "../juice/recipes";
import {
    calculateBottlePrice,
    readHelpers,
    readJuicery,
} from "../juice/stations";
import { isUpgradeOwned, readBottleSeconds } from "../juice/upgrades";
import { PlotCrop } from "../land/layout";
import {
    HelperJob,
    HelperTraining,
    prepRate,
    readTraining,
    trainedCapacity,
} from "../workers/helpers";
import { calculateBottlesPerMinute } from "./purchaseRates";
import {
    ShopItemKind,
    type HelperShopItem,
    type ShopItem,
} from "./shopCatalog";

const labelFruits = new Map(
    Object.values(fruits).map((row) => [row.labels, row]),
);

interface BottleValueProps {
    row: FruitRow;
    upgrade?: IslandUpgrade;
}

/** Quote a newly pressed bottle. Premium glass and hot weather can both
 *  change the price while the offer is open. */
function BottleValue({ row, upgrade }: BottleValueProps) {
    const { value, gain } = useWorldRead((world) => {
        const juicery = readJuicery(world);
        const glass = upgrade === IslandUpgrade.PremiumBottles;
        const labelled = !!juicery && isUpgradeOwned(juicery, row.labels);
        // Every fruit row registers its juice in the bottle price table.
        const price = (bought: boolean) =>
            calculateBottlePrice(world, {
                cargo: row.juice.name,
                data: {
                    labelled: upgrade === row.labels ? bought : labelled,
                    premium: glass ? bought : juicery?.premiumBottles === true,
                },
            })!;
        const before = price(false);
        if (!upgrade)
            return {
                value: `${before} coins per bottle`,
                gain: null,
            };
        const after = price(true);
        const sales = calculateBottlesPerMinute(
            readBottleSeconds(juicery),
            false,
        );
        return {
            value: `${glass ? "Lime juice · " : ""}${before} → ${after} coins per bottle`,
            gain: `Sell ${sales} new ${row.fruit.name} bottles/min for +${sales * (after - before)} coins/min`,
        };
    });
    return (
        <>
            <Text as="span" className="island-ink-go">
                {value}
            </Text>
            {gain && (
                <Text as="span" className="island-ink">
                    {gain}
                </Text>
            )}
        </>
    );
}

/** Trips depend on distance and what waits at the next stop. */
function HireOutput({ job }: Pick<HelperShopItem, "job">) {
    const output = useWorldRead((world) => {
        const training = readTraining(readHelpers(world), job);
        if (job === HelperJob.Presser) {
            const held = calculateBottlesPerMinute(
                readBottleSeconds(readJuicery(world)),
                true,
            );
            const bottles =
                training === HelperTraining.BatchPrep ? held * prepRate : held;
            return `Up to ${bottles} bottles/min with fruit`;
        }
        const capacity =
            training === HelperTraining.Capacity
                ? trainedCapacity
                : basketCapacity;
        return `Up to ${capacity} ${job === HelperJob.Picker ? "fruit" : "bottles"} per trip`;
    });
    return (
        <Text as="span" className="island-ink">
            {output}
        </Text>
    );
}

interface ShopBenefitProps {
    item: ShopItem;
    effect?: string;
    hired?: number;
    compact?: boolean;
}

/** Keep the same promise on the station, shop card and confirmation. */
export function ShopBenefit({
    item,
    effect = item.effect,
    hired,
    compact,
}: ShopBenefitProps) {
    const upgrade =
        item.kind === ShopItemKind.IslandUpgrade ? item.upgrade : undefined;
    const bottle =
        upgrade === IslandUpgrade.PremiumBottles
            ? fruits[PlotCrop.Lime]
            : upgrade && labelFruits.get(upgrade);
    if (!effect && !bottle && hired === undefined) return null;
    return (
        <Text
            as="div"
            className="flex flex-col text-balance [&>span]:leading-tight"
        >
            {effect && (
                <Text as="span" className="island-ink-go">
                    {effect}
                </Text>
            )}
            {bottle && <BottleValue row={bottle} upgrade={upgrade} />}
            {item.kind === ShopItemKind.Helper && effect && (
                <HireOutput job={item.job} />
            )}
            {item.output && (
                <Text as="span" className="island-ink">
                    {item.output}
                </Text>
            )}
            {item.kind === ShopItemKind.Tree && !item.detail && (
                <BottleValue row={fruits[item.fruit]} />
            )}
            {item.detail && (!compact || item.kind === ShopItemKind.Tree) && (
                <Text as="span" className="island-ink">
                    {item.detail}
                </Text>
            )}
            {hired !== undefined && (
                <Text as="span" className="island-ink">
                    {hired} hired
                </Text>
            )}
        </Text>
    );
}
