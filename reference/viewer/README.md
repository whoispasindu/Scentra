Viewer mockups used for the Round 1 proposal (Figures 5–8).
- index.html: 3D view (three.js via importmap from node_modules; run `npm i three@0.170.0` here and serve with `python -m http.server`).
- screens.html?s=route|plan|tuner&h=600|680|680: top-down route, move plan, what-if tuner.
- snapshot.json, screens.json, tuner.json: data they render, produced by export_snapshot.py, export2.py and sweep5.py.
The export scripts use absolute paths from the original sandbox (/home/claude/...); adjust them to the package layout.
JSON keys named "trailslot" are the old project name for the Scentra layout.
