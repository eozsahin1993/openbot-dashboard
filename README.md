# openbot-dashboard

A self-hosted, configurable dashboard for e-ink panels, written to by your agents and scripts.

OpenBot agents, or any script, push results into Postgres. You lay out widgets in a config
file, and the dashboard page updates itself when the data changes. A TRMNL panel shows the
same page as a black-and-white image.

> **Status: early.** This is the project skeleton (milestone M0): an app that connects to
> Postgres, runs its migrations and answers a health check. Widgets, the ingest API, the
> page and TRMNL support come next. [docs/PLAN.md](docs/PLAN.md) has the design and the
> milestones.

## Quick start with docker compose

You need Docker with the compose plugin.

```sh
cp .env.example .env            # then set POSTGRES_PASSWORD in .env
docker compose up -d --build
curl localhost:8080/healthz     # {"status":"ok"}
```

The app is published on port 8080; set `APP_PORT` in `.env` to change it. Postgres keeps
its data in the `pgdata` volume. `/healthz` answers 200 when the app can reach Postgres
and 503 when it can't.

## Development

You need Node 26 and Docker.

```sh
npm ci
npm run db:up        # a throwaway Postgres on 127.0.0.1:55432
cp .env.example .env
npm run dev          # runs src/main.ts directly and restarts on change
npm test             # the tests use the Postgres from db:up
npm run lint
npm run typecheck
```

[CLAUDE.md](CLAUDE.md) describes the layout and the conventions.

## License

[Apache-2.0](LICENSE)
