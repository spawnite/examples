import {
    Button,
    ButtonVariant,
    gameInsetLengths,
    Icon,
    isMotionReduced,
    Panel,
    Row,
    Slot,
    Stack,
    Text,
    useSettings,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, m, MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { farmPromptClass, useIsShortScreen } from "../farm/prompt";
import { cardButtonClass } from "../farm/WelcomeBack";

//  The sheet the trade window's half stands in: a Panel at the foot of the
//  screen, as the trade window is, so the HUD lifts it over the move stick
//  and the corner buttons and the player moves with it open, as in Hay
//  Day's and Palia's sheets. Its buttons stand inside its plate, at its foot.

//  On a screen as short as a phone held sideways, the room the HUD leaves
//  over the stick holds no more than a plate's first row, and less at large
//  text. There the sheet stands in the middle at the screen's height, as the
//  night report's card does, moved right and narrowed to clear the stick, so
//  the player still walks while picking, and over the plates beside it:
//  Hay Day's and Stardew Valley's phone menus fill a sideways screen the
//  same way. The right column would clear the stick too, but the minimap
//  and the coins fill it.

//  The HUD caps a Panel at the foot only where it lifts it over the
//  corners, which sets `--slot-room`. Anywhere else a sheet taller than the
//  screen, as at large text, would push its buttons off the bottom.
/** A foot sheet's tallest: the HUD's own room where it sets one, else the
 *  screen less the HUD's margins, 1rem at each edge, and its two row gaps,
 *  0.5rem each. Past it the goods scroll and the buttons stay in view. */
export const footSheetRoom = {
    maxHeight: `var(--slot-room, calc(100dvh - 3rem - ${gameInsetLengths.top} - ${gameInsetLengths.bottom}))`,
};

//  ponytail: the engine's stick, copied: the left inset, the screen's 1rem,
//  the pane's 24 px, the ring's 32 touch-scale units and the 8 its grab
//  reaches past it, then a 0.5rem gap. The offset takes the insets as even,
//  as a phone's are sideways. A room beside the stick the engine's HUD
//  measures would replace it.
const stickRoom = `calc(${gameInsetLengths.left} + 1.5rem + 24px + 40 * clamp(2.8px, 0.625vw, 4px))`;
const besideStickWidth = `min(30rem, calc(100vw - 1rem - ${gameInsetLengths.right} - ${stickRoom}))`;

//  On the smallest phone at large text inside the player app, the room
//  beside the stick is about 128 px, too narrow for a picker's main button
//  and the plate's padding, so a button and a row of goods would show only
//  in part. There the sheet takes the screen's width, as Hay Day's and
//  Stardew Valley's phone menus do, and the stick stays clear under it.
//  CSS cannot compare two lengths, so the width's step is a clamp of their
//  difference made steep, and the shift follows from the width chosen.
/** The least room beside the stick a sheet keeps: a picker's main button
 *  at its least width, 144 px, and the button row's 12 px each side. */
const besideStickLeast = "168px";
/** 0px where the room beside the stick holds the sheet, else the screen
 *  less its margins and the insets, as the engine's corner row takes it. */
const overStickWidth = `clamp(0px, (${besideStickLeast} - ${besideStickWidth}) * 1000000, calc(100vw - 2rem - ${gameInsetLengths.left} - ${gameInsetLengths.right}))`;
const sheetWidth = `max(${besideStickWidth}, ${overStickWidth})`;
/** A short screen's sheet: centred, and moved right as far as its left
 *  edge needs to clear the stick and its right edge keeps the margin, so
 *  the sheet as wide as the screen stands centred. */
const besideStick = {
    ...footSheetRoom,
    maxWidth: sheetWidth,
    translate: `clamp(0px, calc(${stickRoom} - (100vw - ${sheetWidth}) / 2), calc((100vw - ${sheetWidth}) / 2 - 1rem - ${gameInsetLengths.right}))`,
};

/** What `SheetPanel` takes. */
export interface SheetPanelProps {
    /** The sheet's name for a screen reader, such as "Take to town". */
    title: string;
    children: ReactNode;
    /** Over the sheet's width, such as a narrower card's. */
    className?: string;
}

/** Where a sheet stands, grown in from its foot or, in the middle of a
 *  short screen, from its centre. */
export function SheetPanel({
    title,
    children,
    className = "",
}: SheetPanelProps) {
    const isReduced = isMotionReduced(useSettings());
    const isShortScreen = useIsShortScreen();
    return (
        <Panel
            slot={isShortScreen ? Slot.Center : Slot.Bottom}
            style={isShortScreen ? besideStick : footSheetRoom}
            className={`${isShortScreen ? "relative z-10 w-[30rem]" : "w-[min(36rem,calc(100vw-1rem))]"} items-stretch ${className}`}
        >
            <LazyMotion features={domAnimation}>
                <MotionConfig reducedMotion={isReduced ? "always" : "never"}>
                    <m.section
                        aria-label={title}
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{
                            type: "spring",
                            duration: 0.3,
                            bounce: 0.2,
                        }}
                        //  Where the Panel is capped, the goods scroll and
                        //  the X and the buttons stay in view.
                        className={`relative flex min-h-0 flex-col ${isShortScreen ? "origin-center" : "origin-bottom"}`}
                    >
                        {children}
                    </m.section>
                </MotionConfig>
            </LazyMotion>
        </Panel>
    );
}

