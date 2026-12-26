# Rules for AI agents

Video editor: one React UI for desktop (Electron) and Android (Capacitor). How it works: `docs/editor-plan.md`.

## Every change of the screen follows the design system

Read `DESIGN.md` **before** you write or change any `.tsx` or `.css`. In short:

- Use the controls of `src/editor/ui.tsx`. Do not make a second button, slider, switch, menu or field.
- Use tokens of `src/design/tokens.css` with `var(--...)`. No raw color, font size, corner or space anywhere else.
- Icons only through `<Icon>` and `<IconButton>`.
- Shared controls are styled in `src/design/components.css`, places in `src/styles/editor.css`. No new style files, no UI library, no Tailwind.
- If the user asks for a look that the system does not have, change the system first (token, control, gallery, `DESIGN.md`), then use it.

## Before you say it is done

1. `npm run check:design` finds nothing. Do not weaken the check and do not add exceptions to pass it.
2. `npm test`, `npm run test:ui` and `npm run build` pass.
3. You looked at the changed screen in the running app (`npm run dev`). New controls are also on `/design.html`.
