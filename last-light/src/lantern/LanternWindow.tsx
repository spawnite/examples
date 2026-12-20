import {
    Align,
    CommandStatus,
    engineActions,
    Gap,
    Heading,
    isMotionReduced,
    Justify,
    Modal,
    ModalVariant,
    formatHudLength,
    readBoundKeys,
    Row,
    sendCommand,
    Stack,
    takeCancel,
    takeInput,
    useSettings,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    CommandRefusal,
    commandRefusalLines,
    DownedTrait,
    readLocalCharacter,
    readLocalPlayer,
    readPlayerId,
    readPlayerName,
    readPlayers,
    readUnixSeconds,
    type Entity,
    type RefusalOf,
    type World,
} from "@spawnite/engine/core";
import {
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { EmberSource, readEmbers } from "../gathering/materials";
import { readPaidLine } from "../gathering/paidLine";
import { Material, type Materials } from "../gathering/resources";
import { GroupTrait } from "../group/group";
import { findBellWait } from "../night/admission";
import { findRunningSiege } from "../night/homeNight";
import { isNightOpen, readCardHelpers } from "../night/list";
import { night } from "../night/night.plugin";
import { PutRefusal } from "../night/setup";
import { QuietKey } from "../hud/Card";
import { openLadder } from "../hud/LadderScreen";
import { openMap } from "../map/MapScreen";
import type { NightPick } from "../night/ringing";
import { formatFuelLeft, readFeedLine, readLeavingLine } from "./fuelLines";
import {
    emberSeconds,
    FuelWarning,
    LanternTrait,
    readEmptyAtSeconds,
    readFillEmbers,
    readTankSeconds,
    readLanternLight,
} from "./lantern";
import { isWardNightCalled, lanterns } from "./lanterns.plugin";
import {
    isHelperOf,
    isHomeOf,
    readLanternWindow,
    readSpaceTaker,
    readWindowFacts,
    SpaceTaker,
    type LanternWindowState,
} from "./windowState";
import {
    dismissRefusalLines,
    feedRefusalLines,
    openNightRefusalLines,
    pickRefusalLines,
    putRefusalLines,
    startRefusalLines,
    stopWaitingRefusalLines,
    takeRefusalLines,
} from "./lines";
import { PackRows } from "./PackRows";
import { ReturnLine } from "../home/ReturnLine";
import { WindowBag } from "./WindowBag";
import { WindowLevel, type WindowFuel } from "./WindowLevel";
import { WindowPicker } from "./WindowPicker";
import { WindowTonight, type WindowHelper } from "./WindowTonight";

//  The home lantern's window, one view for every member: the bag, the next
//  level's needs and every player's spot, the night set up and its start.
//  It covers the play and holds the player's input, as the bag does, and
//  nothing in it starts a night on one press.

/** Seconds the start is held. */
export const startHoldSeconds = 1.5;

/** Seconds the window's plates take to fade as its night starts, from the
 *  hold's end, before the room answers, or from another member's start:
 *  the `.ll-lw-leaving` fade in `src/styles.css`. */
export const windowLeaveSeconds = 0.25;

/** Seconds the dimming takes to lift once the night's views have mounted
 *  under it: the `.ll-lw-curtain-lift` fade in `src/styles.css`. */
export const curtainLiftSeconds = 0.7;

/** Seconds the plates stay away after the room took a start that the page
 *  sees neither begin nor queue, before they come back. */
export const startSeenSeconds = 3;

/** Seconds a refusal's line stands. */
const lineSeconds = 4;

const startLines: Readonly<
    Record<RefusalOf<typeof night.commands.start>, string>
> = { ...commandRefusalLines, ...startRefusalLines };
const putLines: Readonly<
    Record<RefusalOf<typeof night.commands.putIn>, string>
> = { ...commandRefusalLines, ...putRefusalLines };
const takeLines: Readonly<
    Record<RefusalOf<typeof night.commands.takeBack>, string>
> = { ...commandRefusalLines, ...takeRefusalLines };
const pickLines: Readonly<
    Record<RefusalOf<typeof night.commands.pickNight>, string>
> = { ...commandRefusalLines, ...pickRefusalLines };
const dismissLines: Readonly<
    Record<RefusalOf<typeof night.commands.dismiss>, string>
> = { ...commandRefusalLines, ...dismissRefusalLines };
const openNightLines: Readonly<
    Record<RefusalOf<typeof night.commands.openNight>, string>
> = { ...commandRefusalLines, ...openNightRefusalLines };
const stopWaitingLines: Readonly<
    Record<RefusalOf<typeof night.commands.stopWaiting>, string>
> = { ...commandRefusalLines, ...stopWaitingRefusalLines };
const feedLines: Readonly<
    Record<RefusalOf<typeof lanterns.commands.feed>, string>
> = { ...commandRefusalLines, ...feedRefusalLines };

/** The keys that work a focused slider, which bring its ring back after a
 *  pointer's press. */
const focusKeys = new Set([
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "PageUp",
    "PageDown",
]);

/** What the amount picker asks for. */
enum AskKind {
    /** A material into the player's spot. */
    Put = "put",
    /** Embers into the lantern's fuel. */
    Feed = "feed",
}

type Ask =
    | { kind: AskKind.Put; material: Material; from: EmberSource }
    | { kind: AskKind.Feed; embers: number };

/** Where a put's embers come from, as the picker says it. */
const sourceNotes: Readonly<Record<EmberSource, string | null>> = {
    [EmberSource.Any]: "Carried first, then banked",
    [EmberSource.Carried]: "From your bag",
    [EmberSource.Banked]: "From Banked",
};

/** Two notes as one line, either left out where it is null. */
const joinNotes = (first: string | null, second: string | null) =>
    first && second ? `${first} · ${second}` : (first ?? second);

/** What the whole window shows. */
interface WindowView {
    state: LanternWindowState;
    held: Materials;
    /** The local player's embers, carried and banked, each its own. */
    embers: { carried: number; banked: number };
    isMember: boolean;
    isOpen: boolean;
    isFought: boolean;
    fuel: WindowFuel;
}

/** A tank's time left as the strip shows it, such as "1 day 6 h". */
export function formatTankLeft(seconds: number) {
    const hours = Math.floor(seconds / 3_600);
    const days = Math.floor(hours / 24);
    if (days === 0) return seconds <= 0 ? "Dark" : formatFuelLeft(seconds);
    const rest = hours % 24;
    return `${days} day${days === 1 ? "" : "s"}${rest > 0 ? ` ${rest} h` : ""}`;
}

/** The fuel strip of `lantern`, for a player who holds `embers`. */
function readFuel(
    world: World,
    lantern: Entity,
    embers: number,
): WindowFuel | null {
    const light = readLanternLight(world, lantern);
    const record = lantern.get(LanternTrait);
    if (!light || !record) return null;
    const tank = readTankSeconds(light.level);
    const emptyAt = readEmptyAtSeconds(record, readUnixSeconds(world));
    //  To the minute, so the strip draws again only as its words move.
    const left = Math.ceil(light.fuelSeconds / 60) * 60;
    const isNightCalled = isWardNightCalled(world, lantern);
    const fill = readFillEmbers(tank, light.fuelSeconds);
    const canFeed = isNightCalled ? 0 : Math.min(fill, embers);
    return {
        left: formatTankLeft(left),
        isLow: !light.isLit || light.warning !== FuelWarning.None,
        isLit: light.isLit,
        embers: left / emberSeconds,
        capacity: Math.ceil(tank / emberSeconds),
        //  The room refuses a feed from the start to the night's end.
        fill,
        //  To the minute as `left` is, so the burn does not draw the
        //  window again each step.
        roomSeconds: Math.max(tank - left, 0),
        canFeed,
        hours: emberSeconds / 3_600,
        leaving: light.isLit ? readLeavingLine(emptyAt) : "",
        feedLine: readFeedLine({
            fill,
            canFeed,
            isNightCalled,
            isHelper: false,
        }),
    };
}

/** What the window of `lantern` shows the local player, or null before the
 *  page holds it. */
function readView(world: World, lantern: Entity): WindowView | null {
    const facts = readWindowFacts(world, lantern);
    const group = lantern.get(LanternTrait)?.group?.get(GroupTrait);
    if (!facts || !group) return null;
    const fuel = readFuel(world, lantern, facts.held[Material.Ember] ?? 0);
    if (!fuel) return null;
    //  A helper reads the host's fuel and feeds none of it.
    if (facts.isHelper) {
        fuel.canFeed = 0;
        fuel.feedLine = readFeedLine({
            fill: fuel.fill,
            canFeed: 0,
            isNightCalled: false,
            isHelper: true,
        });
    }
    const player = readLocalPlayer(world);
    return {
        state: readLanternWindow(facts),
        held: { ...facts.held },
        embers: player ? readEmbers(world, player) : { carried: 0, banked: 0 },
        isMember: group.members.includes(facts.account),
        isOpen: isNightOpen(world, lantern),
        isFought: facts.isFought,
        fuel,
    };
}

/** The helpers on `lantern`'s card before its start, each whom this page
 *  holds, in the order they asked. */
function readHelpers(world: World, lantern: Entity): WindowHelper[] {
    if (findRunningSiege(world, lantern)) return [];
    const helpers = readCardHelpers(world, lantern);
    if (helpers.length === 0) return [];
    return readPlayers(world)
        .filter((player) => helpers.includes(readPlayerId(player)))
        .map((player) => ({
            player,
            account: readPlayerId(player),
            name: readPlayerName(player),
        }));
}

/** A line that stands a few seconds. */
function useLine() {
    const [shown, setShown] = useState<{ line: string } | null>(null);
    useEffect(() => {
        if (!shown) return;
        const timer = setTimeout(() => setShown(null), lineSeconds * 1_000);
        return () => clearTimeout(timer);
    }, [shown]);
    return {
        line: shown?.line ?? null,
        say: (line: string | null) => setShown(line === null ? null : { line }),
    };
}

/** The room's answer as a line, or null for an accepted press. */
function readAnswer<Reason extends string>(
    result:
        | { readonly status: CommandStatus.Refused; readonly reason: Reason }
        | {
              readonly status: Exclude<CommandStatus, CommandStatus.Refused>;
          },
    lines: Readonly<Record<Reason, string>>,
): string | null {
    if (result.status === CommandStatus.Accepted) return null;
    if (result.status === CommandStatus.Refused) return lines[result.reason];
    return "No answer came: look at the lantern before trying again.";
}

/** A press held for `startHoldSeconds`, which ends with what the press
 *  began on: a change by another member during the hold is not confirmed. */
function useHold<Value>(onDone: (value: Value) => void) {
    const [held, setHeld] = useState<{ value: Value } | null>(null);
    const done = useEffectEvent((value: Value) => {
        setHeld(null);
        onDone(value);
    });
    useEffect(() => {
        if (!held) return;
        const timer = setTimeout(
            () => done(held.value),
            startHoldSeconds * 1_000,
        );
        return () => clearTimeout(timer);
    }, [held]);
    return {
        isHeld: held !== null,
        hold: (value: Value) => setHeld((current) => current ?? { value }),
        release: () => setHeld(null),
    };
}

/** The plates' exit as a night starts: the ring waiting at the bell as it
 *  began, whether the room took the start that began it, and whether the
 *  plates have faded. */
interface Leaving {
    readonly wait: Entity | undefined;
    readonly isTaken: boolean;
    readonly isFaded: boolean;
}

/** The class of the window's dialog, which its keys are aimed inside. */
const dialogClass = "ll-lw-dialog";

/** The window while it is open. */
function WindowContent({
    lantern,
    view,
    helpers,
    onClose,
    onStarted,
}: {
    lantern: Entity;
    view: WindowView;
    helpers: readonly WindowHelper[];
    onClose: () => void;
    /** Called as its night starts, just before it closes, so the dimming
     *  stands on over the night's first frames. */
    onStarted: () => void;
}) {
    const world = useWorld();
    const { state, held, embers, fuel, isFought } = view;
    const { line, say } = useLine();
    const [asking, setAsking] = useState<Ask | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    /** What the player holds of `material` to put from `from`. */
    const heldFrom = (material: Material, from: EmberSource) =>
        material !== Material.Ember || from === EmberSource.Any
            ? (held[material] ?? 0)
            : from === EmberSource.Carried
              ? embers.carried
              : embers.banked;
    /** What the picker says the player has, embers by source. */
    const readHeldWords = (material: Material, from: EmberSource) =>
        material !== Material.Ember
            ? (held[material] ?? 0)
            : from === EmberSource.Carried
              ? `${embers.carried} carried`
              : from === EmberSource.Banked
                ? `${embers.banked} banked`
                : `${embers.carried} carried, ${embers.banked} banked`;
    const mostOf = (material: Material, from: EmberSource) =>
        Math.min(state.due[material] ?? 0, heldFrom(material, from));
    const most =
        asking === null
            ? 0
            : asking.kind === AskKind.Put
              ? mostOf(asking.material, asking.from)
              : fuel.canFeed;
    //  The picker stands while its ask still has room: a need another
    //  member fills, a tank another feeds, or embers that run out, ends
    //  it.
    const picking = most > 0 ? asking : null;
    useEffect(() => {
        if (asking !== null && most === 0) setAsking(null);
    }, [asking, most]);
    const putIn = (material: Material, count: number, from: EmberSource) => {
        void sendCommand(world, night.commands.putIn, {
            lantern,
            material,
            count,
            from,
        }).then((result) =>
            say(
                result.status === CommandStatus.Accepted
                    ? readPaidLine("Put in", result.value)
                    : readAnswer(result, putLines),
            ),
        );
    };
    const takeBack = (material: Material) => {
        const own = state.spots.find(({ isYou }) => isYou)?.puts[material] ?? 0;
        if (own === 0) return;
        void sendCommand(world, night.commands.takeBack, {
            lantern,
            material,
            count: own,
        }).then((result) => say(readAnswer(result, takeLines)));
    };
    const pick = (next: NightPick) => {
        void sendCommand(world, night.commands.pickNight, {
            lantern,
            ...next,
        }).then((result) => say(readAnswer(result, pickLines)));
    };
    //  A feed takes carried embers first, then banked: the line says how
    //  many of each the room took.
    const feed = (count: number) =>
        void sendCommand(world, lanterns.commands.feed, {
            lantern,
            embers: count,
        }).then((result) =>
            say(
                result.status === CommandStatus.Accepted
                    ? readPaidLine("Fed", result.value)
                    : readAnswer(result, feedLines),
            ),
        );
    const setOpen = (isOpen: boolean) =>
        void sendCommand(world, night.commands.openNight, {
            lantern,
            isOpen,
        }).then((result) => say(readAnswer(result, openNightLines)));
    const dismiss = ({ player, name }: WindowHelper) =>
        void sendCommand(world, night.commands.dismiss, {
            lantern,
            helper: player,
        }).then((result) =>
            say(
                readAnswer(result, dismissLines) ??
                    `${name} is off the card for this night.`,
            ),
        );
    const stopWaiting = () => {
        const wait = findBellWait(world, lantern);
        if (!wait) return;
        void sendCommand(world, night.commands.stopWaiting, { wait }).then(
            (result) =>
                say(
                    //  A wait already gone no longer decodes.
                    result.status === CommandStatus.Refused &&
                        result.reason === CommandRefusal.Malformed
                        ? stopWaitingLines["no-wait"]
                        : readAnswer(result, stopWaitingLines),
                ),
        );
    };
    //  The plates leave as the hold ends, before the room answers, over
    //  the dimming, which stands on. They come back over it for a start the
    //  room refused or queued, or one the page never sees begin, unless a
    //  night has started meanwhile, whoever started it.
    const [leaving, setLeaving] = useState<Leaving | null>(null);
    const isLeaving = leaving !== null;
    const isStartedRef = useRef(false);
    const comeBack = useEffectEvent(() => {
        if (!isStartedRef.current) setLeaving(null);
    });
    //  The ring waiting at the bell as the hold ends: a start from an offer
    //  leaves on it, and any other wait is the room queueing this start.
    const wait = useWorldRead((world) => findBellWait(world, lantern));
    const { isHeld, hold, release } = useHold((seen: NightPick) => {
        setLeaving({ wait, isTaken: false, isFaded: false });
        void sendCommand(world, night.commands.start, {
            lantern,
            ...seen,
        }).then((result) => {
            const refusal = readAnswer(result, startLines);
            if (refusal === null)
                setLeaving(
                    (current) => current && { ...current, isTaken: true },
                );
            else if (!isStartedRef.current) setLeaving(null);
            say(refusal);
        });
    });
    const isTaken = leaving?.isTaken ?? false;
    useEffect(() => {
        if (!isTaken) return;
        const timer = setTimeout(() => comeBack(), startSeenSeconds * 1_000);
        return () => clearTimeout(timer);
    }, [isTaken]);
    //  A start the room queued shows as a new wait, offered at once where a
    //  place freed in the same step, or as the offer it rang on lapsing back
    //  into line: the plates come back to show the place in line and Stop
    //  waiting, or the offer.
    const isQueued =
        wait !== undefined &&
        leaving !== null &&
        (wait !== leaving.wait || state.start.kind === "waiting");
    useEffect(() => {
        if (isQueued) comeBack();
    }, [isQueued]);
    //  The plates' fade has ended once its transition does, or a little
    //  after its length from the first frame it can run in where no end
    //  comes; a page that draws no frame keeps the window up.
    const fade = useEffectEvent(() =>
        setLeaving((current) => current && { ...current, isFaded: true }),
    );
    useEffect(() => {
        const root = rootRef.current;
        if (!isLeaving || !root) return;
        const onEnd = (event: TransitionEvent) => {
            if (event.target === root && event.propertyName === "opacity")
                fade();
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                timer = setTimeout(
                    () => fade(),
                    windowLeaveSeconds * 1_000 + 100,
                );
            });
        });
        root.addEventListener("transitionend", onEnd);
        return () => {
            root.removeEventListener("transitionend", onEnd);
            cancelAnimationFrame(frame);
            clearTimeout(timer);
        };
    }, [isLeaving]);
    const isStartable =
        state.start.kind === "ready" || state.start.kind === "offered";
    const holdStart = () => {
        if (isStartable) hold({ ...state.pick });
    };
    useLayoutEffect(() => {
        //  The dialog opens on the window itself, which no key presses, so
        //  Space holds Start until the player tabs to a control, as the
        //  levels screen opens. Row takes neither, and React writes no
        //  autofocus.
        const root = rootRef.current;
        if (!root) return;
        root.tabIndex = -1;
        root.setAttribute("autofocus", "");
    }, []);
    useEffect(() => {
        //  As every card comes in: a fade and a small rise, the fade alone
        //  for a player who asked for less motion. jsdom has no animations.
        const rise = isMotionReduced(useSettings.getState())
            ? "none"
            : `translateY(${formatHudLength(8)})`;
        rootRef.current?.animate?.(
            [
                { opacity: 0, transform: rise },
                { opacity: 1, transform: "none" },
            ],
            { duration: 150, easing: "ease-out" },
        );
    }, []);
    //  A night that starts takes the window down for every member, since its
    //  dusk is already falling: its dimming hands over to the curtain, which
    //  stands while the night's views mount and then lifts. It closes once
    //  the page holds the night and the plates have faded, the fade begun at
    //  the hold's end or, for a night another member started, now.
    const wasFoughtRef = useRef(isFought);
    const [isStartSeen, setIsStartSeen] = useState(false);
    const close = useEffectEvent(onClose);
    const closeIntoCurtain = useEffectEvent(() => {
        onStarted();
        close();
    });
    useEffect(() => {
        const isStarted = isFought && !wasFoughtRef.current;
        wasFoughtRef.current = isFought;
        if (!isStarted) return;
        isStartedRef.current = true;
        setIsStartSeen(true);
        setLeaving(
            (current) =>
                current ?? { wait: undefined, isTaken: true, isFaded: false },
        );
    }, [isFought]);
    const isFaded = leaving?.isFaded ?? false;
    useEffect(() => {
        if (isStartSeen && isFaded) closeIntoCurtain();
    }, [isStartSeen, isFaded]);
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        //  A key held with Ctrl, Alt or Meta is the browser's shortcut.
        if (event.ctrlKey || event.altKey || event.metaKey) return false;
        //  Leaving, the window takes no more presses: its start is sent.
        if (isLeaving) return true;
        //  A key in another dialog over the window, such as the engine's
        //  menu, is that dialog's.
        if (
            event.target instanceof Element &&
            event.target.closest("dialog") !== null &&
            event.target.closest(`.${dialogClass}`) === null
        )
            return false;
        const isKey = (input: Parameters<typeof readBoundKeys>[0]) =>
            readBoundKeys(input).some((key) => key === event.code);
        //  The interact key that opened it closes it, as a chest's.
        if (isKey(engineActions.interact)) {
            if (!event.repeat) onClose();
            return true;
        }
        //  The keys its chips name open their screens in its place.
        const opens = isKey(lanterns.actions.ladder)
            ? openLadder
            : isKey(lanterns.actions.map)
              ? () => openMap()
              : null;
        if (opens) {
            if (!event.repeat) {
                onClose();
                opens();
            }
            return true;
        }
        if (event.code !== "Space") return false;
        const isButton = event.target instanceof HTMLButtonElement;
        const taker = readSpaceTaker({
            isPicking: picking !== null,
            isButton,
            isStart: isButton && event.target.classList.contains("ll-lw-start"),
            isPointerFocus: isPointer,
        });
        if (taker === SpaceTaker.Focused) return false;
        if (!event.repeat) holdStart();
        return true;
    });
    useEffect(() => takeInput({ onKey: (event) => onKey(event) }), []);
    //  Whether the last focus came from a pointer rather than Tab. The
    //  window and its picker carry it as `data-pointer`, so a key pressed
    //  after a click, such as Space's hold or W's walk, draws no ring round
    //  the control the pointer pressed, as Chromium's :focus-visible would.
    const [isPointer, setPointer] = useState(false);
    useEffect(() => {
        const point = () => setPointer(true);
        //  Tab moves focus from any element, a slider's too, which the
        //  window's own key handler never hears.
        //  Tab, or a key that works the picker's focused slider, such as an
        //  arrow, shows the ring too; a game key, such as W or Space, and an
        //  arrow on a button, which it does not work, do not, so they never
        //  move Space from Start to a button.
        const tab = (event: KeyboardEvent) => {
            if (
                event.code === "Tab" ||
                (focusKeys.has(event.code) &&
                    event.target instanceof HTMLInputElement)
            )
                setPointer(false);
        };
        window.addEventListener("pointerdown", point, true);
        window.addEventListener("keydown", tab, true);
        return () => {
            window.removeEventListener("pointerdown", point, true);
            window.removeEventListener("keydown", tab, true);
        };
    }, []);
    const letGo = useEffectEvent(() => release());
    useEffect(() => {
        const onKeyUp = (event: KeyboardEvent) => {
            if (event.code === "Space") letGo();
        };
        //  The platform's menu sends a blur too, so a hold under way never
        //  starts the group's night behind it.
        const onBlur = () => letGo();
        window.addEventListener("keyup", onKeyUp, true);
        window.addEventListener("blur", onBlur);
        return () => {
            window.removeEventListener("keyup", onKeyUp, true);
            window.removeEventListener("blur", onBlur);
        };
    }, []);
    //  The picker holds the window behind it, and so does the plates' exit,
    //  whose fading controls still take a click: no Tab, Space or click
    //  reaches a bag slot or Start until it ends, and a hold under way, such
    //  as one over another member's start, lets go, so only a fresh one
    //  starts the night. The engine's `cancel` still closes the window.
    const isInert = picking !== null || isLeaving;
    const letGoOfStart = useEffectEvent(() => release());
    useEffect(() => {
        rootRef.current?.toggleAttribute("inert", isInert);
        if (isInert) letGoOfStart();
    }, [isInert]);
    //  A night another member starts closes an open picker, so nothing puts
    //  in over the exit and the engine's `cancel` closes the window.
    useEffect(() => {
        if (isStartSeen) setAsking(null);
    }, [isStartSeen]);
    //  Plates that come back take the focus the exit dropped, so Space and
    //  Tab work the window again.
    const wasLeavingRef = useRef(false);
    useEffect(() => {
        if (!isLeaving && wasLeavingRef.current) rootRef.current?.focus();
        wasLeavingRef.current = isLeaving;
    }, [isLeaving]);
    //  The control that opened the picker, which takes the focus back as
    //  the picker closes, so the keyboard keeps its place.
    const openerRef = useRef<HTMLElement | null>(null);
    const ask = (next: Ask) => {
        openerRef.current =
            document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
        setAsking(next);
    };
    const wasPickingRef = useRef(false);
    useEffect(() => {
        if (picking === null && wasPickingRef.current) {
            const opener = openerRef.current;
            const root = rootRef.current;
            let isBack = false;
            if (opener?.isConnected && root?.contains(opener)) {
                opener.focus();
                isBack = document.activeElement === opener;
            }
            //  An opener gone, disabled or outside the window, such as the
            //  page's body under a drag, gives the focus to the window.
            if (!isBack) root?.focus();
            openerRef.current = null;
        }
        wasPickingRef.current = picking !== null;
    }, [picking]);
    const orders = {
        onTakeAll: takeBack,
        //  Every put goes through the picker, which names the material and
        //  the amount before Put in sends it. With none to put, the window
        //  says why and sends nothing, so a stale read never puts.
        onAsk: (material: Material, from: EmberSource) => {
            if (mostOf(material, from) > 0)
                ask({ kind: AskKind.Put, material, from });
            else
                say(
                    heldFrom(material, from) === 0
                        ? putLines[PutRefusal.TooFew]
                        : putLines[PutRefusal.NotNeeded],
                );
        },
    };
    return (
        <>
            <Row
                ref={rootRef}
                gap={Gap.None}
                align={Align.Stretch}
                className={isLeaving ? "ll-lw ll-lw-leaving" : "ll-lw"}
                data-pointer={isPointer ? "" : undefined}
            >
                <WindowBag
                    banked={embers.banked}
                    due={state.due}
                    orders={orders}
                    onLine={say}
                />
                <WindowLevel
                    state={state}
                    held={held}
                    embers={embers}
                    fuel={fuel}
                    line={line}
                    orders={orders}
                    onFeed={(embers) => ask({ kind: AskKind.Feed, embers })}
                    onLevels={() => {
                        onClose();
                        openLadder();
                    }}
                >
                    <ReturnLine lantern={lantern} />
                    {!fuel.isLit && (
                        <Stack gap={Gap.Base} className="ll-lw-pack">
                            <PackRows lantern={lantern} onLine={say} />
                        </Stack>
                    )}
                </WindowLevel>
                <WindowTonight
                    state={state}
                    held={held}
                    helpers={helpers}
                    isOpen={view.isOpen}
                    isMember={view.isMember}
                    isHeld={isHeld}
                    orders={{
                        onPick: pick,
                        onOpen: setOpen,
                        onDismiss: dismiss,
                        onStopWaiting: stopWaiting,
                        onClose,
                        onHold: holdStart,
                        onRelease: release,
                    }}
                />
            </Row>
            {picking?.kind === AskKind.Put && (
                <WindowPicker
                    key={`${picking.material}-${picking.from}`}
                    material={picking.material}
                    most={most}
                    opening={most}
                    held={readHeldWords(picking.material, picking.from)}
                    action="Put in"
                    readNote={(count) =>
                        joinNotes(
                            count >= (state.due[picking.material] ?? 0)
                                ? "All it takes"
                                : null,
                            picking.material === Material.Ember
                                ? sourceNotes[picking.from]
                                : null,
                        )
                    }
                    isPointer={isPointer}
                    onPut={(count) => {
                        setAsking(null);
                        putIn(picking.material, count, picking.from);
                    }}
                    onClose={() => setAsking(null)}
                />
            )}
            {picking?.kind === AskKind.Feed && (
                <WindowPicker
                    key="feed"
                    material={Material.Ember}
                    most={most}
                    opening={picking.embers}
                    held={readHeldWords(Material.Ember, EmberSource.Any)}
                    action="Feed"
                    readNote={(count) => {
                        const added = formatFuelLeft(
                            Math.min(fuel.roomSeconds, count * emberSeconds),
                        );
                        return count >= fuel.fill
                            ? `Adds ${added}, filling the tank`
                            : `Adds ${added}`;
                    }}
                    isPointer={isPointer}
                    onPut={(count) => {
                        setAsking(null);
                        feed(count);
                    }}
                    onClose={() => setAsking(null)}
                />
            )}
        </>
    );
}

