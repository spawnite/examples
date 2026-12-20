// @vitest-environment node
import { expect, it } from "vitest";
import {
    isActionsInPageScroll,
    type PageScrollOptions,
} from "../../src/farm/BagTray";

//  Bread's page in the player app on a phone held sideways, as a play
//  measures it: at 100% text the presses fit on one line, at 200% they
//  wrap onto two.
const oneLine: PageScrollOptions = {
    pageTallest: 158,
    plateChrome: 24,
    headHeight: 65,
    actionsHeight: 49,
};

const wrapped: PageScrollOptions = {
    pageTallest: 118,
    plateChrome: 44,
    headHeight: 129,
    actionsHeight: 114,
};

it.each([
    {
        page: "with a one-line footer at 100%",
        options: oneLine,
        isInScroll: false,
    },
    {
        page: "with a one-line footer a page 40 px shorter",
        options: { ...oneLine, pageTallest: 118 },
        isInScroll: true,
    },
    {
        page: "with a wrapped footer at 200%",
        options: wrapped,
        isInScroll: true,
    },
    {
        page: "with a wrapped footer on a desktop's tall page",
        options: { ...wrapped, pageTallest: 600 },
        isInScroll: false,
    },
    {
        page: "not laid out yet",
        options: { ...wrapped, headHeight: 0, pageTallest: -8 },
        isInScroll: false,
    },
])(
    "scrolls the page's presses with its head only where under it they would hide the head: $page",
    ({ options, isInScroll }) => {
        expect(isActionsInPageScroll(options)).toBe(isInScroll);
    },
);
