import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { HealthTrait } from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
import { Component, type ReactNode } from "react";
import { Mesh, Vector3 } from "three";
import { dawnSeconds } from "../../src/night/clock";
import { FirstDuskViews } from "../../src/night/FirstDuskViews";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  The first bell's column on a page, shared by the files that read it.

/** A keeper at the lantern at `x`, 0 rings its first bell. */
export function ringFirstBell(night: NightScene, x = 0) {
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(x + 2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    night.step(1 / 60);
    writeStart(night.world, ada);
    night.step(1 / 60);
}

/** What a page's views threw, caught as the game's failure screen
 *  catches it. */
class CatchThrown extends Component<
    { onError: (error: unknown) => void; children: ReactNode },
    { hasThrown: boolean }
> {
    override state = { hasThrown: false };

    static getDerivedStateFromError() {
        return { hasThrown: true };
    }

    override componentDidCatch(error: unknown) {
        this.props.onError(error);
    }

    override render() {
        return this.state.hasThrown ? null : this.props.children;
    }
}

/** Every mesh a page draws ten frames after its first bell at morning.
 *  `onMount` takes the unmount the moment the page mounts, so the test's
 *  cleanup holds it whatever follows; `onError` takes what the views
 *  threw, which no column catches. */
export async function readFirstDuskMeshes(
    onMount: (unmount: () => Promise<void>) => void,
    onError: (error: unknown) => void = (error) => {
        throw error;
    },
) {
    const night = await openNight({
        second: dawnSeconds + 300,
        role: WorldRole.Room,
    });
    const page = await night.joinPage();
    const renderer = await create(
        <WorldProvider world={page.world}>
            <CatchThrown onError={onError}>
                <FirstDuskViews />
            </CatchThrown>
        </WorldProvider>,
    );
    onMount(() => renderer.unmount());
    ringFirstBell(night);
    page.receive();
    for (let frame = 0; frame < 10; frame++) {
        await renderer.advanceFrames(1, 1 / 60);
        await act(() => new Promise((done) => setTimeout(done, 5)));
    }
    const meshes: Mesh[] = [];
    renderer.scene.instance.traverse((object) => {
        if (object instanceof Mesh) meshes.push(object);
    });
    return meshes;
}
