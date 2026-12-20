import {
    Button,
    Select,
    Slider,
    Text,
    TextField,
    Toggle,
    useWorldRead,
} from "@spawnite/engine";
import { readSetDome } from "../ball/setDome";
import { arenas } from "../arena/arena";
import { readDevtoolsActionContext } from "@spawnite/engine/devtools";
import { useState } from "react";
import {
    TuningGroup,
    TuningPreset,
    tuningDefaults,
    tuningEntries,
    tuningKeys,
    type Tuning,
    type TuningEntry,
    type TuningKey,
} from "../tuning/defaults";
import { readTuning, tuning } from "../tuning/tuning";

//  The creator's tuning panel: a slider for every number of the record, in
//  its groups, a search over every group, the keys changed
//  from their defaults, the presets, Rebuild arena and Copy values.
//  Each change is a creator command the room checks and every page reads,
//  so what the panel shows is the record the room holds.

/** What the panel calls each group. A group with no title here, such as
 *  one another area adds, shows by its name. */
const groupTitles: Partial<Record<TuningGroup, string>> = {
    [TuningGroup.Car]: "Car",
    [TuningGroup.Body]: "Sprung car",
    [TuningGroup.Air]: "Air",
    [TuningGroup.Boosters]: "Boosters",
    [TuningGroup.CarMotion]: "Car motion",
    [TuningGroup.Camera]: "Camera",
    [TuningGroup.Hit]: "Hit",
    [TuningGroup.Ball]: "Ball",
    [TuningGroup.Set]: "Set",
    [TuningGroup.Rules]: "Rules",
    [TuningGroup.Arena]: "Arena, applied by Rebuild arena",
    [TuningGroup.Practice]: "Practice",
    [TuningGroup.Look]: "Look",
};

/** What the preset select calls each preset. */
const presetLabels: Record<TuningPreset, string> = {
    [TuningPreset.Default]: "Default",
    [TuningPreset.LightBall]: "Light ball",
    [TuningPreset.VideoRules]: "Video rules",
    [TuningPreset.FastBall]: "Fast ball",
    [TuningPreset.EasyFlight]: "Easy flight",
};

/** Every group with its keys, in the panel's order. */
export function groupTuningKeys(): { group: TuningGroup; keys: TuningKey[] }[] {
    return Object.values(TuningGroup).map((group) => ({
        group,
        keys: tuningKeys.filter((key) => tuningEntries[key].group === group),
    }));
}

/** The title the panel shows for `group`. */
function readGroupTitle(group: TuningGroup) {
    return groupTitles[group] ?? group;
}

/** Every key in the panel's order: by group, then in the record's order. */
function listPanelKeys() {
    return groupTuningKeys().flatMap(({ keys }) => keys);
}

/** The keys whose name, label or group title holds every word of `query`,
 *  in any case and any order, in the panel's order; every key for a blank
 *  query. */
export function searchTuningKeys(query: string): TuningKey[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return listPanelKeys().filter((key) => {
        const entry: TuningEntry = tuningEntries[key];
        const text =
            `${key} ${entry.label} ${readGroupTitle(entry.group)}`.toLowerCase();
        return words.every((word) => text.includes(word));
    });
}

/** The keys `record` holds off their defaults, in the panel's order. */
export function listChangedKeys(record: Readonly<Tuning>): TuningKey[] {
    return listPanelKeys().filter(
        (key) => record[key] !== tuningEntries[key].default,
    );
}

/** How many keys of each group `record` holds off their defaults. */
export function countChangedKeys(
    record: Readonly<Tuning>,
): Record<TuningGroup, number> {
    const counts = Object.fromEntries(
        Object.values(TuningGroup).map((group) => [group, 0]),
    ) as Record<TuningGroup, number>;
    for (const key of listChangedKeys(record))
        counts[tuningEntries[key].group] += 1;
    return counts;
}

/** The group select's choice that lists every changed key. */
const changedChoice = "changed";

/** The places a step's value is printed to: 0.1 prints one, 0.0001 four. */
function readPlaces(step: number) {
    const [, places = ""] = String(step).split(".");
    return places.length;
}

/** The stream's grid, in places: a record's number keeps no more. */
const mostPlaces = 4;

/** `value` as the panel prints it: to its step's places, or its own where
 *  a command set it off the slider's grid, up to the stream's, with its
 *  unit, a switch as on or off. */
export function formatTuningValue(key: TuningKey, value: number) {
    const entry: TuningEntry = tuningEntries[key];
    if (entry.isSwitch) return value === 1 ? "on" : "off";
    const own = readPlaces(Number(value.toFixed(mostPlaces)));
    const places = Math.min(mostPlaces, Math.max(readPlaces(entry.step), own));
    const printed = value.toFixed(places);
    return entry.unit === "" ? printed : `${printed} ${entry.unit}`;
}

