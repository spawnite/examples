import { readDisplayCapacity } from "./hut";
import { trees, type Source, type Tree } from "./goods";
import { marketSites, marketSpots, type MarketSpot } from "./layout";
import {
    MarketAction,
    MarketProduct,
    pickerNumber,
    MarketRole,
    MarketSite,
    MarketStage,
    isBuilt,
    type Market,
    type MarketPerson,
} from "./market";
import { productDisplays, products } from "./products";
import type { MarketSession } from "./session";

const walkSpeed = 3;
const carrySlots = 3;
const handoffSeconds = 0.18;
// The second runner and the picker stand a shoulder's width to either side
// of a working point, so two helpers at one fixture never share a body.
const shoulder = 0.95;

const [pierX, ferryZ] = marketSpots.ferry;
export const landing: MarketSpot = [pierX + 0.74, marketSpots.jetty[1]];
const aisle: MarketSpot = [-13.8, -1.15];

export function person(kind: MarketRole, number: number): MarketPerson {
    const [x, z] = marketSpots.ferry;
    return {
        kind,
        number,
        x,
        z,
        targetX: x,
        targetZ: z,
        product: MarketProduct.Lime,
        count: 0,
        wanted: 0,
        isFirst: false,
        stage: MarketStage.Arrive,
    };
}

export function walk(body: MarketPerson, distance: number) {
    const dx = body.targetX - body.x;
    const dz = body.targetZ - body.z;
    const remaining = Math.hypot(dx, dz);
    if (remaining <= distance) {
        body.x = body.targetX;
        body.z = body.targetZ;
        return true;
    }
    body.x += (distance * dx) / remaining;
    body.z += (distance * dz) / remaining;
    return false;
}

export function aim(body: MarketPerson, [x, z]: MarketSpot) {
    body.targetX = x;
    body.targetZ = z;
}

export function arrive(body: MarketPerson, tick: number) {
    // The first sale can pay the hire while its buyer is still boarding.
    if (body.targetZ === ferryZ) {
        body.x = landing[0];
        aim(body, landing);
    }
    if (!walk(body, walkSpeed * tick)) return;
    if (body.targetZ !== landing[1]) body.stage = MarketStage.Idle;
    else if (body.kind === MarketRole.Cashier) aim(body, marketSpots.till);
    // Each helper waits for work beside the one before.
    else aim(body, [aisle[0] + (body.number - 1) * shoulder, aisle[1]]);
}

interface Detour {
    west: number;
    east: number;
    north: number;
    south: number;
    /** Every working point the fixture hides is in plain sight from here. */
    via: MarketSpot;
}

const [rackX, rackZ] = marketSpots.rack;
/** The fixtures that stand between two working points, each with room for a
 * body around it. Any other pair of points has a clear straight line. */
const detours: readonly Detour[] = [
    // The compost barrel, on the way out of the freezer.
    { west: -23.37, east: -21.95, north: 0.79, south: 2.21, via: [-21.9, 0.7] },
    // The bottle rack, on the way from the orange bin to the freezer.
    {
        west: rackX - 1.55,
        east: rackX + 1.55,
        north: rackZ - 1.8,
        south: rackZ - 0.18,
        via: [rackX + 1.6, rackZ - 0.1],
    },
    // The press and the corner of the clearing, between the two groves.
    { west: -10.4, east: -4.05, north: 4.62, south: 7.6, via: [-4, 4.5] },
];

function readDistance([x, z]: MarketSpot, [toX, toZ]: MarketSpot) {
    return Math.hypot(toX - x, toZ - z);
}

function isHidden(body: MarketPerson, [x, z]: MarketSpot, detour: Detour) {
    const dx = x - body.x;
    const dz = z - body.z;
    // Shares of the walk at which it passes each pair of edges.
    const west = (detour.west - body.x) / dx;
    const east = (detour.east - body.x) / dx;
    const north = (detour.north - body.z) / dz;
    const south = (detour.south - body.z) / dz;
    const enter = Math.max(0, Math.min(west, east), Math.min(north, south));
    const leave = Math.min(1, Math.max(west, east), Math.max(north, south));
    return enter < leave;
}

