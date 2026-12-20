RegisterTest is a one-day style test of Last Light in a painted register. The scene has no gameplay rules.

## Reached from

`spawnite play start --scene register-test`. The session's room steps the scene, as [the game's page](../index.md) says. The address's `?time=` takes `day`, `dusk` or `night`; with no value the scene draws the day, and any other value is refused with the hours it draws. A page opened straight from the address, such as `?profile&scene=register-test`, joins the dev server's room, which steps the forest edge, and refuses it, since the two stand on other maps.

## What is in it

- The map `register-test`: 200 m across, its middle 120 m painted in flat colours by cover. Duff, moss, lawn and soil each multiply one 512 px painted-noise texture, blended softly, with short flat grass in the lawn alone.
- A stand of sixty spruces of soft painted tiers in three sizes, a sapling, a valley spruce and an old growth with a lifted crown, each with a far level. A treeline of far levels stands round the map's edge. They are built by `models/register_kit.py`.
- Six rounded rocks, seventy ferns of three flat fronds, and a lantern on a post at the map's middle.
- The woodsman in the lantern's pool, his materials swapped for flat painted colours with a gradient.
- By day, a warm low sun and blue-grey shade, with blue air over the far rows at Medium and High.
- Painted ground detail inside the lantern's pool at dusk and night, ending on its line, and in a ring round the player's feet by day.
- At dusk and night, the lantern's pool as a light mask with a clean natural line and a warm fill. Past the line, the dark lies as a near-black fog volume with a hard top, 0.8 m deep at dusk and 1.05 m at night, and at night three faceless shades drift as smoke that frays where the light touches it, and one trunk's resin glows amber.
