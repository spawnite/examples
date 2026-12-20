// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { Mesh } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { CourtSky } from "../../../src/views/venue/CourtSky";

//  A see-through thing writes no depth, so whatever draws after it over the
//  far plane covers it: the course's rings lost every part seen against the
//  open sky.

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
});

describe("the court's sky", () => {
    it("draws its dome before every see-through thing at the default order", async () => {
        renderer = await create(<CourtSky />);
        await act(() => renderer?.advanceFrames(1, 1 / 60));
        const dome = renderer.scene.findByProps({ name: "court-sky" });
        expect(dome.instance.renderOrder).toBeLessThan(new Mesh().renderOrder);
    });
});
