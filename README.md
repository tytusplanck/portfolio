# tytusplanck.com

One page about me, drawn with Planck's law. No framework, no dependencies, no build step.

- `public/index.html` is the content.
- `public/style.css` draws everything from a single custom property, `--kelvin`: the page color, the
  hill, the slider's thumb and the printed temperature.
- `public/main.js` changes `--kelvin` when you drag the hill, move the slider or pick a preset.

## Run it

```bash
python3 -m http.server -d public
```

Then open http://localhost:8000.

## Deploy

Vercel serves `public/` as it is. Pushing to `main` updates the live site, and any other branch gets a
preview. `package.json` is only there to tell Vercel which Node version to use.
