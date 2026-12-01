# Relay marketing site

A static, dependency-free landing page for Relay. It lives in its own folder so it can be deployed independently of the CLI.

## Preview locally

```sh
cd site
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `site/index.html` in a browser. Everything works without a build step.

## Deploy

The live site is <https://plzgimmeaname.github.io/relay/>. `.github/workflows/pages.yml` publishes `site/` to GitHub Pages on every push to `main` that changes it (the repository's Pages source is "GitHub Actions"). Any other static host works too; no environment variables or build command are required.

The page has a content security policy. If you change the one inline script in `index.html`, update its `sha256-` hash there.

## Files

- `index.html` — page structure and copy
- `styles.css` — design system, layout and responsive rules
- `app.js` — copy buttons, screenshot tabs, strategy switcher, segmented-control thumbs, mobile menu, scroll reveals
- `assets/` — desktop app screenshots (taken with demo data)
- `favicon.svg` — brand mark

## Things you may want to change

- **Domain / social preview:** `og:url` and `og:image` in `index.html` currently point at the GitHub repo and raw screenshot. Update them if you use a custom domain.
- **Pricing/licensing:** the page intentionally makes no licensing or price claims. The `#install` section is a neutral "Get Relay" block. Add your plan names, prices and checkout links there when they're ready.
- **Links:** GitHub links point to `plzgimmeaname/relay`; change them if the product moves.