abstract class Helper {
    readonly body: MarketPerson;
    protected nextSeconds = 0;
    private goal: MarketSpot = aisle;

    constructor(
        kind: MarketRole,
        number: number,
        private readonly side: number,
    ) {
        this.body = person(kind, number);
    }

    abstract work(session: MarketSession, tick: number): void;

    protected send([x, z]: MarketSpot) {
        this.goal = [x + this.side, z];
        this.steer();
    }

    private steer() {
        const { body, goal } = this;
        let next = goal;
        let nearest = Infinity;
        for (const detour of detours) {
            const distance = Math.hypot(
                body.x - detour.via[0],
                body.z - detour.via[1],
            );
            if (distance >= nearest || !isHidden(body, goal, detour)) continue;
            nearest = distance;
            next = detour.via;
        }
        aim(body, next);
    }

    /** Whether the helper has walked all the way to the last place sent. */
    protected approach(tick: number) {
        const { body, goal } = this;
        if (!walk(body, walkSpeed * tick)) return false;
        if (body.x === goal[0] && body.z === goal[1]) return true;
        this.steer();
        return false;
    }
}

interface Supply {
    key: Source;
    product: MarketProduct;
    site: MarketSite;
    spot: MarketSpot;
    action: MarketAction.Collect | MarketAction.Pick;
    tray: boolean;
}

const outlets: readonly Supply[] = [
    {
        key: "frozenPops",
        product: MarketProduct.Pop,
        site: MarketSite.Freezer,
        spot: marketSpots.freezerOut,
        action: MarketAction.Collect,
        tray: false,
    },
    {
        key: "spout",
        product: MarketProduct.Bottle,
        site: MarketSite.Press,
        spot: marketSpots.spout,
        action: MarketAction.Collect,
        tray: false,
    },
];

// Oranges come before limes. Without a picker or a request, a runner takes
// the dearest goods in stock.
const orchard = [...trees].sort(
    (first, second) =>
        Number(second.product === MarketProduct.Orange) -
        Number(first.product === MarketProduct.Orange),
);
function listSupplies(tray: boolean): readonly Supply[] {
    return [
        ...outlets,
        ...orchard.map((tree) => ({
            key: tray ? tree.tray : tree.fruit,
            product: tree.product,
            site: tree.site,
            spot: marketSites[tree.site],
            action: MarketAction.Pick as const,
            tray,
        })),
    ];
}
const byHand = listSupplies(false);
const fromTrays = listSupplies(true);

class Runner extends Helper {
    partner?: Runner;
    /** Straight from the crowns until a picker fills the trays. */
    private supplies = byHand;
    private supply = byHand[0];
    /** The load this trip set out for, until the runner turns to the display. */
    private planned = 0;
    private returning = false;
    private readonly spare = {
        [MarketProduct.Lime]: 0,
        [MarketProduct.Bottle]: 0,
        [MarketProduct.Pop]: 0,
        [MarketProduct.Orange]: 0,
    };

    constructor(number: number, side: number) {
        super(MarketRole.Runner, number, side);
    }

    useTrays() {
        if (this.supplies === fromTrays) return;
        this.supplies = fromTrays;
        const { body, supply } = this;
        if (
            this.returning ||
            body.stage !== MarketStage.Fetch ||
            supply.action !== MarketAction.Pick
        )
            return;
        this.planned = 0;
        if (body.count) {
            body.stage = MarketStage.Stock;
            this.send(marketSites[productDisplays[supply.product].site]);
        } else {
            body.stage = MarketStage.Idle;
            body.targetX = body.x;
            body.targetZ = body.z;
        }
    }

    readReserved(source: Source) {
        return this.supply.key === source ? this.body.count : 0;
    }

    private readClaim(source: Source) {
        return this.supply.key === source
            ? Math.max(0, this.planned - this.body.count)
            : 0;
    }

    private readIncoming(product: MarketProduct) {
        return this.body.product === product && !this.returning
            ? Math.max(this.planned, this.body.count)
            : 0;
    }

    /** Units here that the other runner has not set out for. */
    private readAvailable(market: Market, source: Source) {
        return market[source] - (this.partner?.readClaim(source) ?? 0);
    }

