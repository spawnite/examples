import { useState } from "react";
import { SettingKind, SettingRow, SettingsTab } from "@spawnite/engine";
import { effectSettings } from "../hitFeel";

const reducedKey = "thornwood.reduceEffects";

/** The browser's kept Reduce effects, off where it keeps none. */
function readKeptReduced() {
    try {
        return localStorage.getItem(reducedKey) === "true";
    } catch {
        return false;
    }
}

effectSettings.isReduced = readKeptReduced();

/** The Accessibility tab's Reduce effects switch, kept in the browser. */
export function ReduceEffectsSetting() {
    const [isReduced, setReduced] = useState(effectSettings.isReduced);
    return (
        <SettingRow
            kind={SettingKind.Toggle}
            tab={SettingsTab.Accessibility}
            label="Reduce effects"
            description="Takes the dim, the camera's kick and the travelling light from Rootcleaver. The lane, its sound and each hit stay."
            value={isReduced}
            defaultValue={false}
            onChange={(value: boolean) => {
                effectSettings.isReduced = value;
                setReduced(value);
                try {
                    localStorage.setItem(reducedKey, String(value));
                } catch {
                    //  A browser that keeps nothing keeps this for the page.
                }
            }}
        />
    );
}
