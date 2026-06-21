import Handsontable from "handsontable";
import "handsontable/styles/handsontable.min.css";
import "handsontable/styles/ht-theme-main.min.css";

type Primitive = number | string | boolean | null;
type GridValue = Primitive | "#ERR!";

type Selection = {
  row: number;
  col: number;
};

const COLS = 12;
const ROWS = 30;
const MAX_PASSES = 9;

function createGrid<T>(rows: number, cols: number, fill: (r: number, c: number) => T): T[][] {
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => fill(r, c)));
}

function indexToColumn(index: number): string {
  let n = index + 1;
  let result = "";

  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }

  return result;
}

function columnToIndex(label: string): number {
  let result = 0;
  for (let i = 0; i < label.length; i++) {
    result = result * 26 + (label.charCodeAt(i) - 64);
  }
  return result - 1;
}

function toA1(row: number, col: number): string {
  return `${indexToColumn(col)}${row + 1}`;
}

function parseLiteral(raw: string): Primitive {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (/^true$/i.test(trimmed)) return true;
  if (/^false$/i.test(trimmed)) return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return raw;
}

function normalizeFormula(source: string): string {
  return source.replace(/\b([A-Z]+[1-9]\d*)\b/g, "ref('$1')");
}

function evaluateGrid(rawInputs: string[][]): GridValue[][] {
  let current: GridValue[][] = createGrid(rawInputs.length, rawInputs[0].length, (r, c) => parseLiteral(rawInputs[r][c]));

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next: GridValue[][] = current.map(row => [...row]);

    for (let row = 0; row < rawInputs.length; row++) {
      for (let col = 0; col < rawInputs[row].length; col++) {
        const raw = rawInputs[row][col] ?? "";
        if (!raw.trimStart().startsWith("=")) {
          next[row][col] = parseLiteral(raw);
          continue;
        }

        const expression = normalizeFormula(raw.trimStart().slice(1));
        const left = col > 0 ? next[row][col - 1] : null;
        const up = row > 0 ? next[row - 1][col] : null;

        const ref = (a1: string): GridValue => {
          const match = /^([A-Z]+)([1-9]\d*)$/.exec(a1.toUpperCase());
          if (!match) return "#ERR!";

          const targetCol = columnToIndex(match[1]);
          const targetRow = Number(match[2]) - 1;
          if (targetCol < 0 || targetCol >= rawInputs[0].length || targetRow < 0 || targetRow >= rawInputs.length) {
            return "#ERR!";
          }

          return next[targetRow][targetCol];
        };

        const range = (start: string, end: string): GridValue[] => {
          const startMatch = /^([A-Z]+)([1-9]\d*)$/.exec(start.toUpperCase());
          const endMatch = /^([A-Z]+)([1-9]\d*)$/.exec(end.toUpperCase());
          if (!startMatch || !endMatch) return [];

          const startCol = columnToIndex(startMatch[1]);
          const startRow = Number(startMatch[2]) - 1;
          const endCol = columnToIndex(endMatch[1]);
          const endRow = Number(endMatch[2]) - 1;

          const colFrom = Math.max(Math.min(startCol, endCol), 0);
          const colTo = Math.min(Math.max(startCol, endCol), rawInputs[0].length - 1);
          const rowFrom = Math.max(Math.min(startRow, endRow), 0);
          const rowTo = Math.min(Math.max(startRow, endRow), rawInputs.length - 1);

          const values: GridValue[] = [];
          for (let r = rowFrom; r <= rowTo; r++) {
            for (let c = colFrom; c <= colTo; c++) {
              values.push(next[r][c]);
            }
          }
          return values;
        };

        try {
          const evaluator = new Function(
            "ctx",
            "const { left, up, self, input, row, col, pass, ref, range, Math } = ctx; return (" + expression + ");"
          ) as (ctx: {
            left: GridValue;
            up: GridValue;
            self: GridValue;
            input: string;
            row: number;
            col: number;
            pass: number;
            ref: (a1: string) => GridValue;
            range: (start: string, end: string) => GridValue[];
            Math: Math;
          }) => unknown;

          const value = evaluator({
            left,
            up,
            self: current[row][col],
            input: raw,
            row,
            col,
            pass,
            ref,
            range,
            Math,
          });

          if (value === null || typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
            next[row][col] = value;
          } else {
            next[row][col] = JSON.stringify(value);
          }
        } catch {
          next[row][col] = "#ERR!";
        }
      }
    }

    const stable = next.every((line, r) => line.every((cell, c) => Object.is(cell, current[r][c])));
    current = next;
    if (stable) break;
  }

  return current;
}

