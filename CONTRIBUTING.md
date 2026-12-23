# Working on LIFE OS together

LIFE OS is a personal dashboard for deadlines, to-dos, spending, saved notes and decisions. It is plain JavaScript, without a framework or a build step, and runs on Cloudflare's free plan.

## Start

You need [Git](https://git-scm.com/downloads), [Node.js 26](https://nodejs.org) and Google Chrome.

```
git clone https://github.com/Codih-BITS/life-os.git
cd life-os
npm install
npm run dev
```

Open http://localhost:8787 and log in with `dev-password`. If npm warns about install scripts it did not run, ignore that. LIFE OS works without them.

This copy is yours alone. It starts empty, keeps its data on your computer, and cannot reach the live site or anyone's data. You don't need a Cloudflare account.

To see a change, save the file and reload the page. AI models don't run on your own computer, so Memory finds exact words only, and doesn't read pictures or answer questions. The [team site](#the-team-site) does all of that.

## Make a change

1. Pick a task from [Issues](https://github.com/Codih-BITS/life-os/issues) and assign it to yourself, so that nobody does it twice.
2. Get the newest version and start a branch:

   ```
   git switch main
   git pull
   git switch -c what-you-are-changing
   ```

3. Make the change, and add a test for anything that could break later.
4. Run `npm run test:all`. It takes 2 to 3 minutes, and everything has to pass.
5. Upload it:

   ```
   git add -A
   git commit -m "Say what changed"
   git push -u origin what-you-are-changing
   ```

6. Open the link that Git prints and create a pull request. Write `Closes #3` in it, with the number of your task, and the task closes by itself after the merge. Have someone else on the team read it, then merge it.

Merging changes the team site, not the live one. noomelo publishes the live site, with `npm run deploy`. That runs every test again, and backs up the data if the database is changing.

## The team site

https://life-os.livos-team.workers.dev is a second LIFE OS for trying things out, on your phone too. It has a yellow line at the top. Ask noomelo for the password.

- **Before a merge:** every pull request gets a copy of its own. Cloudflare adds the link to the pull request a few minutes after you upload. The password is the same.
- **After a merge:** the team site has the change a few minutes later.
- **Nothing there is private.** The whole team shares one account and can read and change everything in it. Don't connect your phone or your Gmail there.

## Where things are

| To change | Look in |
|---|---|
| A page | `public/pages/`, one file for each |
| Colours, sizes and layout | `public/style.css` |
| Buttons, pop-ups, icons, reading files | `public/lib/` |
| Dates, categories and other things the app and the server both use | `public/shared/` |
| What the server does | `src/`, starting with `api.js`, which answers the app |
| The database | `migrations/` |

[README.md](README.md) explains how each part works and why it was built that way.

## Test only what you are working on

- `npm test`: the quick ones, about a second
- `node test/features.mjs memory money`: only these features, in a real browser
- `node test/looks.mjs phone-dark`: how every page looks in one view

When a browser test fails, a screenshot of that moment is in `.wrangler/shots/`, with a name that starts with `failed-`.

## Rules

- **One person is in charge of the design.** Ishaan (`aorator` on GitHub) decides how LIFE OS looks. Ask for Ishaan's review on every pull request that changes something people can see.
- **Free plans only.** Nothing that costs money or asks for a card.
- **Everyone sees only their own data.** Limit every database query to one person with `user_id`.
- **Never put text into a page as HTML.** Build pages with `h()` from `public/lib/dom.js`, which is safe with anything people type.
- **Never edit an old file in `migrations/`.** Add a new one with the next number.
- **It has to work on a phone, in dark mode and with only a keyboard.** `npm run test:looks` checks much of this.
- **No passwords or keys in the code.** `.dev.vars` stays on your computer.
