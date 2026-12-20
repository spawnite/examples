import {
    Button,
    ButtonVariant,
    Text,
    TextField,
    WorldRequestOutcome,
    type WorldRequestResult,
} from "@spawnite/engine";
import { useState } from "react";
import { islandNameLimit } from "./islandIdentity";

interface IslandNameFormProps {
    /** The name the field starts with. */
    initial: string;
    /** The button's word, such as "Create". */
    action: string;
    onSubmit: (name: string) => Promise<WorldRequestResult>;
    onDone: () => void;
}

/** An island's name to type, for a new island and a rename, with the
 *  platform's sentence when it refuses the name. */
export function IslandNameForm({
    initial,
    action,
    onSubmit,
    onDone,
}: IslandNameFormProps) {
    const [name, setName] = useState(initial);
    const [refusal, setRefusal] = useState<string | null>(null);
    const [isAsking, setAsking] = useState(false);
    const submit = async () => {
        setAsking(true);
        const result = await onSubmit(name.trim());
        setAsking(false);
        if (result.outcome === WorldRequestOutcome.Done) onDone();
        else if (result.outcome === WorldRequestOutcome.Refused)
            setRefusal(result.message ?? "That name is not allowed.");
    };
    return (
        <Text as="div" className="island-parchment flex flex-col gap-1.5 p-2">
            <Text as="div" className="flex gap-1.5">
                <TextField
                    label="Island name"
                    value={name}
                    maxLength={islandNameLimit}
                    onChange={(text) => {
                        setName(text);
                        setRefusal(null);
                    }}
                    className="island-ink min-w-0 flex-1 rounded-lg border-2 border-[var(--island-wood-edge)] bg-white px-2 py-1"
                />
                <Button
                    variant={ButtonVariant.Plain}
                    disabled={isAsking || name.trim() === ""}
                    onPress={() => void submit()}
                    className="island-button island-button-go island-outlined"
                >
                    {action}
                </Button>
            </Text>
            {refusal && (
                <Text as="output" className="island-ink text-[0.85em]">
                    {refusal}
                </Text>
            )}
        </Text>
    );
}
