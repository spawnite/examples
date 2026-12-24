import {
    addOrSetTrait,
    boolean,
    ConnectionState,
    ConnectionTrait,
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    destroy,
    emitEvent,
    findCharacter,
    findEntity,
    integer,
    isPlayer,
    oneOf,
    Phase,
    PlayerTrait,
    readCommands,
    readEach,
    readField,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerContext,
    type PlayerId,
    type World,
} from "@spawnite/engine/core";
import {
    MarketTrait,
    MarketPersonTrait,
    MarketLoadTrait,
    MarketMovedEvent,
    type MarketPerson,
} from "./market";
import { marketSpots } from "./layout";
import { holdUpgrade, Upgrade, UpgradeRefusal } from "./hut";
import { holdMarketLoad } from "./controls/holdMarketLoad";
import { marketQuery } from "./records";
import { MarketSession, createCarrier, type Carrier } from "./session";

const players = createQuery(PlayerTrait, ConnectionTrait);
const rooms = new WeakMap<World, MarketRoom>();

function changed<Value extends object>(
    next: Value,
    current: Readonly<Value> | undefined,
) {
    if (!current) return true;
    for (const key in next) if (next[key] !== current[key]) return true;
    return false;
}

class MarketRoom {
    readonly session = new MarketSession();
    readonly crew: Carrier[] = [];
    private readonly baskets = new Map<PlayerId, Carrier>();
    private readonly people = new Map<MarketPerson, Entity>();
    private readonly present = new Set<MarketPerson>();
    private offsetSeconds = NaN;
    private readonly ledger: Entity;

    constructor(step: AuthoritativeStep) {
        this.ledger =
            findEntity(step.world, marketQuery) ??
            spawn(step, { traits: [MarketTrait()] });
        Object.assign(this.session.market, readTrait(this.ledger, MarketTrait));
    }

    disconnect(id: PlayerId) {
        const held = this.baskets.get(id);
        if (held) {
            this.session.hut.holds.delete(held);
            held.character = null;
        }
    }

    private gather(step: AuthoritativeStep) {
        const { crew, baskets } = this;
        crew.length = 0;
        readEach(step.world, players, ([seat, connection], player) => {
            if (!isPlayer(player)) return;
            const id = readPlayerId(player);
            const character = findCharacter(step.world, player);
            const at =
                character && readField(character, TransformTrait, "position");
            if (
                !character ||
                !at ||
                connection.state !== ConnectionState.Connected
            ) {
                this.disconnect(id);
                return;
            }
            let carrier = baskets.get(id);
            if (!carrier) {
                carrier = createCarrier(character);
                baskets.set(id, carrier);
            }
            if (carrier.character !== character) {
                this.session.hut.holds.delete(carrier);
                carrier.character = character;
                // Dwell belongs to the connection. Deposits belong to the site.
                carrier.load.needsExit = true;
                carrier.lastX = NaN;
                carrier.lastZ = NaN;
            }
            carrier.x = at.x;
            carrier.z = at.z;
            carrier.seat = seat.seat;
            crew.push(carrier);
        });
        crew.sort((left, right) => left.seat - right.seat);
    }

    private show(step: AuthoritativeStep, body: MarketPerson) {
        this.present.add(body);
        const entity = this.people.get(body);
        if (!entity)
            this.people.set(
                body,
                spawn(step, { traits: [MarketPersonTrait(body)] }),
            );
        else if (changed(body, readTrait(entity, MarketPersonTrait)))
            setTrait(step, entity, MarketPersonTrait, body);
    }

    advance(step: AuthoritativeStep) {
        this.gather(step);
        const { session, crew } = this;
        for (const command of readCommands(
            step,
            markets.commands.holdUpgrade,
        )) {
            const carrier = this.baskets.get(readPlayerId(command.player));
            const refusal = carrier?.character
                ? holdUpgrade(session, carrier, command.payload)
                : UpgradeRefusal.Away;
            if (refusal) command.refuse(refusal);
            else command.accept();
        }
        session.advance(crew, step.deltaSeconds);
        const { market, customers } = session;
        // Advance on occupied ticks. Expose deadlines in the page's clock
        // so a visitor sees the same remaining time after a pause.
        const observed = readUnixSeconds(step) - session.seconds;
        // Hold the offset through sub-frame clock drift. Each new deadline
        // starts one fill animation and one pour sound.
        if (
            !Number.isFinite(this.offsetSeconds) ||
            Math.abs(this.offsetSeconds - observed) > 0.05
        )
            this.offsetSeconds = observed;
        const offset = this.offsetSeconds;
        const packing = market.packingAtSeconds;
        const bottle = market.bottleAtSeconds;
        const pop = market.popAtSeconds;
        if (packing) market.packingAtSeconds = packing + offset;
        if (bottle) market.bottleAtSeconds = bottle + offset;
        if (pop) market.popAtSeconds = pop + offset;
        if (changed(market, readTrait(this.ledger, MarketTrait)))
            setTrait(step, this.ledger, MarketTrait, market);
        market.packingAtSeconds = packing;
        market.bottleAtSeconds = bottle;
        market.popAtSeconds = pop;
        for (const { character, load } of crew) {
            if (!character) continue;
            const end = load.buyAtSeconds;
            if (end) load.buyAtSeconds = end + offset;
            if (changed(load, readTrait(character, MarketLoadTrait))) {
                addOrSetTrait(step, character, MarketLoadTrait, load);
                holdMarketLoad(step, character);
            }
            load.buyAtSeconds = end;
        }
        this.present.clear();
        for (const shopper of customers.shoppers) this.show(step, shopper.body);
        if (customers.cashier.z > marketSpots.ferry[1])
            this.show(step, customers.cashier);
        if (customers.runner.z > marketSpots.ferry[1])
            this.show(step, customers.runner);
        if (customers.staff.picker.z > marketSpots.ferry[1])
            this.show(step, customers.staff.picker);
        if (customers.staff.secondRunner.z > marketSpots.ferry[1])
            this.show(step, customers.staff.secondRunner);
        for (const [person, entity] of this.people) {
            if (this.present.has(person)) continue;
            destroy(step, entity);
            this.people.delete(person);
        }
        for (const move of session.moves)
            emitEvent(step, MarketMovedEvent, move);
    }
}

function trade(step: AuthoritativeStep) {
    let room = rooms.get(step.world);
    if (!room) {
        room = new MarketRoom(step);
        rooms.set(step.world, room);
    }
    room.advance(step);
}

function disconnect({ step, player }: PlayerContext) {
    rooms.get(step.world)?.disconnect(readPlayerId(player));
}

export const markets = definePlugin(() => ({
    name: "markets",
    options: { home: 8 },
    commands: {
        holdUpgrade: defineCommand(
            { upgrade: oneOf(Upgrade), level: integer(1, 4), held: boolean() },
            {
                refusals: Object.values(UpgradeRefusal),
                perSecond: 16,
                burst: 8,
            },
        ),
    },
    // A drop and a return can both arrive before the next market step.
    onPlayerDisconnect: disconnect,
    onPlayerLeave: disconnect,
    systems: [
        defineSystem({
            name: "trade",
            answers: ["holdUpgrade"],
            phase: Phase.Rules,
            description:
                "Transfers goods and coins at the working face of each market fixture.",
            run: trade,
        }),
    ],
}))();
