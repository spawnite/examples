import { readPackSeconds } from "../hut";
import { marketSpots } from "../layout";
import {
    MarketRole,
    MarketStage,
    type Market,
    type MarketPerson,
} from "../market";

interface Customer {
    person: MarketPerson;
}

interface OrderOptions {
    visits?: readonly Customer[];
    /** Goods still on their way to the bag, which the count waits for. */
    flying?: number;
}

export function readOrder(
    person: MarketPerson,
    { visits = [], flying = 0 }: OrderOptions = {},
) {
    if (
        person.kind !== MarketRole.Shopper ||
        person.stage === MarketStage.Leave
    )
        return null;
    if (person.stage === MarketStage.Queue) return null;
    if (
        visits.some(
            ({ person: other }) =>
                other.kind === MarketRole.Shopper &&
                (other.stage === MarketStage.Wait ||
                    other.stage === MarketStage.Arrive) &&
                other.product === person.product &&
                other.number < person.number,
        )
    )
        return null;
    const missing = person.wanted - person.count + flying;
    return missing > 0 ? { product: person.product, missing } : null;
}

function atRegister(x: number, z: number) {
    const [tillX, tillZ] = marketSpots.till;
    return (x - tillX) ** 2 + (z - (tillZ - 1.95)) ** 2 < 0.23 ** 2;
}

export function isAtCounter(person: MarketPerson) {
    return (
        person.isFirst &&
        person.stage === MarketStage.Queue &&
        atRegister(person.x, person.z)
    );
}

export function readPackingShare(
    market: Pick<
        Market,
        | "packingAtSeconds"
        | "packingRemainingSeconds"
        | "cashierLevel"
        | "sales"
    >,
    nowSeconds: number,
) {
    const packSeconds = readPackSeconds(market);
    const remaining =
        market.packingAtSeconds > 0
            ? market.packingAtSeconds - nowSeconds
            : market.packingRemainingSeconds;
    return Math.max(0, Math.min(1, 1 - remaining / packSeconds));
}