    /** Places on a display that the other runner's load leaves open. */
    private readRoom(market: Market, product: MarketProduct) {
        return (
            readDisplayCapacity(market) -
            market[productDisplays[product].stock] -
            (this.partner?.readIncoming(product) ?? 0)
        );
    }

    /** What this runner could bring from here in one trip. */
    private readLoad(market: Market, { key, product }: Supply) {
        return Math.min(
            carrySlots,
            this.readAvailable(market, key),
            this.readRoom(market, product),
        );
    }

    private findSupply(market: Market, request?: MarketProduct) {
        const { x, z } = this.body;
        let best: Supply | undefined;
        let shortest = Infinity;
        for (const supply of this.supplies) {
            const { key, product, spot } = supply;
            if (
                (request && product !== request) ||
                this.readLoad(market, supply) <= 0
            )
                continue;
            if (this.supplies === fromTrays) {
                const display = marketSites[productDisplays[product].site];
                const trip =
                    Math.hypot(x - spot[0], z - spot[1]) +
                    readDistance(spot, display);
                // The least walking for each unit brought. Counting the walk
                // alone sends a runner back and forth for single fruit.
                const share = trip / this.readLoad(market, supply);
                if (share >= shortest) continue;
                shortest = share;
            } else if (
                best &&
                (product !== best.product || market[key] <= market[best.key])
            )
                continue;
            best = supply;
        }
        return best;
    }

    private chooseSupply({ market, customers }: MarketSession) {
        const { spare } = this;
        for (const product of products)
            spare[product] = this.partner?.readIncoming(product) ?? 0;
        for (const { body: buyer } of customers.shoppers) {
            const { stage, product, wanted, count } = buyer;
            if (stage !== MarketStage.Wait && stage !== MarketStage.Arrive)
                continue;
            // The other runner's load goes to the oldest orders for it.
            spare[product] -= wanted - count;
            if (spare[product] >= 0) continue;
            const supply = this.findSupply(market, product);
            if (supply) return supply;
        }
        return this.findSupply(market);
    }

    /** Take the load set out for, then only what the other runner leaves. */
    private canTake(market: Market) {
        const { product, count } = this.body;
        const { key } = this.supply;
        const { stock } = productDisplays[product];
        return (
            count < carrySlots &&
            market[key] > 0 &&
            market[stock] + count < readDisplayCapacity(market) &&
            (count < this.planned ||
                (this.readAvailable(market, key) > 0 &&
                    this.readRoom(market, product) > count))
        );
    }

    work(session: MarketSession, tick: number) {
        const { body } = this;
        const { market, seconds } = session;
        if (body.stage === MarketStage.Idle) {
            const supply = this.chooseSupply(session);
            if (!supply) return;
            this.supply = supply;
            body.product = supply.product;
            body.stage = MarketStage.Fetch;
            this.planned = this.readLoad(market, supply);
            this.send(supply.spot);
        }
        if (!this.approach(tick) || seconds < this.nextSeconds) return;
        const { key, product, spot, site, action, tray } = this.supply;
        const helper = body.number;
        if (this.returning) {
            market[key] += body.count;
            body.count = 0;
            body.stage = MarketStage.Idle;
            this.returning = false;
            return;
        }
        const display = productDisplays[product];
        if (body.stage === MarketStage.Fetch) {
            if (this.canTake(market)) {
                session.move({
                    action,
                    site,
                    product,
                    helper,
                    tray,
                    stockIndex: --market[key],
                    loadIndex: body.count++,
                });
                this.nextSeconds = seconds + handoffSeconds;
                return;
            }
            this.planned = 0;
            if (!body.count) {
                body.stage = MarketStage.Idle;
                return;
            }
            body.stage = MarketStage.Stock;
            this.send(marketSites[display.site]);
        } else if (market[display.stock] < readDisplayCapacity(market)) {
            session.move({
                action: MarketAction.Stock,
                site: display.site,
                product,
                helper,
                stockIndex: market[display.stock]++,
                loadIndex: --body.count,
            });
            this.nextSeconds = seconds + handoffSeconds;
            if (!body.count) body.stage = MarketStage.Idle;
        } else {
            this.returning = true;
            body.stage = MarketStage.Fetch;
            this.send(spot);
        }
    }
}