/** The window's facts, read only while it is open. */
function OpenWindow({
    lantern,
    onClose,
    onStarted,
}: {
    lantern: Entity;
    onClose: () => void;
    onStarted: () => void;
}) {
    const view = useWorldRead((world) => readView(world, lantern));
    const helpers = useWorldRead((world) => readHelpers(world, lantern));
    //  A knocked-out player sees their own screen, and a lantern that went,
    //  or a home its player left, has no window.
    const isGone = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        const group = lantern.get(LanternTrait)?.group?.get(GroupTrait);
        return (
            !lantern.isAlive() ||
            !player ||
            (readLocalCharacter(world)?.has(DownedTrait) ?? false) ||
            !group ||
            !(isHomeOf(group, readPlayerId(player)) || isHelperOf(world, group))
        );
    });
    const close = useEffectEvent(onClose);
    useEffect(() => {
        if (isGone) close();
    }, [isGone]);
    return view ? (
        <WindowContent
            lantern={lantern}
            view={view}
            helpers={helpers}
            onClose={onClose}
            onStarted={onStarted}
        />
    ) : (
        <WindowWaiting onClose={onClose} />
    );
}

/** The window before the room has written its bill to this page, a moment
 *  on a slow link: its title and Close, which the interact key presses. */
function WindowWaiting({ onClose }: { onClose: () => void }) {
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        if (event.ctrlKey || event.altKey || event.metaKey) return false;
        const isInteract = readBoundKeys(engineActions.interact).some(
            (key) => key === event.code,
        );
        if (!isInteract) return false;
        if (!event.repeat) onClose();
        return true;
    });
    useEffect(() => takeInput({ onKey: (event) => onKey(event) }), []);
    return (
        <Row
            gap={Gap.None}
            justify={Justify.Between}
            className="ll-card ll-lw-plate ll-lw-loading"
        >
            <Heading level={2} className="ll-display ll-lw-title">
                Your lantern
            </Heading>
            <QuietKey
                input={engineActions.interact}
                label="Close"
                onPress={onClose}
            />
        </Row>
    );
}

