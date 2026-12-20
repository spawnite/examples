// @vitest-environment jsdom
import { WorldProvider } from "@spawnite/engine";
import { renderHook } from "@testing-library/react";
import {
    equipProduct,
    ProductOwnership,
    readPlayerId,
    setTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { products } from "../../../src/products";
import { game } from "../../../src/game";
import {
    findLobby,
    LobbyTrait,
    LobbyView,
    isLobbyLeader,
} from "../../../src/lobby/lobbyRecord";
import {
    MatchMode,
    MatchRoomTrait,
    newMatchRoom,
    writePrivateMatch,
} from "../../../src/lobby/matchRoomRecord";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
} from "../../../src/rules/matchState";
import { readPrivateLeave } from "../../../src/lobby/privateLeave";
import { room } from "../../../src/room";
import { Side } from "../../../src/rules/sides";
import { VenueScreen } from "../../../src/views/venue/venueScreens";
import {
    useBeachScreen,
    useHomeStage,
    useIsHomeShown,
    useSceneWhere,
} from "../../../src/views/venue/useSceneWhere";
import { SceneWhere } from "../../../src/views/venue/sceneDetail";

it.for([
    [
        "playing after a teammate left",
        MatchPhase.Playing,
        false,
        VenueScreen.Match,
    ],
    ["at home", MatchPhase.Off, false, VenueScreen.Home],
    ["left during play", MatchPhase.Playing, true, VenueScreen.Home],
    ["leader choosing a rematch", MatchPhase.Over, true, VenueScreen.Match],
    ["left before the rematch", MatchPhase.Countdown, true, VenueScreen.Home],
] as const)(
    "shows the player's venue when %s",
    ([, phase, left, screen], { createTestWorld }) => {
        const made = createTestWorld({
            plugins: game.plugins,
            products,
            room,
            kind: "lobby",
        });
        const { world } = made;
        const me = addPlayer(world, {
            name: "Ada",
            owned: { predator: ProductOwnership.Bought },
        });
        const mate = addPlayer(world, { name: "Bo" });
        runAuthoritativeSystemForTest(made, (step) => {
            expect(equipProduct(step, me, "predator")).toBeNull();
        });
        made.step(3);
        expect(isLobbyLeader(world, me)).toBe(true);
        if (phase !== MatchPhase.Off) {
            world.spawn(
                MatchRoomTrait({ ...newMatchRoom(), mode: MatchMode.Private }),
            );
            runAuthoritativeSystemForTest(made, (step) => {
                const lobby = findLobby(world);
                const match = findMatchEntity(world);
                if (!lobby || !match) throw new Error("Missing lobby or match");
                setTrait(step, lobby, LobbyTrait, { view: LobbyView.Match });
                writePrivateMatch(step, {
                    record: lobby,
                    change: { leftPlayerIds: [readPlayerId(left ? me : mate)] },
                });
                setTrait(step, match, MatchTrait, {
                    phase,
                    winner: phase === MatchPhase.Over ? Side.Blue : null,
                });
            });
        }
        expect(readPrivateLeave(world).hasLeft).toBe(left);
        const { result, unmount } = renderHook(
            () => ({
                screen: useBeachScreen(),
                localBody: useHomeStage().localBody,
                isHomeShown: useIsHomeShown(),
                where: useSceneWhere(),
            }),
            {
                wrapper: ({ children }) => (
                    <WorldProvider world={world}>{children}</WorldProvider>
                ),
            },
        );
        expect(result.current).toEqual({
            screen,
            localBody: left && screen === VenueScreen.Home ? "predator" : null,
            isHomeShown: screen === VenueScreen.Home,
            //  The sun, the surf and the crowd follow the same player.
            where:
                screen === VenueScreen.Home
                    ? SceneWhere.Lobby
                    : SceneWhere.Match,
        });
        unmount();
    },
);