class Picker extends Helper {
    private index = trees.length - 1;

    constructor(private readonly staff: Pick<Staff, "readReserved">) {
        super(MarketRole.Picker, pickerNumber, -shoulder);
    }

    private canPick(market: Market, { fruit, tray }: Tree) {
        return (
            market[fruit] > 0 &&
            market[tray] + this.staff.readReserved(tray) < market.capacity
        );
    }

    /** The nearest tree with ripe fruit and room in its tray. Trees as far
     * as each other take turns, from the one after the last visit. */
    private findTree(market: Market) {
        const { x, z } = this.body;
        let nearest = Infinity;
        let found = -1;
        for (let turn = 1; turn <= trees.length; turn++) {
            const index = (this.index + turn) % trees.length;
            const tree = trees[index];
            if (!this.canPick(market, tree)) continue;
            const [treeX, treeZ] = marketSites[tree.site];
            const distance = Math.hypot(treeX - shoulder - x, treeZ - z);
            if (distance > nearest - 1e-6) continue;
            nearest = distance;
            found = index;
        }
        return found;
    }

    work(session: MarketSession, tick: number) {
        const { body } = this;
        const { market, seconds } = session;
        if (body.stage === MarketStage.Idle) {
            const index = this.findTree(market);
            if (index < 0) return;
            this.index = index;
            body.product = trees[index].product;
            body.stage = MarketStage.Fetch;
            this.send(marketSites[trees[index].site]);
        }
        if (!this.approach(tick) || seconds < this.nextSeconds) return;
        const tree = trees[this.index];
        if (!this.canPick(market, tree)) {
            body.stage = MarketStage.Idle;
            return;
        }
        body.stage = MarketStage.Stock;
        session.move({
            action: MarketAction.Pick,
            site: tree.site,
            product: tree.product,
            helper: body.number,
            stockIndex: --market[tree.fruit],
            loadIndex: market[tree.tray]++,
        });
        this.nextSeconds = seconds + handoffSeconds;
    }
}

/** Everyone who carries goods for the crew. The cashier belongs to the till. */
export class Staff {
    private readonly first = new Runner(1, 0);
    private readonly second = new Runner(2, shoulder);
    private readonly harvester = new Picker(this);
    readonly runner = this.first.body;
    readonly secondRunner = this.second.body;
    readonly picker = this.harvester.body;
    private readonly crew = [
        { helper: this.first, site: MarketSite.Runner },
        { helper: this.second, site: MarketSite.SecondRunner },
        { helper: this.harvester, site: MarketSite.Picker },
    ];

    constructor() {
        this.first.partner = this.second;
        this.second.partner = this.first;
    }

    /** A player can fill a display while a runner is on the way. Its source
     * keeps the slots free until the delivery lands. */
    readReserved(source: Source) {
        return (
            this.first.readReserved(source) + this.second.readReserved(source)
        );
    }

    // A returning crew steps off the ferry one behind the other.
    isPierClear(cashier: MarketPerson, distance: number) {
        if (cashier.z > ferryZ && cashier.z < ferryZ + distance) return false;
        return !this.crew.some(
            ({ helper: { body } }) =>
                body.z > ferryZ && body.z < ferryZ + distance,
        );
    }

    advance(session: MarketSession, tick: number) {
        // Runners keep harvesting until a new picker walks in, so the
        // displays never run dry on the purchase.
        if (this.picker.stage !== MarketStage.Arrive) {
            this.first.useTrays();
            this.second.useTrays();
        }
        for (const { helper, site } of this.crew) {
            if (!isBuilt(session.market, site)) continue;
            const { body } = helper;
            if (body.stage !== MarketStage.Arrive) helper.work(session, tick);
            else if (
                body.z !== ferryZ ||
                (this.isPierClear(session.customers.cashier, 1.2) &&
                    session.customers.isLaneFree(true))
            )
                arrive(body, tick);
        }
    }
}
