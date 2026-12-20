import {
    SettingKind,
    SettingRow,
    SettingsTab,
    useSettings,
} from "@spawnite/engine";

//  The Interface tab's names row. The engine draws its own row only beside
//  its nameplates, which this game replaces with the court's marks
//  (CourtMarks), so the game draws the row on the same shared setting, as
//  the camera's Field of view row does.

/** Every player's default, the shared setting's own.
 *  ponytail: a copy of the platform's default, which the engine does not
 *  export to a game. An exported default, or a way to show the engine's
 *  own row, would replace it. */
const isShownByDefault = true;

/** "Show other players' names" on the Settings panel's Interface tab. */
export function NamesSetting() {
    const isShown = useSettings((state) => state.showPlayerNames);
    return (
        <SettingRow
            kind={SettingKind.Toggle}
            tab={SettingsTab.Interface}
            label="Show other players' names"
            description="Each other player's name over their car. Off, your teammate's arrow still shows when they must play."
            value={isShown}
            defaultValue={isShownByDefault}
            onChange={(value) =>
                useSettings.getState().changeSetting("showPlayerNames", value)
            }
        />
    );
}
