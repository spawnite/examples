import {
    defineBehaviour,
    Entity,
    RunContext,
    useBehaviour,
    type ColliderDeclaration,
    type Position,
} from "@spawnite/engine";
import { behaviours } from "@spawnite/engine/behaviours";
import { countItem, inventory, removeItem } from "@spawnite/engine/inventory";
import {
    addCoins,
    anchorIfPresent,
    createQuery,
    defineCommand,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    entity as entityField,
    findCharacter,
    findWalletHolder,
    integer,
    InteractedEvent,
    Phase,
    randomInt,
    readCommands,
    readEach,
    readEvents,
    readGameSeconds,
    readSecondsSince,
    setTrait,
    TransformTrait,
    turnTo,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity as EntityHandle,
    type EntityAuthority,
    type World,
} from "@spawnite/engine/core";
import type { ReactNode } from "react";
import { FieldAct, playAct } from "../characters";
import { sleeps } from "../sleep";
import { requireElapsedSeconds, readSleptSeconds } from "./waits";

//  A board of requests villagers pin, each for so many items, which the
//  player fills from the bag for coins and reputation, as Hay Day's order
//  board and Stardew Valley's Help Wanted board do. Hay Day shows nine
//  orders, each with a visitor's face, the goods with what the barn holds
//  beside each, and the coins and experience it pays; a filled or binned
//  order's slot waits before the next truck comes. Stardew pins one
//  request a day, for one item. Here a board holds a few at once, one
//  press or a key fills one whole or not at all, and an emptied slot
//  waits its seconds before a new request pins.

/** One request a villager pins: who asks, the items by name and how many
 *  of each, and what filling it pays. */
export interface VillagerRequest {
    /** The request's name, which the board's slots and the save keep. */
    name: string;
    /** The villager who asks, by the name the card shows. */
    giver: string;
    items: Readonly<Record<string, number>>;
    coins: number;
    reputation: number;
}

/** One place on a board: the request pinned there, by its name, or none
 *  while it waits from `waitStartAtSeconds` of game time for the next. */
export interface RequestSlot {
    request: string | null;
    waitStartAtSeconds: number | null;
}

/** A board's slots, and the reputation its filled requests earned. A new
 *  board's slots are empty, and its first step pins a request in each. */
export const RequestBoardTrait = defineTrait("requestBoard", {
    slots: () => [] as RequestSlot[],
    reputation: 0,
});

/** A request pinned in a board's slot. */
export const RequestPostedEvent = defineEvent("requestPosted", () => ({
    slot: 0,
    request: "",
}));

/** A request a press filled: who pressed, the slot, the request, and the
 *  coins and reputation it paid. */
