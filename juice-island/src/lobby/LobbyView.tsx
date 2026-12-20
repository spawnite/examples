import { Html } from "@react-three/drei";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
    Anchor,
    Button,
    ButtonVariant,
    Panel,
    Text,
    useInspect,
    useWorldDirectory,
    Views,
    WaterContactFoam,
    WorldRequestOutcome,
    type WorldId,
} from "@spawnite/engine";
import { freshIslandPreview, readPreviewLevel } from "./islandPreview";
import { LobbyRow, type LobbyIsland } from "./lobbyIslands";
import {
    frameLobby,
    LobbySandbar,
    layOutLobby,
    type LobbyLayout,
    type LobbySpot,
} from "./lobbyLayout";
import { useHoldForIslandList } from "./islandListWait";
import { Islets } from "./Islets";
import { placeIslets } from "./isletPlaces";
import { useLobby } from "./lobbyStore";
import { LobbyPlate } from "./LobbyPlate";
import { LobbySailboat } from "./LobbySailboat";
import { readIslandMiddle } from "./miniatureGround";
import { Miniatures, type MiniatureSpot } from "./Miniatures";
import { RopeBanner } from "./RopeBanner";
import { SailRoute } from "./SailRoute";
import { useLobbyIslands } from "./useLobbyIslands";
import { useTapIsland } from "./useSail";
import { HandToward, MarkerHand } from "../hud/MarkerHand";
import { useIsCaptionDue } from "../hud/SceneCaption";
import { lobbyIntroTutorial } from "../controls/tutorials";

//  The lobby over the island: the player's islands, the friends' islands
//  and the recent ones as live miniatures on a sea of their own, far north
//  of the island, each with its name plate and who is on it. A tap lifts
//  an island with a gold ring, and a second tap on it sails there; on the
//  island the page plays in it closes the lobby. Beside the player's first
//  island two sandbars stand, Create new over Invite friends. The sea
//  scrolls with a drag.

/** Each row's rope banner. */
const rowNames: Record<LobbyRow, string> = {
    [LobbyRow.Mine]: "My islands",
    [LobbyRow.Friends]: "Friends",
    [LobbyRow.Recent]: "Recent",
};

/** A sandbar's radius at its foot, in the island's metres. */
export const sandbarRadius = 32;
/** How far from the sandbar's middle its button's point stands, toward
 *  the shore the opening frame keeps, as a share of its radius. */
const buttonInset = 0.8;

/** What the sailing boat keeps clear of: every island, and each sandbar
 *  as an island's land, which covers the sandbar's disc but for a cove at
 *  its rim, 5 m of the island's deep, and reaches past it elsewhere. The
 *  islets it reads from these are then the lobby's own. */
export function listSailSpots(
    layout: LobbyLayout,
    islands: readonly MiniatureSpot[],
): MiniatureSpot[] {
    return [
        ...islands,
        ...layout.spots
            .filter(({ worldId }) => worldId === null)
            .map(({ x, z, scale }) => ({
                x,
                z,
                scale,
                preview: freshIslandPreview,
                playerCount: 0,
                isPicked: false,
            })),
    ];
}

/** `spot` with its island's land in the middle of the slot: the island's
 *  origin stands at the edge of a low level's land, which would draw at
 *  the slot's side and past the screen's. */
function centreLand(spot: MiniatureSpot): MiniatureSpot {
    const [middleX, middleZ] = readIslandMiddle(readPreviewLevel(spot.preview));
    return {
        ...spot,
        x: spot.x - middleX * spot.scale,
        z: spot.z - middleZ * spot.scale,
    };
}

/** The lobby with no islands yet, which the camera frames while the
 *  island list is out: the lobby's own sea at its centre. */
const unlisted = { rows: [], isCreationAllowed: false };

