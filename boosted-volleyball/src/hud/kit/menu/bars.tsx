import { Button, ButtonVariant, Text } from "@spawnite/engine";
import { useEffect, useRef, type ReactNode } from "react";
import { Plate, PlateKind, QuietButton } from "./buttons";
import { MenuGlyph, useMenuButtonInput, MenuPress } from "./press";

//  The parts that hold other parts: the question plate, the hint row and
//  the top bar's small plates.

/** One answer to a question. */
export interface Answer {
    label: string;
    onPress: () => void;
}

/** A question on the plate that asks: a title, a line that says what
 *  happens, and two answers of equal width, the safe one first and
 *  focused. A page draws it in its own modal. */
export function QuestionPlate({
    title,
    line,
    safe,
    other,
    isFocusPlaced = true,
    showFocus = false,
}: {
    title: string;
    line?: string;
    /** The answer that keeps the player where they are, such as Stay. */
    safe: Answer;
    /** The answer that acts, which says what it does, such as Leave party. */
    other: Answer;
    /** Places the focus on the safe answer as the plate opens. */
    isFocusPlaced?: boolean;
    /** Draws the safe answer focused, for the kit's page. */
    showFocus?: boolean;
}) {
    const safeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (isFocusPlaced) safeRef.current?.focus({ preventScroll: true });
    }, [isFocusPlaced]);
    return (
        <Plate kind={PlateKind.Ask} className="ss-k-question">
            <Text className="ss-k-title">{title}</Text>
            {line ? <Text className="ss-k-line">{line}</Text> : null}
            <Text as="div" className="ss-k-answers">
                <QuietButton
                    ref={safeRef}
                    label={safe.label}
                    onPress={safe.onPress}
                    showFocus={showFocus}
                />
                <QuietButton label={other.label} onPress={other.onPress} />
            </Text>
        </Plate>
    );
}

/** One hint: a press's glyph and its verb. */
export interface MenuHint {
    press: MenuPress;
    label: string;
}

/** The hint row at the bottom right: only what the focused control does
 *  not print, in the device's glyphs. */
export function KeyHints({ hints }: { hints: readonly MenuHint[] }) {
    if (hints.length === 0) return null;
    return (
        <Text as="div" className="ss-k ss-k-hints">
            {hints.map(({ press, label }) => (
                <Text key={`${press}-${label}`} className="ss-k-hint">
                    <MenuGlyph press={press} />
                    {label}
                </Text>
            ))}
        </Text>
    );
}

/** A small plate of the top bar, such as Settings or fullscreen: the
 *  borderless plate, a word or an icon alone. */
export function BarPlate({
    label,
    icon,
    shortcut,
    onPress,
    showFocus = false,
}: {
    label: string;
    /** Drawn alone in place of the word, which stays the name. */
    icon?: ReactNode;
    shortcut?: MenuPress;
    onPress: () => void;
    showFocus?: boolean;
}) {
    useMenuButtonInput();
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={label}
            onPress={onPress}
            className={`ss-k-hit ss-k-bar-plate${icon ? " is-icon" : ""}${showFocus ? " is-focused" : ""}`}
        >
            <Text className="ss-k-face">
                {shortcut ? <MenuGlyph press={shortcut} /> : null}
                {icon ?? label}
            </Text>
        </Button>
    );
}

/** Escape and Start belong to the platform. Only the button calls onPress. */
export function SettingsButton({
    onPress,
    showFocus,
}: Pick<Answer, "onPress"> & { showFocus?: boolean }) {
    return (
        <BarPlate
            label="Settings"
            shortcut={MenuPress.Settings}
            onPress={onPress}
            showFocus={showFocus}
        />
    );
}

/** A rail destination stays marked as current while focus moves away. */
export function MenuTab({
    label,
    isCurrent,
    onPress,
}: Answer & {
    isCurrent: boolean;
}) {
    useMenuButtonInput();
    return (
        <Button
            variant={ButtonVariant.Plain}
            onPress={onPress}
            className={`ss-k-hit ss-k-tab${isCurrent ? " is-current" : ""}`}
            label={label}
        >
            <Text className="ss-k-face">{label}</Text>
        </Button>
    );
}
