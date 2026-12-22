// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    DoubleSide,
    Mesh,
    MeshLambertMaterial,
    PlaneGeometry,
    Texture,
    type Material,
} from "three";
import { afterEach, expect, it } from "vitest";
import { SpriteHighlight } from "../../src/farm/SpriteHighlight";

let unmount: (() => Promise<void>) | undefined;

afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

/** How many draws three makes for `mesh`: a see-through material seen
 *  from both sides draws its back and then its front, unless it asks for
 *  one pass. */
function countDraws({ material }: Mesh) {
    const { transparent, side, forceSinglePass } = material as Material;
    return transparent && side === DoubleSide && !forceSinglePass ? 2 : 1;
}

/** Mounts one lit card for each of `cards` and reads what the light drew
 *  beside them. */
async function light(cards: readonly Mesh[]) {
    const renderer = await create(
        <SpriteHighlight tone="white">
            {cards.map((card) => (
                <primitive key={card.uuid} object={card} />
            ))}
        </SpriteHighlight>,
    );
    unmount = () => renderer.unmount();
    await act(() => renderer.advanceFrames(2, 1 / 60));
    const rims: Mesh[] = [];
    renderer.scene.instance.traverse((object) => {
        if (object instanceof Mesh && !cards.includes(object))
            rims.push(object);
    });
    return rims;
}

const createCard = () =>
    new Mesh(
        new PlaneGeometry(),
        new MeshLambertMaterial({ map: new Texture(), alphaTest: 0.5 }),
    );

it("draws a lit card's whole rim in one draw", async () => {
    const rims = await light([createCard()]);
    expect(rims.reduce((sum, rim) => sum + countDraws(rim), 0)).toBe(1);
    //  One copy of the card for each of the eight ways it steps out.
    expect(rims[0]?.count).toBe(8);
});

it("rims each textured card and leaves a plain mesh as it was", async () => {
    const plain = new Mesh(new PlaneGeometry(), new MeshLambertMaterial());
    const cards = [createCard(), createCard()];
    const rims = await light([...cards, plain]);
    expect(rims.map(({ parent }) => parent?.uuid)).toEqual(
        cards.map(({ uuid }) => uuid),
    );
});

it("takes the rim and the glow off a card once it is unlit", async () => {
    const card = createCard();
    const own = card.material;
    await light([card]);
    expect(card.material).not.toBe(own);
    await unmount?.();
    unmount = undefined;
    expect(card.children).toEqual([]);
    expect(card.material).toBe(own);
});