export function LobbyView() {
    useHoldForIslandList();
    const { islands, readPreview, fetched } = useLobbyIslands();
    const aspect = useThree(({ size }) => size.width / size.height);
    const isUpright = aspect < 1;
    const picked = useLobby((state) => state.picked);
    const pick = useLobby((state) => state.pick);
    const tapIsland = useTapIsland();
    const layout = useMemo(
        () => (islands === null ? null : layOutLobby(islands, isUpright)),
        [islands, isUpright],
    );
    const islets = useMemo(
        () => (layout === null ? [] : placeIslets(layout)),
        [layout],
    );
    const byId = useMemo(() => {
        const found = new Map<WorldId, LobbyIsland>();
        for (const { islands: row } of islands?.rows ?? [])
            for (const island of row) found.set(island.worldId, island);
        return found;
    }, [islands]);
    //  The island the page plays in opens picked, so one tap goes back.
    const here = [...byId.values()].find(({ isHere }) => isHere);
    useEffect(() => {
        if (picked === null && here !== undefined) pick(here.worldId);
    }, [picked, here, pick]);
    const islandSpots = (layout?.spots ?? []).filter(
        (spot): spot is LobbySpot & { worldId: WorldId } =>
            spot.worldId !== null,
    );
    const pickedSpot = islandSpots.find(({ worldId }) => worldId === picked);
    //  Each island in its slot, the full island's land filling it, which
    //  the sailing boat keeps clear of whatever level the island draws.
    const slots: MiniatureSpot[] = islandSpots.map((spot) => ({
        x: spot.x,
        z: spot.z,
        scale: spot.scale,
        preview: readPreview(spot.worldId),
        playerCount: byId.get(spot.worldId)?.playerCount ?? 0,
        isPicked: spot.worldId === picked,
    }));
    const miniatures = slots.map(centreLand);
    //  What a playtest reads of the lobby, as the player sees it: each
    //  island's place, what its miniature draws, and the pick.
    useInspect("lobby", () => ({
        picked,
        fetched,
        islands: islandSpots.map((spot, index) => ({
            worldId: spot.worldId,
            row: spot.row,
            trees: miniatures[index].preview.trees.length,
            presses: miniatures[index].preview.presses,
            playerCount: miniatures[index].playerCount,
        })),
    }));
    //  The island's camera stands over the lobby, framed to its islands,
    //  and over its empty sea while the list is out, so the island behind
    //  the lobby never shows.
    const setCamera = useLobby((state) => state.setCamera);
    useEffect(() => {
        const framed = layout ?? layOutLobby(unlisted, isUpright);
        setCamera(frameLobby(framed, aspect), aspect);
    }, [layout, aspect, isUpright, setCamera]);
    if (layout === null) return null;
    const onTap = (event: ThreeEvent<MouseEvent>, index: number) => {
        //  A drag scrolls the sea; only a still press picks.
        if (event.delta > 8) return;
        //  A press on a plate or a button over the sea reaches the scene
        //  too, read from its own corner, and is that control's alone.
        const { target } = event.nativeEvent;
        if (target instanceof Element && target.closest("button")) return;
        event.stopPropagation();
        const spot = islandSpots[index];
        const island = spot === undefined ? undefined : byId.get(spot.worldId);
        if (island !== undefined) tapIsland(island);
    };
    return (
        <Views>
            <Miniatures spots={miniatures} onGroundClick={onTap} />
            {/* The lobby's one sailing boat, round the picked island,
                outside the foam's wrap: it moves every frame, and its
                wake is its foam. */}
            {slots.length > 0 && (
                <LobbySailboat
                    spot={slots.find(({ isPicked }) => isPicked) ?? slots[0]}
                    spots={listSailSpots(layout, slots)}
                />
            )}
            {/*  The sea rings the islets and the sandbars with foam, as
                 the miniatures ring their own shores. */}
            <WaterContactFoam>
                <Islets rocks={islets} />
                {layout.spots
                    .filter(({ worldId }) => worldId === null)
                    .map((spot) =>
                        spot.sandbar === LobbySandbar.CreateNew ? (
                            <CreateNewSandbar
                                key={spot.sandbar}
                                spot={spot}
                                isUpright={isUpright}
                            />
                        ) : (
                            <InviteFriendsSandbar
                                key={spot.sandbar}
                                spot={spot}
                                isUpright={isUpright}
                                island={
                                    islands?.rows.find(
                                        ({ row }) => row === LobbyRow.Mine,
                                    )?.islands[0]?.worldId ?? null
                                }
                            />
                        ),
                    )}
            </WaterContactFoam>
            {islandSpots.map((spot, index) => {
                const island = byId.get(spot.worldId);
                return island === undefined ? null : (
                    <LobbyPlate
                        key={spot.worldId}
                        miniature={miniatures[index]}
                        row={spot.row}
                        island={island}
                    />
                );
            })}
            {pickedSpot !== undefined && (
                <SailRoute spot={pickedSpot} isUpright={isUpright} />
            )}
            {layout.banners.map((banner) => (
                <Html
                    key={banner.row}
                    position={[banner.x, 1.5, banner.z]}
                    center
                    className="pointer-events-none"
                    zIndexRange={[10, 0]}
                >
                    <Text as="div" className="lobby-banner-lift">
                        <RopeBanner title={rowNames[banner.row]} />
                    </Text>
                </Html>
            ))}
        </Views>
    );
}

