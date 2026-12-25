# The page behind "Connect Gmail"

A Google Apps Script web app. It runs as the person who opens it, so everyone uses their own Gmail and timers, and nobody has to copy a script. LIFE OS gives it a code that works for 15 minutes, and it swaps that for the person's token.

**Putting it online** (once, in the project's own Google account)

1. Make a new project on script.google.com. In Project Settings, switch on "Show appsscript.json".
2. Copy the three files in. In `Code.gs`, replace `__SITES__` with the sites it may send to, such as `'https://example.workers.dev'`. This folder is public, so don't commit the address of a private site.
3. Deploy, New deployment, Web app. Execute as "User accessing the web app", access "Anyone with Google account".
4. Put the web app's address (it ends in `/exec`) with `/a/~` added before `/macros` (Google often fails without it when several accounts are signed in) in `GMAIL_APP` in `wrangler.jsonc`. While that is empty, the Connect page shows the older steps with a script to copy.

After a change: Deploy, Manage deployments, Edit, New version. The address stays the same.

**Limits:** Google says that it hasn't verified the app, and allows 100 people until it has.
