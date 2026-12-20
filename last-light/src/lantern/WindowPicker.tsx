import { PressArea } from "./PressArea";
import {
    Align,
    Button,
    ButtonVariant,
    Gap,
    Justify,
    Row,
    Slider,
    Stack,
    takeCancel,
    Text,
} from "@spawnite/engine";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { materialNames, type Material } from "../gathering/resources";
import { readMaterialWord } from "./windowState";
import { ThingPicture } from "./WindowThings";

//  How much to put in or to feed, the one confirmation of every put and
//  every feed: the lantern's need or its tank and the player's bag bound
//  it, and nothing leaves the bag before its action. The engine's `cancel`
//  or a click outside cancels it alone, leaving the window open.

/** The picker's card. */
export function WindowPicker({
    material,
    most,
    opening,
    held,
    action,
    readNote,
    isPointer,
    onPut,
    onClose,
}: {
    material: Material;
    /** The most the action could take now. */
    most: number;
    /** The amount it opens on. */
    opening: number;
    /** What the player has to put, a count or words such as "3 carried,
     *  42 banked", so embers never read as one merged number. */
    held: number | string;
    /** The action's word, such as "Put in". */
    action: string;
    /** What the amount does, such as "All it takes", or null. */
    readNote: (count: number) => string | null;
    /** Whether the last focus came from a pointer, which draws no ring. */
    isPointer: boolean;
    onPut: (count: number) => void;
    onClose: () => void;
}) {
    const [asked, setAsked] = useState(opening);
    //  Focus opens on its first control, the slider where it moves, so the
    //  keys work it from the start.
    const cardRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        cardRef.current
            ?.querySelector<HTMLElement>(
                "input:not(:disabled), button:not(:disabled)",
            )
            ?.focus();
    }, []);
    const close = useEffectEvent(onClose);
    useEffect(() => takeCancel(() => close(), { root: cardRef.current }), []);
    //  Another player's put may leave less to ask for.
    const count = Math.min(Math.max(asked, 1), most);
    const note = readNote(count);
    const step = (by: number) => (
        <Button
            variant={ButtonVariant.Plain}
            className="ll-lw-step"
            classNames={{ icon: "ll-lw-put-face" }}
            disabled={by > most}
            onPress={() => setAsked(by)}
        >
            {by}
        </Button>
    );
    return (
        <PressArea className="ll-lw-picker-back" onClickOutside={onClose}>
            <Stack
                ref={cardRef}
                gap={Gap.None}
                align={Align.Stretch}
                role="group"
                aria-label={`How many ${readMaterialWord(material, 2)}`}
                className="ll-card ll-lw-picker"
                data-pointer={isPointer ? "" : undefined}
            >
                <Row gap={Gap.None} justify={Justify.Between}>
                    <Row gap={Gap.None} className="ll-lw-picker-count">
                        <ThingPicture
                            item={material}
                            className="ll-lw-need-picture"
                        />
                        <Text className="ll-number">{count}</Text>
                    </Row>
                    <Text className="ll-body ll-lw-picker-all">
                        {materialNames[material].displayName}
                    </Text>
                </Row>
                {/* Its own line: an ember's note names its source and two
                    counts, too long to stand beside the amount. */}
                <Text className="ll-body ll-lw-note">
                    {note === null ? "" : `${note}. `}You have {held}
                </Text>
                <Slider
                    label={`How many ${readMaterialWord(material, 2)}`}
                    min={1}
                    max={most}
                    value={count}
                    disabled={most <= 1}
                    onChange={setAsked}
                    className="ll-lw-slider"
                />
                <Row
                    gap={Gap.None}
                    align={Align.Stretch}
                    className="ll-lw-steps"
                >
                    {step(1)}
                    {step(10)}
                    <Button
                        variant={ButtonVariant.Plain}
                        className="ll-lw-step"
                        classNames={{ icon: "ll-lw-put-face" }}
                        onPress={() => setAsked(most)}
                    >
                        All
                    </Button>
                    <Button
                        variant={ButtonVariant.Plain}
                        className="ll-action ll-lw-put-in"
                        classNames={{ icon: "ll-action-face" }}
                        onPress={() => onPut(count)}
                    >
                        {action}
                    </Button>
                </Row>
            </Stack>
        </PressArea>
    );
}
