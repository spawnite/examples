# Feel

Read this when you polish how the game feels. A player reads the size of an event from its feedback, so size each event first, then give it that size through every piece below.

- **Small:** an event the player causes often, such as a step, a coin or a shot. It confirms the event and never tires the player.
- **Medium:** an event that changes the round, such as a hit taken, an enemy down or a level cleared.
- **Heavy:** an event the player waits for, such as a boss down, an explosion or the round won.

Most events are small. When every event is heavy, none reads as heavy.

## Camera shake

`shakeCamera(writer, { strength, at, radius, cap })` shakes the page's camera from a view, with the writer from `useViewWriter()`. Read the camera page's Shake section first (`read_wiki`, page `engine/entities/camera#shake`). A room's logic cannot shake a camera: it emits an event, and a view that hears it shakes.

- **Small:** no shake.
- **Medium:** a low `strength`, which the camera barely moves, since it turns by the square of the shake.
- **Heavy:** a high `strength` with `at` where it happened, so a player far away feels less.

Shake the camera for an impact, such as a hit, a fall or an explosion. A heavy event with no impact, such as the round won, takes its size from the particles and the sound.

Give the player's own repeated action a low `cap`, so a held button never shakes more than one press. The player's Screen shake and Reduced motion settings reach every `shakeCamera` call with nothing to build.

## A freeze on a hit

The engine has no call yet that holds the world for a moment on a hit. Build none of your own: give the hit its size through the shake, the particles and the sound.

## Particles

`useParticles().spawn(effect, { at, count, scale, color })` plays an effect once where the event happened, from a scene that mounts `<Particles effects>`. The particles page lists the platform's effects (`read_wiki`, page `engine/graphics/particles`), and `spawnite add asset <id>` copies one into the game.

- **Small:** a few particles, such as `dust-puff` under a step.
- **Medium:** a burst, such as `melee-puff` or `bolt-burst` on a hit.
- **Heavy:** a larger burst, with `count` and `scale` raised, or two effects at once.

A burst that belongs to one entity, such as the sparks where a coin is taken, comes from a view under that entity, as the particles page's section on a burst from one entity shows.

## Sound

`playSound(url, { volume, pitch })` plays a sound once, from a view. Read the sound page first (`read_wiki`, page `engine/audio/sound`). `list_assets` finds sounds and music in the platform's library, and `spawnite add asset <id>` copies one into the game. A behaviour's own sound, such as Pickup's `sound`, plays one file at one pitch: for a range, leave it out and call `playSound` from a view that hears the behaviour's event, such as `TakenEvent`.

- **Small:** short and quiet, with a `[min, max]` range on `pitch` and `volume`, so the hundredth play does not sound like the first. Give a sound heard often a list of three or more recordings.
- **Medium:** louder and longer than the small sounds around it.
- **Heavy:** several sounds at once, each its own `playSound` call, as the sound page's section on a shot in layers shows.

Every sound plays through the engine's mixer, so the player's volumes reach it. Music plays through `<Music>`, or a `<Sound>` on `bus="music"`, and a HUD's sound on `AudioBusName.Interface`.

You cannot hear the mix, so measure it once the sounds are in, and again after the music: `spawnite play loudness start`, play, then `spawnite play loudness stop --seconds 30`. It prints how loud the game is against the platform's guide and what was loudest, and the page `engine/audio/mixing` says what to change for each line.

## Prove it

Shoot each sized event with `screenshot` and `until` at its moment, and read its plays with `read_engine_state`. In a room game, call `stop_playtest`, then run `spawnite play start`. `until` can stop late there, so shoot an event a control starts with `spawnite play timeline`. Shoot the others with `spawnite play screenshot --until`, read the plays with `spawnite play state`, and end with `spawnite play stop`. When a piece this file names is missing from the engine, say so to the creator, and build the event from the other pieces.
