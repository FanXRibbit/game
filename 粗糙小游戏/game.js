// Game configuration
const GRID_COLS = 3; // 竖向：3列
const GRID_ROWS = 6; // 竖向：6行
const MAX_STACK = 12; // 单格深度（仅前排3个可见/可操作）
const VISIBLE_FRONT = 3; // 前排可见/可操作数量
const MATCH_COUNT = 3; // match-3 in same cell
const LEVEL_TIME_SECONDS = 120; // 倒计时（秒）
const ITEM_TYPES = [
  { id: '📦', color: '#fde68a' },
  { id: '🥫', color: '#93c5fd' },
  { id: '🥛', color: '#a7f3d0' },
  { id: '🍞', color: '#fca5a5' },
  { id: '🧻', color: '#c7d2fe' },
  { id: '🍪', color: '#f9a8d4' }
];

/** @type {Array<Array<{type:string}>>} */
let gridState; // 2D array of cell stacks
let score = 0;
let swapMode = false; // manual merge mode
let swapSelection = null; // for legacy (unused now)
let swapSelectionCell = null; // {r,c} first selected cell for swap
let isGameOver = false;
let timerSec = LEVEL_TIME_SECONDS;
let timerHandle = null;
let uses = { pack: 3, auto: 3, swap: 3 };

const elGrid = document.getElementById('grid');
const elScore = document.getElementById('score');
const btnPack = document.getElementById('skill-pack');
const btnAuto = document.getElementById('skill-autosort');
const btnSwap = document.getElementById('skill-swap');
const btnReset = document.getElementById('reset');
const elTimer = document.getElementById('timer');
const elUsesPack = document.getElementById('uses-pack');
const elUsesAuto = document.getElementById('uses-auto');
const elUsesSwap = document.getElementById('uses-swap');
const modal = document.getElementById('modal');
const elFinalScore = document.getElementById('final-score');
const btnPlayAgain = document.getElementById('play-again');

function init() {
  // build grid DOM
  elGrid.style.setProperty('--cols', GRID_COLS);
  elGrid.style.setProperty('--rows', GRID_ROWS);
  elGrid.innerHTML = '';
  gridState = Array.from({ length: GRID_ROWS }, () => Array.from({ length: GRID_COLS }, () => []));
  score = 0;
  isGameOver = false;
  swapMode = false;
  swapSelection = null;
  uses = { pack: 3, auto: 3, swap: 3 };
  timerSec = LEVEL_TIME_SECONDS;
  stopTimer();
  startTimer();

  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.r = String(r);
      cell.dataset.c = String(c);
      const stack = document.createElement('div');
      stack.className = 'stack';
      cell.appendChild(stack);
      elGrid.appendChild(cell);
      makeDroppable(cell);
    }
  }

  // seed items
  seedInitialItems();
  renderAll();
  updateSkillUI();
  updateTimerUI();
  closeModal();
}

function seedInitialItems() {
  // 合理留空：总量设为容量的60%
  const cells = GRID_COLS * GRID_ROWS;
  const capacity = cells * MAX_STACK;
  let targetItems = Math.floor(capacity * 0.6);
  // 调整为3的倍数，且不超过容量
  targetItems = Math.min(capacity, targetItems);
  targetItems = targetItems - (targetItems % 3);
  if (targetItems < 3) targetItems = 3;

  // 将targetItems按3为单位分配给各类型
  const triples = targetItems / 3;
  const buckets = new Array(ITEM_TYPES.length).fill(0);
  for (let i = 0; i < triples; i++) {
    const idx = Math.floor(Math.random() * ITEM_TYPES.length);
    buckets[idx] += 3;
  }

  // 选取部分格子浅放置，制造可移动空间
  const positions = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) positions.push([r, c]);
  }
  shuffle(positions);
  const shallowCells = new Set(positions.slice(0, Math.ceil(positions.length * 0.35)).map(([r,c]) => `${r},${c}`));

  for (let t = 0; t < ITEM_TYPES.length; t++) {
    let remaining = buckets[t];
    const type = ITEM_TYPES[t].id;
    let guard = 0;
    while (remaining > 0 && guard < 10000) {
      guard++;
      const [r, c] = positions[Math.floor(Math.random() * positions.length)];
      const limit = shallowCells.has(`${r},${c}`) ? Math.min(2, MAX_STACK) : MAX_STACK;
      if (gridState[r][c].length < limit) {
        gridState[r][c].push({ type });
        remaining--;
      }
    }
  }
}

