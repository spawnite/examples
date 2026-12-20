// @vitest-environment node
import { expect, it } from "vitest";
import { app } from "../../src/app/app";

//  Every page of the game joins a room, which writes the player's record;
//  a page in a room saves nothing itself. The step in a game played alone
//  counts no gun's loaded rounds, so a page played alone would save a bag
//  short of them.

it("joins every page to a room, so no page played alone writes the player's record", () => {
    expect(app.props.game.room?.play).toBe("join");
    expect(app.props.room).toEqual({ playerName: expect.any(String) });
});

//  A copy of the game starts its room on whichever port is free, and the
//  dev server tells the page where. An address written here would send the
//  page to another port.

it("names no room address, so a copy joins the room its own dev server starts", () => {
    expect(app.props.room).not.toHaveProperty("url");
});
