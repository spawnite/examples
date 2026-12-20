Roll is a behaviour: a child of an Entity that puts the roll machine on it. The machine, `RollMachine`, is declared with `defineMachine()`, so the dump, the devtools and the AI tree show the ball as `roll: resting` or `roll: pushed`.

| Prop | Type     | Default  | What it means                                   |
| ---- | -------- | -------- | ----------------------------------------------- |
| spot | Position | required | Where the ball rests, as its Entity's position. |

## Its states

| State     | What it means                               | Moves on                                                          |
| --------- | ------------------------------------------- | ----------------------------------------------------------------- |
| `resting` | The ball stands on its spot.                | To `pushed` once its middle is 0.1 m off the spot.                |
| `pushed`  | A push or kick moved the ball off its spot. | Back to `resting` when the ball returns within 0.1 m of its spot. |

The machine moves with `when`: each step it tests the ball's transform against the spot in its context, so no system sends it an event. A system finds a pushed ball with `world.query(RollMachine.is.pushed)`.

## Where it runs

Client.

Use one `Ball` in the run. It puts `Roll` on a dynamic sphere. The kick and scoring systems find the ball by its roll machine, so a fixed, kinematic or bodyless entity cannot stand in for it.

```tsx
import { Ball } from "../entities/Ball";

<Ball position={[2, 0.55, -5.5]} />;
```
