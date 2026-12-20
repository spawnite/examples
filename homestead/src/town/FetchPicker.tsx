import {
    OpenPlayerRecordRefusal,
    PlayerRecordCommitOutcome,
    Text,
    useWorld,
    type World,
} from "@spawnite/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { DoorRefusal } from "../farm/townDoor";
import { fetchFromFarm, openFarm, type OpenedFarm } from "./farmFetch";
import { FootSheet, SheetTitle } from "./FootSheet";
import { PackPicker, PackStage } from "./PackPicker";
import type { TradeStock } from "./trade";

//  The town bag's fetch from the farm: the door's picker, headed for the
//  town, over the farm's bag a page session opened for it alone. The
//  session lives only while the picker shows.

/** Whether the picker shows. */
const useFetch = create<{ isOpen: boolean }>()(() => ({ isOpen: false }));

/** Opens the fetch from the farm, from the town bag's menu. */
export const openFetch = () => useFetch.setState({ isOpen: true });
/** Whether the fetch's picker shows. A hook. */
export const useIsFetchOpen = () => useFetch((state) => state.isOpen);
/** Closes the fetch, letting the farm go. */
export const closeFetch = () => useFetch.setState({ isOpen: false });

const title = "Fetch from the farm";
const closedLine = "Your farm couldn't open here. Go home to fetch.";
const busyLine = "Too many trips just now. Try again later.";
const roadClosedLine = "The road to town is closed. Try again.";

/** What each refusal of the open reads. */
export const openLines: Record<OpenPlayerRecordRefusal, string> = {
    [OpenPlayerRecordRefusal.HeldInAnotherTab]: "",
    [OpenPlayerRecordRefusal.UnsavedPlay]:
        "Your farm has play that isn't saved. Go home to save it.",
    [OpenPlayerRecordRefusal.Guest]: "Sign in to fetch from your farm.",
    [OpenPlayerRecordRefusal.LettingGo]:
        "Your farm is still closing. Try again in a moment.",
    [OpenPlayerRecordRefusal.Busy]: busyLine,
    [OpenPlayerRecordRefusal.RestoreFailed]: closedLine,
    [OpenPlayerRecordRefusal.HeldHere]: closedLine,
    [OpenPlayerRecordRefusal.Unknown]: closedLine,
};

/** What each commit that stored nothing reads. */
export const commitLines: Record<PlayerRecordCommitOutcome, string> = {
    [PlayerRecordCommitOutcome.Stored]: "",
    [PlayerRecordCommitOutcome.NotSent]: roadClosedLine,
    [PlayerRecordCommitOutcome.Busy]: busyLine,
    [PlayerRecordCommitOutcome.Refused]: roadClosedLine,
    [PlayerRecordCommitOutcome.Unresolved]:
        "No answer yet. Your goods reach town or stay on the farm.",
};

/** What a door refusal reads, where the commit sent nothing. */
const pickLines: Partial<Record<DoorRefusal, string>> = {
    [DoorRefusal.GoodsGone]: "Your bag no longer holds that",
};

/** Where the fetch stands. */
export enum FetchStage {
    /** The farm's record opens, behind the farm's last save. */
    Opening = "opening",
    /** Another tab holds the farm: the player says whether to take it. */
    Asking = "asking",
    /** The open or the commit failed, and the line says why. */
    Failed = "failed",
    /** The player picks. */
    Packing = "packing",
    /** The pick is on its way. */
    Sending = "sending",
}

const emptyStock: TradeStock = { goods: [], coins: 0 };

/** What `openFarm` answers. */
type FarmOpen = Awaited<ReturnType<typeof openFarm>>;

/** One open of the farm: the open under way, and the farm once it opened,
 *  so a cancel withdraws the one and lets the other go. */
interface FarmSession {
    abort: AbortController;
    opening: Promise<FarmOpen>;
    farm: OpenedFarm | null;
}

/** The last session's release, under way. The app counts a record's ask
 *  until it answers the release, so an open waits for it rather than
 *  read the farm as held here. */
let releasing: Promise<unknown> = Promise.resolve();

/** Lets `session`'s farm go, or the farm its open brings once it lands. */
function release(session: FarmSession) {
    session.abort.abort();
    const closing = session.farm
        ? session.farm.record.close()
        : session.opening.then(
              (opened) =>
                  typeof opened === "string"
                      ? undefined
                      : opened.record.close(),
              //  A withdrawn open rejects once the app let the farm go.
              () => undefined,
          );
    releasing = Promise.all([releasing, closing]).catch((error: unknown) =>
        console.error("The fetch could not let the farm go.", error),
    );
}

