// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    Box3,
    BufferGeometry,
    Group,
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Vector3,
} from "three";
import { it, expect } from "vitest";
import { tellRigPlaced } from "../../../src/views/camera/rigPlaced";
import { CourtBackdrop } from "../../../src/views/venue/Venue";

it("uses the full backdrop on the frame the rig cuts outside the court", async () => {
    const inside = new BufferGeometry();
    const full = new BufferGeometry();
    const bounds = new Box3(
        new Vector3(-10, -10, -10),
        new Vector3(10, 10, 10),
    );
    const camera = new PerspectiveCamera();
    const rig = new Group();
    rig.add(camera);
    const renderer = await create(
        <CourtBackdrop
            courtBacks={{ inside, full, bounds }}
            material={new MeshBasicMaterial()}
        />,
        { camera },
    );
    try {
        const mesh = renderer.scene.children[0]?.instance;
        if (!(mesh instanceof Mesh)) throw new Error("Missing backdrop");
        // Without a rig placement the frame must use the scene camera.
        rig.position.z = 11;
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(mesh.geometry).toBe(full);
        rig.position.z = 0;
        tellRigPlaced(camera, [], null);
        expect(mesh.geometry).toBe(inside);
        rig.position.z = 11;
        tellRigPlaced(camera, [], null);
        expect(mesh.geometry).toBe(full);
        rig.position.z = 0;
        tellRigPlaced(camera, [], null);
        expect(mesh.geometry).toBe(inside);
    } finally {
        await renderer.unmount();
    }
});
