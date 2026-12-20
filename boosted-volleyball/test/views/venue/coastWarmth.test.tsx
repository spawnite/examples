// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import { Mesh, Texture } from "three";
import { expect, it, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { GoldenBay, pickBayView } from "../../../src/views/venue/GoldenBay";
import { SceneWhere } from "../../../src/views/venue/sceneDetail";
import { Shore } from "../../../src/views/venue/Shore";
import { VenueScreen } from "../../../src/views/venue/venueScreens";
import { useShowroom } from "../../../src/hud/carPreview/showroomState";
import { inspectionSetups } from "../../../src/hud/shop/inspectionSetups";
import { garageView } from "../../../src/views/venue/shoreSurf";

const arena = readArenaNumbers(tuningDefaults);
let where = SceneWhere.Lobby;
vi.mock("../../../src/views/court/useAppliedArena", () => ({
    useAppliedArena: () => arena,
}));
vi.mock("../../../src/views/venue/useSceneWhere", () => ({
    useSceneWhere: () => where,
}));
vi.mock("../../../src/views/car/carReflection", () => ({
    showParkedReflections: () => undefined,
}));
vi.mock("@spawnite/ui", async (original) => ({
    ...(await original<typeof import("@spawnite/ui")>()),
    useLiveReducedMotion: () => false,
}));
vi.mock("@spawnite/engine", async (original) => {
    const engine = await original<typeof import("@spawnite/engine")>();
    const map = new Texture();
    return {
        ...engine,
        useActiveQualityLevel: () => engine.QualityLevel.Low,
        useModel: () => [],
        useImageTexture: (path: string | string[]) =>
            Array.isArray(path) ? [map, map] : map,
        WarmCopies: ({ children }: { children: ReactNode }) => (
            <group visible={false}>{children}</group>
        ),
    };
});

function renderCoast(screen: VenueScreen) {
    const view = pickBayView(where, screen);
    return (
        <>
            <GoldenBay lowBank={false} shown={!!view} view={view} />
            <GoldenBay lowBank shown={!view} />
            <Shore />
        </>
    );
}

it("keeps the same hidden coast and water through setup and Start match", async () => {
    const renderer = await create(renderCoast(VenueScreen.Home));
    try {
        // The low cloud bank draws a headland on either side. Include
        // the copy below the mirrored group and the two water programs.
        function readCopies() {
            const copies = [];
            for (const group of renderer.scene.findAllByProps({
                visible: false,
            })) {
                for (const child of group.findAll(
                    (node) => node.instance instanceof Mesh,
                )) {
                    const mesh = child.instance;
                    if (!(mesh instanceof Mesh) || Array.isArray(mesh.material))
                        continue;
                    const { material, geometry } = mesh;
                    if (
                        ["bay", "headland"].includes(mesh.name) ||
                        ["Sea", "Golden bay breakers"].includes(material.name)
                    )
                        copies.push([mesh.uuid, material.uuid, geometry.uuid]);
                }
            }
            return copies;
        }
        const atLoad = readCopies();
        expect(atLoad).toHaveLength(8);
        for (const place of [SceneWhere.Lobby, SceneWhere.Match]) {
            where = place;
            await renderer.update(renderCoast(VenueScreen.Match));
            expect(readCopies()).toEqual(atLoad);
        }
    } finally {
        await renderer.unmount();
    }
});

it("softens the surf only for the Garage, even when a match takes the camera first", async () => {
    where = SceneWhere.Lobby;
    const renderer = await create(<Shore />);
    try {
        expect(garageView.value).toBe(0);
        await act(async () => useShowroom.setState({ isShown: true }));
        expect(garageView.value).toBe(1);
        await act(async () =>
            useShowroom.setState({ setup: inspectionSetups.predator }),
        );
        expect(garageView.value).toBe(0);
        await act(async () =>
            useShowroom.setState({
                setup: useShowroom.getInitialState().setup,
            }),
        );
        expect(garageView.value).toBe(1);
        where = SceneWhere.Match;
        await renderer.update(<Shore />);
        expect(garageView.value).toBe(0);
    } finally {
        await renderer.unmount();
        useShowroom.setState(useShowroom.getInitialState());
    }
});

it("shows the painted hills from the court but never flies through them", async () => {
    where = SceneWhere.Match;
    const renderer = await create(renderCoast(VenueScreen.Match));
    function visibleRidges() {
        const ridges: string[] = [];
        renderer.scene.instance.traverseVisible((object) => {
            if (object.name === "headland") ridges.push(object.name);
        });
        return ridges.length;
    }
    try {
        expect(visibleRidges()).toBe(2);
        where = SceneWhere.Course;
        await renderer.update(renderCoast(VenueScreen.Match));
        expect(visibleRidges()).toBe(0);
        where = SceneWhere.Match;
        await renderer.update(renderCoast(VenueScreen.Match));
        expect(visibleRidges()).toBe(2);
    } finally {
        await renderer.unmount();
    }
});
