# Controls

Ask: is this played on a keyboard, on a phone, or both? Recommend what the prompt names. When it names nothing, recommend the keyboard, unless the games under **Inspiration** are played on a phone. Do not ask about a gamepad: a game that lists `characters()` also plays on one, so tell the creator that. WASD and the arrow keys walk the character. On a phone, the engine draws a stick for a game that lists `characters()`: `engine/ui/touch-controls` says how to move or hide it, and `engine/ui/tap` adds a button of the game's own.

On a gamepad, the character already walks on the left stick, jumps on A (South) and looks with the right stick, and Start opens the menu. Give each action the game adds a `gamepad` button beside its `keys`, HUD buttons such as Play included, because a pad cannot reach a HUD button during play. Leave West to the engine's Interact. `engine/input` shows the declaration, and how `controls({ gamepad })` puts the bag and the abilities on a pad.

Tell the player the controls where they first read the rules, such as the template's hint panel or lobby, in the words for the device: "WASD walks" on a keyboard, "drag to walk" on a phone, "left stick walks" on a gamepad. The `InputPrompt` component names each input's key, touch control or gamepad button for the device the player holds.

Prove it: a screenshot of the controls where the player reads them, and, for a phone, one of a round with the on-screen controls showing. For the gamepad, `spawnite play press PadA` presses its buttons and `spawnite play move PadLeftStick --to 0,-1` pushes its stick: start and play a round with those alone.
