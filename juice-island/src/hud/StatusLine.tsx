import {
    Panel,
    readTrait,
    Slot,
    Text,
    useQueryFirst,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { BoatState } from "../dock/boat";
import { readGoalProgress } from "../juice/chain";
import { LevelGoal } from "../land/levels";
import { readHelpers, readJuicery } from "../juice/stations";
import {
    IslandWorkerTrait,
    HeldToolTrait,
    OrderKind,
    readChoreBit,
    teachableChores,
    type IslandTool,
    type TeachableChore,
} from "../workers/helpers";
import { toolNames } from "../scenes/ToolRack";
import { describeLoadedBoat, readBoatOrder } from "./BoatOrderCard";
import { ChooseBoat } from "./OrderChips";
import { useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { readRushView } from "./RushCard";
import { toastSeconds } from "./useFreshLogLines";

//  The island's status as one line that comes as it changes and goes three
//  seconds later, under the goal line, rather than a stack that stands:
//  the boat's load, a rush's customers served and the rack's tool lent or
//  back, and each chore the workers first take over on their own. The
//  workers' jobs change every few seconds as chores move them, so they
//  show on request alone, in the boat order's sheet.

/** What the line reads, each as words a change compares, or null where
 *  it has none: the moored boat's load "3/4", the rush's "2/6", the
 *  tool the workers hold, and the bits of the chores they took over. */
export interface StatusReads {
    boat: string | null;
    loaded?: string;
    sailed?: number;
    departure?: string;
    canChoose?: boolean;
    rush: string | null;
    tool: IslandTool | null;
    takenOver: number;
    workers?: number;
}

/** What the workers do of each chore, which the line names as they take
 *  it over and so brings the word "workers" to a player who taught it. */
const takeoverPhrases: Record<TeachableChore, string> = {
    [OrderKind.Pick]: "pick the trees",
    [OrderKind.Hold]: "hold the handles",
    [OrderKind.Carry]: "carry bottles to the counter",
    [OrderKind.Load]: "load the boat",
};

const firstJobs: Record<TeachableChore, string> = {
    [OrderKind.Pick]: "picking fruit",
    [OrderKind.Hold]: "holding the handle",
    [OrderKind.Carry]: "selling bottles",
    [OrderKind.Load]: "loading the boat",
};

/** The line a change shows: its picture under `assets/ui` and its words. */
export interface StatusChange {
    picture: string;
    line: string;
    /** Whether the line holds its three seconds against a later change: a
     *  takeover, which is named once, against a boat or a rush that comes
     *  again. */
    isHeld?: boolean;
    canChoose?: boolean;
}

/** The line for the change from `before` to `after`, or null for none: a
 *  read that went away without a result is no news. */
export function describeStatusChange(
    before: StatusReads,
    after: StatusReads,
): StatusChange | null {
    //  First, since a takeover is named once and a boat or a rush comes
    //  again; every chore taken over in one update is named together.
    const taken = teachableChores.filter(
        (chore) =>
            (after.takenOver & ~before.takenOver & readChoreBit(chore)) !== 0,
    );
    if (after.workers === 1 && before.takenOver === 0 && taken.length === 1)
        return {
            picture: "island-worker",
            line: `Worker 1 is ${firstJobs[taken[0]]}`,
            isHeld: true,
        };
    if (taken.length > 0)
        return {
            picture: "island-worker",
            line: `Workers ${taken.map((chore) => takeoverPhrases[chore]).join(" and ")} now`,
            isHeld: true,
        };
    if (
        before.sailed !== undefined &&
        after.sailed !== before.sailed &&
        after.departure
    )
        return {
            picture: "boat",
            line: after.departure,
            isHeld: true,
            canChoose: after.canChoose,
        };
    if (after.loaded && after.loaded !== before.loaded)
        return { picture: "boat", line: after.loaded };
    if (after.boat !== null && after.boat !== before.boat)
        return { picture: "boat", line: `Boat ${after.boat}` };
    if (after.rush !== null && after.rush !== before.rush)
        return { picture: "juice-bottle", line: `Rush ${after.rush}` };
    if (after.tool !== before.tool) {
        const tool = after.tool ?? before.tool;
        if (tool === null) return null;
        return {
            picture: "island-worker",
            line: after.tool
                ? `${toolNames[tool]} lent to the workers`
                : `${toolNames[tool]} back on the rack`,
        };
    }
    return null;
}

/** The reads as one string, so the HUD draws again only as one changes. */
function readStatus(world: World, worker: ReturnType<typeof useQueryFirst>) {
    const order = readBoatOrder(world);
    const rush = readRushView(world);
    const sum = (counts: readonly number[]) =>
        counts.reduce((total, count) => total + count, 0);
    const goal = readGoalProgress(readJuicery(world));
    const progress =
        goal?.kind === LevelGoal.BoatsLoaded
            ? `${goal.done}/${goal.count} boats`
            : "Boat sailed";
    const helpers = readHelpers(world);
    const reads: StatusReads = {
        sailed: order?.sailed,
        canChoose: !!order?.chosen,
        loaded: order?.isFull ? describeLoadedBoat(order.bonus) : undefined,
        departure:
            order?.state === BoatState.Away
                ? order.departureBonus
                    ? `${progress} · +${order.departureBonus}`
                    : "Boat sailed"
                : undefined,
        boat:
            order?.state === BoatState.Moored
                ? `${sum(order.rows.map((row) => row.loaded))}/${sum(order.rows.map((row) => row.asked))}`
                : null,
        rush: rush && `${rush.served}/${rush.customers}`,
        tool: (worker && readTrait(worker, HeldToolTrait)?.tool) ?? null,
        takenOver: helpers?.takenOverChores ?? 0,
        workers: helpers?.workers ?? 0,
    };
    return JSON.stringify(reads);
}

interface StatusLineProps {
    isLoadShown?: boolean;
}

export function StatusLine({ isLoadShown }: StatusLineProps) {
    const openOffers = useHud((state) => state.openOffers);
    const worker = useQueryFirst(IslandWorkerTrait);
    const status = useWorldRead((world) => readStatus(world, worker));
    //  What the player found, so a state already on shows nothing.
    const seenRef = useRef<string | null>(null);
    //  The line shown first, then each takeover waiting its turn: a
    //  takeover is named once, so it waits rather than being replaced.
    const [lines, setLines] = useState<readonly StatusChange[]>([]);
    const shown = lines[0] ?? null;
    useEffect(() => {
        const seen = seenRef.current;
        seenRef.current = status;
        if (seen === null) return;
        const after: StatusReads = JSON.parse(status);
        // The goal already shows the loaded bottles and pending bonus.
        // Keep the message for the actual payment when the boat leaves.
        if (isLoadShown) {
            after.boat = null;
            after.loaded = undefined;
        }
        const change = describeStatusChange(
            JSON.parse(seen) as StatusReads,
            after,
        );
        if (!change) return;
        setLines((before) => {
            if (change.isHeld)
                return [...before.filter((line) => line.isHeld), change];
            return before[0]?.isHeld ? before : [change];
        });
    }, [status, isLoadShown]);
    //  The shown line's own clock, so a read that goes away under it, such
    //  as the boat sailing, never holds it on screen.
    useEffect(() => {
        if (!shown) return;
        const timer = setTimeout(
            () => setLines((before) => before.slice(1)),
            toastSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [shown]);
    if (!shown) return null;
    return (
        <Panel slot={Slot.Top} order={3} className="island-hud items-center">
            <LazyMotion features={domAnimation}>
                {/*  Grows from its top edge, as the goal line does. */}
                <m.output
                    key={shown.line}
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 22 }}
                    style={{ transformOrigin: "top center" }}
                    className="island-parchment island-ink flex items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-[0.95em]"
                >
                    <IslandPicture
                        picture={shown.picture}
                        label=""
                        className="size-[1.6em] shrink-0"
                    />
                    <Text as="span" tabular>
                        {shown.line}
                    </Text>
                    {shown.canChoose && <ChooseBoat onChoose={openOffers} />}
                </m.output>
            </LazyMotion>
        </Panel>
    );
}
