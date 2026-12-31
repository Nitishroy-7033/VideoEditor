# Design system

The look of this app: a calm charcoal studio. Panels are quiet so the video is the brightest thing on the screen.
Gold marks where you are, blue shows an amount, green means on, white is the one main button.

This file is for people and for AI agents. **Follow it for every change of the screen.**
`npm run check:design` finds code that does not. It also runs in `npm run build` and `npm test`.

See everything at once: `npm run dev`, then open `http://localhost:5173/design.html`, or Settings > Design system in the app.

## Where things are

| File | Job |
|---|---|
| `src/design/tokens.css` | All values: colors, type, space, corners, shadows, speed. The only file with raw values |
| `src/design/base.css` | Page, headings, `.caption`, `.hint`, `.stack`, `.pad` |
| `src/design/components.css` | Look of the shared controls |
| `src/editor/ui.tsx` | The shared controls in React |
| `src/styles/editor.css` | Where things are: bar, panels, timeline, library, screens, home page, settings, phone |
| `src/design/motion.css` | All movement |
| `src/components/Icon.tsx` | All icons (Lucide) |
| `src/design/gallery.tsx` | All parts of the system. Shown by `/design.html` (`src/design/main.tsx`) and by Settings > Design system. Development only |
| `src/features/setup/`, `setup.html` | The window of the installer (`npm run build:setup`). Its places are in `src/styles/editor.css` under Installer. Look at it with `npm run dev`, then `/setup.html?mode=install`, `update` or `remove` |
| `src/features/desk/`, `desk.html` | The phone desk: the page that the app gives to a phone in the network. Its places are in `src/styles/editor.css` under Phone desk |
| `src/site/`, `site.html` | The website that shows the app (`npm run site:build`). `src/site/site.css` has its places, and it follows every rule of this file. The pictures of its examples are content and live in `src/data/scenes.ts` |

## Before you add something

1. Look in `src/editor/ui.tsx`. If a control exists, use it. Do not make a second one.
2. If it nearly fits, add a small option to it. Do not copy it.
3. If it is new, write it in `ui.tsx` and `components.css` with tokens only, and add it to `gallery.tsx`.
4. A value that is missing becomes a token in `tokens.css` with a comment, and a line in this file.
5. Run `npm run check:design`, then look at the result in the app. Check the six screens, the settings and the phone layout if they changed.

## Color

Pick a color by its meaning, never by how it looks.

| Use | Token |
|---|---|
| Behind the panels | `--app` |
| Fields, tab strips, lanes: pressed in | `--inset` |
| Panels, menus, dialogs | `--panel`, head strip `--panel-head` |
| Hover, chosen row, chosen tab | `--raised` |
| Borders | `--line`, stronger `--line-strong` |
| Text | `--text`, labels `--text-2`, units and captions `--text-3` |
| Playhead, selection, chosen card, focus | `--accent` (text on it: `--on-accent`) |
| Main button | `--primary` (text on it: `--ink`) |
| Filled part of a slider, progress | `--value` |
| Switched on, saved, ready | `--ok` |
| A notice | `--warn` |
| Error, delete | `--bad` as text or icon, `--bad-fill` as a surface |
| Clips and layers | `--clip-video`, `--clip-audio`, `--clip-text`, `--clip-effect`, `--clip-chapter` (chapter lane), icons `--kind-...` |
| A color that people give to their own thing, as a part of the phone desk | `--tag-blue`, `--tag-green`, `--tag-yellow`, `--tag-red`, `--tag-purple` |
| One channel: lines and values of red, green, blue | `--channel-red`, `--channel-green`, `--channel-blue` |
| On top of a picture | `--shade`, `--shade-strong`, `--tint-1` to `--tint-3`, `--ink-light` |

