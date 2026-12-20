import { Button, ButtonVariant, Panel } from "@spawnite/engine";
import type { ReactNode, RefObject } from "react";
import { PlateBoxMark } from "./plateBox";
import { farmPromptClass, GoalColumnCard, useGoalColumnPlace } from "./prompt";

/** What `GoalColumnPanel` takes. */
export interface GoalColumnPanelProps {
    /** Classes over the plate's own, such as a milestone's gold rim. */
    className?: string;
    /** A press that closes the plate, drawn as a cross at its top right;
     *  none draws no cross. */
    onClose?: () => void;
    /** A ref the plate's element is handed to, such as for a ring. */
    plateRef?: RefObject<HTMLElement | null>;
    children: ReactNode;
}

/** A goal plate's wooden panel, the chain's, a gate's or a lesson's, where
 *  `useGoalColumnPlace` stands it, with its box measured for the markers
 *  it keeps clear of. Its padding and its cross are in px, so large text
 *  grows its words alone. */
export function GoalColumnPanel({
    className = "",
    onClose,
    plateRef,
    children,
}: GoalColumnPanelProps) {
    const place = useGoalColumnPlace(GoalColumnCard.Goal);
    return (
        <Panel
            slot={place.slot}
            order={place.order}
            className={`${farmPromptClass} ${place.className} px-[12px] py-[8px] ${className}`}
        >
            <PlateBoxMark plateRef={plateRef} />
            {children}
            {onClose && (
                <Button
                    variant={ButtonVariant.Plain}
                    label="Close"
                    onPress={onClose}
                    className="-mt-[8px] -mr-[8px] size-[44px] shrink-0 p-0 text-[20px] leading-none text-inherit opacity-70"
                >
                    ×
                </Button>
            )}
        </Panel>
    );
}
