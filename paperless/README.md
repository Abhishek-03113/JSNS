# Paperless

[Android app and Google OAuth setup](../mobile/README.md)

Paperwork for school teachers, behind Google sign-in. It keeps a school's records (attendance, mid-day
meals, reports) and turns question papers into quizzes. Built with Bun and TypeScript.

The quiz maker turns a teacher's question paper into a graded
Google Forms quiz. It reads the paper, lets the teacher check the answers, then runs Apps Script
**as the signed-in Google user**, so the form is created in their own Drive. Every form is kept in
Postgres (Supabase works) with its edit, student and response links.

## Pages

| Path | What it is |
| --- | --- |
| `/` | Sign-in when signed out. Signed in: Quizzes, the builder. Drop a `.docx`/`.txt` paper or paste text, check the answers in the scrolling review (tap an option to set it, Edit to fix text), set the form options, **Make form**, and get the edit and student links |
| `/forms` | Read-only list of the forms made, with response counts, the two links, and each form's questions |
| `/school` | Today: how many came in each class, and the meal worked out from it. A new school is set up here, and then sees a short tip on three of the pages |
| `/school/meals`, `/school/menus`, `/school/dishes`, `/school/stock`, `/school/amounts` | Meals: the menu each week follows, the menus themselves, the dishes, the stock, and the grams and rates behind them |
| `/school/reports` | Every register and report by month, day or school year, as PDF or Excel |
| `/school/settings` | School: classes, details, staff, facilities, access and the history of changes. `/school/classes` and the like open one of them |
| `/connectors` | The Claude connector and API tokens for scripts (both off for now) |

