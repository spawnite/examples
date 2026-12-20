// @vitest-environment jsdom
import { create } from "@react-three/test-renderer";
import {
    type BufferGeometry,
    Mesh,
    MeshStandardMaterial,
    Texture,
} from "three";
import {
    type MeshBasicNodeMaterial,
    type NodeFrame,
    NodeUpdateType,
} from "three/webgpu";
import { float, reflector, vec3 } from "three/tsl";
import { assert, expect, it, vi } from "vitest";
import { Studio, StudioCar } from "../../../src/hud/carPreview/Studio";
import { seeStudioDraw } from "../../../src/hud/carPreview/studioOpening";

const stage = vi.hoisted(() => ({ quality: "low", isWarm: false }));
vi.mock("../../../src/views/car/carReflection", () => ({
    reflectionShareScale: 4,
}));
vi.mock("@spawnite/engine", () => ({
    QualityLevel: { High: "high" },
    useActiveQualityLevel: () => stage.quality,
    useIsWarmCopy: () => stage.isWarm,
    PointLight: () => <pointLight />,
}));
vi.mock("../../../src/hud/carPreview/studioMaps", () => ({
    stageWidth: 16,
    wallHeight: 5,
    floorDepth: 12,
    studioMap: () => new Texture(),
    sunDisc: { x: 0, y: 1, radius: 0.5 },
    sunReach: 0.6,
    sunMap: () => new Texture(),
    wallMap: () => new Texture(),
    floorMap: () => new Texture(),
}));

it("reuses the studio sampler across visits and restores the paint", async () => {
    const beach = new Texture();
    const paint = new MeshStandardMaterial({ name: "paint", envMap: beach });
    const finish = {
        colorNode: vec3(1),
        clearcoatNormalNode: vec3(0, 0, 1),
        clearcoatRoughnessNode: float(0.2),
        emissiveNode: vec3(0),
    };
    Object.assign(paint, finish, { envNode: vec3(0.3) });
    const car = new Mesh(undefined, paint);
    const renderer = await create(
        <StudioCar tint="#00d8fb">
            <primitive object={car} />
        </StudioCar>,
    );
    try {
        expect(car.material).not.toBe(paint);
        expect(car.material.envMap).toBeInstanceOf(Texture);
        expect(car.material.envMap).not.toBe(beach);
        for (const [key, node] of Object.entries(finish))
            expect(Reflect.get(car.material, key)).toBe(node);
        expect(car.material.envNode).not.toBe(Reflect.get(paint, "envNode"));
        assert.exists(car.material.envNode);
        const lighting = car.material.envNode;
        paint.color.set("#2266ff");
        expect(car.material.color.getHexString()).toBe("2266ff");
        await renderer.update(<group />);
        expect(car.material).toBe(paint);
        await renderer.update(
            <StudioCar tint="#ff8620">
                <primitive object={car} />
            </StudioCar>,
        );
        expect(car.material.envNode === lighting).toBe(true);
        const sky = Reflect.get(lighting, "value");
        expect(sky).toBe(car.material.envMap);
        // A copy that only warms leaves the shown car its own sky.
        stage.isWarm = true;
        await renderer.update(
            <>
                <StudioCar tint="#ff8620">
                    <primitive object={car} />
                </StudioCar>
                <StudioCar tint="#ad80ff">
                    <group />
                </StudioCar>
            </>,
        );
        expect(Reflect.get(lighting, "value")).toBe(sky);
    } finally {
        stage.isWarm = false;
        await renderer.unmount();
    }
    expect(car.material).toBe(paint);
    expect(paint.envMap).toBe(beach);
});

it("adds the floor mirror only on High and removes it on a live switch to Low", async () => {
    stage.quality = "high";
    const renderer = await create(<Studio tint="#00d8fb" />);
    try {
        expect(renderer.scene.findAllByType("Object3D")).toHaveLength(1);
        stage.quality = "low";
        await renderer.update(<Studio tint="#00d8fb" />);
        expect(renderer.scene.findAllByType("Object3D")).toHaveLength(0);
    } finally {
        stage.quality = "low";
        await renderer.unmount();
    }
});

type Mirror = ReturnType<typeof reflector>["reflector"];

/** The floor's mirror, as the mounted set holds it. */
function findMirror({ scene }: Awaited<ReturnType<typeof create>>) {
    for (const mesh of scene.findAllByType("Mesh")) {
        const { material } = mesh.instance as Mesh<
            BufferGeometry,
            MeshBasicNodeMaterial
        >;
        let mirror: Mirror | undefined;
        material.colorNode?.traverse((node) => {
            mirror ??= Reflect.get(node, "reflector") as typeof mirror;
        });
        if (mirror) return mirror;
    }
    throw new Error("The floor has no mirror.");
}

it.each([
    { isWarm: false, when: NodeUpdateType.FRAME },
    { isWarm: true, when: NodeUpdateType.NONE },
])(
    "draws the floor's mirror on the stage and never for a hidden copy, whose compile it would break ($isWarm)",
    async ({ isWarm, when }) => {
        Object.assign(stage, { quality: "high", isWarm });
        const renderer = await create(<Studio tint="#00d8fb" />);
        try {
            expect(findMirror(renderer).getUpdateBeforeType()).toBe(when);
            // The page opens on the stage's own draws, never on a copy's.
            const seen = renderer.scene
                .findAllByType("Mesh")
                .filter(
                    ({ instance }) => instance.onBeforeRender === seeStudioDraw,
                );
            expect(seen).toHaveLength(isWarm ? 0 : 1);
        } finally {
            Object.assign(stage, { quality: "low", isWarm: false });
            await renderer.unmount();
        }
    },
);

it("draws the mirror at the view's sample count, so it wears the programs the view built", async () => {
    const drawn = vi
        .spyOn(
            Object.getPrototypeOf(reflector().reflector) as Mirror,
            "updateBefore",
        )
        .mockReturnValue(undefined);
    stage.quality = "high";
    const renderer = await create(<Studio tint="#00d8fb" />);
    try {
        const mirror = findMirror(renderer);
        const frame = {
            renderer: { getRenderTarget: () => ({ samples: 2 }) },
        } as unknown as NodeFrame;
        mirror.updateBefore(frame);
        expect(Reflect.get(mirror, "samples")).toBe(2);
        expect(drawn).toHaveBeenCalledExactlyOnceWith(frame);
    } finally {
        stage.quality = "low";
        vi.restoreAllMocks();
        await renderer.unmount();
    }
});

it("reads the car’s reflection mask and plate folds under the studio lamps", async () => {
    const mask = new Texture();
    const paint = new MeshStandardMaterial({
        name: "paint",
        roughnessMap: mask,
    });
    const car = new Mesh(undefined, paint);
    const renderer = await create(
        <StudioCar tint="#00d8fb">
            <primitive object={car} />
        </StudioCar>,
    );
    try {
        const inputs: unknown[] = [];
        car.material.envNode?.traverse((node) => {
            inputs.push(
                Reflect.get(node, "value"),
                Reflect.get(node, "getAttributeName")?.call(node),
            );
        });
        expect(inputs).toContain(mask);
        expect(inputs).toContain("_crown");
    } finally {
        await renderer.unmount();
    }
});
