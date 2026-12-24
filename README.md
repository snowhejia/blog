# blog

Hejia's personal site: a bento-style page with a small backend. Visitors get a read-only view; the admin edits every module directly on the page.

## Run locally

Requires Node 20+.

```bash
npm install
cp .env.example .env      # set at least ADMIN_PASSWORD
node --env-file=.env server/index.js
```

Open http://localhost:3000. Without `DATABASE_URL`, data is kept in `data/` and uploads in `uploads/`.

## Edit

Click the status pill three times (or press Ctrl/Cmd + Shift + L) and log in. Each card then shows a ✎ button; the task board, murmurs, excerpts and diary are typed straight into their cards.

## Deploy on Railway

1. Deploy this repository, then add a PostgreSQL database and a Storage Bucket to the project.
2. On the web service, set `ADMIN_PASSWORD`, `SESSION_SECRET`, and these references (replace `Bucket` with your bucket's name):

   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   BUCKET=${{Bucket.BUCKET}}
   ACCESS_KEY_ID=${{Bucket.ACCESS_KEY_ID}}
   SECRET_ACCESS_KEY=${{Bucket.SECRET_ACCESS_KEY}}
   REGION=${{Bucket.REGION}}
   ENDPOINT=${{Bucket.ENDPOINT}}
   ```

Uploads need the bucket: the container disk is wiped on every redeploy.

The repository contains no images or audio. After the first deploy, log in and upload them through the ✎ editors.
