// @vitest-environment node
import { expect, onTestFinished, test } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { AxePulledTrait } from "../../src/farm/gladeGoals";
import {
    HudPiece,
    isHudPieceShown,
    isHudPieceShownOn,
} from "../../src/farm/hudPieces";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { it, loadFarmWorld } from "./farmyard";

test("shows the player's health on the farm, whose lane's enemies can hurt them, and holds it back on the glade", () => {
    expect(isHudPieceShownOn(FarmMap.Farm, HudPiece.HealthBar)).toBe(true);
    expect(isHudPieceShownOn(FarmMap.Glade, HudPiece.HealthBar)).toBe(false);
});

it("holds the glade's goal plate back until the axe is pulled, then shows it", () => {
    const { world } = loadFarmWorld(null);
    onTestFinished(() => world.destroy());
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { map: FarmMap.Glade });
    const isShownBefore = isHudPieceShown(world, HudPiece.GoalPlate);
    setTrait(authority, world, AxePulledTrait, { isPulled: true });

    expect(isShownBefore).toBe(false);
    expect(isHudPieceShown(world, HudPiece.GoalPlate)).toBe(true);
    expect(isHudPieceShown(world, HudPiece.Coins)).toBe(false);
});
