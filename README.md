# openbot-dashboard

A self-hosted, configurable dashboard for e-ink panels, written to by your agents and scripts.

OpenBot agents, or any script, push results into Postgres. You lay out widgets in a config
file, and the dashboard page updates itself when the data changes. A TRMNL panel shows the
same page as a black-and-white image.

> **Status: early.** This is the project skeleton (milestone M0): a Fastify server that
> connects to Postgres, runs its migrations, answers a health check and publishes its
> OpenAPI document. Widgets, the ingest API, the page and TRMNL support come next.
> [docs/PLAN.md](docs/PLAN.md) has the design and the milestones.

## Quick start with docker compose

You need Docker with the compose plugin.

```sh
cp .env.example .env            # then set POSTGRES_PASSWORD in .env
docker compose up -d --build
curl localhost:8080/healthz     # {"status":"ok"}
```

The server is published on port 8080; set `APP_PORT` in `.env` to change it. Postgres keeps
its data in the `pgdata` volume.

| Endpoint | What it answers |
|---|---|
| `GET /healthz` | 200 when the server can reach Postgres, 503 when it can't |
| `GET /openapi.json` | The OpenAPI document for every endpoint, built from the same schemas that validate requests |

## Repository layout

An npm-workspaces monorepo:

```
apps/server/     the Fastify server (TypeScript, Node 26)
packages/        shared code, added when a second app needs it
docs/            the design (PLAN.md)
docker-compose.yml, docker-compose.dev.yml, .env.example
```

[CLAUDE.md](CLAUDE.md) describes the layout in detail and the conventions.

## Development

You need Node 26 and Docker. Run everything from the repository root:

```sh
npm ci
npm run db:up        # a throwaway Postgres on 127.0.0.1:55432
cp .env.example .env
npm run dev          # the server, restarted on change, with readable logs
npm test             # the tests use the Postgres from db:up
npm run lint
npm run typecheck
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers commits and pull requests, and
[SECURITY.md](SECURITY.md) how to report a vulnerability.

## License

[Apache-2.0](LICENSE)