/** The fetch's session, one open of the farm at a time. */
function useFarmSession(world: World, isOpen: boolean) {
    const [stage, setStage] = useState(FetchStage.Opening);
    const [line, setLine] = useState<string | null>(null);
    const [farm, setFarm] = useState<OpenedFarm | null>(null);
    const sessionRef = useRef<FarmSession | null>(null);

    const letGo = useCallback(() => {
        const held = sessionRef.current;
        sessionRef.current = null;
        if (held) release(held);
        setFarm(null);
    }, []);

    const open = useCallback(
        (takeOver: boolean) => {
            letGo();
            const abort = new AbortController();
            const mine: FarmSession = {
                abort,
                opening: releasing.then(() =>
                    openFarm(world, { takeOver, signal: abort.signal }),
                ),
                farm: null,
            };
            sessionRef.current = mine;
            setStage(FetchStage.Opening);
            setLine(null);
            mine.opening.then(
                (opened) => {
                    //  A session let go releases what its open brings.
                    if (sessionRef.current !== mine) return;
                    if (typeof opened !== "string") {
                        mine.farm = opened;
                        setFarm(opened);
                        setStage(FetchStage.Packing);
                        return;
                    }
                    sessionRef.current = null;
                    if (opened === OpenPlayerRecordRefusal.HeldInAnotherTab) {
                        setStage(FetchStage.Asking);
                        return;
                    }
                    setLine(openLines[opened]);
                    setStage(FetchStage.Failed);
                },
                (error: unknown) => {
                    if (sessionRef.current !== mine) return;
                    sessionRef.current = null;
                    console.error("The fetch could not open the farm.", error);
                    setLine(closedLine);
                    setStage(FetchStage.Failed);
                },
            );
        },
        [letGo, world],
    );

    useEffect(() => {
        if (!isOpen) return;
        open(false);
        return letGo;
    }, [isOpen, open, letGo]);

    const send = (pick: TradeStock) => {
        const held = sessionRef.current;
        if (!held?.farm) return;
        setStage(FetchStage.Sending);
        setLine(null);
        fetchFromFarm(held.farm, pick)
            .then(
                ({ outcome, refusal }) => {
                    if (sessionRef.current !== held) return;
                    if (outcome === PlayerRecordCommitOutcome.Stored) {
                        closeFetch();
                        return;
                    }
                    setLine(
                        (refusal && pickLines[refusal]) || commitLines[outcome],
                    );
                    setStage(FetchStage.Failed);
                },
                (error: unknown) => {
                    console.error("The fetch's commit failed.", error);
                    if (sessionRef.current !== held) return;
                    setLine(roadClosedLine);
                    setStage(FetchStage.Failed);
                },
            )
            //  Any answer ends the session: the next fetch opens afresh. A
            //  session let go meanwhile was released then.
            .finally(() => {
                if (sessionRef.current === held) letGo();
            });
    };

    return { stage, line, farm, open, send };
}

/** The town's picker of what comes from the farm. A view. */
export function FetchPicker() {
    const world = useWorld();
    const isOpen = useFetch((state) => state.isOpen);
    const { stage, line, farm, open, send } = useFarmSession(world, isOpen);
    const [pack, setPack] = useState<TradeStock>(emptyStock);

    //  Everything starts packed, as at the farm's door.
    useEffect(() => setPack(farm?.stock ?? emptyStock), [farm]);

    if (!isOpen) return null;
    if (stage === FetchStage.Packing || stage === FetchStage.Sending)
        return (
            <PackPicker
                open
                title={title}
                bag={farm?.stock ?? emptyStock}
                pack={pack}
                onPackChange={setPack}
                stage={
                    stage === FetchStage.Sending
                        ? PackStage.Sending
                        : PackStage.Packing
                }
                goLabel="Fetch"
                onGo={() => send(pack)}
                onCancel={closeFetch}
            />
        );
    return (
        <FetchSheet
            stage={stage}
            line={line}
            onOpen={open}
            onCancel={closeFetch}
        />
    );
}

/** What `FetchSheet` takes. */
export interface FetchSheetProps {
    stage: FetchStage.Opening | FetchStage.Asking | FetchStage.Failed;
    /** Why the open or the commit failed. */
    line: string | null;
    /** Opens the farm again, taking it from another tab where `takeOver`. */
    onOpen: (takeOver: boolean) => void;
    onCancel: () => void;
}

/** The fetch's sheet while no pick shows: the farm opening, the ask to
 *  take it from another tab, or why it failed. */
export function FetchSheet({ stage, line, onOpen, onCancel }: FetchSheetProps) {
    const sheet = {
        [FetchStage.Opening]: {
            text: "Waiting for your farm to save",
            main: "Opening…",
            onMain: () => undefined,
        },
        [FetchStage.Asking]: {
            text: "Your farm is open in another tab",
            main: "Fetch from here",
            onMain: () => onOpen(true),
        },
        [FetchStage.Failed]: {
            text: null,
            main: "Try again",
            onMain: () => onOpen(false),
        },
    }[stage];
    return (
        <FootSheet
            open
            title={title}
            line={line}
            mainLabel={sheet.main}
            isMainDisabled={stage === FetchStage.Opening}
            onMain={sheet.onMain}
            onCancel={onCancel}
        >
            <SheetTitle>{title}</SheetTitle>
            {sheet.text && <Text className="text-[#fff1cf]">{sheet.text}</Text>}
        </FootSheet>
    );
}
