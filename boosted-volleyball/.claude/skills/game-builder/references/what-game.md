# What game

Ask: what does the player do, and how does a round end? Offer a win, a loss and a length that fit the idea, taken from the games under **Inspiration** where they fit, such as "collect every coin before 30 seconds run out, or the time runs out", and recommend the one closest to the prompt. When neither the prompt nor those games give a goal, recommend collecting every pickup before 30 seconds run out. A game can have no loss.

Write under **What game** in the design document:

- One sentence the creator would say about the game.
- How a round is won, how it is lost, and how long it lasts.
- Anything the creator named: a number, a theme, questions, a name.
- Three to five rules every round keeps, such as "the timer never runs below 0" or "a second round starts with the score at 0".

Build: name the game in `index.html` and in the text the page shows, and state the rules where the player first reads them, such as the `minimal` template's hint panel in `src/scenes/Play.tsx` or the `example` template's lobby. Remove what the template shows that this game does not use, such as the example's goal ring. The example's coin readout, `Readout` in `src/app/app.tsx`, sits outside every scene and shows the wallet that pickups fill. A game that keeps score relabels it and shows its score there, rather than drawing a second counter. A game with no score removes it.

Keep each rule every round keeps as a test, as the game's `AGENTS.md` says of a rule under How to work, and as the headless tests page shows (`read_wiki`, page `engine/testing/headless`). Run the game's tests, its `test` script, at the end of every later step, so a step that breaks a rule fails there.

Prove it: a screenshot of the first screen the player sees, with the game's name and rules.
