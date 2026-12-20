import { Color, type BufferGeometry } from "three";
import { useMemo } from "react";
import { useWorldRead, Views } from "@spawnite/engine";
import { isDockTask, readDockBoard } from "../dock/dockBoard";
import {
    addBox,
    addPost,
    addQuad,
    finishGeometry,
    type Builder,
    woodworkMaterial,
} from "./woodwork";
import { TapSquash } from "./tapSquash";
import { TapKind } from "../controls/tap";

//  The dock's task board at the dock's foot: a noticeboard on two posts
//  under a little roof, facing the beach and the camera, +z, with a card
//  pinned for each place, cream while it holds a task and bare while it
//  waits for one, the chosen one edged in gold.

const boardWood = new Color("#9a6a40");
const roofWood = new Color("#6b4426");
const card = new Color("#f3e3b8");
const gold = new Color("#f2b84b");
const empty = new Color("#7d5a3a");

const postX = 0.72;
const boardBottom = 0.85;
const boardTop = 1.85;
const front = 0.06;

/** A card's state on the board: holding a task, chosen, or waiting. */
enum CardState {
    Task = "task",
    Chosen = "chosen",
    Waiting = "waiting",
}

function buildBoard(cards: readonly CardState[]): BufferGeometry {
    const builder: Builder = { positions: [], colours: [] };
    for (const sign of [-1, 1])
        addPost(builder, {
            foot: [sign * postX, 0, 0],
            height: boardTop + 0.35,
            radius: 0.08,
        });
    addBox(builder, {
        foot: [0, boardBottom, 0],
        size: [postX * 2 + 0.1, boardTop - boardBottom, 0.1],
        turn: 0,
        colour: boardWood,
    });
    //  A roof of two boards over the top, pitched front and back.
    const eave = boardTop + 0.18;
    const ridge = boardTop + 0.5;
    const half = postX + 0.2;
    addQuad(builder, {
        corners: [
            [-half, eave, 0.38],
            [half, eave, 0.38],
            [half, ridge, 0],
            [-half, ridge, 0],
        ],
        colour: roofWood,
    });
    addQuad(builder, {
        corners: [
            [half, eave, -0.38],
            [-half, eave, -0.38],
            [-half, ridge, 0],
            [half, ridge, 0],
        ],
        colour: roofWood,
    });
    cards.forEach((state, index) => {
        const x = (index - 1) * 0.46;
        const bottom = boardBottom + 0.22;
        const top = boardTop - 0.18;
        if (state === CardState.Chosen)
            addQuad(builder, {
                corners: [
                    [x - 0.21, bottom - 0.05, front],
                    [x + 0.21, bottom - 0.05, front],
                    [x + 0.21, top + 0.05, front],
                    [x - 0.21, top + 0.05, front],
                ],
                colour: gold,
            });
        addQuad(builder, {
            corners: [
                [x - 0.16, bottom, front + 0.01],
                [x + 0.16, bottom, front + 0.01],
                [x + 0.16, top, front + 0.01],
                [x - 0.16, top, front + 0.01],
            ],
            colour: state === CardState.Waiting ? empty : card,
        });
    });
    return finishGeometry(builder);
}

/** Each card's state as one key, so a page renders again only when a
 *  place fills, empties or is chosen. */
function readCards(world: Parameters<typeof readDockBoard>[0]) {
    const board = readDockBoard(world);
    const places = board?.places ?? [];
    return [0, 1, 2]
        .map((index) => {
            if (!isDockTask(places[index])) return CardState.Waiting;
            return board?.chosen === index ? CardState.Chosen : CardState.Task;
        })
        .join(",");
}

const boards = new Map<string, BufferGeometry>();

export function DockNoticeboard() {
    return (
        <Views>
            <TapSquash kind={TapKind.Tasks} index={0} foot={[0, 0, 0]}>
                <Noticeboard />
            </TapSquash>
        </Views>
    );
}

function Noticeboard() {
    const key = useWorldRead(readCards);
    const geometry = useMemo(() => {
        const cached = boards.get(key);
        if (cached) return cached;
        const built = buildBoard(
            key
                .split(",")
                .map(
                    (state) =>
                        Object.values(CardState).find(
                            (each) => each === state,
                        ) ?? CardState.Waiting,
                ),
        );
        boards.set(key, built);
        return built;
    }, [key]);
    return (
        <mesh
            geometry={geometry}
            material={woodworkMaterial}
            castShadow
            receiveShadow
        />
    );
}