The paper reader runs in the browser (`src/web/lib/mcq.ts`) and is a port of the
[MCQ Form Builder artifact](https://claude.ai/artifact/C4FABJbasGdXieEFkRzgiz)'s parser: numbered
questions in English or Marathi, options on one line or many, an answer key at the end, answers
marked with `*` or ✓, section headings and underlined words. It builds the same payload as the
artifact's `MCQ.buildPayload()`, so the artifact, the app and the API all make identical forms.

```
browser (builder) ──┐
artifact (connector)┼─▶ API ──scripts.run (user's OAuth token)──▶ executor Apps Script ──▶ Google Form
API token (scripts) ┘    │
                         └──▶ Postgres: forms(payload, script, edit/student/response links, counts)
```

## School records

Attendance is entered per class and section, never per student. Everything else is worked out from it:
totals for classes 1–5, 6–8 and the school, and the mid-day meal (प्रधानमंत्री शक्ती निर्माण योजना) accounts.

| Folder | What it holds |
| --- | --- |
| `src/documents/` | A report as data (`report.ts`) and its PDF and XLSX renderers. Knows nothing about schools |
| `src/school/` | Dates, attendance totals, input parsing, storage and API routes |
| `src/school/meals/` | `norms.ts` (dishes, menu plan, rates), `accounts.ts` (daily use, stock, cost, balance), `defaultNorms.ts` (the quantities a new school starts with) |
| `src/school/reports/` | One definition per report, listed in `catalog.ts`. A new entry there gets its page, PDF and Excel versions |
| `src/school/messages/` | All wording, in English and Marathi, one file per area. `src/school/i18n.ts` joins them |
| `src/web/ui/` | Shared controls and page parts: buttons, fields, tables, dialogs, the save bar, toasts, loading states |
| `src/web/lib/` | Server calls, cached school data, unsaved drafts, the language and the paper reader |
| `src/web/school/` | One file per school section. `src/web/school.ts` chooses the section from the address |
| `src/web/quiz/` | Question cards shared by the New quiz and Forms pages |
| `src/web/art/` | Drawings on the landing page. Write `{{art/name.svg}}` in a page to place one |
| `src/web/styles/` | `index.css` lists them in order: `tokens.css` first, then one file per area |

Rules worth knowing:

- Present + absent must equal the class strength. The strength is stored with each entry, so later admissions don't change old days.
- A class that wasn't marked is reported as missing. It is never counted as zero or as full attendance.
- Plates served = children present. Use = plates × grams per child for the day's dish.
- Each week of the month follows one of up to six weekly menus. By default weeks 1, 3 and 5 follow the first and weeks 2, 4 and 6 the second. Any day can differ. Weeks start on Sunday, and Sundays are holidays.
- Stock is a list of dated entries. Setting up a school asks for the previous balance once. The stock page has one form for every kind of entry, and a register that adds them up. Its words are those of the school's workbook. The closing balance carries into the next month unless a counted opening balance is entered.
- Changed menus, quantities and rates apply from a chosen month on, including to later months that have settings of their own. A menu can also be changed for one month only. Earlier months keep theirs.
- In the Marathi version, actions such as Save, Edit and Close stay in English. School words are in Marathi, one word per thing.
- Anything added from the browser carries an id made there. If the answer is lost and it is sent again, the server corrects that record and doesn't add another.
- What is typed but not saved stays on the device, separately for each account, for 14 days, or until it is saved or the user signs out. Missing classes and negative stock give a warning and never block saving.
- Words: a **menu** (मेनू) maps dishes to days of the week, a **dish** (पदार्थ) is the set of stock items it uses, and the grams per plate of each item are set once under amounts and rates. Printed registers keep the workbook's own headings.
- On the school pages a white box is for the user to fill, plain text is worked out, and a grey field comes ready-made.
- The academic year runs April to March.

These rules came from a school's monthly workbook. `test/schoolRules.test.ts` holds them to figures that workbook
produced (`test/fixtures/meal-workbook-figures.json`), so the spreadsheet itself isn't needed any more.

There are no roles. Whoever adds a school can add other Google accounts to it, and everyone added can see and
edit that school. Every change is listed under Activity with its old and new values.

Who is signed in and which schools they may open are remembered for up to 30 seconds (`src/recent.ts`), for reading
school records only. Signing out or losing access takes effect at once on the server instance that handled it and
within 30 seconds on others. Changes always check the database.

A month's meal account starts from the closing balance of an earlier month, kept in `meal_balances`. Database triggers drop
the balances from a month on when its attendance, stock, menu or holidays change, whoever changes them. The table can be
emptied at any time. Raise `BALANCE_VERSION` when the calculation or `DEFAULT_NORMS` changes.

One instance works on 20 requests at a time (`MAX_REQUESTS`) and answers 503 to more; the pages try reading again by
themselves. On Vercel each request logs its route, status and milliseconds.

## Answer suggestions (optional, not configured)

The artifact can fill in missing answers and double-check the key with Claude. The app doesn't do
that yet: questions without an answer key stay unanswered until the teacher taps the right
option, and the form warns before making them (they score 0).

There is a slot for it. `src/answers.ts` defines `AnswerProvider`
(`suggest(questions) → [{ index, answer, why? }]`). When `answerProviderFromEnv()` returns one,
`/api/me` reports `features.answerSuggestions: true`, the builder shows **Suggest answers**, and
`POST /api/answers/suggest` calls it; until then that endpoint answers `501 not_configured`.
Adding an LLM provider later means implementing that interface (for example with the Claude API)
and reading its key from an environment variable. Nothing else has to change.

## How Apps Script is executed

`apps-script/` is a small **executor** project (`createMcqQuiz(payload)`, `getFormStats(formIds)`,
`ping()`), deployed once as an *API Executable* with access "Anyone". The API calls it through the
Apps Script API (`scripts.run`) with the user's own OAuth token, so each form is created and owned by
that user. Nothing but the form is left in their Drive. The full standalone script (same text the artifact
shows) is stored per form.

Scopes requested at sign-in: `openid email profile` and `forms`. Sign-in is refused if the Forms scope is not
granted. `scripts.run` needs the scopes the executor itself uses, listed in `apps-script/appsscript.json`, and no
Apps Script scope. If the executor ever uses a new Google service, add its scope to `src/config.ts` as well.

## Setup

### 1. Google Cloud

1. Create (or pick) a Cloud project. Enable the **Apps Script API**.
2. OAuth consent screen: External, add the scopes above, and add yourself (and teachers) as
   **test users** while the app is unverified.
3. Credentials → OAuth client ID → *Web application*. Authorised redirect URI:
   `<BASE_URL>/auth/google/callback`.
4. Note the project **number** (Project settings), you need it in step 4.
5. Every user who signs in must have the Apps Script API turned on for their own account at
   <https://script.google.com/home/usersettings>. The API returns a clear error if it is off.

### 2. Database (Supabase or any Postgres)

Supabase → Project Settings → Database → Connection string (URI). The transaction pooler on port
6543 works because the client runs without prepared statements. Add `?sslmode=require`.
Migrations in `migrations/` run automatically at start-up. Every table has row level security
switched on with no policies, so Supabase's anon/authenticated API roles can't read them; the
server connects as the database owner.

### 3. Run

```bash
cp .env.example .env    # fill in the values
bun install
bun run start           # or: bun run dev
```

Open `BASE_URL`, sign in with Google.

### 4. Publish the executor (once, by hand)

Do this signed in to Google as whoever runs the app. Teachers never do.

1. Create a project at <https://script.google.com> and replace its code with `apps-script/Code.gs`.
2. Project Settings → tick *Show "appsscript.json" manifest file in editor*, then replace that file with
   `apps-script/appsscript.json`.
3. Project Settings → *Change project* → enter the Cloud project number from step 1. `scripts.run` only works when
   the script and the OAuth client share a Cloud project.
4. Deploy → New deployment → *API Executable*, access *Anyone*.
5. Put its deployment ID in `APPS_SCRIPT_EXECUTOR_ID` and restart.
6. While signed in to the app, open `/api/executor/ping`. It should return your email.

After changing anything in `apps-script/`, paste it in again, then Deploy → Manage deployments → edit the existing
deployment → New version. The deployment ID stays the same, so the server needs no change.

## Claude connector (MCP)

**Off for now.** Nobody used it, and it opened the app to sign-in requests from anyone. `/mcp`, `/oauth/*`, its
`/.well-known/` pages and `/api/connections` answer 404, and the Connectors page shows it grayed out. Set
`CONNECTOR_ENABLED=true` to bring it back, and put the paragraph about connected apps back in `src/web/privacy.html`.

The app is also a remote MCP server at `<BASE_URL>/mcp`, so it can be added to claude.ai as a custom
connector and called from the connected artifact (`artifact/`). claude.ai connects with OAuth, which
this app provides itself:

- discovery: `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`
- dynamic client registration: `POST /oauth/register`
- `GET /oauth/authorize`: Google sign-in if needed, then a consent page (PKCE S256 required)
- `POST /oauth/token`: authorization code and refresh token grants (refresh tokens rotate),
  1-hour access tokens
- `POST /oauth/revoke`

Tools: `get_account` (who is signed in, whether forms can be made), `create_google_form`
(`{ payload }`, returns the edit and student links), `list_google_forms`. Connector tokens only
work on `/mcp`; the Connectors page lists connected apps and can disconnect them.

To connect: Claude → Settings → Connectors → Add custom connector, name it **Paperless**
(the artifact calls the connector by this name) and use the URL `<BASE_URL>/mcp`.

Why a Google OAuth client is still needed: claude.ai signs in to *this app*, and this app signs in to
*Google*, because the Apps Script runs as the teacher. Google only issues tokens to an OAuth client
registered in a Google Cloud project, and `scripts.run` additionally requires the executor script and
that OAuth client to share the same Cloud project. So `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are a
one-time setup by whoever hosts the app; teachers never see them.

## Security rules worth knowing

- A Google sign-in only finishes in the browser that started it, through a ten-minute cookie.
- On https both browser cookies start with `__Host-`, so neighbouring subdomains can't set them.
- Pages may only load scripts from this site (`contentSecurityPolicy` in `src/http.ts`). A new outside script, font or image host must be added there.

## API

**Not released yet.** API tokens are off: none can be made, ones made earlier are refused, and the Connectors page hides
them. The pages use the same addresses with a signed-in session. Set `API_TOKENS_ENABLED=true` to release it.

Browser calls use the session cookie. Everything else uses an API token made on the Connectors page:
`Authorization: Bearer fbk_...`. Cross-origin callers must be listed in `CORS_ORIGINS` and use a
token; cookies are never accepted cross-origin.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/me` | Signed-in user, granted/missing Google scopes, executor status |
| `POST` | `/api/forms` | `{ payload, script?, source?, dryRun? }` → runs `createMcqQuiz`, returns the stored form (`201`) |
| `GET` | `/api/forms?status=&limit=&offset=` | Forms made by this user, newest first |
| `GET` | `/api/forms/:id` | One form, including its payload and script |
| `GET` | `/api/forms/:id/script` | The standalone Apps Script as text |
| `POST` | `/api/forms/:id/retry` | Re-run a failed form (`409` if it was already made) |
| `POST` | `/api/forms/stats` | Refresh response counts via `getFormStats` |
| `DELETE` | `/api/forms/:id` | Remove the record (the Google Form stays) |
| `GET` | `/api/executor/ping` | Runs `ping()` in the executor as you |
| `GET/POST` | `/api/schools` | Schools shared with you; add one |
| `GET/PUT` | `/api/schools/:id` | Profile, facilities, classes, staff and people with access |
| `POST/PUT/DELETE` | `/api/schools/:id/{classes,staff,users}[/:id]` | Manage them. A class with attendance is closed, not deleted |
| `GET/PUT` | `/api/schools/:id/attendance` | `?from=&to=` totals by day; `{ date, entries: [{ classId, present, absent }] }` |
| `PUT/DELETE` | `/api/schools/:id/days/:date` | `{ dish }` cooked that day, `null` for a holiday; `DELETE` goes back to the plan |
| `GET` | `/api/schools/:id/meals?month=` | Meal accounts for a month |
| `PUT` | `/api/schools/:id/meals/norms` | `{ month, norms }` |
| `POST/PUT/DELETE` | `/api/schools/:id/meals/stock[/:id]` | Stock entries |
| `GET` | `/api/schools/:id/reports[/:name]` | `?period=&language=mr\|en&format=json\|pdf\|xlsx` |
| `GET` | `/api/schools/:id/activity` | Changes, newest first |
| `GET/POST/DELETE` | `/api/tokens[/:id]` | API tokens (browser session only) |

`payload` is exactly `MCQ.buildPayload(model, settings)` from the artifact:

```json
{
  "title": "Std 6 Tense Quiz", "description": "", "points": 1,
  "student": true, "pages": false, "shuffle": false, "confirm": "Your answers have been submitted.",
  "nameLabel": "Student Name", "rollLabel": "Roll No.", "wordLabel": "Underlined word: ",
  "items": [
    { "section": "Section A", "help": "Choose the correct option." },
    { "q": "Which sentence is in the simple present tense?", "options": ["A) She is playing.", "B) They walk to school."], "answer": 1 }
  ]
}
```

`answer` is the 0-based correct option, `-1` for none (the form still gets made; the response
carries a warning). Invalid payloads get `422` with every problem in `error.details.errors`.
Each made form carries the two links the script returns: `editUrl` (the teacher's editor) and
`publishedUrl` (the student form). The executor also asks Google for a `forms.gle` short link
(`shortUrl`); `studentUrl` is that short link when there is one, otherwise `publishedUrl`. The
app shows both links as clickable URLs with Copy and Open in new tab.

Errors always look like `{ "error": { "code", "message", "details"? } }`. A failed Apps Script run
is stored with `status: "failed"` and returned in `error.details.form`.

## Changing the frontend

- Use the parts in `src/web/ui/` before making a new one. Sections don't create their own buttons, fields or dialogs.
- Colours, sizes and durations come from `src/web/styles/tokens.css`. Raw values belong only in its first block.
- Save through `saveBar` or `run`. They stop double presses and say what failed.
- Read school data through `page.get`. It shares repeated requests and drops answers for a page that was left.
- Give controls that are redrawn a `key`, so the keyboard stays on them.
- Dates, months and academic years are chosen with `datePicker`. Don't add native date fields: they look different in every browser and ignore the app's language.
- Every word goes in `src/school/messages/` in both languages. The compiler rejects an unknown key.
- `bun run embed` minifies every browser file and gives each page only the wording its code or HTML names. A key the server sends for the browser to translate needs its start listed in `SENT_BY_SERVER` in `scripts/embed-assets.ts`.
- Open work is listed in [todos-frontend-ux.md](todos-frontend-ux.md).

## Tests

```bash
bun test          # needs Postgres: TEST_DATABASE_URL (default postgres://postgres:postgres@localhost:5432/paperless_test)
bun run typecheck
```

The tests run the real OAuth redirect chain, token refresh, Apps Script calls, CSRF and CORS
against a fake Google (`test/mockGoogle.ts`), and check that the API's stored script is byte-for-byte
what the artifact's own `MCQ.buildScript()` produces (`test/fixtures/` holds the artifact's MCQ core).

`bun run dev:mock` runs the whole app against the fake Google, so you can click through sign-in and
the pages without any Google setup. The test database is wiped on every test run, so don't point
`TEST_DATABASE_URL` at real data.
