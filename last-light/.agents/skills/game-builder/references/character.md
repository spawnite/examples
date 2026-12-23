# Character

Ask: who is the player, and where do they start? Offer the bodies from `engine/entities/player`: a primitive in any colour, a model from the asset library the player wears by name, or a VRM body. Recommend the one nearest to what the prompt names, or to what the games under **Inspiration** play as, or the default capsule when neither names one, and a start that faces what the round is about.

A person is an avatar, a VRM body, from the platform's library or the creator's own: never build a human from shapes, for the player or for anyone else in the game. Before you write a body, a pose or a clip, read what the engine gives one, in this order:

- **The body.** `list_assets` with kind `avatar` lists the library's bodies. `learn/make-a-character` brings one in, and `engine/entities/player/look` puts it on a character. An NPC takes the same `avatar`.
- **The clips.** `list_assets` with kind `clip` lists the recorded moves, such as a hit, a fall, a get-up or a carry. `engine/entities/player/animation` plays one once or in place of a pose.
- **A thing in the hand.** `engine/entities/player/held-items` hangs it there, such as a cup or a tool.
- **Arms posed while the legs move.** `engine/entities/character-pose#held-poses` lays a pose on the parts of the body it names.
- **A hand on a point,** such as a handlebar, a wheel or a rail: `engine/entities/player/pose-bones#reach-an-arm-to-a-point`, with IK.
- **A pose no clip holds,** such as a sit or a rider's crouch: `learn/animations#hold-a-seat` keys one, and `engine/entities/player/animation#one-characters-own-pose-clip` sets it on one character.

The `minimal` template's grid stops the character at its edge. A map with an open edge, such as the `example` template's meadow, lets the character walk off and fall. There, keep everything the round needs near the middle of the map, and end the round as a loss when the character falls: `player()["spawnite:transform"].position[1]` drops below the ground.

Prove it: a screenshot of the start of a round, and one of the loss when the character walks off the edge, if the round can reach it.