/** The record as the panel shows it: a key the record lacks or leaves
 *  undefined, such as a switch added after it was kept, at its default, so
 *  the row's text, its control and its changed mark all read the value the
 *  game uses. */
export function readPanelRecord(record: Partial<Tuning>): Tuning {
    const shown: Tuning = { ...tuningDefaults };
    for (const key of tuningKeys) shown[key] = record[key] ?? shown[key];
    return shown;
}

/** The whole record as Copy values puts it on the clipboard: every key,
 *  in the record's order, as JSON a builder commits as the new defaults. */
export function writeTuningCopy(record: Readonly<Tuning>) {
    const ordered = Object.fromEntries(
        tuningKeys.map((key) => [key, record[key]]),
    );
    return JSON.stringify(ordered, null, 2);
}

/** Copies the whole record to `clipboard`: null once copied, or the JSON
 *  for the panel to show where the page has no clipboard or it refused,
 *  as on a page served over plain http. */
export async function copyTuningValues(
    record: Readonly<Tuning>,
    clipboard: Pick<Clipboard, "writeText"> | undefined,
): Promise<string | null> {
    const text = writeTuningCopy(record);
    try {
        if (!clipboard) return text;
        await clipboard.writeText(text);
        return null;
    } catch {
        return text;
    }
}

/** Sends one tuning command from this page and reports how the room
 *  answered, refusals by their reason. */
function useTuningSend() {
    const [note, setNote] = useState("");
    const send = (
        what: string,
        sending: (
            context: ReturnType<typeof readDevtoolsActionContext>,
        ) => Promise<{ status: string; reason?: string; detail?: string }>,
    ) => {
        void Promise.resolve()
            .then(() => sending(readDevtoolsActionContext()))
            .then((result) =>
                setNote(
                    result.status === "accepted"
                        ? `${what}: done.`
                        : `${what}: refused, ${result.reason ?? result.status}${result.detail ? ` (${result.detail})` : ""}.`,
                ),
            )
            .catch((error: unknown) => setNote(`${what}: ${String(error)}`));
    };
    return { note, send, setNote };
}

/** Width across the roof and height above it, measured to the ball center. */
export function formatSetSize(reach: number, record: Readonly<Tuning>) {
    const { radius, height } = readSetDome(reach, record);
    return (
        (radius * 2).toFixed(2) + " m wide × " + height.toFixed(2) + " m high"
    );
}

/** One number's row: a slider that sends its value where the drag ends, or
 *  a switch. */
function TuningRow({
    tuningKey,
    record,
    onSet,
}: {
    tuningKey: TuningKey;
    record: Readonly<Tuning>;
    onSet: (key: TuningKey, value: number) => void;
}) {
    const value = record[tuningKey];
    const entry: TuningEntry = tuningEntries[tuningKey];
    //  The value under the thumb while a drag runs, sent where it ends.
    const [dragged, setDragged] = useState<number | null>(null);
    const shown = dragged ?? value;
    const changed = value !== entry.default;
    return (
        <Text as="div" className="flex flex-col gap-0.5 py-0.5">
            <Text as="div" className="flex justify-between gap-2 text-xs">
                <Text title={tuningKey} className={changed ? "font-bold" : ""}>
                    {entry.label}
                </Text>
                <Text tabular>
                    {formatTuningValue(tuningKey, shown)}
                    {changed && (
                        <Text className="opacity-60">
                            {` (default ${formatTuningValue(tuningKey, entry.default)})`}
                        </Text>
                    )}
                </Text>
            </Text>
            {(tuningKey === "setReach" || tuningKey === "setCleanReach") && (
                <Text tabular className="text-xs">
                    {formatSetSize(shown, record)}
                </Text>
            )}
            {entry.isSwitch ? (
                <Toggle
                    label={entry.label}
                    value={value === 1}
                    onChange={(isOn) => onSet(tuningKey, isOn ? 1 : 0)}
                />
            ) : (
                <Slider
                    label={entry.label}
                    min={entry.min}
                    max={entry.max}
                    step={entry.step}
                    value={shown}
                    onChange={setDragged}
                    onCommit={(next) => {
                        setDragged(null);
                        if (next !== value) onSet(tuningKey, next);
                    }}
                />
            )}
        </Text>
    );
}

/** The group select's options: the changed keys first, then each group,
 *  each with how many of its keys are off their defaults. */