- People can change `--accent`, the mode (dark, dim, black, blue, light), the gap between windows and the roundness in Settings > Appearance. Roundness scales every `--radius-*` token through `--round`, so always use those tokens. Text on the main button is `--on-primary`.
- People can change `--accent` and the background in the settings. So never write gold or a grey directly, and never use `--accent` for "on", "amount" or a main button.
- Gold is rare. If more than a few things in a panel are gold, use `--raised` or `--text` for some.
- Colors that belong to a video (text colors, brand colors, green screen) are content. They live in `src/data/catalog.ts`.

## Type

Inter for words, JetBrains Mono for numbers that change or are compared: time, size, dB, hex, keys.

| Token | Use |
|---|---|
| `--type-caption` 10 | `.caption` in capitals above a group, names on clips, units |
| `--type-small` 11 | Hints, values, file names |
| `--type-body` 12 | Labels, buttons, menus. The normal size |
| `--type-title` 13 | Panel titles |
| `--type-head` 16 | Dialog titles |
| `--type-large` 20 | One short message over the whole window, the title of the home page |
| `--type-display` | Headlines of the website and of the installer, which are seen once and from further away. Never in the app |
| `--type-hero` | The first headline of the website only |

The phone layout and the home page on a phone make the small sizes larger by themselves. Weights: 400 text, 500 controls, 600 titles and the main button.

## Space, corners, depth

- Space: `--space-2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 48`, and `64` around a part of the website. Panels have 12 inside, controls in a group have 6 or 8 between them.
- Heights: `--control-s` 24, `--control` 28, `--control-l` 32 for fields and main buttons, `--control-xl` 40, `--touch` 44.
- Corners: `--radius-s` tags, `--radius` controls and rows, `--radius-l` panels and menus, `--radius-xl` dialogs. Circles only for color dots, the play button and round phone buttons.
- Depth comes from surfaces and thin lines. Only things that float have a shadow: `--shadow-pop`. No glow and no gradient on buttons or panels.

## Controls