function renderAll() {
  elScore.textContent = String(score);
  forEachCell((r, c, cellEl) => renderCell(r, c, cellEl));
}

function renderCell(r, c, cellEl) {
  const stackEl = cellEl.querySelector('.stack');
  stackEl.innerHTML = '';
  const stack = gridState[r][c];
  const visibleCount = Math.min(VISIBLE_FRONT, stack.length);
  for (let i = 0; i < visibleCount; i++) {
    const item = stack[i];
    const el = document.createElement('div');
    el.className = 'item';
    el.textContent = item.type;
    const palette = ITEM_TYPES.find(t => t.id === item.type);
    if (palette) el.style.background = palette.color;
    makeDraggable(el, r, c, i);
    stackEl.appendChild(el);
  }
  // 深度徽标
  const hidden = stack.length - visibleCount;
  let badge = cellEl.querySelector('.depth-badge');
  if (!badge) {
    badge = document.createElement('div');
    badge.className = 'depth-badge';
    cellEl.appendChild(badge);
  }
  badge.textContent = hidden > 0 ? `+${hidden}` : '';
}

function forEachCell(cb) {
  const cells = elGrid.querySelectorAll('.cell');
  cells.forEach(cell => {
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    cb(r, c, cell);
  });
}

function makeDraggable(el, r, c, idx) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    // 仅允许拖动前排（索引0-2）
    if (isGameOver || idx >= VISIBLE_FRONT) { e.preventDefault(); return; }
    el.classList.add('dragging');
    e.dataTransfer.setData('text/plain', JSON.stringify({ fromR: r, fromC: c, index: idx }));
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
  });
  // 点击物品在现在的“调换服务”模式下不做选择（选择在cell上进行）
}

function makeDroppable(cellEl) {
  cellEl.addEventListener('dragover', (e) => {
    if (isGameOver) return;
    e.preventDefault();
    cellEl.classList.add('highlight');
  });
  cellEl.addEventListener('dragleave', () => {
    cellEl.classList.remove('highlight');
  });
  cellEl.addEventListener('drop', (e) => {
    if (isGameOver) return;
    e.preventDefault();
    cellEl.classList.remove('highlight');
    const data = JSON.parse(e.dataTransfer.getData('text/plain'));
    moveItem(data.fromR, data.fromC, data.index, Number(cellEl.dataset.r), Number(cellEl.dataset.c));
  });

  // click target for swap mode
  cellEl.addEventListener('click', () => {
    if (!swapMode || isGameOver || uses.swap <= 0) return;
    const r = Number(cellEl.dataset.r);
    const c = Number(cellEl.dataset.c);
    if (!swapSelectionCell) {
      swapSelectionCell = { r, c };
      cellEl.classList.add('merge-hint');
      btnSwap.textContent = '调换服务（选择第二个格）';
      return;
    }
    const first = swapSelectionCell;
    const second = { r, c };
    // 执行前两排交换（最多6个，但每格容量为3，此处等同于整体交换）
    swapFrontRows(first.r, first.c, second.r, second.c);
    // 清理选择状态
    clearHints();
    swapSelectionCell = null;
    btnSwap.textContent = '调换服务（进行中）';
    consumeUse('swap');
  });
}

function moveItem(fromR, fromC, index, toR, toC) {
  if (fromR === toR && fromC === toC) return;
  const fromStack = gridState[fromR][fromC];
  const toStack = gridState[toR][toC];
  if (!fromStack[index]) return;
  if (toStack.length >= MAX_STACK) return;
  const [item] = fromStack.splice(index, 1);
  toStack.push(item);
  renderCell(fromR, fromC, getCellEl(fromR, fromC));
  resolveMatchesAt(toR, toC);
  renderCell(toR, toC, getCellEl(toR, toC));
  checkEndConditions();
}

