import { Button, ButtonVariant, Text } from "@spawnite/engine";
import type { ReactNode, Ref } from "react";
import {
    ConfirmSlot,
    LockMark,
    MenuGlyph,
    MenuPress,
    useMenuButtonInput,
} from "./press";

//  The pressable parts: the main button, the quiet button, the row and the
//  tile. Each is the engine's plain button with the kit's chamfered face
//  inside it; menu.css draws every state, and the focus look in one block.

/** What every pressable part takes. */
export interface PressableProps {
    onPress: () => void;
    /** The button element, for a page that places the focus. */
    ref?: Ref<HTMLButtonElement>;
    /** Draws the focused look without the focus, for the kit's page. */
    showFocus?: boolean;
    /** The page's own class, for its layout and its tests; never a look
     *  value, which the kit's tokens hold. */
    className?: string;
}

/** The state flags a part's class carries, as `is-<name>`. */
type Flags = Readonly<Record<string, boolean | undefined>>;

function readClass(base: string, flags: Flags, extra?: string) {
    let name = `ss-k-hit ${base}`;
    for (const [flag, isOn] of Object.entries(flags))
        if (isOn) name += ` is-${flag}`;
    return extra ? `${name} ${extra}` : name;
}

/** A button's spoken name: its label, then the line that says what the
 *  press does, as the face shows them. */
function readName(label: string, line: string | undefined) {
    return line ? `${label}, ${line}` : label;
}

/** The engine's plain button round the kit's face, which takes the focus
 *  under a pointer. */
function Pressable({
    className,
    label,
    isDisabled = false,
    onPress,
    ref,
    children,
}: {
    className: string;
    label: string;
    isDisabled?: boolean;
    onPress: () => void;
    ref?: Ref<HTMLButtonElement>;
    children: ReactNode;
}) {
    useMenuButtonInput();
    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            disabled={isDisabled}
            onPress={onPress}
            label={label}
            className={className}
        >
            <Text className="ss-k-face">{children}</Text>
        </Button>
    );
}

/** A plate's kind. */
export enum PlateKind {
    Plain = "plain",
    /** It asks a question: the gold rule along its top. */
    Ask = "ask",
    /** It only informs: one line, no button shape, never the focus. */
    Inform = "inform",
}

/** The plate every menu's words and controls sit on: navy, no outline,
 *  one chamfer at the lower right. */
export function Plate({
    kind = PlateKind.Plain,
    className,
    children,
}: {
    kind?: PlateKind;
    className?: string;
    children: ReactNode;
}) {
    return (
        <Text
            as={kind === PlateKind.Inform ? "output" : "div"}
            className={`ss-k-plate is-${kind}${className ? ` ${className}` : ""}`}
        >
            {children}
        </Text>
    );
}

/** The main button's state. */
export enum MainState {
    Ready = "ready",
    /** Closed: a lock in the glyph's place, its reason on a plate above. */
    Locked = "locked",
    /** The search strip already explains the lock. */
    Searching = "searching",
    /** Closed by something the page already shows: gray, its words alone,
     *  with no lock and no place kept for one. */
    Muted = "muted",
    /** Working on a press: the label says what, such as "Starting". */
    Busy = "busy",
}

/** The main button's props: a locked one always says why. */
export type MainButtonProps = PressableProps & {
    label: string;
    /** A time on the button itself, such as a cooldown's 2:41. */
    clock?: string;
    /** Under the label: what the press does, where the label alone does
     *  not say. Most buttons need none: a player knows what Rematch
     *  does. */
    line?: string;
    /** The bars' and the questions' size, 64 at 1080 rather than 84. */
    isCompact?: boolean;
} & (
        | {
              state?: Exclude<MainState, MainState.Locked>;
              reason?: undefined;
          }
        | {
              state: MainState.Locked;
              /** Why it is locked, on an informing plate directly above it. */
              reason: string;
          }
    );

/** The page's one main action: the Rank page's Play Ranked. The wide face
 *  in capitals, the confirm glyph inside while it holds the focus. */
export function MainButton({
    label,
    state = MainState.Ready,
    reason,
    clock,
    line,
    isCompact = false,
    onPress,
    ref,
    showFocus,
    className,
}: MainButtonProps) {
    const isLocked =
        state === MainState.Locked || state === MainState.Searching;
    const isMuted = state === MainState.Muted;
    const button = (
        <Pressable
            ref={ref}
            label={readName(clock ? `${label} ${clock}` : label, line)}
            isDisabled={state !== MainState.Ready}
            onPress={onPress}
            className={readClass(
                "ss-k-main",
                {
                    compact: isCompact,
                    locked: isLocked,
                    busy: state === MainState.Busy,
                    muted: isMuted,
                    focused: showFocus,
                },
                className,
            )}
        >
            {isMuted ? null : <ConfirmSlot isLocked={isLocked} />}
            {line ? (
                <Text className="ss-k-words">
                    <Text className="ss-k-main-label">{label}</Text>
                    <Text className="ss-k-line">{line}</Text>
                </Text>
            ) : (
                <Text className="ss-k-main-label">{label}</Text>
            )}
            {clock ? <Text className="ss-k-clock">{clock}</Text> : null}
        </Pressable>
    );
    if (!reason) return button;
    return (
        <Text as="div" className="ss-k-stack">
            <Plate kind={PlateKind.Inform}>
                <LockMark />
                {reason}
            </Plate>
            {button}
        </Text>
    );
}

/** A secondary action: the borderless plate, its label in the UI face and
 *  a line under it only for a fact the label cannot say. */
