# A game from another tool

A creator can bring a game made in another tool, such as an OpenGame project. Rebuild it on the engine, step by step. Never copy its JavaScript into the game, load it in a page, or publish its files as they are: the platform plays games built on the engine, and the rebuilt game gains a room for friends, kept progress and a store page.

Start from the project's design:

- Its design notes, such as an OpenGame project's `DESIGN.md`, `design/plan.md` and `design/style.md`.
- Its rules: what the player does, and how a round is won or lost and how long it lasts. When the notes leave a rule out, read the game's source as far as you need, such as its `logic.js`, and write the rule down in words.
- Its asset list, such as `design/assets.csv`, and the asset files themselves.

Create the project as [The project](../SKILL.md#the-project) says, asking whether the game is played alone or with friends. Then write `wiki/design.md` and fill each step's section from what you read, before its build. Record each answer the notes give as the creator's, and each answer you chose under **Assumptions**. Take the steps in order: a step whose answer the notes give asks no question, so say what you took and build it.

## Assets

Check each asset's licence before the file enters the game. Write one row per file under **Assets** in the design document: the file, where it came from, its licence, and whether that licence lets the creator publish it in a game that earns money.

- A file whose licence allows that, such as CC0, goes into `public/assets/`. When the licence asks for a credit, such as CC BY, show the credit, the licence's link and whether you changed the file in a place the published game shows, such as a credits panel. Replace a file whose terms you cannot meet.
- A file a service generated on the creator's own account, such as an image, a sound or a model, is the service's terms to judge: ask the creator to check them.
- A file with no known source or licence stays out. Find a replacement with `list_assets`, or make one, such as a model with the `model-builder` skill.

Each model then goes through the [Models](models.md) step's checks, and each sound through `check_sound`.

Prove it: a screenshot of a rebuilt round, with the design document's rows for every asset the original held.
