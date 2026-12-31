import { Button, Text, useWorldRead } from "@spawnite/engine";
import {
    CharacterTrait,
    readLocalCharacter,
    TransformTrait,
} from "@spawnite/engine/core";
import { readDevtoolsActionContext } from "@spawnite/engine/devtools";
import { playtestActions } from "./playtestActions";

/** Where this page's character stands and whether it is on the ground,
 *  live, and the playtest actions as buttons. */
export function CharacterPanel() {
    const characterState = useWorldRead((read) => {
        const character = readLocalCharacter(read);
        const position = character?.get(TransformTrait)?.position;
        return position
            ? {
                  position: [position.x, position.y, position.z]
                      .map((value) => value.toFixed(2))
                      .join(", "),
                  isGrounded: character?.get(CharacterTrait)?.isGrounded,
              }
            : null;
    });

    return (
        <>
            <Text tabular>
                {/* oxlint-disable-next-line messages/ui-text -- This diagnostic appears in creator devtools. */}
                {characterState
                    ? `At ${characterState.position} · ${characterState.isGrounded ? "grounded" : "in the air"}`
                    : "No character"}
            </Text>
            {playtestActions.map(({ name, run }) => (
                <Button
                    key={name}
                    onPress={() =>
                        //  Inside the chain, so a page in a room, which
                        //  decides nothing and refuses the authority, warns
                        //  rather than throws.
                        void Promise.resolve()
                            .then(() => run(readDevtoolsActionContext()))
                            .catch((error: unknown) => console.warn(error))
                    }
                >
                    {name}
                </Button>
            ))}
        </>
    );
}
