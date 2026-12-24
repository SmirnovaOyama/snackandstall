# snackandstall

A review site for snack stalls, built around a map you can drag and zoom, where visitors find stalls, compare scores and write reviews, while an admin draws the map, assigns the stalls to vendors, and publishes it when it is ready.

![The map and the list of stalls, as a visitor first sees them](docs/map.png)

The interface is in Chinese, and the vendors, prices and reviews in these screenshots are made up.

## For visitors

- A rolled-out awning means the stall is open, and dragging the time scale shows what is open at any other hour
- Search by name, dish or stall number, filter by kind, and sort by score, price per person or distance from the gate
- Drag along a scale to set the score when writing a review, no account needed

![A stall's page, with the map moved to the stall and a ring drawn around it](docs/stall.png)

![Four phone screens, showing the first view, the list pulled up, a stall's page, and dark mode](docs/phone.png)

## For the admin

Hold and drag to lay out a whole row of stalls, numbered as they go, then add roads, areas, labels and facilities, or put a floor plan or a satellite screenshot underneath and trace over it.

![The map editor, with a row of stalls being dragged out](docs/draw.png)

Drag a vendor from the list onto a stall to assign it, or drag one stall onto another to swap the two vendors.

![The map editor, with a vendor being dragged onto an empty stall](docs/assign.png)

## Run it locally

You need Node.js, and version 26 is the one it was tested on.

1. Install the packages

   ```bash
   npm install
   ```

2. Create the file that holds the password, which git ignores, and change `ADMIN_PASSWORD` in it to your own

   ```bash
   cp -n .dev.vars.example .dev.vars
   ```

3. Start the server

   ```bash
   npm run dev
   ```

The site is at <http://127.0.0.1:4180>, the back office is at <http://127.0.0.1:4180/admin> and takes that password, and the map starts out empty, so either draw your own or load the sample first.

## Sample data

The vendors, prices and reviews in the sample are all made up and marked as samples on the page, and the reviews have a score, an amount spent and some dishes, but no written text.

Load it while `npm run dev` is running

```bash
npm run sample
```

Clear it from the settings page in the back office, or with this command

```bash
npm run sample -- --clear
```

## How the data works

- The map has a draft and a published copy, edits are saved to the draft automatically, and publishing replaces the copy visitors see
- Which vendor has which stall is stored in the map, so it is published together with the map
- Each browser can leave one review per vendor, and can edit or delete it later
- Opening hours always follow Beijing time, and can run past midnight, such as 17:00–01:00
- A vendor's contact details and notes are only visible in the back office

## Folders

| Path | Contents |
| --- | --- |
| `src/public` | The pages visitors see |
| `src/admin` | The back office, with the map editor in `editor` |
| `src/map` | Map drawing, camera and gestures |
| `src/shared` | The map format, kinds and colours, opening hours and sample, shared by the pages and the server |
| `src/styles` | The design system's colours, type sizes, controls and motion |
| `worker` | The API, running as a Cloudflare Worker |
| `migrations` | The database tables |

## Tests

```bash
npm test
```

```bash
npm run build
```

`tests/api.e2e.ts` runs through the whole API and **empties the database it connects to**, so it refuses to run on port 4180, where your everyday copy lives, and needs a second copy started first

```bash
export PORT=4190 STATE_DIR=/tmp/snackandstall-test && npx wrangler d1 migrations apply DB --local --persist-to "$STATE_DIR" && npx vite
```

Then run it in another terminal

```bash
PORT=4190 node --test tests/api.e2e.ts
```

## Deploy

You need a Cloudflare account, and these three steps are only done once.

1. Sign in

   ```bash
   npx wrangler login
   ```

2. Create the database, then copy the ID it prints into `database_id` in `wrangler.jsonc` and `id` in `cloudflare.config.ts`, the same one in both

   ```bash
   npx wrangler d1 create snackandstall
   ```

3. Upload the site, then set the back office password, because nobody can sign in until it is set

   ```bash
   npm run deploy
   ```

   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   ```

After that, every update only takes `npm run deploy`.