function getCellEl(r, c) {
  return elGrid.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
}

function resolveMatchesAt(r, c) {
  const stack = gridState[r][c];
  if (stack.length < MATCH_COUNT) return;
  // count by type
  const counts = new Map();
  for (const it of stack) counts.set(it.type, (counts.get(it.type) || 0) + 1);
  let changed = false;
  counts.forEach((count, type) => {
    while (count >= MATCH_COUNT) {
      // remove exactly MATCH_COUNT of this type
      let removed = 0;
      for (let i = stack.length - 1; i >= 0 && removed < MATCH_COUNT; i--) {
        if (stack[i].type === type) { stack.splice(i, 1); removed++; }
      }
      score += 10; // award points per match
      count -= MATCH_COUNT;
      changed = true;
    }
  });
  if (changed) {
    elScore.textContent = String(score);
    const cellEl = getCellEl(r, c);
    cellEl.classList.add('merge-hint', 'pop');
    setTimeout(() => cellEl.classList.remove('merge-hint', 'pop'), 320);
  }
}

// Skills
function skillPack() {
  if (isGameOver || uses.pack <= 0) return;
  // 随机选择3组“相同物品的三连”进行打包（移除），共3组
  // 统计每种类型的总数
  const typeCounts = new Map();
  for (let r = 0; r < GRID_ROWS; r++) for (let c = 0; c < GRID_COLS; c++) for (const it of gridState[r][c]) typeCounts.set(it.type, (typeCounts.get(it.type) || 0) + 1);
  // 可打包的类型列表（至少3个）
  let candidates = Array.from(typeCounts.entries()).filter(([, n]) => n >= 3).map(([t]) => t);
  if (candidates.length === 0) return;
  // 执行3次，每次移除某种类型的3个
  let groupsRemoved = 0;
  while (groupsRemoved < 3 && candidates.length > 0) {
    const type = candidates[Math.floor(Math.random() * candidates.length)];
    let removed = removeNItemsOfTypeAcrossGrid(type, 3);
    if (removed === 3) {
      score += 10; // 每组打包按一次匹配计分
      groupsRemoved++;
    }
    // 更新候选
    const remaining = countTypeAcrossGrid(type);
    if (remaining < 3) candidates = candidates.filter(t => t !== type);
  }
  elScore.textContent = String(score);
  renderAll();
  consumeUse('pack');
  checkEndConditions();
}

function skillAutoSort() {
  if (isGameOver || uses.auto <= 0) return;
  // 收集所有物品 → 打散随机 → 回填到各格，不消失
  const items = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      items.push(...gridState[r][c]);
      gridState[r][c] = [];
    }
  }
  shuffle(items);
  let p = 0;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      for (let k = 0; k < MAX_STACK && p < items.length; k++) {
        gridState[r][c].push(items[p++]);
      }
    }
  }
  renderAll();
  consumeUse('auto');
  resolveAllMatches();
  checkEndConditions();
}

function hintMergeTargets(type) {
  clearHints();
  forEachCell((r, c, cellEl) => {
    const count = gridState[r][c].filter(it => it.type === type).length;
    if (count > 0) cellEl.classList.add('merge-hint');
  });
}

function clearHints() {
  forEachCell((_, __, cellEl) => cellEl.classList.remove('merge-hint', 'highlight'));
}

// 交换两个格子的前两排（最多6个，但本关容量为3，等同于整体交换）
function swapFrontRows(r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return;
  const a = gridState[r1][c1];
  const b = gridState[r2][c2];
  // clone to avoid reference issues
  const aCopy = a.slice(0, Math.min(a.length, MAX_STACK * 2));
  const bCopy = b.slice(0, Math.min(b.length, MAX_STACK * 2));
  gridState[r1][c1] = bCopy.slice(0, MAX_STACK);
  gridState[r2][c2] = aCopy.slice(0, MAX_STACK);
  renderCell(r1, c1, getCellEl(r1, c1));
  renderCell(r2, c2, getCellEl(r2, c2));
  resolveMatchesAt(r1, c1);
  resolveMatchesAt(r2, c2);
  renderCell(r1, c1, getCellEl(r1, c1));
  renderCell(r2, c2, getCellEl(r2, c2));
  checkEndConditions();
}

