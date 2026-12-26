# Optional: use your own 3D character

The game works without any files here. If you add a character, it replaces the built-in body for the athletes near the camera. If a file is missing or unusable, the built-in athletes come back by themselves.

## What to download

1. Open https://www.mixamo.com and sign in with a free Adobe account.
2. **Characters**: pick a slim, sporty person. Click **Download**, Format **FBX Binary**, Pose **T-pose**. Save it here as `athlete.fbx`.
3. **Animations** (optional): with the same character selected, download the clips you like. Format **FBX Binary**, Skin **Without Skin**, 30 frames per second, tick **In Place** if it is offered.

| Save as | Search for | Used when |
|---|---|---|
| `idle.fbx` | "breathing idle" | waiting at the start |
| `celebrate.fbx` | "victory" | after the finish |
| `fall.fbx` | "falling down" | after a crash |
| `tuck.fbx` | "crouch idle" | on descents |
| `aim.fbx` | "rifle aiming idle" | standing shooting |
| `prone.fbx` | "prone idle" | prone shooting |
| `skate.fbx` | "skating" | skiing |

`.glb` files with the same names work too, also from other sources, if the bones have Mixamo or common names.

4. Restart `npm run dev`. Press F3 in a race: the last line says which character and clips are loaded.

## Good to know

- Skis, boots, poles and rifle always come from the game. Hands and feet are placed on them exactly. Clips only add movement to the hips, back and head.
- To colour the clothes by country, the material name must contain `suit`, `body`, `top`, `shirt`, `cloth`, `pants` or `bottom`.
- Keep the character under about 15,000 triangles. Up to 6 are drawn at once.
- Read the current licence terms on the site before you publish the game, and add the files to `CREDITS.md`.
