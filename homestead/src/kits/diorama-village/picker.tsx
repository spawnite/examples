import {
    Button,
    ButtonVariant,
    Image,
    InputType,
    Panel,
    readBoundKeys,
    Slot,
    Text,
    useAction,
    usePreferredInput,
    type PageActionHandle,
    type ResponsiveSlot,
} from "@spawnite/engine";
import { useCallback, useEffect, useRef, useState, type Ref } from "react";

//  Stardew Valley chooses a seed on the toolbar, by its number key or a
//  click, and plants it with the next press; Hay Day opens a tray of its
//  crops at a field, each with its picture. A picker here is that tray: a
//  card a choice, chosen by a click, a tap or its key, which a game shows
//  at the press it serves, such as a tilled plot, and plants on the press.

/** One choice a `Picker` offers. */
export interface PickerOption<Id extends string = string> {
    /** What `onChoose` receives. */
    id: Id;
    /** Its name, under its picture. */
    label: string;
    /** Its picture's URL, such as `paintTextureImage` gives for a card. */
    image?: string;
    /** A line under its name, such as its price. */
    detail?: string;
    /** The page action that chooses it from the keyboard, whose first key
     *  its card shows. */
    action?: PageActionHandle;
}

//  A click focuses the card it chose, and a focused button owns Space, so
//  the next Space would choose the card again rather than reach the game's
//  press. A card a pointer chose lets the focus go; one a keyboard reached
//  keeps it, as a tray's focus does for a keyboard player. Motion's press
//  fires a pointerdown of no pointer type on Enter, which is the keyboard's,
//  and a key pressed since a pointer's press, such as one dragged off a
//  card, makes the next choice the keyboard's.
/** Lets go of the focus a pointer's press gave, on the press it served,
 *  and says whether it did: for a game's own button beside a picker, such
 *  as one that applies the choice, whose focus would take Space too. */
export function useReleasePointerFocus() {
    const pointedRef = useRef<EventTarget | null>(null);
    useEffect(() => {
        const note = (event: PointerEvent) => {
            pointedRef.current = event.pointerType ? event.target : null;
        };
        const forget = () => {
            pointedRef.current = null;
        };
        window.addEventListener("pointerdown", note, { capture: true });
        // oxlint-disable-next-line restricted/raw-key-listener -- ponytail: clears the remembered pointer target on any key so keyboard choices keep focus.
        window.addEventListener("keydown", forget, { capture: true });
        return () => {
            window.removeEventListener("pointerdown", note, { capture: true });
            window.removeEventListener("keydown", forget, { capture: true });
        };
    }, []);
    return () => {
        const focused = document.activeElement;
        const pointed = pointedRef.current;
        pointedRef.current = null;
        const isPointed =
            focused instanceof HTMLElement &&
            pointed instanceof Node &&
            focused.contains(pointed);
        if (isPointed) focused.blur();
        return isPointed;
    };
}

/** What `Picker` takes. */
export interface PickerProps<Id extends string> {
    options: readonly PickerOption<Id>[];
    /** The choice that stands, which its card shows pressed: one of
     *  `options`' ids, which the ids alone infer. */
    chosen: NoInfer<Id>;
    onChoose: (id: Id) => void;
    /** Classes on each card, as `Button` merges them; the chosen one
     *  carries `aria-pressed`, so `aria-pressed:` styles it. */
    className?: string;
    /** A ref to each option's card by its id, such as for a `HudMarker`
     *  to ring one, as `PickerSlot`'s `ref` reaches its own card. */
    cardRefs?: Partial<Record<Id, Ref<HTMLButtonElement>>>;
}

/** Points `ref` at `element` and returns React 19's cleanup: the
 *  callback's own, where it returns one, else a detach with null, as the
 *  engine's `Button` hands on its `ref`. */
function attachRef<T>(ref: Ref<T> | undefined, element: T) {
    if (typeof ref === "function") {
        const cleanup = ref(element);
        return () => {
            if (typeof cleanup === "function") cleanup();
            else ref(null);
        };
    }
    if (ref) ref.current = element;
    return () => {
        if (ref) ref.current = null;
    };
}

/** The cap of `action`'s first key, such as `1` for `Digit1`. */
const readKeyCap = (action: PageActionHandle) =>
    (readBoundKeys(action)[0] ?? "").replace(/^(Key|Digit)/, "");

interface PickerKeyProps {
    action: PageActionHandle;
    onPress: () => void;
}

/** Chooses on `action`'s key while it is mounted. */
function PickerKey({ action, onPress }: PickerKeyProps) {
    useAction(action, { onPress });
    return null;
}

/** A card a choice, each with its picture, its name, its line and its
 *  key: a click, a tap or the key chooses it. The cards stand in a
 *  `Panel`, `flex-row` for a row, which a game shows while the choice is
 *  open. */
