// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import { expect } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { creditAreaCoins } from "../../../../src/farm/areaCoins";
import { readCount } from "../../../../src/farm/countLooks";
import { FarmItem } from "../../../../src/farm/items";
import {
    MapChips,
    TravelBoot,
} from "../../../../src/farm/worldMap/hud/FarmWorldMap";
import { FarmMap, FarmMapTrait } from "../../../../src/farm/maps";
import { MineFindsTrait } from "../../../../src/farm/mineFinds";
import { MineRoom } from "../../../../src/farm/mineRooms";
import { geodeSpots } from "../../../../src/maps/mineInsidePlaces";
import { it, openFarm } from "../../farmyard";

//  The world map's chips and boot: a map's goods by picture, its coin
//  chip only once it made coins that day, and a refused boot's reason in
//  words beside it, but for the map the player stands on, whose own
//  marker says so.

it("shows a map's goods by picture, its coins today only once it made some, and a refused boot's reason in words but on the map the player is on", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const at = world.get(FarmMapTrait);
    if (!at) throw new Error("no map");
    setTrait(authority, world, FarmMapTrait, {
        ...at,
        opened: [FarmMap.Village, FarmMap.MineInside],
        visited: [FarmMap.Farm],
    });
    setTrait(authority, world, MineFindsTrait, {
        geodes: {
            [MineRoom.Gallery]: {
                spot: geodeSpots[MineRoom.Gallery][0].id,
                placedOnDay: 0,
            },
        },
    });
    const view = render(
        <WorldProvider world={world}>
            <MapChips map={FarmMap.Village} />
            <MapChips map={FarmMap.Mine} />
            <TravelBoot map={FarmMap.Village} />
            <TravelBoot map={FarmMap.Farm} />
        </WorldProvider>,
    );

    //  The coin's picture, or its name where the picture is missing.
    const coinChip = () =>
        screen.queryByAltText("Coins made today") ??
        screen.queryByText("Coins made today");
    expect(coinChip()).toBeNull();
    //  The village never stood on: its orchard's trees, each bearing.
    const apples = readCount(FarmItem.Apple).label;
    expect(
        screen.queryByAltText(apples) ?? screen.queryByText(apples),
    ).not.toBeNull();
    //  The mine, still shut, keeps what it holds to itself: its chips draw
    //  nothing, though its seams hold stone.
    const shutMine = render(
        <WorldProvider world={world}>
            <MapChips map={FarmMap.Mine} />
        </WorldProvider>,
    );
    expect(shutMine.container.childElementCount).toBe(0);
    shutMine.unmount();
    expect(screen.getByText("Walk there once first")).toBeTruthy();
    expect(
        screen.getByRole("button", {
            name: "Travel to Village: walk there once first",
        }),
    ).toHaveProperty("disabled", true);
    expect(screen.queryByText("You are here")).toBeNull();
    expect(
        screen.getByRole("button", { name: /: you are here$/ }),
    ).toHaveProperty("disabled", true);

    act(() => {
        creditAreaCoins(authority, world, FarmMap.Village, 12);
        stepSeconds(yard.farm, 0.05);
    });
    expect(coinChip()).not.toBeNull();
    //  A good with no item's picture, the day's geode, is named for a
    //  reader with its count.
    const inside = render(
        <WorldProvider world={world}>
            <MapChips map={FarmMap.MineInside} />
        </WorldProvider>,
    );
    expect(
        within(inside.container).getByRole("img", { name: "Geode" }),
    ).toBeTruthy();
    inside.unmount();
    act(() =>
        setTrait(authority, world, FarmMapTrait, {
            ...at,
            opened: [FarmMap.Village, FarmMap.Mine, FarmMap.MineInside],
            visited: [FarmMap.Farm],
        }),
    );
    //  Once open, the mine's chips show its stone.
    const stone = readCount(FarmItem.Stone).label;
    const openMine = render(
        <WorldProvider world={world}>
            <MapChips map={FarmMap.Mine} />
        </WorldProvider>,
    );
    expect(
        within(openMine.container).queryByAltText(stone) ??
            within(openMine.container).queryByText(stone),
    ).not.toBeNull();
    openMine.unmount();
    view.unmount();
    await yard.farm.unmount();
}, 60_000);
