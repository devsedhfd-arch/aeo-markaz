import { LOG_HEADER, LOG_NUMERIC_COLS, MASTER_TABS, NUMERIC_COLS } from './config';
import { ApiError } from './types';

export function ss(): GoogleAppsScript.Spreadsheet.Spreadsheet { return SpreadsheetApp.getActive(); }
export function getSheet(name: string): GoogleAppsScript.Spreadsheet.Sheet {
  const sh = ss().getSheetByName(name);
  if (!sh) throw new Error('Missing tab ' + name + '. Run setupSheets().');
  return sh;
}
/** Tabs that are missing in the master workbook. Cheap enough to run on every ping. */
export function missingTabs(): string[] {
  const book = ss();
  return Object.keys(MASTER_TABS).filter((n) => !book.getSheetByName(n));
}

function formatTab(sh: GoogleAppsScript.Spreadsheet.Sheet, header: string[], numeric: number[]) {
  if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, header.length).setValues([header]); sh.setFrozenRows(1); }
  for (let c = 1; c <= header.length; c++) {
    if (numeric.indexOf(c) < 0) sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@');
  }
}

/** Creates every master tab with its header row. Safe to run more than once. */
export function setupSheets() {
  const book = ss();
  for (const name of Object.keys(MASTER_TABS)) {
    const sh = book.getSheetByName(name) || book.insertSheet(name);
    formatTab(sh, MASTER_TABS[name], NUMERIC_COLS[name] || []);
  }
  const def = book.getSheetByName('Sheet1');
  if (def && book.getSheets().length > 1 && def.getLastRow() === 0) book.deleteSheet(def);
  return { tabs: Object.keys(MASTER_TABS).length };
}

export function appendAudit(who: string, action: string, detail: string) {
  const sh = getSheet('AuditLog');
  sh.getRange(sh.getLastRow() + 1, 1, 1, 4).setValues([[new Date().toISOString(), who, action, detail]]);
}

/** The Drive folder that holds the master workbook. School workbooks and photos are created beside it. */
export function masterFolder(): GoogleAppsScript.Drive.Folder {
  return DriveApp.getFileById(ss().getId()).getParents().next();
}

// ---- School registry and workbooks -------------------------------------------------------------

export interface SchoolEntry { emis: string; name: string; workbookId: string; rows: number; lastAt: number; row: number }

export function readRegistry(): SchoolEntry[] {
  const sh = getSheet('Registry');
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 5).getValues().map((r, i) => ({
    emis: String(r[0]), name: String(r[1]), workbookId: String(r[2]), rows: Number(r[3]) || 1, lastAt: Number(r[4]) || 0, row: i + 2,
  }));
}

let opened: Record<string, GoogleAppsScript.Spreadsheet.Spreadsheet> = {};
/** Opened workbooks are reused inside one request only. */
export function resetOpened() { opened = {}; }
export function openSchool(entry: SchoolEntry): GoogleAppsScript.Spreadsheet.Sheet {
  const book = opened[entry.workbookId] || (opened[entry.workbookId] = SpreadsheetApp.openById(entry.workbookId));
  const sh = book.getSheetByName('Log');
  if (!sh) throw new ApiError('setup', 'School workbook for ' + entry.emis + ' has no Log tab');
  return sh;
}

/** Creates the school's own workbook beside the master. The caller holds the lock so two requests cannot both create it. */
export function provisionSchool(emis: string, name: string): SchoolEntry {
  if (!/^\d{8}$/.test(emis)) throw new ApiError('bad', 'EMIS must be 8 digits');
  const existing = readRegistry().find((e) => e.emis === emis);
  if (existing) return existing;
  const book = SpreadsheetApp.create('School ' + emis + (name ? ' - ' + name : ''));
  const log = book.getSheetByName('Sheet1') || book.getSheets()[0];
  log.setName('Log');
  formatTab(log, LOG_HEADER, LOG_NUMERIC_COLS);
  DriveApp.getFileById(book.getId()).moveTo(masterFolder());
  const reg = getSheet('Registry');
  const row = reg.getLastRow() + 1;
  reg.getRange(row, 1, 1, 5).setValues([[emis, name || '', book.getId(), 1, Date.now()]]);
  appendAudit('aeo', 'school.provision', emis);
  return { emis, name: name || '', workbookId: book.getId(), rows: 1, lastAt: Date.now(), row };
}