export function QuietButton({
    label,
    line,
    isLocked = false,
    isBusy = false,
    isTextOnly = false,
    isCompact = false,
    spokenName,
    shortcut,
    onPress,
    ref,
    showFocus,
    className,
}: PressableProps & {
    label: string;
    line?: string;
    /** The name a screen reader says, where the label leans on words
     *  beside it, such as a team's Join beside the team's name. */
    spokenName?: string;
    /** Select follows focus. Other shortcuts stay visible throughout. */
    shortcut?: MenuPress;
    isLocked?: boolean;
    /** Closed for a moment, with no lock: its press is under way, or it
     *  opens once something else settles. */
    isBusy?: boolean;
    /** Its words alone with no plate, for an action out of the way. */
    isTextOnly?: boolean;
    /** The small size, for a press beside a heading or a mark. */
    isCompact?: boolean;
}) {
    return (
        <Pressable
            ref={ref}
            label={readName(spokenName ?? label, line)}
            isDisabled={isLocked || isBusy}
            onPress={onPress}
            className={readClass(
                "ss-k-quiet",
                {
                    text: isTextOnly,
                    compact: isCompact,
                    locked: isLocked,
                    busy: isBusy && !isLocked,
                    focused: showFocus,
                },
                className,
            )}
        >
            {isLocked ? (
                <LockMark />
            ) : shortcut === MenuPress.Select ? (
                <ConfirmSlot />
            ) : shortcut && !isBusy ? (
                <MenuGlyph press={shortcut} />
            ) : null}
            <Text className="ss-k-words">
                <Text className="ss-k-label">{label}</Text>
                {line ? <Text className="ss-k-line">{line}</Text> : null}
            </Text>
        </Pressable>
    );
}

/** The flags a row and a tile carry. */
export interface ItemStateProps {
    /** The one being played or held now, with its tag. */
    isCurrent?: boolean;
    /** There, but not this moment's choice. */
    isDimmed?: boolean;
    /** Closed: its line says why. */
    isLocked?: boolean;
    /** A short word on the item while it is current, such as "You". */
    tag?: string;
}

/** A list's row: the home's mode card, a title and one line. */
export function MenuRow({
    title,
    line,
    tag,
    isMuted = false,
    isSearched = false,
    isCurrent,
    isDimmed,
    isLocked = false,
    onPress,
    ref,
    showFocus,
    className,
}: PressableProps &
    ItemStateProps & {
        title: string;
        line?: string;
        /** Disabled without a lock. The visible limit or wait explains why. */
        isMuted?: boolean;
        /** Focus can visit the active queue, but only the strip can cancel it. */
        isSearched?: boolean;
    }) {
    return (
        <Pressable
            ref={ref}
            label={isMuted ? readName(title, tag ?? line) : title}
            isDisabled={isLocked || isMuted}
            onPress={() => {
                if (!isSearched) onPress();
            }}
            className={readClass(
                "ss-k-row",
                {
                    current: isCurrent || isSearched,
                    dimmed: isDimmed,
                    locked: isLocked || isMuted,
                    focused: showFocus,
                },
                className,
            )}
        >
            <Text className="ss-k-row-head">
                {isLocked ? <LockMark /> : null}
                <Text className="ss-k-title">{title}</Text>
                {tag ? <Text className="ss-k-tag">{tag}</Text> : null}
                {isLocked || isMuted || isSearched ? null : <ConfirmSlot />}
            </Text>
            {line ? <Text className="ss-k-row-line">{line}</Text> : null}
        </Pressable>
    );
}

/** A tile's size. */
export enum TileSize {
    /** 400 by 220 at 1080: a mode. */
    Large = "large",
    /** 240 by 160 at 1080: a pack or a drill. */
    Small = "small",
}

/** A picture tile with its title and optional detail at the foot. */
export function Tile({
    art,
    title,
    line,
    about,
    size = TileSize.Large,
    isPoster = false,
    confirmLabel,
    tag,
    isCurrent,
    isDimmed,
    isLocked = false,
    onPress,
    ref,
    showFocus,
    className,
}: PressableProps &
    ItemStateProps & {
        /** A picture that fills the face edge to edge. */
        art: ReactNode;
        /** The picture has its own shade behind the words. */
        isPoster?: boolean;
        /** An action beside the focused poster’s key, such as Inspect. */
        confirmLabel?: string;
        title: string;
        line?: string;
        /** Read out after the title and its line, never drawn. */
        about?: string;
        size?: TileSize;
    }) {
    return (
        <Pressable
            ref={ref}
            label={readName(
                readName(readName(title, line), about),
                confirmLabel,
            )}
            isDisabled={isLocked}
            onPress={onPress}
            className={readClass(
                "ss-k-tile",
                {
                    small: size === TileSize.Small,
                    poster: isPoster,
                    current: isCurrent,
                    dimmed: isDimmed,
                    locked: isLocked,
                    focused: showFocus,
                },
                className,
            )}
        >
            <Text className="ss-k-tile-art">{art}</Text>
            <Text className="ss-k-tile-band">
                <Text className="ss-k-title">
                    {isLocked ? <LockMark /> : null}
                    <Text className="ss-k-title-words">{title}</Text>
                </Text>
                {line ? <Text className="ss-k-line">{line}</Text> : null}
            </Text>
            {tag ? <Text className="ss-k-tag">{tag}</Text> : null}
            {isLocked ? null : <ConfirmSlot label={confirmLabel} />}
        </Pressable>
    );
}
