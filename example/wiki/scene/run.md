Send the ball through all three gold rings in any order. Take as long as you like. In a room everyone shares the score.

Walk toward the ball. Move the mouse or drag on a touch screen to look at a ring. Walk toward it to line up the shot. With the ball in front of you and within reach, press F, press B on an Xbox gamepad or tap **Kick**. You can also push it by walking into it. Shift toggles camera lock. Scroll or pinch to zoom. On a gamepad, the right stick looks.

| Piece | What it does                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------- |
| Coin  | Adds one coin to the wallet of the player who takes it. It stays gone for the rest of the round.  |
| Ball  | Rolls with a push or kick. It returns to its spot after a goal or a shot more than 6 m from home. |
| Ring  | Turns blue when the centre of the ball passes through it. Each ring scores once.                  |
| Tree  | Stops the character at the hull of the tree model.                                                |

After the last goal, **Play again** returns each player to a start, puts the coins and ball back and turns the rings gold. The camera faces the course again. Players keep their wallets and wins.

Choose **Back to lobby** on the result or in the menu at any time. In a room this leaves the round running.

The scene is `src/scenes/Run.tsx`. The plugins in `src/behaviours/kicks.plugin.ts` and `src/behaviours/runs.plugin.ts` handle the shot, the score and the win. `src/views/RunFeedback.tsx` plays the sounds and shows +1 at the ring.
