// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import {
    readWaypoint,
    Views,
    WorldProvider,
    type MapMarkerProps,
} from "@spawnite/engine";
import { expect, vi } from "vitest";
import { MapGoodMarks } from "../../../../src/farm/worldMap/hud/MapGoodMarks";
import {
    MapGoodKind,
    readGoodWaypoint,
    readMapGoods,
} from "../../../../src/farm/worldMap/mapGoods";
import { FarmMap } from "../../../../src/farm/maps";
import { it, loadFarmWorld } from "../../farmyard";

//  The map view lays its markers on a card's measured ground, which jsdom
//  lays out at no size, so a button stands in for each, pressed as the
//  marker is.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    MapMarker: ({
        name,
        onPress,
    }: Pick<MapMarkerProps, "name" | "onPress">) => (
        <button type="button" onClick={onPress}>
            {name}
        </button>
    ),
}));

it("sets the waypoint on a resource where its mark is pressed, at its height and within its kind's radius", () => {
    //  The game's own world, whose layout names the mine.
    const { world } = loadFarmWorld(null);
    const goods = readMapGoods(world, FarmMap.Mine);
    const index = goods.findIndex((good) => good.kind === MapGoodKind.Vein);
    const view = render(
        <WorldProvider world={world}>
            <Views>
                <MapGoodMarks map={FarmMap.Mine} />
            </Views>
        </WorldProvider>,
    );

    fireEvent.click(screen.getAllByRole("button")[index]);
    expect(readWaypoint(world)).toMatchObject(
        readGoodWaypoint(FarmMap.Mine, goods[index]),
    );
    view.unmount();
    world.destroy();
});