document.addEventListener("DOMContentLoaded", () => {
  const app = document.getElementById("app");
  if (!app) return;

  document.title = "Sheet Math";
  const style = document.createElement("style");
  style.textContent = `
    body {
      margin: 0;
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
      background: #f8f9fa;
      color: #202124;
    }
    h1 {
      margin: 12px 16px 0;
      font-size: 18px;
      font-weight: 500;
    }
    .sheet-shell {
      display: grid;
      gap: 8px;
      margin: 12px 16px 16px;
    }
    .formula-bar {
      display: grid;
      grid-template-columns: 80px 32px 1fr 90px;
      align-items: center;
      gap: 8px;
    }
    .address-box,
    .fx-mark,
    .formula-input {
      border: 1px solid #dadce0;
      background: white;
      height: 32px;
      border-radius: 4px;
      display: flex;
      align-items: center;
      padding: 0 10px;
      box-sizing: border-box;
    }
    .fx-mark {
      justify-content: center;
      color: #5f6368;
      font-weight: 600;
      font-style: italic;
    }
    .formula-input {
      width: 100%;
      font-size: 14px;
      outline: none;
    }
    .recalc-btn {
      border: 1px solid #1a73e8;
      background: #1a73e8;
      color: white;
      height: 32px;
      border-radius: 4px;
      font-size: 13px;
      cursor: pointer;
    }
    .sheet-grid {
      background: white;
      border: 1px solid #dadce0;
      border-radius: 6px;
      overflow: hidden;
    }
  `;
  document.head.appendChild(style);

  const shell = document.createElement("div");
  shell.className = "sheet-shell";

  const bar = document.createElement("div");
  bar.className = "formula-bar";

  const addressBox = document.createElement("div");
  addressBox.className = "address-box";
  addressBox.textContent = "A1";

  const fxMark = document.createElement("div");
  fxMark.className = "fx-mark";
  fxMark.textContent = "fx";

  const formulaInput = document.createElement("input");
  formulaInput.className = "formula-input";
  formulaInput.placeholder = "値または =JavaScript式 を入力";

  const recalcButton = document.createElement("button");
  recalcButton.className = "recalc-btn";
  recalcButton.textContent = "再計算";

  bar.append(addressBox, fxMark, formulaInput, recalcButton);

  const gridContainer = document.createElement("div");
  gridContainer.className = "sheet-grid";
  shell.append(bar, gridContainer);
  app.replaceChildren(shell);

  const rawInputs: string[][] = createGrid(ROWS, COLS, (r, c) => {
    if (r === 0 && c === 0) return "1";
    if (r === 0 && c === 1) return "=left + 1";
    if (r === 1 && c === 0) return "=up + 1";
    if (r === 1 && c === 1) return "=left + up";
    return "";
  });
  let computed = evaluateGrid(rawInputs);
  let selection: Selection = { row: 0, col: 0 };

  const syncFormulaBar = (): void => {
    addressBox.textContent = toA1(selection.row, selection.col);
    formulaInput.value = rawInputs[selection.row][selection.col] ?? "";
  };

  const hot = new Handsontable(gridContainer, {
    data: computed,
    width: "100%",
    height: 620,
    rowHeaders: true,
    colHeaders: (col: number) => indexToColumn(col),
    manualColumnResize: true,
    manualRowResize: true,
    stretchH: "all",
    licenseKey: "non-commercial-and-evaluation",
    beforeChange: (changes, source) => {
      if (!changes || source === "loadData") return;

      for (const change of changes) {
        if (!change) continue;
        const [row, prop, _oldValue, newValue] = change;
        const col = typeof prop === "number" ? prop : Number(prop);
        if (Number.isNaN(col) || row < 0 || row >= ROWS || col < 0 || col >= COLS) continue;
        rawInputs[row][col] = newValue == null ? "" : String(newValue);
      }
    },
    afterChange: (_changes, source) => {
      if (source === "loadData") return;
      computed = evaluateGrid(rawInputs);
      hot.loadData(computed);
      syncFormulaBar();
    },
    afterSelection: (row, col) => {
      selection = { row, col };
      syncFormulaBar();
    },
    afterBeginEditing: (row, col) => {
      const editor = hot.getActiveEditor();
      editor?.setValue(rawInputs[row][col] ?? "");
    },
  });

  const applyFormulaInput = (): void => {
    rawInputs[selection.row][selection.col] = formulaInput.value;
    computed = evaluateGrid(rawInputs);
    hot.loadData(computed);
    hot.selectCell(selection.row, selection.col);
    syncFormulaBar();
  };

  formulaInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      applyFormulaInput();
    }
  });

  recalcButton.addEventListener("click", () => {
    computed = evaluateGrid(rawInputs);
    hot.loadData(computed);
    syncFormulaBar();
  });

  hot.selectCell(0, 0);
  syncFormulaBar();
});
