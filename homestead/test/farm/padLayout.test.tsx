// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, onTestFinished } from "vitest";
import {
    trackMovementKeys,
    useAction,
    WorldProvider,
    type PageActionHandle,
} from "@spawnite/engine";
import { readHeldInput } from "@spawnite/engine/testing";
import { farm } from "../../src/farm/farm.plugin";
import { horses } from "../../src/farm/horse.plugin";
import { it, openFarm } from "./farmyard";
import { PadCardRow } from "../../src/farm/PadCardRow";
import {
    connectPad,
    drawEveryControl,
    holdPad,
    padButton,
    padIds,
    placeBoxes,
    pressPad,
} from "./pad";

//  Each farm action a key reaches, a pad's button reaches too: the
//  press does what the key does, through the farm's one pad table.

/** Counts the presses `action` hears while it is mounted. */
function Counter({
    action,
    presses,
}: {
    action: PageActionHandle;
    presses: { count: number };
}) {
    useAction(action, { onPress: () => (presses.count += 1) });
    return null;
}

//  The bag on Y, the book on LT, the map on View, and the card row at
//  hand on the d-pad's left, up or right.
const pagePresses: [string, PageActionHandle, number][] = [
    ["the bag", farm.actions.toggleBag, padButton.Y],
    ["the book", farm.actions.toggleBook, padButton.LeftTrigger],
    ["the map", farm.actions.toggleMap, padButton.View],
    ["the card row from the left", farm.actions.chooseCard, padButton.DpadLeft],
    ["the card row from above", farm.actions.chooseCard, padButton.DpadUp],
    [
        "the card row from the right",
        farm.actions.chooseCard,
        padButton.DpadRight,
    ],
];

it.for(pagePresses)(
    "presses %s on its pad button",
    { timeout: 60_000 },
    async ([, action, button], { scene }) => {
        const { farm: game } = await openFarm(scene);
        onTestFinished(trackMovementKeys(window, game.world));
        const presses = { count: 0 };
        const view = render(
            <WorldProvider world={game.world}>
                <Counter action={action} presses={presses} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const pad = await connectPad();

        await pressPad(pad, button);

        expect(presses.count).toBe(1);
    },
);

//  The horse's call is a press the room hears, so the d-pad's down holds
//  the ride input as H does.
it(
    "calls the horse on the d-pad's down as H does",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { farm: game } = await openFarm(scene);
        onTestFinished(trackMovementKeys(window, game.world));
        const pad = await connectPad();
        onTestFinished(() => {
            window.dispatchEvent(new Event("blur"));
        });

        await holdPad(pad, padButton.DpadDown);

        expect(readHeldInput(game.world, horses.inputs.ride)).toBe(true);
    },
);

/** The focused card's own name, without the glyph the row draws on it. */
const readFocusedCard = () => document.activeElement?.firstChild?.textContent;

/** Three cards in a pad's card row, the middle one lit, each counting
 *  its presses. */
function Cards({
    presses,
    disabled = [],
}: {
    presses: Record<string, number>;
    disabled?: string[];
}) {
    return (
        <PadCardRow>
            {["Wheat", "Carrots", "Corn"].map((name) => (
                <button
                    key={name}
                    type="button"
                    disabled={disabled.includes(name)}
                    aria-pressed={name === "Carrots"}
                    onClick={() => (presses[name] = (presses[name] ?? 0) + 1)}
                >
                    {name}
                </button>
            ))}
        </PadCardRow>
    );
}

