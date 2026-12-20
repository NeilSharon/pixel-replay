const GRID_SIZE = 16;
const TOTAL_CELLS = GRID_SIZE * GRID_SIZE;
const STORAGE_KEY = "pixel_replay_state_v1";
const BASE_DELAY_MS = 120;

const PALETTE_COLORS = [
  "#facc15", "#ef4444", "#22c55e", "#38bdf8",
  "#a855f7", "#f97316", "#ffffff", "#0f1115"
];

// DOM
const gridEl = document.getElementById("pixel-grid");
const paletteEl = document.getElementById("palette");
const colorPicker = document.getElementById("color-picker");
const btnBrush = document.getElementById("btn-brush");
const btnEraser = document.getElementById("btn-eraser");
const btnUndo = document.getElementById("btn-undo");
const btnRedo = document.getElementById("btn-redo");
const btnClear = document.getElementById("btn-clear");
const btnReplay = document.getElementById("btn-replay");
const btnExport = document.getElementById("btn-export");
const replaySpeedEl = document.getElementById("replay-speed");
const statusBar = document.getElementById("status-bar");

// State
let cells = [];
let board = new Array(TOTAL_CELLS).fill(null);
let undoStack = []; // Each entry is a stroke: [{ index, prevColor, newColor }, ...]
let redoStack = [];
let currentColor = PALETTE_COLORS[0];
let activeTool = "brush";
let isDrawing = false;
let currentStrokeMap = new Map(); // Tracks first prevColor per cell during one drag
let isReplaying = false;
let replayTimer = null;

// --- Build UI ---
function initGrid() {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < TOTAL_CELLS; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.dataset.index = i;
    fragment.appendChild(cell);
    cells.push(cell);
  }
  gridEl.appendChild(fragment);
}

function initPalette() {
  PALETTE_COLORS.forEach((hex, idx) => {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "swatch" + (idx === 0 ? " active" : "");
    swatch.style.backgroundColor = hex;
    swatch.title = hex;
    swatch.addEventListener("click", () => {
      currentColor = hex;
      colorPicker.value = hex;
      setTool("brush");
      document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      swatch.classList.add("active");
    });
    paletteEl.appendChild(swatch);
  });
}

function setTool(tool) {
  activeTool = tool;
  btnBrush.classList.toggle("active", tool === "brush");
  btnEraser.classList.toggle("active", tool === "eraser");
}

function setStatus(msg) {
  statusBar.textContent = msg;
}

function paintDOM(index, color) {
  cells[index].style.backgroundColor = color || "";
}

function renderBoard() {
  for (let i = 0; i < TOTAL_CELLS; i++) {
    paintDOM(i, board[i]);
  }
}

function updateButtons() {
  btnUndo.disabled = isReplaying || undoStack.length === 0;
  btnRedo.disabled = isReplaying || redoStack.length === 0;
  btnReplay.disabled = isReplaying || undoStack.length === 0;
  btnBrush.disabled = isReplaying;
  btnEraser.disabled = isReplaying;
  btnExport.disabled = isReplaying;
  gridEl.classList.toggle("replaying", isReplaying);
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ board, undoStack }));
  } catch {
    // Ignore storage quota errors
  }
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.board) && saved.board.length === TOTAL_CELLS) {
      board = saved.board;
      undoStack = Array.isArray(saved.undoStack) ? saved.undoStack : [];
      renderBoard();
    }
  } catch {
    // Start fresh
  }
  updateButtons();
}

// --- Core Painting Logic (with Deduplication) ---
function applyCellEdit(index) {
  const newColor = activeTool === "eraser" ? null : currentColor;
  const currentCellColor = board[index];

  if (currentCellColor === newColor) return;

  // Record original prevColor only the FIRST time this cell is touched in this drag
  if (!currentStrokeMap.has(index)) {
    currentStrokeMap.set(index, {
      index,
      prevColor: currentCellColor,
      newColor,
    });
  } else {
    // Cell already visited in this drag: keep original prevColor, update newColor
    currentStrokeMap.get(index).newColor = newColor;
  }

  board[index] = newColor;
  paintDOM(index, newColor);
}

function finishStroke() {
  if (!isDrawing) return;
  isDrawing = false;

  const stroke = Array.from(currentStrokeMap.values()).filter(
    (entry) => entry.prevColor !== entry.newColor
  );
  currentStrokeMap.clear();

  if (stroke.length > 0) {
    undoStack.push(stroke);
    redoStack = []; // Clear redo branch on new edit
    saveState();
    updateButtons();
  }
}

