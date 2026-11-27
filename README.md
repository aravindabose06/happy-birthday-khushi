# A birthday wish

A black screen. Each tap makes a swirl of colour. On the last tap, a swirl travels across
the name from left to right, and the name (in gold), the greeting and the message appear behind it.

## 1. Make it yours

The name lives in `.env`:

```bash
BIRTHDAY_NAME="Their name"
```

`npm run dev` picks up a change as soon as you save it (restart it if it does not). A page that is
already online is built ahead of time, so it needs a redeploy. Leave the value empty or delete the
line and the page falls back to `[Person name]`.

Everything else is in `app/page.tsx`:

```ts
const WISH = {
  name: process.env.BIRTHDAY_NAME?.trim() || '[Person name]',
  greeting: 'Wish you a very happy birthday',
  message: 'May the year ahead bring you good news, new opportunities, and joy :)',
  taps: 7, // taps before the name appears
};
```

The prompts on the dark screen can be changed too, by passing `hints` to `<BirthdayWish>`:

```tsx
hints={{
  first: 'Click somewhere',                              // shown at the start
  again: 'Click around again',                          // first nudge after a pause
  more: 'Click around again a few more times please',   // every nudge after that
  delay: 1000,                                          // pause before a nudge, in ms
}}
```

Optional: pass `palette={['#ff324a', '#31ffa6', '#206eff', '#ffff99']}` to `<BirthdayWish>` to change
the swirl colours.

## 2. Run it on your computer

You need Node.js 20.9 or newer (`node -v` to check; get it from nodejs.org).

```bash
npm install
npm run dev
```

Open http://localhost:3000 and tap around. Changes to `app/page.tsx` show up as soon as you save.

## 3. Put it online with Vercel

### Option A: through GitHub (easiest to update later)

1. Create an empty repository on github.com (it can be private).
2. In this folder:
   ```bash
   git init
   git add .
   git commit -m "Birthday wish"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
   git push -u origin main
   ```
3. Go to vercel.com, sign in with GitHub, click **Add New… → Project**, pick the repository and
   click **Deploy**. Vercel detects Next.js by itself; no settings need changing.
4. In about a minute you get a link like `your-repo.vercel.app`. Every later `git push` updates it.

`.env` is not committed (it is in `.gitignore`), so the name does not travel with the push. In the
Vercel project, go to **Settings → Environment Variables**, add `BIRTHDAY_NAME` with the name as its
value, and redeploy. `.env.example` in this folder is the committed reminder of what to set.

### Option B: straight from your computer

```bash
npm i -g vercel
vercel          # first time: log in and accept the defaults
vercel --prod   # publishes the live link
```

### A nicer link

In the Vercel project, go to **Settings → Domains**. You can rename the free
`*.vercel.app` address (for example `happy-birthday-[Person name].vercel.app`) or add your own domain.

## Files

| File | What it is |
| --- | --- |
| `.env` | The name (not committed; copy `.env.example` to start one) |
| `app/page.tsx` | Where the name is read, plus the greeting, message and number of taps |
| `components/birthday-wish/BirthdayWish.tsx` | The page: canvases, text, hints, "Light it again" |
| `components/birthday-wish/engine.ts` | The animation engine (no dependencies) |
| `components/birthday-wish/birthday-wish.module.css` | Layout and the left-to-right text reveal |
| `app/fonts/` | Pinyon Script, Instrument Serif and Inter Tight (SIL Open Font License), bundled so nothing loads from outside |

## Other reveal styles

The engine also includes the other versions tried along the way. Pass `reveal="..."` to
`<BirthdayWish>` to switch: `lights`, `write`, `strands`, `paint`, `soft` (default: `swirl`).

## Notes

- Works with a mouse, touch and the keyboard (Enter or Space taps the middle of the screen).
- People who turn on "reduce motion" on their device see the finished greeting straight away.
- The bundled fonts cover Latin letters. A name in another script (for example Devanagari) still
  shows, in the device's own font.
