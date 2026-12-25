# Example dashboard

A small page with your own BimbelDesk data: today's sessions, unpaid invoices, the latest attendance and your
active students. It only reads. Use it as it is, or as the start of your own.

It has two parts, and that is the point of the example:

- `server.mjs` runs on your computer or server. It holds the API key and asks BimbelDesk.
- `public/` is the page in the browser. It asks `server.mjs`, and never sees the key.

## Start it

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing else to install.

1. In BimbelDesk, open **Settings**, then **API & webhooks**, and choose **New key**. Tick **Read** for
   *Students*, *Sessions*, *Attendance and notes* and *Invoices*, nothing else. Copy the key: you see it once.
2. In this folder, make a file named `key.env` with two lines:

   ```
   BIMBELDESK_KEY=bd_live_...your key...
   BIMBELDESK_URL=https://...the address where you open BimbelDesk...
   ```

3. Open a terminal in this folder and run:

   ```
   node --env-file=key.env server.mjs
   ```

4. Open <http://localhost:4000>.

Stop it with Ctrl+C. After changing `server.mjs`, start it again. Changes in `public/` show after a reload.

## Keep the data safe

The page shows the names of children and what their parents owe.

- Never put the key in a file under `public/`, in a page, in an app, or on GitHub. `key.env` is ignored by Git.
- The dashboard opens only on your own computer. To open it to others, set `HOST=0.0.0.0` **and**
  `DASHBOARD_PASSWORD` (12 characters or more; the user name can be anything), and put it behind https:
  without https the password can be read on the way.
- **Behind a proxy or tunnel** (nginx, Caddy, Cloudflare Tunnel, ngrok) you must set `DASHBOARD_PASSWORD`, also
  when `HOST` is still `127.0.0.1`. The proxy runs on the same computer, so to the dashboard every visitor looks
  like you. It refuses requests that show they came through a proxy, but a proxy does not always show it:
  the password is what protects the data.
- If a key may have leaked, revoke it in Settings. It stops working at once.

## Change it

- **Look:** colours and font are at the top of `public/style.css`.
- **More data:** add a line to `READS` in `server.mjs`, naming only the fields you want to show. Then add a part
  to `PARTS` in `public/app.js` and a section in `public/index.html`. The key needs the scope for it.
- **All requests you can make:** open `/docs/api` on your BimbelDesk address.

## When something is wrong

| You see | Do this |
|---|---|
| `Set BIMBELDESK_KEY ...` | `key.env` is missing or the key is not complete. |
| The key may not read this | Make a key with the scope that is named. |
| The key is not right, or was revoked | Copy the key again, or make a new one. |
| `password_needed_behind_a_proxy` | Set `DASHBOARD_PASSWORD`, see above. |
| BimbelDesk did not answer | Check `BIMBELDESK_URL`: it starts with `https://` and has nothing after the name. |

The terminal shows the error code and a request id. Quote the id when you ask for help.