// utils
function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } }

function totalItemsRemaining() {
  let total = 0;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) total += gridState[r][c].length;
  }
  return total;
}

function resolveAllMatches() {
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      resolveMatchesAt(r, c);
    }
  }
  renderAll();
}

function removeNItemsOfTypeAcrossGrid(type, n) {
  let removed = 0;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const stack = gridState[r][c];
      for (let i = stack.length - 1; i >= 0 && removed < n; i--) {
        if (stack[i].type === type) { stack.splice(i, 1); removed++; }
      }
      if (removed >= n) break;
    }
    if (removed >= n) break;
  }
  return removed;
}

function countTypeAcrossGrid(type) {
  let total = 0;
  for (let r = 0; r < GRID_ROWS; r++) for (let c = 0; c < GRID_COLS; c++) for (const it of gridState[r][c]) if (it.type === type) total++;
  return total;
}

function checkEndConditions() {
  if (isGameOver) return;
  if (totalItemsRemaining() === 0) {
    endGame(true);
  }
}

function updateSkillUI() {
  elUsesPack.textContent = String(uses.pack);
  elUsesAuto.textContent = String(uses.auto);
  elUsesSwap.textContent = String(uses.swap);
  btnPack.disabled = uses.pack <= 0 || isGameOver;
  btnAuto.disabled = uses.auto <= 0 || isGameOver;
  btnSwap.disabled = uses.swap <= 0 || isGameOver;
}

function consumeUse(kind) {
  uses[kind] = Math.max(0, (uses[kind] || 0) - 1);
  updateSkillUI();
}

function startTimer() {
  updateTimerUI();
  timerHandle = setInterval(() => {
    if (isGameOver) { stopTimer(); return; }
    timerSec = Math.max(0, timerSec - 1);
    updateTimerUI();
    if (timerSec === 0) {
      stopTimer();
      // time up → win if cleared, else lose
      endGame(totalItemsRemaining() === 0);
    }
  }, 1000);
}

function stopTimer() { if (timerHandle) { clearInterval(timerHandle); timerHandle = null; } }

function updateTimerUI() {
  const m = Math.floor(timerSec / 60).toString().padStart(2, '0');
  const s = Math.floor(timerSec % 60).toString().padStart(2, '0');
  if (elTimer) elTimer.textContent = `${m}:${s}`;
}

function endGame(win) {
  if (isGameOver) return;
  isGameOver = true;
  stopTimer();
  // disable interactions
  btnPack.disabled = true;
  btnAuto.disabled = true;
  btnSwap.disabled = true;
  // close swap mode
  swapMode = false;
  swapSelection = null;
  clearHints();
  // show modal
  elFinalScore.textContent = String(score);
  const title = document.getElementById('modal-title');
  const msg = document.getElementById('modal-message');
  if (title && msg) {
    title.textContent = win ? '胜利！' : '时间到！';
    msg.innerHTML = `本局得分：<strong id="final-score">${score}</strong>`;
  }
  openModal();
}

function openModal() { if (modal) modal.classList.remove('hidden'); }
function closeModal() { if (modal) modal.classList.add('hidden'); }

// events
btnPack.addEventListener('click', () => skillPack());
btnAuto.addEventListener('click', () => skillAutoSort());
btnSwap.addEventListener('click', () => {
  if (isGameOver || uses.swap <= 0) return;
  swapMode = !swapMode;
  if (swapMode) {
    btnSwap.classList.add('primary');
    btnSwap.textContent = '调换服务（进行中）';
  } else {
    btnSwap.classList.remove('primary');
    btnSwap.textContent = '调换服务';
    swapSelection = null;
    clearHints();
  }
});
btnReset.addEventListener('click', () => { init(); btnSwap.classList.remove('primary'); btnSwap.textContent = '调换服务'; });
btnPlayAgain.addEventListener('click', () => { closeModal(); init(); btnSwap.classList.remove('primary'); btnSwap.textContent = '调换服务'; });

// init
init();