// --- Undo / Redo ---
function undo() {
  if (isReplaying || undoStack.length === 0) return;
  const stroke = undoStack.pop();
  for (let i = stroke.length - 1; i >= 0; i--) {
    const { index, prevColor } = stroke[i];
    board[index] = prevColor;
    paintDOM(index, prevColor);
  }
  redoStack.push(stroke);
  saveState();
  updateButtons();
  setStatus(`Undid stroke (${undoStack.length} left in history).`);
}

function redo() {
  if (isReplaying || redoStack.length === 0) return;
  const stroke = redoStack.pop();
  for (let i = 0; i < stroke.length; i++) {
    const { index, newColor } = stroke[i];
    board[index] = newColor;
    paintDOM(index, newColor);
  }
  undoStack.push(stroke);
  saveState();
  updateButtons();
  setStatus(`Redid stroke (${undoStack.length} in history).`);
}

// --- Replay ---
function stopReplay() {
  if (replayTimer !== null) {
    clearTimeout(replayTimer);
    replayTimer = null;
  }
  isReplaying = false;
  updateButtons();
}

function startReplay() {
  if (isReplaying || undoStack.length === 0) return;
  isReplaying = true;
  updateButtons();
  setStatus("Replaying artwork stroke by stroke...");

  // Clear DOM visually without wiping board/undoStack
  for (let i = 0; i < TOTAL_CELLS; i++) paintDOM(i, null);

  // Flatten undoStack into individual pixel steps for smooth animation
  const steps = [];
  for (const stroke of undoStack) {
    for (const edit of stroke) {
      steps.push(edit);
    }
  }

  let stepIdx = 0;

  function playNext() {
    if (!isReplaying) return;
    if (stepIdx >= steps.length) {
      stopReplay();
      renderBoard();
      setStatus(`Replay finished! (${steps.length} pixel edits replayed.)`);
      return;
    }

    const { index, newColor } = steps[stepIdx++];
    paintDOM(index, newColor);

    // Read current speed dynamically so changing speed mid-replay works immediately
    const speed = Number(replaySpeedEl.value) || 1;
    const delay = Math.max(15, BASE_DELAY_MS / speed);
    replayTimer = setTimeout(playNext, delay);
  }

  playNext();
}

// --- Clear & Export PNG ---
function clearBoard() {
  if (isReplaying) stopReplay();
  board.fill(null);
  undoStack = [];
  redoStack = [];
  renderBoard();
  saveState();
  updateButtons();
  setStatus("Board cleared and history reset.");
}

function exportPNG() {
  const scale = 20;
  const canvas = document.createElement("canvas");
  canvas.width = GRID_SIZE * scale;
  canvas.height = GRID_SIZE * scale;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#1f2430";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < TOTAL_CELLS; i++) {
    if (!board[i]) continue;
    const x = (i % GRID_SIZE) * scale;
    const y = Math.floor(i / GRID_SIZE) * scale;
    ctx.fillStyle = board[i];
    ctx.fillRect(x, y, scale, scale);
  }

  const link = document.createElement("a");
  link.download = "pixel-replay.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

// --- Event Delegation & Listeners ---
gridEl.addEventListener("pointerdown", (e) => {
  if (isReplaying) return;
  const cell = e.target.closest(".cell");
  if (!cell) return;
  e.preventDefault();
  isDrawing = true;
  currentStrokeMap.clear();
  applyCellEdit(Number(cell.dataset.index));
});

gridEl.addEventListener("pointermove", (e) => {
  if (!isDrawing || isReplaying) return;
  const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest(".cell");
  if (!cell || !gridEl.contains(cell)) return;
  applyCellEdit(Number(cell.dataset.index));
});

// Listen on window so releasing mouse outside the grid still finishes the stroke cleanly
window.addEventListener("pointerup", finishStroke);

colorPicker.addEventListener("input", (e) => {
  currentColor = e.target.value;
  setTool("brush");
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
});

btnBrush.addEventListener("click", () => setTool("brush"));
btnEraser.addEventListener("click", () => setTool("eraser"));
btnUndo.addEventListener("click", undo);
btnRedo.addEventListener("click", redo);
btnClear.addEventListener("click", clearBoard);
btnReplay.addEventListener("click", startReplay);
btnExport.addEventListener("click", exportPNG);

window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    }
  }
});

// Initialize
initGrid();
initPalette();
loadState();