/** The window's dimming once its night has started and its dialog has
 *  closed: the same dark and blur in the top layer, which takes no input,
 *  standing over the frames the night's views mount in, then lifting.
 *  As a shipped game holds its loading cover over a scene's first frames,
 *  so the player never sees a frame freeze or the day before the dusk.
 *  The returned call raises it.
 *
 *  ponytail: built on the page's body outside React, since a `<Hud>`
 *  child's node moves when another HUD mounts, which closes a popover and
 *  drops its transition. In a `<Hud>` once that is fixed. */
function useCurtain() {
    const [raised, setRaised] = useState(0);
    //  Before the dialog closes in the same commit, so no frame falls
    //  between its dimming and this. jsdom has no popovers.
    useLayoutEffect(() => {
        if (raised === 0) return;
        const curtain = document.createElement("div");
        curtain.className = "ll-lw-curtain";
        curtain.dataset.testid = "lantern-curtain";
        curtain.setAttribute("aria-hidden", "true");
        curtain.setAttribute("popover", "manual");
        document.body.append(curtain);
        curtain.showPopover?.();
        //  The lift starts two frames on, past the frame the night's views
        //  mount in, and runs as a CSS transition, which the compositor
        //  plays through a long frame of the page's own. The curtain goes as
        //  the transition ends, or a little after its length where the
        //  browser sends no end, timed from the frame the lift starts in, so
        //  a page drawing no frames keeps it whole.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const lower = () => curtain.remove();
        curtain.addEventListener("transitionend", (event) => {
            if (event.propertyName === "opacity") lower();
        });
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                curtain.classList.add("ll-lw-curtain-lift");
                timer = setTimeout(lower, curtainLiftSeconds * 1_000 + 200);
            });
        });
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            lower();
        };
    }, [raised]);
    return () => setRaised((count) => count + 1);
}

/** The home `lantern`'s window, shut for null. */
export function LanternWindow({
    lantern,
    onClose,
}: {
    lantern: Entity | null;
    onClose: () => void;
}) {
    const isOpen = lantern !== null;
    const close = useEffectEvent(onClose);
    //  The engine's `cancel` closes it; Escape opens the menu over it.
    useEffect(() => (isOpen ? takeCancel(() => close()) : undefined), [isOpen]);
    const raiseCurtain = useCurtain();
    return (
        <>
            <Modal
                open={isOpen}
                title="Your lantern"
                variant={ModalVariant.Bare}
                onClose={onClose}
                dialogClassName={`${dialogClass} !inset-0 !m-0 !h-dvh !max-h-none !w-screen !max-w-none !p-0 backdrop:bg-black/60`}
                className="relative size-full"
            >
                {lantern && (
                    <OpenWindow
                        lantern={lantern}
                        onClose={onClose}
                        onStarted={raiseCurtain}
                    />
                )}
            </Modal>
        </>
    );
}
