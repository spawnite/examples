# Outfits

An outfit is the lantern-keeper's coat and pack in another look, on the same body, skeleton and animations. A player wears one outfit at a time, and every page draws it on that player's keeper, a late joiner's and a rejoin's included. An outfit changes the picture alone: the keeper's body, speed, light and every rule read the same in any outfit. `test/products.test.ts` scans the source and fails if a file other than the ones that sell or draw a look names what a player owns or wears, or the body colours an outfit sets. The same holds for [the gun finishes](#gun-finishes).

- **The Pine Warden** comes with Spawnite Plus and shows while the player subscribes. It repaints the keeper's whole colour map: a charcoal-olive coat, green trousers and a dark collar, with his straps, belt and buckles still brown leather and his face and hands as his file paints them. Its pack is a warm brown oiled leather, darker on its edges, with a darker leather bedroll and one long bone antler lashed across it with hemp.
- **The Trapper** sells for 250 Spawnites. Its coat is a rust and charcoal buffalo check wool with a grey wool collar, and its pack a rich mid-brown leather with a warm grey-brown wool bedroll.

The engine's standard shop sells and wears them, from the fields each product declares in `src/products.ts`. Each declares a one-line description that says the outfit changes no rule of play, the category "Outfits" and the Wear verb. Each lists three pictures in `public/products/`. The shop card shows the pack. The gallery also shows the front of the outfit and a view in play. Each declares `preview: { kind: "character" }` too, so the shop's figure box shows the player's own keeper wearing it, and the stills show where the device cannot draw that figure. The game keeps no shop code of its own. [The engine's Products page](https://wiki.spawnite.com/engine/structure/products/#the-standard-shop) says how the shop lays out, buys and wears.

After a change to how an outfit or the pack looks, shoot the six pictures again from `games/last-light`: `scripts/outfits/product-pictures.sh` shoots them in the game, then `scripts/outfits/product-pictures.py` crops them, as the script's header says.

- **The way in** is the Escape menu's row, which the engine adds as the [Products page](https://wiki.spawnite.com/engine/structure/products/#the-standard-shop) says, and the inventory's Looks door beside its tabs. The door closes the bag and opens the shop on what the player owns, or on what it sells to a player who owns nothing yet. It shows only to a player on their feet, and a knockout closes the shop (`src/deep/KnockoutScreen.tsx`), so the clock and Give up show at once.
- **Wearing** follows a purchase: the shop offers Wear, and a purchase never puts an outfit on. Both products fill one slot, so wearing one takes the other off. An outfit the player wore before a refund or the end of Plus goes back on by itself once the player holds it again, unless the player took it off.
- **When an outfit comes off,** at the end of Plus or a refund, the look goes back to the player's own at once, since each page draws only what the player owns. The engine's shop says so once, while it is open, never over play. The outfit's detail keeps saying it came off until the player holds it again or keeps it off.

To see an outfit on a page that cannot buy one, such as a development or preview page, the creator puts it on with the Play tools' Outfit group, as [the playtest actions page](playtest.md) lists it. The room marks it on the creator's character, every page draws it there, and no ownership is written.

## How a page draws one

`src/outfits/outfits.ts` turns an outfit into the keeper's look in one function, `readOutfitLook`: his body colours by part or his material's repainted map, and his rucksack's near and far models. Each page reads the outfit with `useOutfitLook` (`src/outfits/useOutfitLook.ts`), from the player's slot through the engine's `useEquippedProduct`, or from a creator's try-on. A late joiner's page reads the slot as every page does, and the room writes nothing on the keeper for it.

- **The coat.** `src/outfits/KeeperView.tsx`, the game's character view, hands the outfit's look to the engine's `CharacterView`, as [the engine's cosmetics page](https://wiki.spawnite.com/engine/entities/cosmetics/#a-character) says.
    - The Trapper is a tint, passed as `bodyColors`. The keeper's avatar names three parts of his colour map, the coat, the collar and the check, each a channel of a mask (`src/outfits/parts.ts`). An outfit's colour replaces a part's and keeps the file's shading, its folds and wear, so up close the coat reads as dyed canvas.
    - The Pine Warden is a repaint, passed as `surfaces`: its map, `public/assets/forest/keeper-pine-warden-colour.webp`, takes the place of the file's colour map on his one material, on the same UVs. It sets no `bodyColors`, since a part's colour multiplies a surface's map. The map was painted by a Tripo retexture of his file, with his face and hands put back from his own map, as its catalog row says.
- **The pack.** `src/woodsman/Pack.tsx` draws the outfit's rucksack in place of the plain one. Each outfit's rucksack is the plain one built again from the same draws in its own palette, with the Pine Warden's antler added, so every cargo the pack carries draws on it as on the plain one (`models/pack_kit.py`, its `outfit_palettes`). It draws with no canvas weave, since it is leather and wool. The Pine Warden's lower roughness lets the keeper's lantern draw a sheen on its leather, and the Trapper's is matte, since its wool bedroll shares the one roughness.

`scripts/outfits/keeper-outfit-masks.py` bakes the two masks from the keeper's file, which it reads and never writes. It rasterizes his triangles into his map, so each texel knows where it lies on his body at rest. The coat and the collar are picked by the map's colour, and the check is drawn from the body's place, so it runs on across the map's many small islands. Run it from `games/last-light` with `uv run --with numpy==2.3.5 --with pillow==12.0.0 python scripts/outfits/keeper-outfit-masks.py`.

## Gun finishes

A gun finish dresses the keeper's revolver and rifle at every tier, and changes the picture alone, as an outfit does. Both sell for 250 Spawnites, in one `gunFinish` slot, so the guns wear one at a time:

- **The Ember Line:** blackened steel, charred oak and one copper line down the gun's length.
- **The Bone:** pale antler panels with a carved pine on charred oak and blue-grey steel, set with copper pins.

The standard shop sells them under "Gun finishes" with the Equip verb, from the same fields as an outfit's. The card shows the revolver. The gallery shows the revolver and rifle separately, then the finish in play. `src/weapons/gunFinishes.ts` draws each finish over the gun's own baked maps, and `useGunFinish` in `src/weapons/gunFinish.ts` reads the one the gun's keeper's player equipped.

Each gun's picture in the bag and on the weapon bar wears the local player's finish too, from the files [the style page](../ui/style.md#icons) names. `src/weapons/WarmHeldGuns.tsx` warms every gun in every finish under the loading screen twice: as another player's hand draws it and as the player's own hand draws it. So the program the player's own gun needs in a finish just equipped is built before play.

The Play tools' Looks group dresses this page's guns, or every other keeper's, in a finish with no purchase, and "as worn" gives them back the equipped one. A development page, or one opened with `?profile`, opens every keeper's guns in the finish its address names, such as `?gunFinish=bone`, so a profile prices a finish with no play tool.

## What it costs

The masks load with every keeper drawn, worn or not: 60 KB for the coat's and 54 KB for the check's, 113 KB together, measured 2026-12-06. An outfit's rucksack loads only once a keeper in view wears it: the Pine Warden's 494 KB near and 35 KB far, and the Trapper's 433 KB and 41 KB. The Pine Warden's colour map loads the same way, 200 KB, and goes up in strips as the engine's cosmetics page says. On the GPU it holds about 21 MiB at 2048 px with its mips, calculated, in one texture every keeper who wears it shares.
