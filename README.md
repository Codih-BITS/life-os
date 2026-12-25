# LIFE OS

A private dashboard for deadlines, to-dos, spending, saved links and notes, and decisions. Runs on Cloudflare's free plan (Workers, D1 and Workers AI).

**New on the team?** Start with [CONTRIBUTING.md](CONTRIBUTING.md).

- **Put it online:** `npm run setup` (once). It prints your address and password.
- **Connect FamPay and Gmail:** open the Connect page in the app and follow the steps.
- **Publish changes:** `npm run deploy`. Runs every test, backs up your data to `backups/` if the database is changing, publishes, and checks the live site.
- **Run on this laptop:** `npm run dev`, then http://localhost:8787, password `dev-password`. Uses separate test data, and Memory matches exact words only.
- **Test:** `npm run test:all` (needs Chrome). To try only some features: `node test/features.mjs memory pdfs`
- **Change the password:** `npx wrangler secret put APP_PASSWORD`

`src/` is the server. `index.js` receives every request, `api.js` answers the app, and `ingest.js` takes payments and emails, which `parse.js` reads. `memory.js` saves and searches, `documents.js` keeps long documents, `page.js` reads the web page behind a saved link, `calendar.js` reads college calendars and writes yours, `auth.js` is sign-in, `reminders.js` decides what to remind about, and `push.js` sends it.
`public/` is the app: one file per page in `pages/`, helpers in `lib/`, and code used by both sides in `shared/`. `sw.js` runs in the background for reminders and for opening without a connection. `vendor/` holds Mozilla's PDF reader (Apache 2.0), loaded only when someone adds a PDF.

The app opens from the copy on the device, then shows the latest data. A few seconds later it looks for a new version of itself, which is used the next time it opens.

## The look

- **Colours:** every part has its own: blue for plans, green for money, violet for Memory, orange for decisions, slate for the rest. They are set once, at the top of `public/style.css`, for light, dark and high contrast.
- **Pieces:** every page is a coloured panel (`hero`) above white ones (`tile`), from `public/lib/tiles.js`. The sidebar turns into a bar at the bottom below 860 px.
- **The sky** on Today and the login page follows the time in India (`public/lib/sky.js`). `test/look.test.js` makes sure white words can be read on it at every hour.
- **Light or dark** follows the device, unless someone chooses on the Connect page (`public/lib/look.js`). The choice is kept on that device.
- **"Your week"** on Today looks back at the last week, from Sunday to Tuesday (`public/shared/week.js`).
- **"New in LIFE OS"** on Today shows once on each device after an update. Its list is at the top of `public/pages/overview.js`: change the number with the items.
- **Icons** are from Lucide (ISC licence), in `public/lib/icons.js`. A new category needs one there.
- **Font:** Figtree (`public/fonts/`, Open Font License), cut down to the characters the app uses. Other scripts, such as Hindi, use the device's own font.

## How Memory works

- **Files** are read on the device, and only their words are sent. Long documents are cut into passages of up to 1,800 characters that know their page (`public/lib/passages.js`).
- **Pictures** are made smaller on the device (about 1,400 × 1,400 pixels) and kept in the database, in the table `pictures`. Then Gemma 4, on Workers AI, names each one, describes it and copies the words in it (`src/pictures.js`). That uses about 9 of the 10,000 free units a day. A deadline found in one is suggested, never added by itself.
- **Links** are saved at once. The page behind each is read afterwards.
- **Bringing things in:** `public/lib/files.js` finds out what a file is by its first bytes and reads it on the device: PDFs, Word, PowerPoint, Excel, pictures, saved web pages, a browser's bookmarks, WhatsApp chats, zips of any of these, and what takeout.google.com gives for Google Keep and YouTube playlists (`takeout.js`).
- **Searching** answers twice. What contains the words comes first, already while you type, and needs no AI. What is close in meaning follows: Workers AI turns every passage and every search into 256 numbers, and the server compares them.
- **Answers:** "Answer from what I saved", or a search that ends with "?", sends the best 8 matches to Gemma 4 (`src/answer.js`). It may only use those and has to say which part comes from which. An answer without sources is not shown. Up to 50 a day for each person, about 12 free units each.
- **Limits** keep each search within the free plan's 10 ms of computing: 3,000 saved things and 2,500 passages (about 1,800 book pages) for each person. 500 pictures each keep the database within its free 500 MB.
- The numbers in `src/memory.js` and `passages.js` that decide what counts as a match were measured on 200 searches over real pages, notes and documents. Measure again before changing them.

## The team site

`scripts/team-site.mjs` publishes a second LIFE OS from the same code, for trying things out. It is in a Cloudflare account of its own, so its data, passwords and free limits have nothing to do with the main site. The script stops if it is logged in to the main site's account.

- **When:** GitHub runs it after every merge, and with `--preview` for every pull request (`.github/workflows/team-site.yml`). It runs every test there too.
- **Data:** the team site has a database, and all previews share another one. So a change that is not merged yet cannot damage the team's data.
- **Settings** come from `wrangler.jsonc`, as for the main site. Only the database is different, and the name on a phone's home screen.

To set it up again:

1. Make a free Cloudflare account and open Workers & Pages in its dashboard once. That gives the account its web address, which you can change there.
2. Run `npx wrangler auth create team` and log in to that account.
3. Run `node scripts/team-site.mjs --profile team`. It writes the password to `team-site-password.txt`.
4. Make a key for GitHub in that account: [this page](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22d1%22%2C%22type%22%3A%22edit%22%7D%5D&accountId=%2A&zoneId=all&name=LIFE%20OS%20team%20site%20from%20GitHub) has everything filled in. Run `gh secret set CLOUDFLARE_API_TOKEN` and paste it there, never into a file or a chat.
5. Run `gh secret set CLOUDFLARE_ACCOUNT_ID` and paste the account's ID, which `npx wrangler whoami --profile team` shows.

## Accounts

Each person signs in with Google and sees only their own data. The owner (user 1) can also log in with the password.
LIFE OS asks Google only for an anonymous account number, not a name or email.

### Turning on Google sign-in

1. In https://console.cloud.google.com/auth, create a project and set up the consent screen (audience: External).
2. Create an OAuth client of type "Web application" with this redirect URI: `https://<your address>/auth/callback`
3. Run `npx wrangler secret put GOOGLE_CLIENT_ID`, then `npx wrangler secret put GOOGLE_CLIENT_SECRET`.
4. Log in with the owner password, open Connect, and press "Link my Google account".

### Sign-ups

- Still to do: have someone qualified check `public/privacy.html` against India's data protection law.
- Still to do: publish the Google consent screen.
- Know that everyone shares the free daily limits: 100,000 requests, and 10,000 units of AI (reading a picture takes about 9, an answer about 12). Once the AI units are spent, pictures wait and searches match exact words only, until 5:30 AM.
- Sign-ups have been open since 25 December 2026. To stop new ones, set `SIGNUPS` to `"closed"` in `wrangler.jsonc` and run `npm run deploy`. People who already joined can still log in.
