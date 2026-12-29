# Advanced visual editing: plan

Date: 2026-12-28. Goal: the Effects screen becomes a full place for masks, green screen, layers, following, keyframes and effects. Nothing that works is written a second time.

Status: **all four phases are built.** What was left out is listed under each phase. The table "What is there today" shows the app before phase 1.

Decided on 2026-12-28:

- The Effects screen is extended. There is no sixth screen.
- Effects of a clip become a list (decision 1 below).
- All four phases are built in one round, with a check after each phase.
- Desktop first. The phone keeps working as today and shows the new values in its sheets. Handles for masks in the picture and zoom of the preview are for the desktop only in this round.

## How the audit was made

By reading the code from the control to the place where the picture is drawn (`draw.ts`, `chroma.ts`, `shaders.ts`), and the tests in `tests/` and `tests/ui/`. The app was not run for that. Phase 0 did it afterwards, see its results below.

Why reading is a fair first answer here: the preview and the export use the same `drawScene`, and a project is plain data that is saved whole. So a value that `draw.ts` reads is in the preview, in the file and in the export. A value that `draw.ts` does not read is "screen only".

## What is there today

| Area | Status | There | Missing |
|---|---|---|---|
| Transform | Partly | Place, one size, turn, anchor point, flip, opacity, fit / fill, to a corner, place in the picture, handles for size and turn, snap to guide lines, keyframes | Width and height on their own, slant (skew), four free corners (perspective), turn snaps to 15°, stretch |
| Crop | Partly | Four sides, kept shape, own ratio, handles with thirds, "cover again", keyframes, file is never changed | 4:3 in the list, crop in pixels, straighten as one control, perspective fix |
| Masks | Partly | One mask for each clip: 8 ready shapes and a drawn one. Place, size, turn, soft edge, edge in / out, outside. All with keyframes. Works on effect layers as "where" | Several masks with add / take away / only both, curved lines (Bezier), handles in the picture, gradient masks, brush, opacity of a mask, moving the points of a drawn mask over time |
| Mask follows | Works, simple | A mask or a clip follows a thing or a face, forwards and backwards. Tested in `tests/ui/effects.test.mjs` | The result is only keyframes: no kept track, no "how sure", no notice when the thing is lost, no fix by hand, one point only |
| Green screen | Partly | Color with picker in the picture, strength, soft edge, cut the edge, edge color (spill), shadows kept. On the graphics card, same in export. All with keyframes | View of the matte alone, black and white point of the matte, matte blur, fill holes, own ranges for hue / saturation / light |
| Person | Works | People found without green screen (MediaPipe): remove or blur what is behind | Sky, single things |
| Blend | Partly | Normal, Screen, Multiply, Overlay, Lighten, Darken, Difference. Opacity | Soft light, Hard light, Color dodge, Color burn, Exclusion, Add. The canvas can already do all six: only the list is short. Matte from another layer (alpha, brightness) |
| Layers | Partly | Any number, hide, lock, order, height, linked clips, merge into one clip and take apart | Groups that fold, a real clip-in-clip that stays open for edits |
| Keyframes | Works | One system (`auto`) for almost every value. Smooth, linear, hold, in, out, own curve. Panel with rows: select many, move, copy, paste, delete | Graph of the values, graph of the speed. Keyframes already snap to the playhead, the ends of the clip and other keyframes, not to markers |
| Effects | Partly | 30 effects as effect layers over everything below, each with one strength, a place (mask) and keyframes | Effects on one clip only. More than one number for an effect. Order of effects on a clip. On / off without deleting. Missing kinds: direction blur, round blur, twirl, bulge, pinch, ripple, posterize, edges, emboss, halftone, sketch, bloom, light rays |
| Adjustment layer | Partly | An effect layer changes all layers below, for its length, also only inside a shape | Only one effect for each layer. No colors (wheels, curves, LUT), no opacity, no blend on it |
| Text | Works | Font, size, spacing, weight, align, case, color, gradient, box, border, shadow, side line, next lines, said word, letters appear, ready looks, lower thirds | Different looks inside one text. Shapes are fixed pictures: no fill, line or corners to change later |
| Lens | Partly | Fisheye and color fringe as effects (they add the fault) | Taking the fault away: barrel, pincushion, fringe, dark corners |
| Steady picture | Works | Looks at the file once, strength, moves and turns, zoom hides the edges | Rolling shutter, perspective |
| Preview | Partly | Handles, crop box, pen for masks, way of a movement, guide lines, rulers, thirds, middle, safe area, right-click menus | Zoom and pan of the preview, outline and handles of a mask, points of a track |
| Presets, copy | Partly | Presets for look, text, effects, whole clip. Copy and paste of colors. "Before" and split view on the Color screen | Copy and paste of effects and masks. "Before" on the Effects screen |

## The five that matter most

1. **Mask + follow**: works for one mask and one point. Needs kept tracks and several masks.
2. **Keyframes**: one system already. Needs only the graph.
3. **Compositing**: correct for 7 modes. Needs 6 more modes and mattes.
4. **Green screen**: good base on the graphics card. Needs matte view and matte cleaning to be usable for hard footage.
5. **Adjustment layers**: the idea is there (effect layers). Needs a stack of effects and colors on one layer.

