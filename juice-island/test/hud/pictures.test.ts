// @vitest-environment node
import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { dockTasks, trackSteps } from "../../src/dock/dockBoard";
import { shopItems } from "../../src/hud/shopCatalog";

//  Every picture the shop, the dock's tasks and its track name has a file
//  under the HUD's `assets/ui`, so no card draws an empty frame.

const hasPicture = (picture: string) =>
    existsSync(
        new URL(`../../public/assets/ui/${picture}.webp`, import.meta.url),
    );

it("finds a file for every shop card's picture", () => {
    const pictures = Object.values(shopItems)
        .flat()
        .map((item) => item.picture);

    expect(pictures.filter((picture) => !hasPicture(picture))).toEqual([]);
});

it("finds a file for every dock task's and track step's picture", () => {
    const pictures = [...dockTasks, ...trackSteps].map((row) => row.picture);

    expect(pictures.filter((picture) => !hasPicture(picture))).toEqual([]);
});
