import { defineTrait, Reach } from "@spawnite/engine/core";

/** An ember coal on the ground: the ember it holds and the Unix second it
 *  goes, so a room closed for a while finds it gone. Its own file, so the
 *  coal's view reads it without importing the prefab that names the view. */
export const EmberCoalTrait = defineTrait(
    "emberCoal",
    { count: 0, expiresAtSeconds: 0 },
    { types: { count: "uint16", expiresAtSeconds: "float64" } },
);

/** On an ember coal whose shade's body still unravels: the room's game
 *  seconds it stands at, takes its press and shows from. The world's
 *  record keeps no such trait, so a coal a restart brings back stands at
 *  once, its body gone with the room. */
export const EmberCoalPendingTrait = defineTrait(
    "emberCoalPending",
    { standsAtSeconds: 0 },
    { types: { standsAtSeconds: "float64" } },
);

/** On a Deep creature that guards a landmark rather than a cell: its
 *  landmark and slot, the leash it gives up at from where its chase
 *  began, the seconds it stands on its notice, and its walk on its
 *  route. It notices and loses a player by sight, as no cell's creature
 *  does. Its `DeepShadeTrait` names no cell, `guardCell`. The room's
 *  own. */
export const LandmarkGuardTrait = defineTrait(
    "landmarkGuard",
    {
        site: "",
        slot: 0,
        leash: 30,
        noticeHoldSeconds: 0.4,
        /** Limits new targets, in metres. Zero uses the creature's usual reach. */
        noticeLimit: 0,
        walkSpeed: 1.4,
        /** Radians round its patrol's loop its route point stands at; an
         *  unmoving post's stays 0. */
        phase: 0,
        /** The game seconds its chase last saw its player, -1 for none. */
        seenAtSeconds: -1,
    },
    { reach: Reach.Authority },
);

/** The cell a landmark's guard names: none of the Deep's, whose ids are
 *  never negative, so no cell counts it. */
export const guardCell = -1;
