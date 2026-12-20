import { defineLeaderboards } from "@spawnite/engine/core";

//  The island's one board: the decorations each player placed this week,
//  which the room adds to as a player places one.

export const leaderboards = defineLeaderboards({
    decorationsPlaced: {
        name: "Decorations placed this week",
        writtenBy: "room",
        sortOrder: "descending",
        update: "total",
        period: "weekly",
    },
});
