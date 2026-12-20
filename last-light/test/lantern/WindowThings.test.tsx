// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import { Material } from "../../src/gathering/resources";
import { Amounts } from "../../src/lantern/WindowThings";
import { stubPictures } from "../items/pictureStubs";

describe("the lantern window's amounts", () => {
    it("draws sulfur and embers with their painted Tab item pictures instead of flat glyphs", async () => {
        stubPictures();
        const view = render(
            <Amounts
                amounts={{ [Material.Sulfur]: 4, [Material.Ember]: 12 }}
            />,
        );
        onTestFinished(view.unmount);
        expect(view.getByLabelText("4 sulfur")).toBeTruthy();
        expect(view.getByLabelText("12 ember")).toBeTruthy();
        await waitFor(() => {
            const images = Array.from(view.container.querySelectorAll("img"));
            expect(images.map((img) => img.getAttribute("src"))).toEqual([
                "blob:assets/ui/items/sulfur.webp",
                "blob:assets/ui/items/ember.webp",
            ]);
            for (const image of images) {
                expect(image.classList).toContain("ll-lw-picture");
            }
        });
    });
});