## Three decisions that shape the build

**1. Effects of one clip become a list.** Today an effect is its own clip on an effect layer. New: `Item.effects?: Effect[]`, each `{ id, kind, on, values }`, drawn in order. An effect layer is then a clip without a picture that has the same list, so the adjustment layer and the clip effect are one thing. Old projects: `upgrade` turns `effect: { kind, amount }` into a list with one entry. Keyframe paths go from `effect.amount` to `effects.<id>.amount`.

**2. New effects are steps on the graphics card.** The colors of a clip already run through WebGL2 with float pictures (`gpu.ts`, `shaders.ts`). Blur kinds, bends and stylize effects are added there as steps, not as new canvas code. The rule of the project stays: each step is also written in `tests/grade-math.ts` and compared in `tests/ui/pipeline.test.mjs`. The 30 old canvas effects stay as they are.

**3. Layers are still put together on the 2D canvas.** That means blend modes are calculated in sRGB, 8 bits, as Premiere and most editors do by default. Moving this to the graphics card in linear light is a rewrite of `drawScene` and is **not** in this plan.

## Phases

Each phase ends with: `npm run check:design`, `npm test`, `npm run test:ui`, `npm run build`, a look in the running app, and one exported file checked by pixel values.

### Phase 0: prove the audit (done on 2026-12-28)

`tests/ui/visual.test.mjs` is new. It puts each look on its own short clip and compares three pictures of it: the preview, the preview after save and a new start, and the exported file. It covers place, size, turn, flip, crop, frame, masks, blend modes, green screen, repeats, transitions at both ends, text looks and all 30 effects. A second part changes every slider number of the Clip, Animate, Cutout, Effect and Typography tabs and undoes it.

- Broken and fixed: film grain was made from new random numbers at every start, so it looked different after opening a project again. It is now always the same (`noiseTile` in `draw.ts`).
- Nothing else was broken. The rows of the table stay as they are.
- Checked by the older tests, not by the new one: following, person, steady picture, presets, crop and pen in the picture.
- Not checked: the desktop app (Electron) and a real phone. The tests run in Chrome.

### Phase 1: core (done on 2026-12-29)

- The masks are a list with ids (`src/model/masks.ts`). Keyframes have the id in their name, `masks.<id>.x`, so they stay with their mask when the order changes. A project or preset with the old `mask` is changed when it is opened (`upgradeMask`).
- The line of a shape is one SVG path (`shapeLine`). The picture and the outline over it are both drawn from it, so they cannot differ.
- A single plain mask is drawn as before. Several masks are first put together in a picture of their own (`masksTogether`), and border and soft edge follow the result.
- `scaleX` and `scaleY` multiply `scale`. Without them the clip keeps its shape.
- Handles and pen are in `src/editor/maskHandles.tsx`, the panel in `src/editor/maskPanels.tsx`. Desktop only: the handles in the picture, the curves of the pen and the zoom of the preview.
- An older version of the app does not know the list: it shows a project saved from now on without its masks.
- Copy and paste is there for masks. For effects it comes with their list in phase 2.
- Tests: `tests/masks.test.ts`, `tests/ui/masks.test.mjs`, and new looks in `tests/ui/visual.test.mjs` (preview, new start and exported file compared).

| Work | Files |
|---|---|
| Six more blend modes | `catalog.ts` |
| Width and height on their own (`scaleX`, `scaleY`), slant, stretch | `project.ts`, `draw.ts`, `panels.tsx`, `Preview.tsx` (side handles) |
| Turn snaps to 15° with Shift | `Preview.tsx` |
| 4:3 crop, crop in pixels | `catalog.ts`, `framePanels.tsx` |
| Zoom and pan of the preview | `Preview.tsx`, `editor.css` |
| `Item.masks: Mask[]` with add / take away / only both, opacity for each. `upgrade` for `mask` | `project.ts`, `draw.ts` (`applyMask`), `effectPanels.tsx` |
| Mask outline and handles in the picture | `Preview.tsx` |
| Curved lines for a drawn mask | `project.ts` (`Mask.points` with handles), `draw.ts`, `Preview.tsx` (`Pen`) |
| Copy and paste of effects and masks | `useEditor.ts`, `settings.ts` (`ACTIONS`) |

### Phase 2: effects (built on 2026-12-29)

- Effects are a list on every clip and effect layer (`src/model/effects.ts`). Keyframes have the id in their name, `effects.<id>.x`. An older project with one `effect` is changed when it is opened.
- Effects that need every pixel are small programs for the graphics card (`src/engine/fx.ts`, `FX` in `shaders.ts`). The others are drawn with the canvas in `draw.ts`.
- Effects of a clip are drawn on its own layer, before the masks and the border. A clip without effects takes the short way as before.
- Shapes are clips of the type `image` without a file (`Item.shape`, `src/model/shapes.ts`). Shapes of older projects stay pictures.
- A matte takes the next clip above or below (`src/model/matte.ts`). That clip is not seen by itself then.
- Left out: "Save as preset" as a button in the tool row. It is in the right-click menu of the clip.

