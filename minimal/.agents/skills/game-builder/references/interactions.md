# First interactions

Ask: what does the player do most, and what happens when they do it? Recommend what the prompt names the player doing, or what the games under **Inspiration** have them do, or picking things up when neither fits. For example: touch a coin and it is picked up, get touched by the monster and the round ends, stand on an answer and it is marked right or wrong.

Read `list_wiki` first: the engine already has behaviours for picking up (`engine/behaviours/pickup`), touching an area (`engine/behaviours/trigger`), chasing the player (`engine/behaviours/chase`) and pressing to use (`engine/behaviours/interact`). Use one before you write your own.

Build the round's end with the engine's Match (`read_wiki`, page `engine/structure/match`): it times a round, keeps its score, ends it in a victory, a defeat or a draw, and shows the result with a button that starts again.

Keep areas the player must choose between far enough apart that walking to one never crosses another.

Prove it: one screenshot of each ending the round can have, each reached with `until`, and one of a second round, which must start clean.

Once the round can be won and lost, check how hard it is with three `simulate` runs, as the Balance check page says (`read_wiki`, page `engine/testing/balance`): the right keys win, the wrong keys struggle or lose, and no keys lose before the run gives up.