function readGroupOptions(record: Readonly<Tuning>) {
    const counts = countChangedKeys(record);
    const changed = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return [
        { value: changedChoice, label: `Changed from default (${changed})` },
        ...Object.values(TuningGroup).map((group) => ({
            value: group,
            label:
                counts[group] > 0
                    ? `${readGroupTitle(group)} (${counts[group]} changed)`
                    : readGroupTitle(group),
        })),
    ];
}

/** `keys`' rows, each group's title over its first row where the list
 *  spans groups, or a line saying none matched. */
function TuningRows({
    keys,
    record,
    onSet,
    hasGroupTitles,
}: {
    keys: readonly TuningKey[];
    record: Readonly<Tuning>;
    onSet: (key: TuningKey, value: number) => void;
    hasGroupTitles: boolean;
}) {
    if (keys.length === 0) return <Text>No key matches.</Text>;
    return keys.map((key, index) => {
        const group = tuningEntries[key].group;
        const isFirst =
            index === 0 || tuningEntries[keys[index - 1]].group !== group;
        return (
            <Text as="div" key={key}>
                {hasGroupTitles && isFirst && (
                    <Text as="div" className="pt-1 font-bold uppercase">
                        {readGroupTitle(group)}
                    </Text>
                )}
                <TuningRow tuningKey={key} record={record} onSet={onSet} />
            </Text>
        );
    });
}

/** The tuning panel: the presets, Rebuild arena, Copy values, a search
 *  over every key, and a slider for every number, a group or the changed
 *  keys at a time. */
export function TuningPanel() {
    const record = useWorldRead((world) => readPanelRecord(readTuning(world)));
    const [preset, setPreset] = useState<TuningPreset>(TuningPreset.Default);
    const [shownGroup, setShownGroup] = useState<
        TuningGroup | typeof changedChoice
    >(TuningGroup.Hit);
    const [query, setQuery] = useState("");
    const { note, send, setNote } = useTuningSend();
    const setValue = (key: TuningKey, value: number) =>
        send(
            `${tuningEntries[key].label} ${formatTuningValue(key, value)}`,
            (context) =>
                context.send(tuning.commands.setTuning, { key, value }),
        );
    //  The JSON the clipboard refused, shown to select and copy by hand.
    const [uncopied, setUncopied] = useState<string | null>(null);
    const copy = () =>
        void copyTuningValues(
            record,
            typeof navigator === "undefined" ? undefined : navigator.clipboard,
        ).then((refused) => {
            setUncopied(refused);
            setNote(
                refused
                    ? "No clipboard here: select the values below."
                    : "Copied every value as JSON.",
            );
        });
    return (
        <Text as="div" className="flex flex-col gap-2 text-xs">
            <Text as="div" className="flex items-center gap-2">
                <Select
                    label="Preset"
                    options={Object.values(TuningPreset).map((value) => ({
                        value,
                        label: presetLabels[value],
                    }))}
                    value={preset}
                    onChange={(value) => setPreset(value as TuningPreset)}
                    className="flex-1"
                />
                <Button
                    onPress={() =>
                        send(`Preset ${presetLabels[preset]}`, (context) =>
                            context.send(tuning.commands.applyTuningPreset, {
                                preset,
                            }),
                        )
                    }
                >
                    Apply
                </Button>
            </Text>
            <Text as="div" className="flex gap-2">
                <Button
                    onPress={() =>
                        send("Rebuild arena", (context) =>
                            context.send(arenas.commands.rebuildArena, {}),
                        )
                    }
                >
                    Rebuild arena
                </Button>
                <Button onPress={copy}>Copy values</Button>
            </Text>
            {note && <Text>{note}</Text>}
            {uncopied && (
                <Text
                    as="div"
                    className="max-h-40 overflow-auto whitespace-pre font-mono select-all"
                >
                    {uncopied}
                </Text>
            )}
            <TextField
                label="Search keys"
                placeholder="Search every group by name or label"
                value={query}
                onChange={setQuery}
            />
            {query.trim() === "" ? (
                <>
                    <Select
                        label="Group"
                        options={readGroupOptions(record)}
                        value={shownGroup}
                        onChange={(value) =>
                            setShownGroup(
                                value as TuningGroup | typeof changedChoice,
                            )
                        }
                    />
                    <TuningRows
                        keys={
                            shownGroup === changedChoice
                                ? listChangedKeys(record)
                                : groupTuningKeys()
                                      .filter(
                                          ({ group }) => group === shownGroup,
                                      )
                                      .flatMap(({ keys }) => keys)
                        }
                        record={record}
                        onSet={setValue}
                        hasGroupTitles={shownGroup === changedChoice}
                    />
                </>
            ) : (
                <TuningRows
                    keys={searchTuningKeys(query)}
                    record={record}
                    onSet={setValue}
                    hasGroupTitles
                />
            )}
        </Text>
    );
}