| Need | Use |
|---|---|
| Button with words | `<Button>`: `soft`, `primary` (one for each view), `danger`. `active` for one that is chosen or switched on |
| Button with an icon | `<IconButton icon label>`. The label is required: it is the tooltip and what a screen reader says |
| On or off | `<Switch>`, with its label `<SwitchRow>` |
| One of 2 to 4 | `<Segmented>`. 5 only with one short word each, as the kinds of sources |
| One of many | `<Select>`, with `fonts` to show every font in its own letters. It opens its own list, not the one of the computer: check mark on the chosen one, a search field from 10 choices |
| An amount | `<SliderRow>` with a number box, `<Range>` alone |
| An amount with a number of its own, as kelvin or stops | `scale` on `<SliderRow>`: the box shows it, the slider keeps its value |
| A lowest and a highest value | `<SpanRow>` |
| A curve with points, as for colors | `<PointCurve>`. `behind` shows a measurement behind the line. For an equalizer: `tone="sound"` with `scale`, and `chosen` with `onChoose` for the controls of one point |
| A value with keyframes as a line over time | `<KeyGraph>`: points to drag, handles for the movement between two, and the speed with `speed` |
| Things that work one after the other, as effects or masks | `<SortList>`: drag to sort, a switch and a menu for each row |
| An exact number | `<NumField>` |
| Two numbers of one thing, as X and Y | `<PairRow label>` with two `<NumField>` |
| Two numbers with words, as Left and Right | `<PairRow names={[...]}>`: the words get one width, so the boxes stand in line |
| Reset of one value | `normal` on `<SliderRow>`, `onReset` on `<PairRow>` and `<Row>`. Every row of a group ends with the diamond column, then the reset column, in line with the reset in the head of the group. `<Row tools>` keeps both columns empty |
| A time, as the start of a subtitle | `<TimeField label>`: minutes, seconds and hundredths, to type or to drag |
| A number to drag, outside these controls | `<ScrubText>` around its label, `<ScrubTime>` for the time of the playhead, or `useScrub` for your own |
| How a movement speeds up and slows down | `<CurveBox>` |
| A color | `<ColorField>`. Its dot opens our own picker, not the one of the computer. The colors it offers come from `ColorChoices` |
| Actions with only an icon that belong together, over the whole width | `<IconRow label>` with `<IconButton variant="soft">` |
| Keyframes for a value of a clip | `keyed={keyedOf(ed, item, 'path')}` on the control. For anything without this option: `<Keyable>` around it, or `<KeyButton>` |
| A gradient | `<GradientField>`. The dots on the strip are its colors, a click on the strip adds one |
| The volume in a sound mixer | `<Range fader>`, also with `look="vertical"`. The mark in the middle is the normal volume |
| How loud a sound is now | `<LevelMeter read>`, with `scale` for the dB numbers. It draws by itself with every picture of the screen, so never put a loudness into React state |
| What a whole is made of, as the space on the device | `<ShareBar>`. Always with its list, so no color has to be guessed |
| Finding | `<Search>` |
| A menu | `<Pop>` with `<MenuItem>`, `<hr />` between groups, `pop__title` above a group. `<Pop>` draws the arrow itself: `arrow={false}` for a button with only an icon. Never add a second arrow by hand |
| A line between panels that people drag to change their size | `<Divider axis value min max onChange>`, placed with `position: absolute` in its screen. Arrow keys move it too |
| Pages in a panel | `<Tabs>` |
| The tools of a screen, each in its own panel | `<ToolRail>`. It turns from a column into a row by itself |
| A group in a panel | `<Section title onReset>`, with `closed` for things that are not needed often; label and control: `<Row>` |
| Groups that people can pin to the top of a panel | `<PinGroup name>` around the `<Section>`s, each with its own `key`. The pin shows on hover |
| A group that can be switched off | `<Section on onToggle>`: switch before the title, reset as an icon, closed while off |
| A large key for a finger, as on the phone desk | `<KeyTile icon label note>`: `on` with `tone="bad"` for muted or live, `hold` for what must not happen by mistake. A small one inside a part: `<SwitchTile>` |
| A choice with the button that uses it | `<PickRow>` with a `<Select>` or `<NumField>` and a `<Button>` |
| Something visual to choose | `card-btn` in `cards` |
| A few large actions in a group | `card-btn` in `cards cards--2`, with what it does in `<small>` |
| A message | `ed.say(text)` yellow notice, `ed.say(text, true)` with a green dot |
| A message inside a panel | `<Note>`, `<Note bad>` when something did not work |

Every panel has the same build: a head strip (`panel-head`, `screen__head` or tabs), then the content with 12 around it.

Every control that changes what is seen or heard of one clip has the diamond for keyframes. It is quiet without keyframes, gold with some, and filled when one is at the playhead. Not for lengths, tools, lists of looks and settings.

States that every control needs: normal, hover, keyboard focus (gold ring, already there), chosen, disabled.
Every number can be dragged: the box of `<NumInput>`, `<SliderRow>` and `<NumField>`, their labels and units, and the time of the playhead. Left or right, one step for each 2 pixels, Shift 10 times faster, Alt 10 times finer. A click without a move still types. Never make a number box that cannot be dragged.
A button that opens a menu or a list also has an open state: it stays lit and its arrow turns. In every menu and list the arrow keys move, Home and End jump, a letter goes to the next entry that starts with it, Enter picks and Esc closes and gives the focus back.
Chosen is never shown by color alone: the surface changes too.

## Movement

Use `--fast` for hover, `--normal` for sheets, `--slow` for large moves. Put new movement in `motion.css`, so the setting "Animations" and the reduced motion setting of the computer can stop it.

## Words

Short and simple. Say what a button does: "Make captions", not "Submit". Sentence case. No exclamation marks.

## Never

- A raw color, font size, corner or space outside `tokens.css`
- `<select>`, a range, a checkbox or a color input outside `ui.tsx`
- Icons from another place than `Icon.tsx`, or emoji as icons
- A new style file, a UI library or Tailwind
- Fixed looks in `style={{ }}`. It is only for places and sizes that are calculated
- Weakening `scripts/check-design.mjs` to make a change pass. Change the design system on purpose, or the code
