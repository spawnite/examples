import {
    Align,
    Bar,
    Button,
    ButtonVariant,
    formatHudLength,
    Gap,
    Icon,
    InputPrompt,
    Justify,
    Row,
    Stack,
    Text,
    type InputPromptProps,
} from "@spawnite/engine";
import type { CSSProperties, ReactNode, Ref } from "react";
import { materialNames } from "../gathering/kinds";
import { Material, type Materials } from "../gathering/resources";
import { ItemPicture } from "../items/ItemPicture";

//  The look's shared parts, as wiki/ui/style.md draws them: the lit card,
//  the key chip, the one main action, the locked action, the flame bar,
//  the bone gauge and the net-first ledger row. Their look is the `ll-`
//  classes in src/styles.css; these lay out what each shows.

/** The input a key chip names, as `InputPrompt` takes it. */
export type KeyInput = InputPromptProps["input"];

/** A card's warmth: a lit plate, or a lost night's cold one. */
export enum CardTone {
    Warm = "warm",
    Cold = "cold",
}

/** The class a cold part adds to its own. */
const coldClass = (tone: CardTone) =>
    tone === CardTone.Cold ? " ll-cold" : "";

/** What `LitCard` takes. */
export interface LitCardProps {
    children?: ReactNode;
    tone?: CardTone;
    /** Its width in HUD units. */
    width: number;
    /** Its padding in HUD units, top, sides and foot. */
    padding?: readonly [number, number, number];
    label?: string;
    role?: string;
    /** A class beside the card's own, such as a screen's layout. */
    className?: string;
    style?: CSSProperties;
    ref?: Ref<HTMLDivElement>;
}

/** The lit card: a soot plate lit along its top edge, corner ticks and a
 *  faint grain, warm or cold. */
export function LitCard({
    children,
    tone = CardTone.Warm,
    width,
    padding = [28, 28, 28],
    label,
    role,
    className = "",
    style,
    ref,
}: LitCardProps) {
    const [top, sides, foot] = padding;
    return (
        <Stack
            ref={ref}
            gap={Gap.None}
            align={Align.Stretch}
            className={`ll-card${coldClass(tone)}${className && ` ${className}`}`}
            role={role}
            aria-label={label}
            style={{
                width: formatHudLength(width),
                maxWidth: "calc(100vw - 32px)",
                padding: `${formatHudLength(top)} ${formatHudLength(sides)} ${formatHudLength(foot)}`,
                ...style,
            }}
        >
            {children}
        </Stack>
    );
}

/** The player's own key for `input`, in a key cap. */
export function KeyChip({ input }: { input: KeyInput }) {
    return (
        <Text className="ll-keyed">
            <InputPrompt input={input} />
        </Text>
    );
}

/** What `MainAction` takes. */
export interface MainActionProps {
    input: KeyInput;
    label: string;
    /** Cold on a lost night's card, with no celebration. */
    tone?: CardTone;
    onPress: () => void;
    ref?: Ref<HTMLButtonElement>;
}

/** The card's one main action: amber and full width, its key at the left. */
export function MainAction({
    input,
    label,
    tone = CardTone.Warm,
    onPress,
    ref,
}: MainActionProps) {
    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            className={`ll-action${coldClass(tone)}`}
            classNames={{ icon: "ll-action-face" }}
            onPress={onPress}
        >
            <KeyChip input={input} />
            {label}
        </Button>
    );
}

/** A quiet key at a card's foot: its cap and its word, such as Esc Close. */
export function QuietKey({
    input,
    label,
    onPress,
    ref,
}: {
    input: KeyInput;
    label: string;
    onPress: () => void;
    ref?: Ref<HTMLButtonElement>;
}) {
    return (
        <Button
            ref={ref}
            variant={ButtonVariant.Plain}
            className="ll-quiet"
            classNames={{ icon: "ll-action-face" }}
            onPress={onPress}
        >
            <KeyChip input={input} />
            {label}
        </Button>
    );
}

/** What `LockedAction` takes. */
export interface LockedActionProps {
    /** The action's name, small above with a lock, such as "Ring again". */
    name: string;
    /** Its key, drawn dim beside the name. */
    input?: KeyInput;
    /** What unlocks it, in the order they clear, at most two: the first
     *  is the main line, such as "Gather 12 more embers", the second the
     *  line after it, such as "Then gather 3 embers". */
    needs: readonly [ReactNode] | readonly [ReactNode, ReactNode];
}

/** An action that cannot act yet, leading with the act that unlocks it. */
export function LockedAction({ name, input, needs }: LockedActionProps) {
    const [first, then] = needs;
    return (
        <Stack
            gap={Gap.None}
            className="ll-locked"
            role="group"
            aria-label={`${name}, locked`}
        >
            <Text className="ll-locked-name">
                <Icon
                    name="lock"
                    className="size-[calc(var(--hud-unit)*14)] text-current"
                />
                {input && <KeyChip input={input} />}
                {name}
            </Text>
            <Text className="ll-locked-need">{first}</Text>
            {then && <Text className="ll-locked-then">{then}</Text>}
        </Stack>
    );
}

/** The share under which the lantern's flame reads as low, in the harm
 *  red: a third. */
export const lowFlameShare = 1 / 3;

