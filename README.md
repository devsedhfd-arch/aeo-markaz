# AEO Markaz Dashboard: technical spike with per-school workbooks

Goal: prove that Google Apps Script + Google Sheets + Drive can carry the design, using real Google services.
The code here has passed local tests against a fake of Google's services. **The numbers that matter (latency, quota, lock contention) can only come from a real deployment. Follow the steps below and send me the output.**

## 1. Deploy the backend (about 15 minutes)
The master workbook is already created for you in the "Markaz ShahJamal" Drive folder: [Markaz Shah Jamal (Female) - Master](https://docs.google.com/spreadsheets/d/1jgBplvTk2c1OIUALin9YXT4RqcepxvaPVscLmwVMHr8/edit). It has 7 tabs (Summary, Registry, Log, Config, FieldRegistry, HeadAuth, AuditLog). Each school gets its own workbook in the same folder the first time its data is saved.

1. Open the master workbook > Extensions > Apps Script. Delete the sample code.
2. In this folder run, one per line, `cd backend`, `npm install`, `npm run build`.
3. Paste the contents of `backend/dist/Code.js` into the editor as `Code.gs`.
4. Project Settings > tick "Show appsscript.json", then paste the contents of `backend/dist/appsscript.json` over it.
5. Run the function `setupSheets` once and approve the permissions (it checks the tabs). Then run `installTriggers` once; this starts the 10-minute timer that fills the Summary tab.
6. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the web app URL.
7. Create the AEO passphrase (at least 10 characters). In PowerShell:
   `Invoke-RestMethod -Method Post -Uri "<URL>" -ContentType "text/plain" -Body '{"action":"auth.setup","passphrase":"choose a long phrase"}'`
   Save the recovery code it prints. It is shown once.

How the data is stored: every school's records are appended as rows to the `Log` tab of that school's own workbook. The newest row for a record wins, so a retry or double tap never creates a second copy. The master `Summary` tab shows, per school, students, teachers, the latest presence and the last sync, and is refreshed every 10 minutes or when the AEO taps Refresh.

**After any code change you must create a new version:** Deploy > Manage deployments > pencil icon > Version: New version > Deploy. Pasting the code is not enough. The phone app will warn you if the backend is old.

**Windows PowerShell:** run commands one per line, start each window with `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`, and use `Invoke-RestMethod` in place of `curl`.

## 2. Run the load test
`AEO_URL="<URL>" AEO_PASS="<passphrase>" node tools/simulate-heads.mjs 20 5`
It first creates 20 test school workbooks named "TEST school N (delete after the load test)" in the Drive folder (trash them afterwards), then signs in 20 simulated heads, each saving 3 records and 1 photo per round, all at the same time, and prints p50/p95/max latency, error codes, and whether the AEO sees every row.
Then open Apps Script > Executions to read total runtime, and note any "busy" or timeout errors.

## 3. Try the phone app
`cd web && npm install && npm run dev`, open it on a phone on the same network (or deploy `web/dist` to any static host), paste the URL, sign in, save a presence record, attach a photo, switch on airplane mode, save again, switch it off, and watch it sync.

## What to send back
The simulator output, the Executions page numbers, and what happened in the airplane-mode test.

## Pass / fail guide (from the spec)
- Pass: 20 heads at once with no errors other than occasional "busy" that succeed on retry; p95 push under 5 s; every row arrives.
- Fail: repeated lock timeouts, partial writes, or runtimes that would hit the 90 min/day trigger limit at real use. If it fails, we stop and rethink before Phase 1.

## What is deliberately not here yet
Flat-column tabs (records are stored as one JSON cell per row for now), the finance ledger, reports. Photo uploads are capped at about 450 KB after compression; Apps Script has a request-size limit, and the test will show whether that cap should be lower.

## Known limits to watch
- A sync reads only the new rows of the workbooks that changed (cursor per workbook). Logs only grow; an archive step will be added before a school log nears the 10 million cell limit (years away at this volume).
- Opening a workbook takes about a second in Apps Script, so the AEO's very first sync (all schools) will be the slowest. Later syncs open only the schools that changed.
- Password hashing uses 1000 iterations of a keyed hash. The test will show how long a login takes in Apps Script.
- The web app address is public by design. Every call except sign-in needs a signed token, and sign-in is rate-limited by a lockout.

## Phase 1 (app screens) — added

- `web/src/census.ts`: census HTML importer. Reads label blocks and tables by position, keys on the EMIS inside the file, warns when the file name disagrees, checks boys + girls = total and teacher list = filled posts, and never keeps CNIC or date of birth.
- Screens: Overview (schools, students, teachers, today's presence), Presence (counts plus a reason for each absent teacher), Import (several files at once, warnings shown before anything is saved), Account (sign-in, sync).
- Urdu (right-to-left) is the default; the button at the top switches to English.
- Tests: `cd web && npm test` (runs the importer on the census files in /mnt/user-data/uploads; copy your own files there or change `dir` in `test/census.test.ts`).
- The data still flows through the same Apps Script calls, so the backend choice (Google Sheets or your own domain) can change later without changing these screens.

## Camera check-in (v0.3.0)
The head's phone must be registered and approved by the AEO before it can mark staff attendance by camera.
1. Deploy the new backend, run `setupSheets` once (adds the **Devices** tab), then Deploy > Manage deployments > New version.
2. Head: Check-in tab > Register this phone. AEO: Check-in tab > Approve (or Block).
3. Head taps Take photo beside each teacher. Photo, time, location and late flag are saved offline and sync later.
4. Photos go to `AEO Markaz Photos/<emis>/Checkins/<yyyy-mm>`. The Presence screen pre-fills the present count from the day's check-ins.

## Face attendance (v0.5.0)
- AEO: Home > Enrol faces. Each teacher is registered once from three pictures. Only face numbers (128 per picture) are stored in the school's workbook, table FaceTemplates. Pictures are not kept.
- Head: Home > Face attendance. The teacher stands in front of the camera and slowly turns the head. The app recognises the face on the phone and marks the teacher here (or late). A still photo is not enough: the same face must be seen in several frames and the head must move.
- The live camera needs https (or localhost). On plain http the app asks for a photo from the camera app and scans that picture instead.
- For testing on a phone over Wi-Fi with https: PowerShell `$env:HTTPS=1; npm.cmd run build; npm.cmd run preview -- --host`, then accept the certificate warning once on the phone.
- Models (about 6.7 MB) are in web/public/models and are cached by the app, so scanning works offline after the first load.