/** The goods' least room in a sheet: a heading's 1.75rem line, a row of
 *  slots with the strip's 8 px padding, and the 0.75rem of the gap and the
 *  scroll's padding. On the smallest phone at large text, where the buttons
 *  take most of the sheet, the goods still show and the plate scrolls on
 *  to the buttons. */
export const goodsRoomClass =
    "min-h-[calc(2.5rem+var(--farm-small-button)+8px)]";

/** A plate button's width: never past the plate, its label wrapping where
 *  the plate is narrower than the label at large text. */
export const plateButtonClass = "max-w-full text-center";

/** What `SheetPlate` takes. */
export interface SheetPlateProps {
    /** What scrolls over the buttons. */
    children: ReactNode;
    /** A line over the buttons, such as why the last press failed. */
    line?: string | null;
    /** The buttons at the plate's foot. */
    actions: ReactNode;
    /** Over what scrolls, such as the least of it that stays in view. */
    scrollClassName?: string;
}

/** A sheet's wooden plate: what it holds scrolls, and its line and its
 *  buttons stay in view at its foot. Where the buttons and the least of
 *  what scrolls outgrow the sheet, as at large text on the smallest
 *  phones, the plate scrolls whole down to the buttons. Its scroll is
 *  written apart from the `overflow-y-auto` of what it holds, by which a
 *  story finds that. */
export function SheetPlate({
    children,
    line,
    actions,
    scrollClassName = "",
}: SheetPlateProps) {
    return (
        <Stack
            gap="sm"
            align="stretch"
            className={`${farmPromptClass} pointer-events-auto min-h-0 gap-[8px] [overflow-y:auto] bg-[#2a1a10]/95 px-0 pt-[6px] pb-[10px]`}
        >
            {/*  Padded inside the scroll, so a slot's focus ring is not
                 cut at its edge, in rem as PackRows' bag row bleeds past it. */}
            <Stack
                gap="sm"
                align="stretch"
                className={`min-h-0 overflow-y-auto px-3 py-1 ${scrollClassName}`}
            >
                {children}
            </Stack>
            {line && (
                <Text className="shrink-0 px-[12px] text-[#ffd0a0]">
                    {line}
                </Text>
            )}
            <Row
                gap="sm"
                justify="center"
                className="shrink-0 flex-wrap gap-[8px] px-[12px]"
            >
                {actions}
            </Row>
        </Stack>
    );
}

/** What `FootSheet` takes. */
export interface FootSheetProps {
    open: boolean;
    /** The sheet's name for a screen reader, such as "Take to town". */
    title: string;
    /** What the sheet holds over its buttons. */
    children: ReactNode;
    /** A line over the sheet's button, such as why the last press failed. */
    line?: string | null;
    mainLabel: string;
    isMainDisabled?: boolean;
    onMain: () => void;
    onCancel: () => void;
    /** While its press is on its way: no X, and no closing. */
    isBusy?: boolean;
    /** Over what scrolls, as `SheetPlate` takes it. */
    scrollClassName?: string;
}

/** A sheet with an X in its corner and one main button at its foot. */
export function FootSheet({
    open,
    title,
    children,
    line,
    mainLabel,
    isMainDisabled = false,
    onMain,
    onCancel,
    isBusy = false,
    scrollClassName,
}: FootSheetProps) {
    if (!open) return null;
    return (
        <SheetPanel title={title}>
            <SheetPlate
                line={line}
                scrollClassName={scrollClassName}
                actions={
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={onMain}
                        disabled={isBusy || isMainDisabled}
                        className={`${cardButtonClass} ${plateButtonClass} min-w-[min(144px,100%)]`}
                    >
                        {mainLabel}
                    </Button>
                }
            >
                {children}
            </SheetPlate>
            {/*  The X closes it on every device, so no key's hint is
                 drawn. */}
            {!isBusy && (
                <Button
                    variant={ButtonVariant.Plain}
                    label="Close"
                    onPress={onCancel}
                    className="absolute top-[2px] right-0 size-[44px] min-w-[44px] p-0 text-[#fff1cf]"
                >
                    <Icon name="x" className="size-[16px]" />
                </Button>
            )}
        </SheetPanel>
    );
}

/** A sheet's heading. */
export function SheetTitle({ children }: Pick<FootSheetProps, "children">) {
    return (
        <Text className="truncate font-display text-lg text-[#ffe08a]">
            {children}
        </Text>
    );
}
