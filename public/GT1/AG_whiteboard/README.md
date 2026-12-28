# GT1 / Activity Whiteboard

Interactive simulator for exploring how changes to a software development workflow affect work already in progress. Specs: `01_Spatial_POV.md`, `02_Temporal_POV.md`, `03_Provenance_POV.md`.

## Build

From the GTIH repository root:

```bash
npm run build:ag-whiteboard
```

This emits:

- `js/*.js` — ES modules (for tests)
- `js/bundle.js` — single IIFE for the browser (works under `file://`)
- `vendor/bootstrap.*` — local Bootstrap assets (no CDN)
- `AG_whiteboard_standalone.html` — **one-file** app (CSS + Bootstrap + JS inlined) for sharing offline

## Double-click / offline

After building, open `index.html` directly from disk (or double-click it). All scripts and styles are local relative files; no HTTP server required.

To share a single file with someone else, send `AG_whiteboard_standalone.html` — they can open it with a double-click; no other files are required.

## Local server (optional)

```bash
npm start
```

Then open: [http://localhost:8080/GT1/AG_whiteboard/](http://localhost:8080/GT1/AG_whiteboard/)

## Tests

```bash
npm run test:ag-whiteboard
```
