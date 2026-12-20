import type { ComponentProps } from "react";
import {
    Align,
    formatHudLength,
    Icon,
    Panel,
    Row,
    Slot,
    Text,
} from "@spawnite/engine";
import { hudType } from "./type";

//  The vitals column at the bottom left on one type system: one label
//  style, the HUD's condensed capitals, and one value style, its condensed
//  tabular figures. Each row splits into a gutter for the health's number
//  or a status's icon and a body for the bar or the status's words, so the
//  bar, every status and the chat hint start on one edge. The engine's
//  slot stacks the rows 8 px apart, the column's spacing step. Rust stacks
//  its states as "WET" or "BLEEDING" over its vitals, a word and a value.

/** The column's measures, in HUD units of 1/1080 of the screen's height. */
export const vitals = {
    /** From the screen's padding to the gutter. */
    inset: 16,
    /** The gutter for the number or an icon, its content at its right. */
    gutter: 40,
    /** Between the gutter and the body. */
    gap: 10,
    numberSize: 26,
    labelSize: 14,
} as const;

/** A stronger halo keeps the small capitals legible over sunlit grass. */
const vitalsHalo =
    "[text-shadow:0_0_1px_rgb(0_0_0/90%),0_1px_2px_rgb(0_0_0/85%),0_0_6px_rgb(0_0_0/45%)]";

/** The column's label style: the HUD's condensed capitals. */
export const vitalsLabel = `hud-label ${vitalsHalo}`;

/** The column's value style: the HUD's condensed tabular figures. */
export const vitalsValue = `hud-number ${vitalsHalo}`;

/** How a status reads: a gain in the HUD's amber, a state at rest in its
 *  muted ink, or a danger in its red. */
export enum StatusTone {
    Gain = "gain",
    Rest = "rest",
    Danger = "danger",
}

const toneInk: Readonly<Record<StatusTone, string>> = {
    [StatusTone.Gain]: "var(--hud-accent)",
    [StatusTone.Rest]: "var(--hud-ink-muted)",
    [StatusTone.Danger]: "var(--hud-danger)",
};

export interface StatusLineProps {
    /** Its place in the column's slot. */
    order: number;
    icon: ComponentProps<typeof Icon>["name"];
    /** The state in a word or two, such as "Healing". */
    label: string;
    tone: StatusTone;
    /** What the state does, such as "Slows shades here". */
    detail?: string;
    /** Whether `detail` is a risk the player runs, drawn in the danger red. */
    isRisk?: boolean;
    /** A figure after the label, such as "+2/s". */
    value?: string;
    /** What a screen reader says, where the figure is shorthand. */
    spoken?: string;
}

/** One status in the column over the health: an icon in the gutter, the
 *  state in the label style, and what it does or a figure after it. A
 *  live region, so a screen reader hears it change. */
export function StatusLine({
    order,
    icon,
    label,
    tone,
    detail,
    isRisk = false,
    value,
    spoken,
}: StatusLineProps) {
    const ink = toneInk[tone];
    return (
        <Panel
            slot={Slot.BottomLeft}
            order={order}
            className="items-start"
            style={{ marginLeft: formatHudLength(vitals.inset) }}
        >
            <Row
                role="status"
                //  A soft plate that fades out to the right, as Rust backs
                //  its states, so the words hold on sunlit grass.
                className="bg-[linear-gradient(90deg,transparent_0%,rgb(8_10_9/38%)_12%,rgb(8_10_9/30%)_55%,transparent_100%)]"
                aria-label={
                    spoken ?? [label, value, detail].filter(Boolean).join(", ")
                }
                align={Align.Center}
                style={{
                    gap: formatHudLength(vitals.gap),
                    padding: `${formatHudLength(2)} ${formatHudLength(48)} ${formatHudLength(2)} 0`,
                }}
            >
                <Row
                    style={{
                        width: formatHudLength(vitals.gutter),
                        justifyContent: "flex-end",
                        color: ink,
                    }}
                >
                    <Icon
                        name={icon}
                        className="size-[calc(var(--hud-unit)*22)] text-current drop-shadow-[0_1px_2px_rgb(0_0_0/70%)]"
                    />
                </Row>
                <Row align={Align.Center} style={{ gap: formatHudLength(8) }}>
                    <Text
                        className={vitalsLabel}
                        style={hudType(vitals.labelSize, ink)}
                    >
                        {label}
                    </Text>
                    {value && (
                        <Text
                            className={vitalsValue}
                            style={hudType(vitals.labelSize + 1, ink)}
                        >
                            {value}
                        </Text>
                    )}
                    {detail && (
                        <Text
                            className={vitalsLabel}
                            style={hudType(
                                vitals.labelSize,
                                isRisk ? "var(--hud-danger)" : "var(--hud-ink)",
                            )}
                        >
                            {detail}
                        </Text>
                    )}
                </Row>
            </Row>
        </Panel>
    );
}
