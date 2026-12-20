// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { ItemPicture } from "../../src/items/ItemPicture";
import { preloadItemPictures } from "../../src/items/preloadPictures";
import { WeaponId } from "../../src/weapons/arms";
import { stubPictures } from "./pictureStubs";

//  A screen that draws an item's picture beside its text draws a glyph
//  until the page has loaded the picture, and for good where it fails, so
//  a first open never shows an empty row. jsdom loads no picture, so one
//  here fails unless a test stands the loading in.

const classes = { glyphClassName: "glyph", pictureClassName: "picture" };

/** Lets the macrotask queue run, so a failed load has settled. */
const settle = () => new Promise((done) => setTimeout(done, 20));

it("draws the glyph until the picture is loaded, then the picture from its local address", async () => {
    stubPictures();
    const { container } = render(
        <ItemPicture item="sulfur" flat="flame" {...classes} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.glyph")).not.toBeNull();
    const picture = await screen.findByRole("presentation");
    expect(picture.getAttribute("src")).toBe(
        "blob:assets/ui/items/sulfur.webp",
    );
    expect(container.querySelector("svg.glyph")).toBeNull();

    //  Once loaded, a row drawn again draws the picture at once.
    const again = render(
        <ItemPicture item="sulfur" flat="flame" {...classes} />,
    );
    expect(again.container.querySelector("img")).not.toBeNull();
    expect(again.container.querySelector("svg.glyph")).toBeNull();
});

it("keeps the glyph for a picture that does not load", async () => {
    const { container } = render(
        <ItemPicture item="charcoal" flat="flame" {...classes} />,
    );
    await settle();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.glyph")).not.toBeNull();
});

it("stands a glyph in for a gun, whose flat picture is an image too, until it is loaded", () => {
    const { container } = render(
        <ItemPicture
            item={WeaponId.Revolver}
            flat="/assets/ui/revolver.webp"
            {...classes}
        />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.glyph")).not.toBeNull();
});

it("redraws every row of a picture once a later try loads it", async () => {
    //  The revolver's and the rifle's heart charcoal rounds share a file.
    let fails = 1;
    stubPictures(() => (fails-- > 0 ? "missing" : "ok"));
    const first = render(
        <ItemPicture
            item="revolver-heart-charcoal-rounds"
            flat="flame"
            {...classes}
        />,
    );
    await settle();
    expect(first.container.querySelector("img")).toBeNull();
    const second = render(
        <ItemPicture
            item="rifle-heart-charcoal-rounds"
            flat="flame"
            {...classes}
        />,
    );
    await waitFor(() => {
        expect(second.container.querySelector("img")).not.toBeNull();
        expect(first.container.querySelector("img")).not.toBeNull();
    });
});

it("draws a picture at once in a row opened after the page's preload, and the glyph where its file did not decode", async () => {
    stubPictures((url) => (url.endsWith("/bandage.webp") ? "corrupt" : "ok"));
    preloadItemPictures();
    await settle();
    const loaded = render(
        <ItemPicture
            item="revolver-charcoal-rounds"
            flat="flame"
            {...classes}
        />,
    );
    expect(loaded.container.querySelector("img")).not.toBeNull();
    const failed = render(
        <ItemPicture item="bandage" flat="bandage" {...classes} />,
    );
    await settle();
    expect(failed.container.querySelector("img")).toBeNull();
    expect(failed.container.querySelector("svg.glyph")).not.toBeNull();
});
