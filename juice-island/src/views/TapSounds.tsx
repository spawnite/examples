import { useEffect, useRef } from "react";
import { fruitPlop, hammerKnock, tap } from "@spawnite/assets/sounds";
import {
    AudioBusName,
    CommandStatus,
    playSound,
    preloadSound,
    useLatestCommandResult,
    type AnyCommandHandle,
} from "@spawnite/engine";
import { TapKind } from "../controls/tap";
import { useHud } from "../hud/hudStore";
import { chain } from "../juice/chain";
import { OrderRefusal, workers } from "../workers/workers";

preloadSound([tap, hammerKnock]);

function playRefusal() {
    playSound(fruitPlop, {
        bus: AudioBusName.Interface,
        pitch: 0.68,
        volume: 0.21,
    });
}

function useRefusal(command: AnyCommandHandle) {
    const result = useLatestCommandResult(command);
    const seen = useRef(result);
    useEffect(() => {
        const previous = seen.current;
        seen.current = result;
        if (
            result?.status === CommandStatus.Refused &&
            result.reason !== OrderRefusal.OnTheWay &&
            !(
                previous?.requestId === result.requestId &&
                previous.status === CommandStatus.Refused
            )
        )
            playRefusal();
    }, [result]);
}

// A world marker puts its label inside the button and answers through
// answerTap. Only buttons on the island's own HUD and sheets click here.
function findIslandButton(event: MouseEvent) {
    if (!(event.target instanceof Element)) return null;
    const button = event.target.closest("button");
    return button?.closest(
        ".island-hud, .island-button, .island-wood, .island-parchment",
    )
        ? button
        : null;
}

function listenForPresses() {
    if (typeof document === "undefined") return;
    const click = (event: MouseEvent) => {
        const button = findIslandButton(event);
        if (button && !button.disabled)
            playSound(tap, { bus: AudioBusName.Interface, volume: 0.15 });
    };
    // Disabled buttons send no click. Wait for release on the same
    // button so a cancelled touch or scrolling past a price stays quiet.
    let held: HTMLButtonElement | null = null;
    let pointer = -1;
    const press = (event: PointerEvent) => {
        if (event.button !== 0) return;
        const button = findIslandButton(event);
        held = button?.disabled ? button : null;
        pointer = event.pointerId;
    };
    const release = (event: PointerEvent) => {
        if (event.pointerId !== pointer) return;
        if (held?.disabled && held === findIslandButton(event)) playRefusal();
        held = null;
    };
    const cancel = () => {
        held = null;
    };
    document.addEventListener("click", click, true);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", cancel, true);
    return () => {
        document.removeEventListener("click", click, true);
        document.removeEventListener("pointerdown", press, true);
        document.removeEventListener("pointerup", release, true);
        document.removeEventListener("pointercancel", cancel, true);
    };
}

export function TapSounds() {
    useEffect(listenForPresses, []);
    useEffect(
        () =>
            useHud.subscribe(({ flash }, previous) => {
                if (!flash || flash === previous.flash) return;
                if (flash.kind === TapKind.Socket)
                    playSound(fruitPlop, { pitch: [1.32, 1.46], volume: 0.52 });
                else
                    playSound(hammerKnock, {
                        pitch: [1.32, 1.44],
                        volume: 0.68,
                    });
            }),
        [],
    );
    useRefusal(workers.commands.sendOrder);
    useRefusal(workers.commands.hireWorker);
    useRefusal(chain.commands.plantTree);
    useRefusal(chain.commands.buyIslandUpgrade);
    useRefusal(chain.commands.upgradeIsland);
    useRefusal(chain.commands.hireHelper);
    useRefusal(chain.commands.buyHelperTraining);
    return null;
}
