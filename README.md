# PixelReplay — 16×16 Pixel Art Studio

A pure Vanilla HTML, CSS, and JavaScript 16×16 DOM-grid pixel art editor with click-and-drag painting, a branching Undo/Redo stack, `localStorage` persistence, PNG export, and animated Time-Lapse Replay.

## Screenshots / Demo
![PixelReplay Demo](./demo.png)


## Required Questions

### Question 01
> *When I drag across 5 cells in one go, what exact data are you pushing to `undoStack`? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?*

When you release the pointer (`finishStroke()`), we push **one stroke array** to `undoStack` containing 5 objects—one for each cell changed:
```js
[
  { index: 12, prevColor: null, newColor: "#facc15" },
  { index: 13, prevColor: "#38bdf8", newColor: "#facc15" },
  ...
]
