import { Text } from "@spawnite/engine";
import type { ReactNode } from "react";
import type { Answer } from "./bars";
import { QuietButton } from "./buttons";
import { MenuPress } from "./press";
import "./menuFoot.css";

/** What `MenuFoot` takes. */
export interface MenuFootProps {
    backLabel: string;
    /** Null while the page has no way back, which hides the button. */
    onBack: (() => void) | null;
    /** The press of the page's one main action, beside the key that
     *  already presses it. Null while Select presses nothing the page
     *  names, which hides it. */
    select?: Answer | null;
    className?: string;
    children?: ReactNode;
}

/** A page's foot at the lower right: its hint row, `children`, then Select
 *  and Back as buttons that print their own keys. The keys and the pad's
 *  buttons stay the page's, through `useMenuBack` or its own cancel, and
 *  `onBack` is the same way out, whatever it asks first. */
export function MenuFoot({
    backLabel,
    onBack,
    select = null,
    className,
    children,
}: MenuFootProps) {
    return (
        <Text
            as="div"
            className={`ss-k ss-k-foot${className ? ` ${className}` : ""}`}
        >
            {children}
            {select ? (
                <QuietButton
                    isCompact
                    shortcut={MenuPress.Select}
                    label={select.label}
                    className="ss-k-foot-press ss-k-foot-select"
                    onPress={select.onPress}
                />
            ) : null}
            {onBack ? (
                <QuietButton
                    isCompact
                    shortcut={MenuPress.Back}
                    label={backLabel}
                    className="ss-k-foot-press ss-k-foot-back"
                    onPress={onBack}
                />
            ) : null}
        </Text>
    );
}
