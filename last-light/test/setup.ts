import { lendSystemRecords } from "@spawnite/engine/testing";
import { wardenParts } from "../src/weapons/wardenParts";
import { holdWardenParts } from "../src/weapons/wardenZones";

//  Every world a test makes lends its systems' records, as `spawnite play`'s
//  room does, so a rule that uses a record after removing its trait throws
//  here rather than finishing on the old value, as a published room does.
lendSystemRecords();

//  The warden's parts, held from the start as a room holds them.
holdWardenParts(wardenParts);

//  Tests start on the forest edge. Keep the setting in the test setup so
//  both the workspace and a created project use the same map.
const testMap = (process.env.SCENE_GAME_MAP ??= "forest-edge");
if (typeof window !== "undefined") {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("gameMap")) {
        url.searchParams.set("gameMap", testMap);
        window.history.replaceState(null, "", url);
    }
}

//  jsdom has no showModal or close: these set and clear `open`, and focus
//  the element marked autofocus, which is what the browser's own do.
if (typeof HTMLDialogElement !== "undefined") {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
        this.open = true;
        this.querySelector<HTMLElement>("[autofocus]")?.focus();
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
        this.open = false;
    };
}
