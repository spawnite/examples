import {
    box,
    defineMapObject,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectBuildResult,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    measureFooting,
    measureSlopeUnderside,
} from "../meshes";
import { planks } from "../painters/buildings";
import { noticeBoard as boardFace, trimWood } from "../painters/furniture";

export const noticeBoardFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(0.8), z.lte(2)), 1.2)
        .check(z.describe("Metres across the board between its posts.")),
    roof: z
        ._default(z.boolean(), true)
        .check(z.describe("A little plank roof over the board.")),
});

//  The reference has no notice board: ours stands the board 0.95 to 1.85
//  m up between two posts 0.12 m square, under a roof 0.25 m past each
//  post sloping from 2.18 m at the back to 2 m over the front.
export const noticeBoardProportions = {
    boardBottom: 0.95,
    boardTop: 1.85,
    post: 0.12,
    eaves: 2,
    ridge: 2.18,
    overhang: 0.25,
};

/** What the notice board's build and view take. */
export type NoticeBoardShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof noticeBoardFields>,
    "fields" | "readGroundHeight"
>;

/** The lowest ground under the posts. */
const measureNoticeBoardFooting = ({
    fields,
    readGroundHeight,
}: NoticeBoardShapeOptions) =>
    measureFooting({
        width: fields.width + 2 * noticeBoardProportions.post,
        depth: noticeBoardProportions.post,
        readGroundHeight,
    });

/** A post's top: up under the roof at the post's back face, the higher,
 *  or a little over the board with no roof. */
const measurePostTop = (roof: boolean) => {
    const { eaves, ridge, post, boardTop } = noticeBoardProportions;
    return roof
        ? measureSlopeUnderside(
              { eave: { y: eaves, z: 0.35 }, ridge: { y: ridge, z: -0.2 } },
              -post / 2,
          )
        : boardTop + 0.1;
};

/** The posts' middles on x, either side of the board. */
const measurePostX = (width: number) =>
    width / 2 + noticeBoardProportions.post / 2;

/** The notice board's faces by texture. */
export function shapeNoticeBoard(options: NoticeBoardShapeOptions) {
    const { width, roof } = options.fields;
    const { boardBottom, boardTop, post, eaves, ridge, overhang } =
        noticeBoardProportions;
    const ground = measureNoticeBoardFooting(options);
    const builder = createMeshBuilder({ ground });
    const postTop = measurePostTop(roof);
    for (const side of [-1, 1]) {
        const x = side * measurePostX(width);
        builder.addBox(
            trimWood,
            [x - post / 2, ground, -post / 2],
            [x + post / 2, postTop, post / 2],
        );
    }
    builder.addBox(
        trimWood,
        [-width / 2, boardBottom, -0.03],
        [width / 2, boardTop, 0.03],
    );
    builder.addQuad(boardFace, {
        corners: [
            [-width / 2 + 0.04, boardBottom + 0.04, 0.031],
            [width / 2 - 0.04, boardBottom + 0.04, 0.031],
            [width / 2 - 0.04, boardTop - 0.04, 0.031],
            [-width / 2 + 0.04, boardTop - 0.04, 0.031],
        ],
        from: [0, 0],
        to: [1, 1],
    });
    if (roof) {
        const reach = measurePostX(width) + post / 2 + overhang;
        builder.addSlope({
            top: planks,
            under: trimWood,
            span: [-reach, reach],
            eave: { y: eaves, z: 0.35 },
            ridge: { y: ridge, z: -0.2 },
            thickness: 0.04,
        });
    }
    return builder.build();
}

/** The notice board, drawn where a scene stands it rather than a map,
 *  such as a board a game's own entity carries. */
export function NoticeBoard({
    fields,
    readGroundHeight,
}: NoticeBoardShapeOptions) {
    const parts = useMemo(
        () => shapeNoticeBoard({ fields, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const noticeBoard = defineMapObject("notice-board", {
    category: "props",
    icon: { glyph: "▤", color: "#ece2c6" },
    scales: false,
    help: "A board of pinned notices between two posts, under a little roof.",
    fields: noticeBoardFields,
    build: buildNoticeBoard,
    view: (props: MapObjectViewProps<typeof noticeBoardFields>) => (
        <NoticeBoard {...props} />
    ),
});

/** The notice board's walls and bounds: its posts from the footing, the
 *  board between them, and the roof over both. */
export function buildNoticeBoard(
    options: NoticeBoardShapeOptions,
): MapObjectBuildResult {
    const { width, roof } = options.fields;
    const { boardBottom, boardTop, post, ridge, overhang } =
        noticeBoardProportions;
    const footing = measureNoticeBoardFooting(options);
    const postTop = measurePostTop(roof);
    //  The posts from the footing, and the board between them.
    const collider: ColliderOptions[] = [-1, 1].map((side) => ({
        shape: box({ size: [post, postTop - footing, post] }),
        offset: [side * measurePostX(width), (postTop + footing) / 2, 0],
    }));
    collider.push({
        shape: box({ size: [width, boardTop - boardBottom, 0.06] }),
        offset: [0, (boardTop + boardBottom) / 2, 0],
    });
    const reach = measurePostX(width) + post / 2 + (roof ? overhang : 0);
    //  The roof's slab stands its thickness over its slope.
    const top = roof ? ridge + 0.06 : postTop;
    const [front, back] = roof ? [0.36, -0.21] : [post / 2, -post / 2];
    return {
        collider,
        bounds: {
            size: [reach * 2, top - footing, front - back],
            offset: [0, (top + footing) / 2, (front + back) / 2],
        },
    };
}
