import {
    CommandStatus,
    readLocalPlayer,
    sendCommand,
    type PayloadOf,
    type SendCommandArguments,
    type SettledCommandResult,
    type World,
} from "@spawnite/engine/core";
import { readPlayerCourt, sharedCourt } from "../arena/courts";
import { findPracticeActivity, readActivityStamp } from "./activity";
import { DrillRefusal, drills } from "./drills";

//  The page's side of the stale-command fence. An entry from the shared
//  court moves the sender to a court with a new identity. A picker press
//  made while the entry is in flight means to follow it, so the page holds
//  it until the entry is answered and stamps it then. Every other press is
//  stamped when it is made, so one meant for the court being left is
//  refused there rather than landing on the new court.

/** A practice command that carries the court's stamp. */
type CourtCommand = (typeof drills.commands)[keyof typeof drills.commands];

/** A court command's payload, less the stamp the sender adds. */
export type UnstampedPayload<Handle extends CourtCommand> = Omit<
    PayloadOf<Handle>,
    "expectedActivityId"
>;

/** The picker's keys, whose send from the shared court may open a court
 *  of the sender's own. */
const entryKeys: ReadonlySet<string> = new Set([
    "startDrill",
    "nextDrill",
    "previousDrill",
    "startLesson",
    "startFlightCourse",
]);

/** How the entry a held press waits behind was answered. */
enum EntryOutcome {
    Accepted = "accepted",
    Refused = "refused",
    Unknown = "unknown",
}

interface PageSends {
    isEntryInFlight: boolean;
    held: ((outcome: EntryOutcome) => void)[];
}

const sendsByWorld = new WeakMap<World, PageSends>();

function readPageSends(world: World): PageSends {
    let sends = sendsByWorld.get(world);
    if (!sends) {
        sends = { isEntryInFlight: false, held: [] };
        sendsByWorld.set(world, sends);
    }
    return sends;
}

/** Sends `command` stamped with the court the page holds now. A picker
 *  press made while this page's own entry is in flight is held, in the
 *  order pressed, until the entry is answered. It then follows an
 *  accepted entry with the new court's stamp, goes with the stamp it was
 *  pressed under after a refused one, and is not sent after an unknown
 *  one, whose court the page cannot tell. A page that holds no practice
 *  record sends nothing and answers `no-record`, since it has no stamp to
 *  send. */
export function sendCourtCommand<Handle extends CourtCommand>(
    world: World,
    command: Handle,
    payload: UnstampedPayload<Handle>,
): Promise<SettledCommandResult<Handle>> {
    const sends = readPageSends(world);
    if (!sends.isEntryInFlight || !entryKeys.has(command.key))
        return sendNow(world, sends, { command, payload });
    const pressedUnder = readActivityStamp(world);
    return new Promise((resolve) =>
        sends.held.push((outcome) =>
            resolve(
                outcome === EntryOutcome.Unknown
                    ? answerUnsent(payload, null)
                    : sendNow(world, sends, {
                          command,
                          payload,
                          stamp:
                              outcome === EntryOutcome.Refused
                                  ? pressedUnder
                                  : undefined,
                      }),
            ),
        ),
    );
}

/** The answer to a press the page never sent, with request id 0, which no
 *  sent command carries: refused `reason`, or unknown where it is null. */
function answerUnsent<Handle extends CourtCommand>(
    payload: UnstampedPayload<Handle>,
    reason: DrillRefusal | null,
): Promise<SettledCommandResult<Handle>> {
    //  The result's reason is typed per handle, and every court command
    //  declares every drill refusal, which the checker cannot see through
    //  the generic handle, so the cast goes through unknown.
    return Promise.resolve(
        (reason === null
            ? { status: CommandStatus.Unknown, requestId: 0, payload }
            : {
                  status: CommandStatus.Refused,
                  reason,
                  isPredicted: false,
                  requestId: 0,
                  payload,
              }) as unknown as SettledCommandResult<Handle>,
    );
}

/** What `sendNow` sends: a command, its payload, and the stamp to send it
 *  with, the court's current one where it is left out. */
interface CourtSend<Handle extends CourtCommand> {
    command: Handle;
    payload: UnstampedPayload<Handle>;
    stamp?: ReturnType<typeof readActivityStamp>;
}

/** The outcome a held press reads from its entry's result. */
function readEntryOutcome(status: CommandStatus): EntryOutcome {
    if (status === CommandStatus.Accepted) return EntryOutcome.Accepted;
    if (status === CommandStatus.Refused) return EntryOutcome.Refused;
    return EntryOutcome.Unknown;
}

function sendNow<Handle extends CourtCommand>(
    world: World,
    sends: PageSends,
    { command, payload, stamp }: CourtSend<Handle>,
): Promise<SettledCommandResult<Handle>> {
    if (!findPracticeActivity(world))
        return answerUnsent(payload, DrillRefusal.NoRecord);
    const local = readLocalPlayer(world);
    const isEntry =
        entryKeys.has(command.key) &&
        local !== undefined &&
        readPlayerCourt(local).court === sharedCourt;
    //  The payload with its stamp is the command's own payload: the cast
    //  only joins the two halves the type split.
    const stamped = {
        ...payload,
        ...(stamp ?? readActivityStamp(world)),
    } as PayloadOf<Handle>;
    //  No court command acts through an entity, so none takes the options
    //  argument. The checker cannot settle that conditional type on a
    //  generic handle, so the cast goes through unknown.
    const sent = sendCommand(
        world,
        command,
        stamped,
        ...([] as unknown as SendCommandArguments<Handle>),
    );
    if (!isEntry) return sent;
    sends.isEntryInFlight = true;
    const release = (outcome: EntryOutcome) => {
        sends.isEntryInFlight = false;
        while (!sends.isEntryInFlight) {
            const next = sends.held.shift();
            if (!next) break;
            next(outcome);
        }
    };
    return sent.then(
        (result) => {
            release(readEntryOutcome(result.status));
            return result;
        },
        (error: unknown) => {
            release(EntryOutcome.Unknown);
            throw error;
        },
    );
}

/** Leaves the page's own court for the shared one. A leave refused
 *  `stale-activity` is sent once more with the identity the page reads
 *  then, only while the player's court and its kind are as they were at
 *  the press, so a retry never ends an activity begun since. */
export async function sendLeavePrivateCourt(
    world: World,
): Promise<SettledCommandResult<typeof drills.commands.leavePrivateCourt>> {
    const pressedOn = readLocalCourt(world);
    const first = await sendCourtCommand(
        world,
        drills.commands.leavePrivateCourt,
        {},
    );
    if (
        first.status !== CommandStatus.Refused ||
        first.reason !== DrillRefusal.StaleActivity
    )
        return first;
    const now = readLocalCourt(world);
    if (
        !pressedOn ||
        !now ||
        now.court !== pressedOn.court ||
        now.kind !== pressedOn.kind
    )
        return first;
    return sendCourtCommand(world, drills.commands.leavePrivateCourt, {});
}

/** The local player's court and its kind, copied out, or null. */
function readLocalCourt(world: World) {
    const local = readLocalPlayer(world);
    if (!local) return null;
    const { court, kind } = readPlayerCourt(local);
    return { court, kind };
}
