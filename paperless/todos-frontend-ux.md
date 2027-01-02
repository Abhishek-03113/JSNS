# Frontend and UX work

Ticked items are in the app. Each one says where it lives, so it can be checked or changed.

## Phase 1: reliability

- [x] Fix date, school and navigation races: leaving a page cancels its requests (`src/web/school.ts`, `src/web/lib/client.ts`)
- [x] Save states and feedback: unsaved, saving, saved, failed (`src/web/ui/save.ts`)
- [x] Protect unsaved changes across navigation, refresh and language change (`src/web/lib/drafts.ts`)
- [x] Warn before signing out with unsaved entries (`src/web/lib/shell.ts`)
- [x] Consistent errors with a way to try again; only reads are retried automatically (`src/web/lib/api.ts`, `errors.ts`)
- [x] Prevent duplicate submissions

## Phase 2: everyday workflows

- [x] Today lists what is pending and done (`src/web/school/tasks.ts`)
- [x] One word per thing in the menus, and actions in English
- [x] Optional one-line tips on first use, in place of the tour (`src/web/school/tip.ts`)
- [x] Attendance: completion bar, Enter and arrow keys, save bar, zero shown apart from empty
- [x] Meals: edit a day from the calendar, choose whether a change is for one month or from then on
- [x] Stock: one entry form, live balances, shortage warnings, confirmation before removing (`src/web/school/stock.ts`, `stockRegister.ts`)
- [x] Reports: preview, print and download
- [x] Activity in words instead of stored values (`src/web/school/activity.ts`)

## Phase 3: motion and polish

- [x] Shared motion tokens, 120 to 280 ms, zero when reduced motion is asked for (`src/web/styles/tokens.css`)
- [x] Page, date and accordion transitions (`src/web/styles/motion.css`)
- [x] Save confirmations and highlights on recalculated figures
- [x] One calendar for every date, month and year (`src/web/ui/datePicker.ts`)
- [x] Loading skeletons (`src/web/ui/loading.ts`)
- [x] Accessible dialogs, shown as bottom sheets on phones (`src/web/ui/dialog.ts`)

## Still open

- [ ] Try attendance and stock entry on a real low-cost Android phone
- [ ] Go through attendance, stock and a dialog with TalkBack
- [ ] Have a teacher read the new Marathi wording
- [ ] Turn the browser checks (slow network, failed save, fast navigation) into automated tests
- [ ] Commit `test/fixtures/meal-workbook-figures.json`. `.gitignore` excludes it, so `schoolRules.test.ts` can't run from a fresh clone
