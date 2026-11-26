/** Bump on every backend change. The app compares this to the version it expects, so an old deployment is noticed. */
export const VERSION = '0.5.0';

/** Records about the whole markaz. They live in the master workbook. */
export const MASTER_TABLES = ['Requests', 'ReportTemplates', 'ReportsLog'] as const;
/** Records about one school. The key starts with "<emis>|" and they live in that school's own workbook. */
export const SCHOOL_TABLES = [
  'Schools', 'FieldValues', 'Staff', 'StaffPresence', 'AbsenceReasons',
  'UtilityBills', 'CheckIns', 'FaceTemplates', 'Funds', 'FundReceipts', 'Expenditures', 'BankBalances',
  'MonthLocks', 'RequestResponses',
] as const;
export const DATA_TABLES: readonly string[] = [...MASTER_TABLES, ...SCHOOL_TABLES];

/** Tables a school head may write, always scoped to their own school (key starts with "<emis>|"). */
export const HEAD_WRITABLE: readonly string[] = [
  'FieldValues', 'StaffPresence', 'AbsenceReasons', 'UtilityBills', 'CheckIns',
  'FundReceipts', 'Expenditures', 'RequestResponses',
];
/** Master tables a head may read (requests sent to schools). */
export const HEAD_READABLE_MASTER: readonly string[] = ['Requests'];

/** Every workbook, master or school, keeps its records in one append-only Log tab. The newest write per key wins. */
export const LOG_HEADER = ['table', 'key', 'updatedAt', 'deleted', 'opId', 'serverAt', 'data'];
export const LOG_NUMERIC_COLS = [3, 4, 6];

export const MASTER_TABS: Record<string, string[]> = {
  Summary: ['emis', 'school', 'students', 'teachersFilled', 'teachersSanctioned', 'presenceDate', 'working', 'present', 'absent', 'lastSync', 'logRows'],
  Registry: ['emis', 'name', 'workbookId', 'rows', 'lastAt'],
  Log: LOG_HEADER,
  Config: ['key', 'value'],
  FieldRegistry: ['key', 'data'],
  HeadAuth: ['emis', 'salt', 'pinHash', 'active', 'issuedAt'],
  AuditLog: ['at', 'who', 'action', 'detail'],
  Devices: ['emis', 'deviceId', 'label', 'status', 'requestedAt', 'decidedAt'],
};
/** 1-based columns that stay numeric. Everything else is stored as text so Sheets cannot turn codes into numbers or dates. */
export const NUMERIC_COLS: Record<string, number[]> = { Summary: [3, 4, 5, 7, 8, 9, 11], Registry: [4, 5], Log: LOG_NUMERIC_COLS, HeadAuth: [4, 5], Devices: [5, 6] };

export const LIMITS = {
  maxOpsPerPush: 100,
  maxPhotoBase64: 600_000,       // about 450 KB of image
  lockWaitMs: 15_000,
  maxPullRows: 2000,
  dedupeTailRows: 300,
  hashIterations: 1000,
  maxFailedLogins: 5,
  lockoutSeconds: 900,
  maxPendingDevices: 5,
  maxRecordChars: 45_000,        // a Sheets cell holds at most 50,000 characters
  tokenTtlSeconds: 30 * 24 * 3600,
};
