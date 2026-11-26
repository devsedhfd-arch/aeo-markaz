# Field errors from the 820-school data collection, and how this project guards against each

Source: "Complete list of errors faced", DEA Hafizabad school data form project, 19 Nov 2026.
Status: **Done** = in the code with a test. **Design** = avoided by how the product is built. **Phase 1** = will be built and tested then. **Process** = a rule in the runbook.

## A. Form app (Google Sheet + Apps Script)
| # | Error | Guard | Status |
|---|---|---|---|
| 1 | Stuck on "Loading" after login | Every call times out after 40 s and shows a clear message in English and Urdu; work stays saved on the phone and can be retried (`web/src/api.ts`, `messages.ts`) | Done |
| 2 | "Cannot read properties of null (reading 'filter')": dates turned the list empty | Backend sends only text and numbers as JSON. No Date objects cross to the phone. Text format set on every code and time column. App treats an empty or unreadable reply as an error, not as "no schools" | Done (format, JSON); Phase 1 (empty-list guard on the school list) |
| 3 | Phone numbers, salts, codes changed on write | `setupSheets` sets text format on every column except true numbers; keys, codes and hashes are always strings | Done (test checks the formats) |
| 4 | 797 rows written instead of 803 | The census/school importer will compare the count read with the count written, and refuse to finish on a mismatch; first and last rows are shown to the AEO | Phase 1 |
| 5 | Drive could not find the CSV | Tooling problem, not product code. The importer reads files in the browser, so no Drive path is involved | Design |
| 6 | An apostrophe broke the page script | The app is a built React app; text is never pasted into script strings | Design |
| 7 | "Sheet missing: Settings" | `ping` lists any missing tabs and the app says "Setup incomplete: missing tabs ...", with the fix. `setupSheets` can be run again safely | Done (test) |
| 8 | Taps lost while typing | Rule for Phase 1 forms: redraw only when a question appears or disappears; keep typed text in local state | Phase 1 |

## B. Dashboard and Excel
| # | Error | Guard | Status |
|---|---|---|---|
| 9 | Missing-facilities count too high | Norms depend on school level, and live in a Settings table the AEO can edit. A lab is only expected at high schools, computers at middle and above | Phase 1 |
| 10 | Card count did not match the Missing list | The card and the list will use one shared function, with a test that they always agree | Phase 1 |
| 11 | Test failures after removing a tab | Every report and card has its own test; a removed feature must remove its tests in the same change | Process |

## C. Data gaps
| # | Gap | Guard | Status |
|---|---|---|---|
| 12 | Camera counts missing | Fields collect functional and non-functional counts, not just yes/no | Phase 1 |
| 13–15 | Fields known for only a few schools | Every field has three states: Yes, No, Not recorded. Reports show "known for 30 of 291" next to any total, so a gap is never read as "none" | Phase 1 |
| 16 | Norms are assumptions | Norms live in an editable Settings table with a "last confirmed by" line | Phase 1 |
| 17 | 11 schools with no markaz | An "Unassigned schools" list visible to the admin, with a count on the home screen | Phase 1 |

## D. Risks
| # | Risk | Guard | Status |
|---|---|---|---|
| 18 | Password = EMIS code | Heads get a random 6-digit PIN issued by the AEO, stored only as a hash, with a 5-try lockout, and it can be revoked. The EMIS code alone is never enough | Done (tests) |
| 19 | Plain-text passwords in a CSV | PINs are shown once and never stored in plain text. There is no password file to delete | Done |
| 20 | An admin password appeared in chat | Never put real passwords in chat. The AEO passphrase can be reset with the recovery code | Process, Done (recovery) |
| 21 | Pasting files is not enough; a new deployment is needed | Backend reports its version. The app compares it and says "In Apps Script use Deploy > Manage deployments > Edit > New version" when it is old | Done |
| 22 | Leftover helper files in Drive | All photos live under one folder per markaz; Archive-and-clean (Phase 4) lists anything else it created | Phase 4 |

## New rules for a Punjab-wide product
1. No raw errors. Every failure is a message a head can act on, plus a short reference (`ref`) for the AEO, and the full error goes to the Apps Script log.
2. Never replace data silently: an import shows counts and refuses to finish on a mismatch.
3. Every release has a version number. Update the version and run the full test list before any deployment.
4. A pilot with 3 to 5 schools for two weeks before any new district is added.
