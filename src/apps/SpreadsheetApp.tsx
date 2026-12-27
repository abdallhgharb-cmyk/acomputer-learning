import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, FileSpreadsheet, Plus, Save } from 'lucide-react';
import { useSimulatorStore } from '../store/useSimulatorStore';
import { ROOT_IDS } from '../core/FileSystemEngine';
import { prepareScreenInputFocus, setLastVirtualFocusedInput } from '../core/VirtualPointerEngine';

type Grid = string[][];
const COLS = ['A', 'B', 'C', 'D', 'E', 'F'];
const emptyGrid = (): Grid => Array.from({ length: 12 }, () => Array(6).fill(''));
const initialGrid = (): Grid => {
  const rows = emptyGrid();
  rows[0] = ['الصنف', 'الكمية', 'السعر', 'الإجمالي', 'ملاحظة', ''];
  rows[1] = ['أقلام', '10', '2', '=B2*C2', 'قرطاسية', ''];
  rows[2] = ['دفاتر', '5', '12', '=B3*C3', 'قرطاسية', ''];
  rows[3] = ['ملفات', '3', '8', '=B4*C4', 'مكتبية', ''];
  rows[4] = ['المجموع', '', '', '=SUM(D2:D4)', '', ''];
  return rows;
};

function columnIndex(label: string): number {
  let value = 0;
  for (const ch of label.toUpperCase()) value = value * 26 + ch.charCodeAt(0) - 64;
  return value - 1;
}

function readCell(ref: string, grid: Grid): string {
  const match = ref.toUpperCase().match(/^([A-Z]+)([1-9][0-9]*)$/);
  if (!match) return '';
  return grid[Number(match[2]) - 1]?.[columnIndex(match[1])] ?? '';
}