export function Picker<Id extends string>({
    options,
    chosen,
    onChoose,
    className,
    cardRefs,
}: PickerProps<Id>) {
    const releasePointerFocus = useReleasePointerFocus();
    const isPad = usePreferredInput() === InputType.Gamepad;
    //  A card the keyboard chose remounts under its new key, so the card
    //  the choice moved to takes the focus back on its mount.
    const isRefocusRef = useRef(false);
    useEffect(() => {
        isRefocusRef.current = false;
    });
    const refocus = useCallback((card: HTMLButtonElement | null) => {
        if (!card || !isRefocusRef.current) return;
        isRefocusRef.current = false;
        card.focus();
    }, []);
    return (
        <>
            {options.map(({ id, label, image, detail, action }) => {
                const key = action && readKeyCap(action);
                const isChosen = id === chosen;
                return (
                    <Button
                        //  A new key as the choice moves, so the card shows it
                        //  on that frame rather than over Button's eased dim,
                        //  as a tray's highlight snaps.
                        key={`${id} ${String(isChosen)}`}
                        {...((isChosen || cardRefs?.[id]) && {
                            ref: (card: HTMLButtonElement) => {
                                if (isChosen) refocus(card);
                                return attachRef(cardRefs?.[id], card);
                            },
                        })}
                        variant={ButtonVariant.Plain}
                        pressed={isChosen}
                        label={detail ? `${label}, ${detail}` : label}
                        {...(key && { keyShortcuts: key })}
                        onPress={() => {
                            onChoose(id);
                            isRefocusRef.current =
                                !releasePointerFocus() && !isChosen;
                        }}
                        className={`px-2 py-1.5 text-sm ${className ?? ""}`}
                        classNames={{ icon: "flex-col items-center gap-0.5" }}
                    >
                        {image && (
                            <Image
                                src={image}
                                label=""
                                className="size-10 [image-rendering:pixelated]"
                            />
                        )}
                        <Text className="text-inherit">{label}</Text>
                        {detail && (
                            <Text size="xs" className="text-inherit opacity-80">
                                {detail}
                            </Text>
                        )}
                        {key && !isPad && (
                            <Text
                                as="kbd"
                                className="absolute top-0.5 left-1 text-[10px] text-inherit opacity-70 pointer-coarse:hidden"
                            >
                                {key}
                            </Text>
                        )}
                        {action && (
                            <PickerKey
                                action={action}
                                onPress={() => onChoose(id)}
                            />
                        )}
                    </Button>
                );
            })}
        </>
    );
}

//  Stardew Valley keeps the seed it plants on its toolbar, always in sight
//  and switched by a number key from anywhere; Animal Crossing's tool ring
//  opens from anywhere too. A slot here is that: the choice in sight, its
//  keys bound wherever the player stands, and a tap that opens the picker.

/** What `PickerSlot` takes. */
export interface PickerSlotProps<Id extends string> extends PickerProps<Id> {
    /** What the choice is, before its name in the slot's accessible name,
     *  such as `"Seed"` for "Seed: Wheat". */
    label: string;
    /** Where the slot stands. @defaultValue `Slot.BottomRight` */
    slot?: Slot | ResponsiveSlot;
    /** Where its picker opens. @defaultValue `Slot.Bottom` */
    pickerSlot?: Slot | ResponsiveSlot;
    /** Holds the picker open, such as while the player stands at the press
     *  it serves. */
    open?: boolean;
    /** The slot's card, such as a guide's marker points at. */
    ref?: Ref<HTMLButtonElement>;
}

/** The choice that stands, its picture and name in a card in the HUD, its
 *  options' keys choosing from anywhere: a click or a tap opens a `Picker`
 *  of the options, and a choice shuts it. */
export function PickerSlot<Id extends string>({
    label,
    slot = Slot.BottomRight,
    pickerSlot = Slot.Bottom,
    open = false,
    ref,
    ...picker
}: PickerSlotProps<Id>) {
    const { options, chosen, onChoose, className } = picker;
    const [isOpened, setIsOpened] = useState(false);
    const releasePointerFocus = useReleasePointerFocus();
    const isOpen = open || isOpened;
    const shown = options.find(({ id }) => id === chosen);
    const problem = shown
        ? null
        : `PickerSlot "${label}": the chosen "${chosen}" is none of its options (${options.map(({ id }) => id).join(", ") || "none"}). Pass one of the options' ids as chosen, and move it when its option leaves.`;
    //  ponytail: the type holds a literal list's ids; a list that changes
    //  at run time, or a choice from a save, needs the check, and a built
    //  game logs it and shows the id with no picture.
    if (problem && import.meta.env.DEV) throw new Error(problem);
    useEffect(() => {
        if (problem) console.error(problem);
    }, [problem]);
    return (
        <>
            <Panel slot={slot}>
                <Button
                    //  A new key as the choice moves, so the slot shows it on
                    //  that frame, as the picker's cards snap.
                    key={chosen}
                    ref={ref}
                    variant={ButtonVariant.Plain}
                    label={`${label}: ${shown?.label ?? chosen}`}
                    onPress={() => {
                        setIsOpened(!isOpened);
                        releasePointerFocus();
                    }}
                    className={`px-2 py-1.5 text-sm ${className ?? ""}`}
                    classNames={{ icon: "flex-col items-center gap-0.5" }}
                >
                    {shown?.image && (
                        <Image
                            src={shown.image}
                            label=""
                            className="size-10 [image-rendering:pixelated]"
                        />
                    )}
                    <Text className="text-inherit">
                        {shown?.label ?? chosen}
                    </Text>
                </Button>
            </Panel>
            {isOpen ? (
                <Panel slot={pickerSlot} className="flex-row gap-1.5">
                    <Picker
                        {...picker}
                        onChoose={(id) => {
                            onChoose(id);
                            setIsOpened(false);
                        }}
                    />
                </Panel>
            ) : (
                //  The picker binds the keys while it shows.
                options.map(
                    ({ id, action }) =>
                        action && (
                            <PickerKey
                                key={id}
                                action={action}
                                onPress={() => onChoose(id)}
                            />
                        ),
                )
            )}
        </>
    );
}