export const RequestFilledEvent = defineEvent(
    "requestFilled",
    () => ({
        by: null as EntityHandle | null,
        slot: 0,
        request: "",
        coins: 0,
        reputation: 0,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A request a player took down unfilled, and its slot. */
export const RequestDiscardedEvent = defineEvent(
    "requestDiscarded",
    () => ({ by: null as EntityHandle | null, slot: 0, request: "" }),
    { entities: { by: WhenAbsent.Null } },
);

/** What `character` lacks of `request`'s items, by item name, or null
 *  where its bag holds them all. A read, for a page's card as for the
 *  step. */
export function findRequestShortfall(
    character: EntityHandle,
    { items }: Pick<VillagerRequest, "items">,
) {
    let shortfall: Record<string, number> | null = null;
    for (const [item, count] of Object.entries(items)) {
        const lacks = count - countItem(character, item);
        if (lacks > 0) (shortfall ??= {})[item] = lacks;
    }
    return shortfall;
}

/** The seconds `slot` of `board` still waits before a request pins, or
 *  null where one is pinned. */
export function readSlotSecondsLeft(
    world: World,
    { waitStartAtSeconds }: RequestSlot,
    waitSeconds: number,
) {
    if (waitStartAtSeconds === null) return null;
    const waited = readSecondsSince(world, waitStartAtSeconds);
    return Math.max(0, waitSeconds - waited);
}

/** Runs the wait of each empty slot on `board` by `elapsedSeconds`, as a
 *  night slept or the hours a game stood closed pass it; a pinned request
 *  stays. A slot they carry past its wait pins one request on the board's
 *  next post, however far past, in the same step where the call comes
 *  before `requestBoards.systems.postRequests`. A board has no machine, so
 *  no hold stands over it. `requestBoards` calls it on every board through
 *  each night `sleeps` passes; a game that runs its own nights omits
 *  `requestBoards.systems.advanceThroughNight` and calls it itself, never
 *  both. Throws, writing nothing, on seconds that are negative or not
 *  finite. */
export function advanceRequestBoard(
    writer: EntityAuthority,
    board: EntityHandle,
    elapsedSeconds: number,
) {
    requireElapsedSeconds("advanceRequestBoard", elapsedSeconds);
    const slots = board.get(RequestBoardTrait)?.slots;
    if (
        elapsedSeconds === 0 ||
        !slots?.some(({ waitStartAtSeconds }) => waitStartAtSeconds !== null)
    )
        return;
    setTrait(writer, board, RequestBoardTrait, {
        slots: slots.map((slot) =>
            slot.waitStartAtSeconds === null
                ? slot
                : {
                      ...slot,
                      waitStartAtSeconds:
                          slot.waitStartAtSeconds - elapsedSeconds,
                  },
        ),
    });
}

/** What `requestBoards` takes. */
export interface RequestBoardsOptions {
    /** Every request a villager may pin, which a slot draws from. A slot
     *  that finds none free, as when the list is shorter than the slots,
     *  waits again.
     *  @defaultValue `[]` */
    requests?: readonly VillagerRequest[];
    /** The requests a board holds at once.
     *  @defaultValue `3` */
    slots?: number;
    /** Seconds an emptied slot waits before a new request pins.
     *  @defaultValue `60` */
    waitSeconds?: number;
    /** Whether `request` may pin now, such as one for bread only once
     *  the bakery stands, read as a slot draws.
     *  @defaultValue every request may pin */
    canPin?: (world: World, request: VillagerRequest) => boolean;
    /** Metres between the character and the board a fill or a discard
     *  reaches.
     *  @defaultValue `3` */
    reach?: number;
}

/** The most slots a board holds, which a command's slot stays under. */
const mostSlots = 8;

/** The board's commands: fill a slot's request, or take it down. */
const slotCommand = {
    board: entityField(),
    slot: integer(0, mostSlots - 1),
};
const slotRefusals = [
    "no-character",
    "out-of-reach",
    "no-request",
    "short",
] as const;

/** A board of requests villagers pin for so many items each, which a
 *  player fills from the bag for coins and reputation: a press fills the
 *  first the bag covers, a command fills or takes down one by its slot,
 *  and an emptied slot pins a new request after its seconds. */
export const requestBoards = definePlugin(
    ({
        requests = [],
        slots: slotCount = 3,
        waitSeconds = 60,
        canPin = () => true,
        reach = 3,
    }: RequestBoardsOptions = {}) => {
        if (slotCount < 1 || slotCount > mostSlots)
            throw new Error(
                `requestBoards: slots ${slotCount} is out of range: give 1 to ${mostSlots}.`,
            );
        const byName = new Map(
            requests.map((request) => [request.name, request]),
        );
        const boards = createQuery(RequestBoardTrait);

        /** A request none of `slots` holds that may pin now, drawn at
         *  random, or null where none may. */
        function drawRequest(
            step: AuthoritativeStep,
            slots: readonly RequestSlot[],
        ) {
            const free = requests.filter(
                (candidate) =>
                    !slots.some(({ request }) => request === candidate.name) &&
                    canPin(step.world, candidate),
            );
            return free[randomInt(step, 0, free.length - 1)]?.name ?? null;
        }

        /** Whether `slot` is empty and has waited its seconds. */
        const isDue = (world: World, slot: RequestSlot) =>
            slot.request === null &&
            (readSlotSecondsLeft(world, slot, waitSeconds) ?? 0) <= 0;

        /** Whether `slots` lacks one or holds one due a new request. */
        function isPostDue(world: World, slots: readonly RequestSlot[]) {
            if (slots.length < slotCount) return true;
            for (const slot of slots) if (isDue(world, slot)) return true;
            return false;
        }

        /** Pins a request in each slot that has none and has waited its
         *  seconds, and in each slot a new board lacks. A step that pins
         *  nothing makes nothing. */
        function postRequests(step: AuthoritativeStep) {
            readEach(step.world, boards, (records, board) => {
                const [record] = records;
                if (!isPostDue(step.world, record.slots)) return;
                const slots = record.slots.slice(0, slotCount);
                const posted: number[] = [];
                for (let index = 0; index < slotCount; index += 1) {
                    const slot = slots[index];
                    if (slot && !isDue(step.world, slot)) continue;
                    const request = drawRequest(step, slots);
                    slots[index] = {
                        request,
                        waitStartAtSeconds:
                            request === null ? readGameSeconds(step) : null,
                    };
                    if (request !== null) posted.push(index);
                }
                setTrait(step, board, RequestBoardTrait, { slots });
                for (const index of posted)
                    emitEvent(
                        step,
                        RequestPostedEvent,
                        { slot: index, request: slots[index]?.request ?? "" },
                        { entity: board },
                    );
            });
        }

        /** Whether `character` stands within reach of `board`. */
        function isInReach(character: EntityHandle, board: EntityHandle) {
            const at = character.get(TransformTrait)?.position;
            const boardAt = board.get(TransformTrait)?.position;
            return !!at && !!boardAt && at.distanceTo(boardAt) <= reach;
        }

        /** Empties `slot` of `board`, starting its wait. */
        function emptySlot(
            step: AuthoritativeStep,
            board: EntityHandle,
            slot: number,
        ) {
            const record = board.get(RequestBoardTrait);
            if (!record) return;
            const slots = record.slots.slice();
            slots[slot] = {
                request: null,
                waitStartAtSeconds: readGameSeconds(step),
            };
            setTrait(step, board, RequestBoardTrait, { slots });
        }

        /** Fills `slot`'s request from `character`'s bag, whole or not at
         *  all, paying its coins into the player's wallet and its
         *  reputation onto the board; the refusal where it cannot. */
        function fillRequest(
            step: AuthoritativeStep,
            board: EntityHandle,
            character: EntityHandle,
            slot: number,
        ) {
            const record = board.get(RequestBoardTrait);
            const name = record?.slots[slot]?.request;
            const request = name ? byName.get(name) : undefined;
            if (!record || !request) return "no-request";
            if (findRequestShortfall(character, request)) return "short";
            for (const [item, count] of Object.entries(request.items))
                removeItem(step, character, { item, count });
            //  The goods go over by hand, as the card comes off its pin.
            const boardAt = board.get(TransformTrait)?.position;
            if (boardAt) turnTo(step, character, boardAt, { seconds: 0 });
            playAct(step, character, FieldAct.HandOver);
            addCoins(
                step,
                findWalletHolder(step.world, character),
                request.coins,
            );
            setTrait(step, board, RequestBoardTrait, {
                reputation: record.reputation + request.reputation,
            });
            emptySlot(step, board, slot);
            emitEvent(
                step,
                RequestFilledEvent,
                {
                    by: character,
                    slot,
                    request: request.name,
                    coins: request.coins,
                    reputation: request.reputation,
                },
                { entity: board },
            );
            return null;
        }

        /** Answers each fill and each take-down by its slot. */
        function takeRequestCommands(step: AuthoritativeStep) {
            for (const command of readCommands(
                step,
                requestBoards.commands.fillRequest,
            )) {
                const { board, slot } = command.payload;
                const character = findCharacter(step.world, command.player);
                const refusal = !character
                    ? "no-character"
                    : !isInReach(character, board)
                      ? "out-of-reach"
                      : fillRequest(step, board, character, slot);
                if (refusal) command.refuse(refusal);
                else command.accept();
            }
            for (const command of readCommands(
                step,
                requestBoards.commands.discardRequest,
            )) {
                const { board, slot } = command.payload;
                const character = findCharacter(step.world, command.player);
                const name = board.get(RequestBoardTrait)?.slots[slot]?.request;
                if (!character) command.refuse("no-character");
                else if (!isInReach(character, board))
                    command.refuse("out-of-reach");
                else if (!name) command.refuse("no-request");
                else {
                    emptySlot(step, board, slot);
                    emitEvent(
                        step,
                        RequestDiscardedEvent,
                        { by: character, slot, request: name },
                        { entity: board },
                    );
                    command.accept();
                }
            }
        }

        const posting = defineSystem({
            name: "postRequests",
            phase: Phase.Rules,
            description:
                "Pins a request in each board slot that is empty and has waited its seconds.",
            run: postRequests,
        });

        /** Runs every board's empty slots on through the nights slept
         *  since the last step. */
        function advanceBoardsThroughNight(step: AuthoritativeStep) {
            const seconds = readSleptSeconds(step);
            if (seconds > 0)
                readEach(step.world, boards, (_, board) =>
                    advanceRequestBoard(step, board, seconds),
                );
        }

        /** A press on a board fills the first request the presser's bag
         *  covers; a press that covers none changes nothing. */
        function takeBoardPresses(step: AuthoritativeStep) {
            for (const { entity, record } of readEvents(
                step,
                InteractedEvent,
            )) {
                const presser = record.by;
                const board = entity?.get(RequestBoardTrait);
                if (!entity || !presser || !board) continue;
                const slot = board.slots.findIndex(({ request }) => {
                    const found = request ? byName.get(request) : undefined;
                    return !!found && !findRequestShortfall(presser, found);
                });
                if (slot >= 0) fillRequest(step, entity, presser, slot);
            }
        }

        return {
            name: "request-boards",
            description:
                "Boards of requests villagers pin for items, which a player fills from the bag for coins and reputation, each emptied slot pinning a new request after its seconds.",
            //  As the dump and the inspector show them, one row a request.
            options: requests.map(
                ({ name, giver, items, coins, reputation }) => ({
                    name,
                    giver,
                    items: Object.entries(items)
                        .map(([item, count]) => `${count} ${item}`)
                        .join(", "),
                    coins,
                    reputation,
                }),
            ),
            requires: [behaviours, inventory],
            commands: {
                /** Fills a slot's request from the sender's bag. */
                fillRequest: defineCommand(slotCommand, {
                    refusals: slotRefusals,
                    perSecond: 8,
                    burst: 8,
                }),
                /** Takes a slot's request down unfilled. */
                discardRequest: defineCommand(slotCommand, {
                    refusals: slotRefusals,
                    perSecond: 8,
                    burst: 8,
                }),
            },
            systems: [
                posting,
                defineSystem({
                    name: "advanceThroughNight",
                    phase: Phase.Rules,
                    description:
                        "Runs each board's empty slots on by the seconds each night slept skipped, before the boards post, so a slot the night made due pins that step.",
                    after: [anchorIfPresent(sleeps.systems.stepSleep)],
                    before: [posting],
                    run: advanceBoardsThroughNight,
                }),
                defineSystem({
                    name: "takeRequestCommands",
                    phase: Phase.Rules,
                    description:
                        "Fills or takes down each request a player names by its slot.",
                    answers: ["fillRequest", "discardRequest"],
                    run: takeRequestCommands,
                }),
                defineSystem({
                    name: "takeBoardPresses",
                    phase: Phase.Rules,
                    description:
                        "Fills the first request each pressed board's presser covers.",
                    run: takeBoardPresses,
                }),
            ],
        };
    },
);

export const RequestBoardBehaviour = defineBehaviour({
    name: "requestBoard",
    trait: RequestBoardTrait,
    plugin: requestBoards().name,
    runsOn: RunContext.Server,
    description:
        "A board of villagers' requests a press fills from the bag for coins and reputation.",
});

/** What `RequestBoard` takes. */
export interface RequestBoardProps {
    /** The board's foot: the entity's place, which its save and its
     *  flights go by. */
    position: Position;
    /** Its walls, about `position`. */
    collider?: ColliderDeclaration;
    /** Its prompt, its look and its cards, about `position`, which read
     *  `RequestBoardTrait` from `useEntity`. */
    children?: ReactNode;
}

function RequestBoardPart({ children }: Pick<RequestBoardProps, "children">) {
    const isAccepted = useBehaviour(RequestBoardBehaviour, {});
    return isAccepted ? children : null;
}

/** A request board: its entity and its walls, about its children. A
 *  scene that places one lists `requestBoards({ requests, waitSeconds })`
 *  among its plugins, and gives it an `Interact` among its children, as
 *  a press fills the first request the bag covers. */
export function RequestBoard({
    position,
    collider,
    children,
}: RequestBoardProps) {
    return (
        <Entity
            name="request board"
            position={position}
            {...(collider && { collider })}
        >
            <RequestBoardPart>{children}</RequestBoardPart>
        </Entity>
    );
}
