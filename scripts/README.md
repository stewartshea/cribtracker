# Scripts

Utility scripts for the CribTracker project.

## Available Scripts

- `init-env.sh` — generates `.env` with random `CRIBTRACKER_MASTER_KEY` and
  `JWT_SECRET`. Required before `docker compose up`; refuses to overwrite an
  existing `.env`. (The legacy `NIDO_MASTER_KEY` name is still accepted for
  existing installs.)

There is also `api/scripts/init-db.ts`, run via `npm run db:init`, which
creates the registry database.
