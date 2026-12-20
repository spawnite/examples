# Controls

Ask: is this played on a keyboard, on a phone, or both? Recommend what the prompt names. When it names nothing, recommend the keyboard, unless the games under **Inspiration** are played on a phone. WASD and the arrow keys walk the character. On a phone, the engine draws a stick for a game that lists `characters()`: `engine/ui/touch-controls` says how to move or hide it, and `engine/ui/tap` adds a button of the game's own.

Tell the player the controls where they first read the rules, such as the template's hint panel or lobby, in the words for the device: "WASD walks" on a keyboard, "drag to walk" on a phone. The `InputPrompt` component names each input's key and touch control for the device the player holds.

Prove it: a screenshot of the controls where the player reads them, and, for a phone, one of a round with the on-screen controls showing.
