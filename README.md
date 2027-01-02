# Magen website

The public website for Magen: Home Front Command alerts, news and a live map.

**Open it:** https://magen-yehuda-intel.github.io/magen-yehuda-bot/

Magen can miss or delay alerts. Always follow [Home Front Command](https://www.oref.org.il/) for your area.

## What is here

- `docs/`: the website. Every push to `main` that changes it is published by GitHub Pages.
- `docs/news-analysis.json` and `docs/brief.json`: written every 30 minutes by the news job. Do not edit them by hand.
- `tests/`: website checks.

The alert engine and the API server live in a separate private repo. Never put keys, server code or internal documents here: everything in this repo is public.

## Check a change

`index.html` and `centcom.html` must stay identical.

```bash
for t in tests/test-*.js; do node "$t" || break; done
node tests/browser-shell-flow.js          # needs playwright-core and Chrome
LIVE=1 node tests/browser-shell-flow.js   # the published site
```