interface SandbarProps {
    spot: LobbySpot;
    /** Whether the phone is held upright, which turns the shore the
     *  button stands over. */
    isUpright: boolean;
    /** The button's sign, before its words. */
    sign: string;
    /** The button's words. */
    label: string;
    onPress: () => void;
    /** Whether a hand points at the button, for a player meeting the
     *  lobby for the first time. */
    isPointed?: boolean;
}

/** A sandbar of the lobby with one button over its shore. */
function Sandbar({
    spot,
    isUpright,
    sign,
    label,
    onPress,
    isPointed = false,
}: SandbarProps) {
    //  Sized in the island's metres, as a miniature is.
    return (
        <group position={[spot.x, 0, spot.z]} scale={spot.scale}>
            <mesh position={[0, 0.32, 0]} receiveShadow>
                <cylinderGeometry args={[26, sandbarRadius, 1.6, 9]} />
                <meshStandardMaterial color="#e9cb92" flatShading />
            </mesh>
            <mesh position={[-5.6, 1.2, 7.2]} rotation={[0, 0.5, 0]}>
                <boxGeometry args={[6.4, 0.72, 4]} />
                <meshStandardMaterial color="#8a5a32" flatShading />
            </mesh>
            {/*  The frame crops a sandbar at the screen's edge, so its
                 button moves in to stay whole, at any text size. A pane
                 moves in only while its point is on the screen, and the
                 lobby opens with Create new's middle just past an edge, so
                 the point stands over the shore the opening frame keeps:
                 the west, toward the player's island, held upright, and the
                 north, toward the screen's top, held sideways. */}
            <group
                position={
                    isUpright
                        ? [-buttonInset * sandbarRadius, 8.8, 0]
                        : [0, 8.8, -buttonInset * sandbarRadius]
                }
            >
                <Panel anchor={Anchor.At} keepOnScreen>
                    <Text as="div" className="relative">
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={onPress}
                            className="island-hud island-button island-button-go island-outlined pointer-events-auto flex items-center gap-1.5 px-3 py-1 whitespace-nowrap"
                        >
                            <Text
                                as="span"
                                aria-hidden
                                className="text-[1.4em] leading-none"
                            >
                                {sign}
                            </Text>
                            {label}
                        </Button>
                        {isPointed && <MarkerHand toward={HandToward.Up} />}
                    </Text>
                </Panel>
            </group>
        </group>
    );
}

type LobbySandbarProps = Pick<SandbarProps, "spot" | "isUpright">;

/** The Create new sandbar beside the first island: a press names the new
 *  island and sails there. */
function CreateNewSandbar(props: LobbySandbarProps) {
    const startNaming = useLobby((state) => state.startNaming);
    const isPointed = useIsCaptionDue(lobbyIntroTutorial);
    return (
        <Sandbar
            {...props}
            sign="+"
            label="Create new"
            onPress={startNaming}
            isPointed={isPointed}
        />
    );
}

/** The line a refused invite shows where the platform gives no
 *  sentence. */
const inviteRefusedLine = "Your friends cannot be invited now.";
/** The line Invite friends shows a player with no island to invite to. */
const noIslandLine = "Make your island first, then invite friends to it.";

interface InviteFriendsSandbarProps extends LobbySandbarProps {
    /** The island friends are invited to: the first of My islands, or
     *  null for a player with none, whose press says to make one. */
    island: WorldId | null;
}

/** The Invite friends sandbar under Create new, beside the player's
 *  first island: a press asks the app to invite friends to the player's
 *  first island, in its own sheet. */
function InviteFriendsSandbar({ island, ...props }: InviteFriendsSandbarProps) {
    const worlds = useWorldDirectory();
    const refuse = useLobby((state) => state.refuse);
    return (
        <Sandbar
            {...props}
            sign="+"
            label="Invite friends"
            onPress={() => {
                if (island === null) {
                    refuse(noIslandLine);
                    return;
                }
                void worlds.inviteFriends(island).then((result) => {
                    if (result.outcome === WorldRequestOutcome.Refused)
                        refuse(result.message ?? inviteRefusedLine);
                });
            }}
        />
    );
}