/** Whether a flame at `share` of its full measure is low. */
export const isLowFlame = (share: number) => share < lowFlameShare;

/** What `FlameBar` takes. */
export interface FlameBarProps {
    /** The flame's share of its full measure, 0 to 1. */
    share: number;
    /** Changes at each bite, which pulses the bar once. */
    biteKey?: number;
}

/** The lantern's flame in a night, 150 units wide: amber to a bright tip,
 *  red and taller under a third, and one pulse at each bite. */
export function FlameBar({ share, biteKey = 0 }: FlameBarProps) {
    const clamped = Math.min(Math.max(share, 0), 1);
    const isLow = isLowFlame(clamped);
    return (
        <Bar
            //  A new key at each bite draws the bar again, which starts
            //  its pulse again.
            key={biteKey}
            label="Lantern flame"
            value={Math.round(clamped * 100)}
            maximum={100}
            color={isLow ? "var(--hud-danger)" : "var(--hud-accent)"}
            className={`ll-flame${isLow ? " ll-low" : ""}${biteKey > 0 ? " ll-bit" : ""}`}
            classNames={{ fill: "ll-flame-fill" }}
        />
    );
}

/** What `BoneGauge` takes. */
export interface BoneGaugeProps {
    /** Segments full. */
    filled: number;
    segments: number;
    label: string;
    /** Its width in HUD units. */
    width: number;
}

/** A store, such as the lantern's fuel, as bone segments: never the
 *  flame's amber. Its name carries its count, such as "Fuel, 3 of 10". */
export function BoneGauge({ filled, segments, label, width }: BoneGaugeProps) {
    const full = Math.min(Math.max(Math.round(filled), 0), segments);
    return (
        <Row
            gap={Gap.None}
            align={Align.Stretch}
            role="img"
            aria-label={`${label}, ${full} of ${segments}`}
            className="ll-gauge"
            style={{ width: formatHudLength(width) }}
        >
            {Array.from({ length: segments }, (_, index) => (
                <Text
                    key={index}
                    className={index >= full ? "ll-bone ll-empty" : "ll-bone"}
                >
                    {null}
                </Text>
            ))}
        </Row>
    );
}

/** How a ledger row's amounts read. */
export enum LedgerTone {
    /** The row the card leads with, large: a net in red for a loss, or
     *  what was won in amber. */
    Lead = "lead",
    /** A row after it, in bone ink. */
    Plain = "plain",
}

/** One row of a net-first ledger: its label and each material's count,
 *  signed where it leads. */
export interface LedgerRowData {
    label: string;
    amounts: Materials;
    tone: LedgerTone;
    /** For a lead row: whether its amounts came back or were lost. */
    sign?: "+" | "-";
}

/** A count's digits with its sign, a true minus for a loss. */
export const formatSigned = (count: number, sign?: "+" | "-") =>
    sign === "-" ? `−${count}` : sign === "+" ? `+${count}` : `${count}`;

/** Each lead sign's ink. */
const leadInks = { "+": "var(--hud-accent)", "-": "var(--hud-harm-ink)" };

/** A ledger row: its label at the left, each material's count beside its
 *  icon at the right. */
export function LedgerRow({ row }: { row: LedgerRowData }) {
    const isLead = row.tone === LedgerTone.Lead;
    const ink = isLead && row.sign ? leadInks[row.sign] : "var(--hud-ink)";
    const amounts = (
        Object.entries(row.amounts) as [Material, number][]
    ).filter(([, count]) => count > 0);
    return (
        <Row
            role="row"
            aria-label={row.label}
            justify={Justify.Between}
            gap={Gap.None}
            style={{ columnGap: formatHudLength(12) }}
        >
            <Text
                className="ll-label"
                style={isLead ? { color: "var(--hud-ink)" } : undefined}
            >
                {row.label}
            </Text>
            <Row gap={Gap.None} style={{ columnGap: formatHudLength(14) }}>
                {amounts.map(([material, count]) => (
                    <Text
                        key={material}
                        className="ll-number ll-amount"
                        aria-label={`${formatSigned(count, row.sign)} ${materialNames[material].displayName.toLowerCase()}`}
                        style={{
                            color: ink,
                            fontSize: formatHudLength(isLead ? 34 : 24),
                            fontWeight: isLead ? 800 : 750,
                        }}
                    >
                        {formatSigned(count, row.sign)}
                        <Text
                            className="ll-amount-icon"
                            style={{
                                //  The lantern's amber for its ember, bone
                                //  for the rest, since blackwood's own
                                //  colour is the plate's.
                                color:
                                    material === Material.Ember
                                        ? "var(--hud-accent)"
                                        : "var(--hud-ink-muted)",
                            }}
                        >
                            <ItemPicture
                                item={material}
                                flat={materialNames[material].icon}
                                glyphClassName={
                                    isLead
                                        ? "size-[calc(var(--hud-unit)*26)]"
                                        : "size-[calc(var(--hud-unit)*20)]"
                                }
                                pictureClassName={
                                    isLead
                                        ? "size-[calc(var(--hud-unit)*34)]"
                                        : "size-[calc(var(--hud-unit)*26)]"
                                }
                            />
                        </Text>
                    </Text>
                ))}
            </Row>
        </Row>
    );
}
