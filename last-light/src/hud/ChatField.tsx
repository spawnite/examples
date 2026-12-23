import {
    Align,
    engineActions,
    Hud,
    InputPrompt,
    Row,
    Text,
    TextChat,
    useTextChat,
    useWorldRead,
} from "@spawnite/engine";
import {
    readLocalPlayer,
    readPlayerId,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useState } from "react";
import { findPlayerGroup } from "../group/group";
import { hudType } from "./type";
import { vitals, vitalsLabel } from "./StatusLine";

//  The engine's text chat on the HUD's tokens: square plates and the HUD's
//  face, and an idle field with no plate that shows the chat key in a key
//  cap and "Chat", as the moment's actions over the equipment bar show
//  theirs, so the corner holds no empty box until the player opens it.
//  Arc Raiders, Fortnite and The Division 2 show no idle chat at all.
//  The cap keeps the key discoverable while it is needed: for a newcomer,
//  and while another player's message stands in the pane, as Rust and Arc
//  Raiders show nothing until a message comes.
const chatLook = [
    //  The column's width, from its edge, the vitals' inset in from the
    //  screen's padding, to the health bar's end, and never past a narrow
    //  window, as the engine's pane keeps.
    "ml-[calc(var(--hud-unit)*16)] w-[min(calc(var(--hud-unit)*310),calc(100vw-2rem-var(--hud-unit)*16))]",
    //  The open pane is the field's one plate, on the column's square
    //  corners and hairline, the hairline in the HUD's ink at 55% while
    //  the field has focus. The field draws no box of its own inside it,
    //  so the corner never reads as a browser form.
    "rounded-[2px] border has-[input:focus]:border-[color-mix(in_srgb,var(--hud-ink)_55%,transparent)]",
    //  While the player types, the plate at 60% of the menu's surface, so
    //  play shows through it: the blur and the lines' shadow keep the text
    //  legible.
    "has-[input:focus]:bg-[color-mix(in_srgb,var(--color-menu-surface)_60%,transparent)]",
    //  The keyboard's focus mark: a 2 px bar of ink down the plate's left
    //  edge in place of the engine's white ring round the field, so focus
    //  still shows (WCAG 2.4.7) and never reads as a caret in the text.
    "has-[input:focus-visible]:shadow-[inset_2px_0_0_var(--hud-ink)]",
    "[&_input]:rounded-none [&_input]:border-transparent [&_input]:bg-transparent",
    "[&_input]:px-[calc(var(--hud-unit)*12)] [&_input]:caret-(--hud-ink)",
    "[&_input]:font-(family-name:--hud-font) [&_input]:text-[calc(var(--hud-unit)*14)] [&_input]:text-(--hud-ink)",
    //  Under 16 px, an iPhone zooms the page to the field.
    "pointer-coarse:[&_input]:text-base",
    "[&_input]:placeholder:text-[color-mix(in_srgb,var(--hud-ink)_80%,transparent)]",
    "[&_input:focus-visible]:ring-0 [&_input:focus-visible]:ring-offset-0",
    "[&_input:not(:focus)]:[text-shadow:0_1px_3px_rgb(0_0_0/65%)]",
].join(" ");

/** The pixels from the pane's edge to the hint's start: the pane's 1 px
 *  edge and 8 px padding, and the hint's own 8 px. */
const hintOffset = 17;

/** Seconds the hint stands after another player's message lands, as long
 *  as the idle pane shows the message. */
const hintAfterMessageSeconds = 10;

/** Whether the local player is in no group yet, as a newcomer starts. */
function isNewcomer(world: World) {
    const player = readLocalPlayer(world);
    return !!player && findPlayerGroup(world, readPlayerId(player)) === null;
}

/** Whether the hint shows: for a newcomer, and for a while after another
 *  player's message lands. */
function useIsHintShown() {
    const isNew = useWorldRead(isNewcomer);
    const newest =
        useTextChat()
            .messages.filter((each) => !each.isOwn)
            .at(-1)?.id ?? null;
    const [seen, setSeen] = useState(newest);
    const [landed, setLanded] = useState<number | null>(null);
    if (seen !== newest) {
        setSeen(newest);
        setLanded(newest);
    }
    useEffect(() => {
        if (landed === null) return;
        const timer = setTimeout(
            () => setLanded(null),
            hintAfterMessageSeconds * 1000,
        );
        return () => clearTimeout(timer);
    }, [landed]);
    return isNew || landed !== null;
}

/** The idle hint: the key in the column's gutter, under the status
 *  block's icons, and "Chat" on the bar's edge, in the column's label
 *  style, while it is needed. */
function ChatHint() {
    if (!useIsHintShown()) return null;
    return (
        <Row
            align={Align.Center}
            className="ll-dims-in-wave"
            style={{ gap: `calc(var(--hud-unit) * ${vitals.gap})` }}
        >
            <Row
                style={{
                    //  The pane stands at the column's edge, `vitals.inset`
                    //  in, so the key ends at the gutter's end.
                    width: `calc(var(--hud-unit) * ${vitals.gutter} - ${hintOffset}px)`,
                    justifyContent: "flex-end",
                }}
            >
                <Text style={hudType(15)}>
                    <InputPrompt input={engineActions.textChat} />
                </Text>
            </Row>
            <Text
                className={vitalsLabel}
                style={hudType(
                    vitals.labelSize,
                    "color-mix(in srgb, var(--hud-ink) 80%, transparent)",
                )}
            >
                Chat
            </Text>
        </Row>
    );
}

/** The chat pane at the bottom left, over the player's health. In a Hud,
 *  since the scene's views draw in the canvas and TextChat draws HTML
 *  where it stands. Idle, it shows the hint alone, so the log keeps off
 *  the play until a new message comes or the player opens the chat. */
export function ChatField() {
    return (
        <Hud>
            <TextChat
                className={chatLook}
                idleHint={<ChatHint />}
                idleMessages={0}
            />
        </Hud>
    );
}