| Work | Files |
|---|---|
| Effect list on a clip (decision 1) and its panel: on / off, order by drag, reset, strength, own numbers | `project.ts`, `draw.ts`, `effectPanels.tsx`, `ui.tsx` (one new row control), `gallery.tsx`, `DESIGN.md` |
| Adjustment layer = effect layer with the list, plus colors, opacity and blend | `draw.ts`, `chroma.ts`, `panels.tsx` (`allTabs`) |
| New effects on the graphics card: direction blur, round blur, twirl, bulge, pinch, ripple, posterize, edges, emboss, halftone, bloom | `shaders.ts`, `chroma.ts`, `tests/grade-math.ts` |
| Green screen: matte view, black and white point, matte blur, fill holes | `shaders.ts`, `project.ts` (`Chroma`), `effectPanels.tsx`, `Engine.look` |
| Matte from the layer above or below (alpha or brightness) | `project.ts`, `draw.ts` |
| Shapes with fill, line and corners that can be changed | `project.ts` (`Item.shape`), `draw.ts`, `panels.tsx` |
| Drag an effect from the library onto a clip | `library.tsx`, `Timeline.tsx` |

### Phase 3: animation and following (built on 2026-12-29)

- The graph is `KeyGraph` in `ui.tsx`. A ready movement, as "smooth", shows as handles too (`handlesOf`) and becomes an own curve when one is dragged.
- A track is `Item.trails` on the video (`src/model/trails.ts`), in times of the file and places of the whole picture. So crop, trim and speed do not break it. Another file takes the tracks away.
- When the thing is not found, the search goes on for 15 pictures. To go on it has to be more sure than before, so it does not take something else.
- Followed again from the playhead: what lies before stays, what comes after is new.
- A track that was put right does not change the clips that already use it. They have keyframes of their own: press "Use" again.
- Left out: turn and size from two points, and a track of a flat face (planar).

| Work | Files |
|---|---|
| Graph of values and of speed in the keyframes panel | `keysPanel.tsx`, `ui.tsx` |
| Tracks are kept: `Item.tracks`, in times of the file like `steady`, with "how sure" for each picture | `project.ts`, `track.ts`, `follow.ts` |
| Notice when the thing is lost, follow again from the playhead, fix a point by hand | `track.ts`, `Preview.tsx`, `effectPanels.tsx` |
| A kept track can be used for a clip, a mask, a text or the place of an effect | `follow.ts` |
| Points of a drawn mask move over time | `project.ts` (`mix` for point lists), `Preview.tsx` |

### Phase 4: advanced (built on 2026-12-29)

- The lens fix is the effect "Lens fix" with bend, fringe and dark corners.
- Corners are `Item.corners`: eight numbers, how far each corner went in parts of the picture (`src/model/corners.ts`). The finished picture with its masks and border is bent on the graphics card (`BENT`), and the shadow falls from the result. Corners that would cross are not taken.
- The handles for size, and a tracked place, still use the flat picture under it. Texts have no corners: merge them into a clip first.
- "Fade" and "Round fade" are masks that go from full to nothing over their whole size.
- "Before" and the split view on the Effects screen take only the effects away, not the colors.

| Work | Files |
|---|---|
| Lens fix: barrel, pincushion, fringe, dark corners | `shaders.ts`, `warp.ts` |
| Four free corners (perspective) for a clip and as a fix | `draw.ts` or graphics card, `Preview.tsx` |
| Gradient masks | `draw.ts` |
| "Before" and split view on the Effects screen | `screens.tsx`, `Engine.look` |

### The screen

The Effects screen (`Alt + 4`) stays. It gets, in its own tool row: copy effects, paste effects, reset, all effects on / off, before / after, save as preset. The library page of effects gets groups (Blur, Bend, Light, Style, Cleanup) and its search. Properties show only the tabs of the chosen thing, as today (`TABS_OF`). The timeline is not replaced.

## Not in this plan

Each one is a project of its own, or needs a model that is not in the app:

- Sky mask, single things, taking a thing out of the video
- Planar tracking, several points
- Rolling shutter, steady picture with perspective
- Lens profiles of real lenses
- Brush masks
- Different looks inside one text
- Folding groups of layers and open clip-in-clip. "Merge" stays the way to nest
- Layers put together in linear light on the graphics card

## Risks

- **Old projects.** `mask` to `masks` and `effect` to `effects` change saved data and keyframe paths. `upgrade` needs tests with real old projects, and backups (`.vproj`) from before must still open.
- **Speed.** Several masks and effects on one clip cost time for each picture. `pace.ts` already lowers the quality; each new step needs a look at the frame meter with 4 layers.
- **Two drawings of one math.** Every graphics card step has a twin in `tests/grade-math.ts`. Eleven new effects are eleven twins.
- **Phone.** New panels must fit the sheet layout. Handles in the picture need 44 px to touch.