function numericCell(ref: string, grid: Grid, seen = new Set<string>()): number {
  const key = ref.toUpperCase();
  if (seen.has(key)) return 0;
  seen.add(key);
  const raw = readCell(key, grid).trim();
  if (!raw.startsWith('=')) {
    const n = Number(raw.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  const sumMatch = raw.match(/^=SUM\(([A-Z]+[0-9]+):([A-Z]+[0-9]+)\)$/i);
  const avgMatch = raw.match(/^=AVERAGE\(([A-Z]+[0-9]+):([A-Z]+[0-9]+)\)$/i);
  if (sumMatch || avgMatch) {
    const match = sumMatch || avgMatch!;
    const start = match[1].match(/^([A-Z]+)([0-9]+)$/i)!;
    const end = match[2].match(/^([A-Z]+)([0-9]+)$/i)!;
    const c1 = columnIndex(start[1]), c2 = columnIndex(end[1]);
    const r1 = Number(start[2]) - 1, r2 = Number(end[2]) - 1;
    const values: number[] = [];
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
      for (let col = Math.min(c1, c2); col <= Math.max(c1, c2); col++) {
        values.push(numericCell(COLS[col] + String(r + 1), grid, new Set(seen)));
      }
    }
    const total = values.reduce((a, b) => a + b, 0);
    return avgMatch && values.length ? total / values.length : total;
  }
  const binary = raw.match(/^=([A-Z]+[0-9]+)\s*([+\-*/])\s*([A-Z]+[0-9]+)$/i);
  if (binary) {
    const a = numericCell(binary[1], grid, new Set(seen));
    const b = numericCell(binary[3], grid, new Set(seen));
    if (binary[2] === '+') return a + b;
    if (binary[2] === '-') return a - b;
    if (binary[2] === '*') return a * b;
    return b === 0 ? 0 : a / b;
  }
  return 0;
}

function displayCell(raw: string, ref: string, grid: Grid): string {
  if (!raw.startsWith('=')) return raw;
  const value = numericCell(ref, grid);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

interface SpreadsheetAppProps {
  initialFileId?: string;
}

export const SpreadsheetApp: React.FC<SpreadsheetAppProps> = ({ initialFileId }) => {
  const language = useSimulatorStore((s) => s.language);
  const vfs = useSimulatorStore((s) => s.vfs);
  const createVfsFile = useSimulatorStore((s) => s.createVfsFile);
  const updateVfsFile = useSimulatorStore((s) => s.updateVfsFile);
  const showToast = useSimulatorStore((s) => s.showToast);
  const [grid, setGrid] = useState<Grid>(initialGrid);
  const [fileId, setFileId] = useState<string | null>(initialFileId || null);
  const [fileName, setFileName] = useState('دفتر_المصروفات.xlsx');
  const [selectedCell, setSelectedCell] = useState('A1');

  useEffect(() => {
    const node = initialFileId ? vfs[initialFileId] : undefined;
    if (node) {
      setFileId(node.id);
      setFileName(node.name);
      if (node.tableData?.length) {
        const next = emptyGrid();
        node.tableData.slice(0, 12).forEach((row, index) => {
          next[index] = [...row.slice(0, 6), ...Array(Math.max(0, 6 - row.length)).fill('')];
        });
        setGrid(next);
      }
    }
  }, [initialFileId]);

  const selectedValue = useMemo(() => {
    return readCell(selectedCell, grid);
  }, [grid, selectedCell]);

  const updateCell = (ref: string, value: string) => {
    const match = ref.match(/^([A-F])([1-9][0-9]*)$/);
    if (!match) return;
    const row = Number(match[2]) - 1;
    const col = columnIndex(match[1]);
    setGrid((prev) => {
      const next = prev.map((r) => [...r]);
      while (next.length <= row) next.push(Array(6).fill(''));
      next[row][col] = value;
      return next;
    });
  };

  const saveWorkbook = () => {
    const cleanName = fileName.trim() || 'Workbook.xlsx';
    if (fileId && vfs[fileId]) {
      updateVfsFile(fileId, { name: cleanName, tableData: grid, updatedAt: Date.now() });
    } else {
      const created = createVfsFile(ROOT_IDS.DOCUMENTS, cleanName, 'spreadsheet', '', {
        tableData: grid,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeLabel: '4 KB',
      });
      setFileId(created.id);
    }
    setFileName(cleanName);
    showToast(language === 'ar' ? 'تم حفظ جدول البيانات في المستندات.' : 'Workbook saved in Documents.', 'success');
  };

  const addRow = () => setGrid((prev) => [...prev, Array(6).fill('')]);
  const handleSheetKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      event.stopPropagation();
      saveWorkbook();
    }
  };
  const insertSum = () => {
    const match = selectedCell.match(/^([A-F])([0-9]+)$/);
    if (!match) return;
    const col = match[1];
    const row = Number(match[2]);
    if (row <= 1) return;
    updateCell(selectedCell, '=SUM(' + col + '2:' + col + (row - 1) + ')');
  };

  useEffect(() => {
    const onShortcut = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: string }>).detail;
      if (detail?.action === 'save') saveWorkbook();
      if (detail?.action === 'selectAll') {
        const target = document.querySelector('input[data-spreadsheet-active="true"]') as HTMLInputElement | null;
        target?.select();
      }
    };
    window.addEventListener('pcmaster:shortcut', onShortcut);
    return () => window.removeEventListener('pcmaster:shortcut', onShortcut);
  });

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} onKeyDown={handleSheetKeyDown} className="h-full min-h-0 flex flex-col bg-[#f8fafc] text-slate-900 text-xs">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-white border-b border-slate-200">
        <div className="flex items-center gap-2 font-bold text-sm">
          <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
          <span>{language === 'ar' ? 'جداول البيانات' : 'Spreadsheet'}</span>
        </div>
        <input value={fileName} onChange={(e) => setFileName(e.target.value)} className="min-w-0 flex-1 px-2 py-1.5 rounded border border-slate-200 bg-slate-50" aria-label="Workbook name" />
        <button type="button" onClick={saveWorkbook} className="px-3 py-2 rounded-lg bg-emerald-700 text-white font-bold flex items-center gap-1.5">
          <Save className="w-4 h-4" /> {language === 'ar' ? 'حفظ' : 'Save'}
        </button>
        <button type="button" onClick={addRow} className="px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> {language === 'ar' ? 'صف جديد' : 'Add row'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-100 border-b border-slate-200">
        <span className="font-mono font-bold text-emerald-800">{selectedCell}</span>
        <span className="text-slate-400">fx</span>
        <input value={selectedValue} onChange={(e) => updateCell(selectedCell, e.target.value)} className="min-w-0 flex-1 px-2 py-1.5 rounded border border-slate-300 bg-white font-mono" aria-label="Formula bar" />
        <button type="button" onClick={insertSum} className="px-2.5 py-1.5 rounded-md bg-white border border-slate-300 font-semibold flex items-center gap-1">
          <Calculator className="w-3.5 h-3.5" /> Σ SUM
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto os-scroll p-2">
        <table className="border-collapse min-w-[620px] w-full bg-white shadow-sm">
          <thead>
            <tr>
              <th className="w-10 bg-slate-100 border border-slate-300 text-slate-500">#</th>
              {COLS.map((col) => <th key={col} className="h-8 bg-slate-100 border border-slate-300 font-bold text-slate-600">{col}</th>)}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <th className="h-9 bg-slate-100 border border-slate-300 text-slate-500">{rowIndex + 1}</th>
                {COLS.map((col, colIndex) => {
                  const ref = col + String(rowIndex + 1);
                  const raw = row[colIndex] || '';
                  const active = selectedCell === ref;
                  return (
                    <td key={ref} className={active ? 'border-2 border-emerald-600 p-0' : 'border border-slate-300 p-0'}>
                      <input
                        value={active ? raw : displayCell(raw, ref, grid)}
                        onFocus={(event) => {
                          setSelectedCell(ref);
                          prepareScreenInputFocus(event.currentTarget);
                          setLastVirtualFocusedInput(event.currentTarget);
                        }}
                        onChange={(e) => updateCell(ref, e.target.value)}
                        data-pc-preferred-input={active ? 'true' : undefined}
                        data-spreadsheet-active={active ? 'true' : undefined}
                        className={'w-full min-w-[76px] h-9 px-2 outline-none bg-transparent text-start ' + (rowIndex === 0 ? 'font-bold bg-emerald-50' : '')}
                        aria-label={'Cell ' + ref}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-500">
          {language === 'ar'
            ? 'جرّب إدخال أرقام ثم اكتب =SUM(B2:B5) أو =AVERAGE(B2:B5) أو =B2*C2 في شريط الصيغة.'
            : 'Enter numbers, then try =SUM(B2:B5), =AVERAGE(B2:B5), or =B2*C2 in the formula bar.'}
        </p>
      </div>
    </div>
  );
};