//  A pad picks a card by moving to it and pressing A, every card alike,
//  and B steps out of the row with nothing pressed.
it(
    "steps into the card row on the d-pad at its lit card, moves along it, presses the card on A and steps out on B",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { farm: game } = await openFarm(scene);
        onTestFinished(trackMovementKeys(window, game.world));
        //  Three cards in a row.
        drawEveryControl();
        placeBoxes((element) => {
            const index = ["Wheat", "Carrots", "Corn"].indexOf(
                element.firstChild?.textContent ?? "",
            );
            return DOMRect.fromRect({
                x: Math.max(index, 0) * 70,
                width: index >= 0 ? 64 : 1000,
                height: 64,
            });
        });
        Element.prototype.scrollIntoView = () => undefined;
        onTestFinished(() => {
            Reflect.deleteProperty(Element.prototype, "scrollIntoView");
        });
        const presses: Record<string, number> = {};
        const view = render(
            <WorldProvider world={game.world}>
                <Cards presses={presses} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const pad = await connectPad();
        const focused = () => readFocusedCard();

        await pressPad(pad, padButton.DpadUp);
        const entered = focused();
        await pressPad(pad, padButton.DpadRight);
        const moved = focused();
        await pressPad(pad, padButton.A);
        await pressPad(pad, padButton.B);
        const isLeft = !view.container.contains(document.activeElement);

        expect({ entered, moved, presses, isLeft }).toEqual({
            entered: "Carrots",
            moved: "Corn",
            presses: { Corn: 1 },
            isLeft: true,
        });
    },
);

/** Draws the three cards with the pad's route reading them as drawn,
 *  side by side, a keyboard the input in hand. */
async function drawCards(
    scene: Parameters<typeof openFarm>[0],
    disabled: string[] = [],
    padId?: string,
) {
    const { farm: game } = await openFarm(scene);
    onTestFinished(trackMovementKeys(window, game.world));
    drawEveryControl();
    Element.prototype.scrollIntoView = () => undefined;
    onTestFinished(() => {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    const presses: Record<string, number> = {};
    const view = render(
        <WorldProvider world={game.world}>
            <Cards presses={presses} disabled={disabled} />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ" }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyQ" }));
    const pad = await connectPad(padId);
    return { pad, presses };
}

//  The press that picks the pad up is the one that steps in: a player
//  reaching a stake on the keyboard and taking up the pad presses once.
it(
    "steps into the row on the pad's first press after a keyboard",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { pad } = await drawCards(scene);

        await pressPad(pad, padButton.DpadUp);

        expect(readFocusedCard()).toBe("Carrots");
    },
);

//  A disabled card, such as an offer the wallet lacks, takes no press, so
//  the row starts past it, and a row with none that takes a press keeps
//  the pad's A and B for the farm.
it.for([
    { disabled: ["Carrots"], focused: "Wheat" },
    { disabled: ["Wheat", "Carrots", "Corn"], focused: undefined },
])(
    "steps in at the first card that takes a press with $disabled disabled",
    { timeout: 60_000 },
    async ({ disabled, focused }, { scene }) => {
        const { pad } = await drawCards(scene, disabled);

        await pressPad(pad, padButton.DpadUp);

        expect(
            document.activeElement === document.body
                ? undefined
                : readFocusedCard(),
        ).toBe(focused);
    },
);

//  The card a pad stands on shows the button that presses it, in the
//  glyph of the pad in hand: A on an Xbox pad, and B, at the same place,
//  on a Nintendo pad.
it.for([
    { pad: padIds.xbox, glyph: "A button" },
    { pad: padIds.nintendo, glyph: "B button" },
])(
    "draws the pressing button's glyph on the focused card, $glyph",
    { timeout: 60_000 },
    async ({ pad: id, glyph }, { scene }) => {
        const { pad } = await drawCards(scene, [], id);

        await pressPad(pad, padButton.DpadUp);
        const onCard = [
            ...(document.activeElement?.querySelectorAll(
                "[data-gamepad-glyph]",
            ) ?? []),
        ].map((badge) => badge.getAttribute("aria-label"));
        await pressPad(pad, padButton.DpadRight);
        const onNext = [
            ...(document.activeElement?.querySelectorAll(
                "[data-gamepad-glyph]",
            ) ?? []),
        ].map((badge) => badge.getAttribute("aria-label"));

        expect({ onCard, onNext }).toEqual({
            onCard: [glyph],
            onNext: [glyph],
        });
    },
);

//  A row that scrolls, such as the forge's on a phone, brings the card it
//  starts on into view, as the engine does as the focus moves.
it(
    "brings the card the row starts on into view",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { pad } = await drawCards(scene, ["Wheat", "Carrots"]);
        const scrolled: string[] = [];
        Element.prototype.scrollIntoView = function (this: Element) {
            scrolled.push(this.firstChild?.textContent ?? "");
        };

        await pressPad(pad, padButton.DpadUp);

        expect(scrolled).toContain("Corn");
    },
);
