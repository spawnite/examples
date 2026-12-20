import { useEffect, useMemo, type ComponentType } from "react";
import type { StoreApi, UseBoundStore } from "zustand";
import { Devtools, type PlaytestAction } from "@spawnite/devtools";
import {
    isPlayingAlone,
    Scene,
    useScenes,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { mapGroups, playtestActionsByMap } from "../devtools/playtestActions";
import { townPlaytestActions } from "../devtools/townPlaytestActions";
import { readSeedActions } from "../devtools/seeds";
import { SeedFromAddress } from "../devtools/SeedFromAddress";
import { FarmMap, FarmMapTrait } from "../farm/maps";

/** What the hidden Gatewick map's step module gives the devtools: its
 *  step, its scene's name and the scene once the step has loaded it. */
interface GatewickStep {
    openGatewick: PlaytestAction;
    gatewickScene: string;
    useGatewickScene: UseBoundStore<StoreApi<{ scene: ComponentType | null }>>;
}

//  The workspace's hidden maps, which a game created from this template
//  leaves out with the rest of src/workspace, so there the glob finds
//  nothing. Only the step loads here: the step loads its scene. A
//  production build holds none of it, since its lazy scene would split
//  the chunks the glade shares with it and the player's page grows.
const [gatewick] = import.meta.env.DEV
    ? Object.values(
          import.meta.glob<GatewickStep>("../workspace/gatewick/step.ts", {
              eager: true,
          }),
      )
    : [];

/** Whether Gatewick stands, where no road's switch answers the farm's
 *  travel steps, so its step alone shows there. */
const useIsAtGatewick = gatewick
    ? () => gatewick.useGatewickScene((state) => state.scene !== null)
    : () => false;

/** Registers Gatewick's scene once the step has loaded it, and switches
 *  the page to it. */
function GatewickScene({ step }: { step: GatewickStep }) {
    const scene = step.useGatewickScene((state) => state.scene);
    const { go } = useScenes();
    useEffect(() => {
        if (scene) go(step.gatewickScene);
    }, [go, scene, step]);
    return scene && <Scene name={step.gatewickScene} component={scene} />;
}

//  The engine loads this module only on a page granted the devtools (the
//  dev server, or the game's creator on a built page), so a player never
//  downloads it.
export default function HomesteadDevtools() {
    const map = useTrait(useWorld(), FarmMapTrait)?.map ?? FarmMap.Farm;
    //  The town is a room, whose page writes no world: its steps are its own.
    const isTown = useWorldRead((world) => !isPlayingAlone(world));
    const isAtGatewick = useIsAtGatewick();
    const farmSteps = useMemo<PlaytestAction[]>(() => {
        if (!gatewick)
            return [...readSeedActions(), ...playtestActionsByMap[map]];
        //  Gatewick has no farm map to reset onto, so a seed waits there.
        if (isAtGatewick) return [gatewick.openGatewick];
        //  With the map jumps under "Go to", below the seeds.
        return [
            ...readSeedActions(),
            ...playtestActionsByMap[map],
            { ...gatewick.openGatewick, subgroup: "Go to" },
        ];
    }, [map, isAtGatewick]);
    return (
        <>
            <Devtools
                playtestActions={isTown ? townPlaytestActions : farmSteps}
                activePlaytestGroup={isTown ? "Town" : mapGroups[map]}
            />
            {gatewick && <GatewickScene step={gatewick} />}
            {/* A seed's link opens a development page alone, never a
                built one, whatever its devtools grant. */}
            {import.meta.env.DEV && !isTown && <SeedFromAddress />}
        </>
    );
}
