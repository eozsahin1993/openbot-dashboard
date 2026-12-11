# Contributing

Issues and pull requests are welcome. [docs/PLAN.md](docs/PLAN.md) has the design and the
milestones, and [CLAUDE.md](CLAUDE.md) has the repo layout and the conventions. CLAUDE.md is
written for AI coding agents, but it applies to people too.

## Setup

You need Node 26 (see `.nvmrc`) and Docker with the compose plugin.

```sh
npm ci                 # installs every workspace
npm run db:up          # a throwaway Postgres on 127.0.0.1:55432
cp .env.example .env
npm run dev            # the server, restarted on change, with readable logs
```

## Commands

Run them from the repository root; they cover every workspace.

| Command | What it does |
|---|---|
| `npm run dev` | Run the server from source and restart it on change |
| `npm test` | Run the tests (they need `npm run db:up`) |
| `npm run lint` | Check lint and formatting; `npm run format` fixes what it can |
| `npm run typecheck` | Type-check every workspace |
| `npm run build` | Compile every workspace |
| `npm run db:up` / `npm run db:down` | Start or stop the throwaway Postgres |

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`,
`test:`, `refactor:`, `build:`, `ci:`, `chore:`. Keep commits small, one change each.

## Pull requests

1. Branch from `main`.
2. Keep a pull request to one change. Fill in the template: what and why, how you tested it,
   and screenshots of anything a user can see.
3. `npm run lint`, `npm run typecheck` and `npm test` must pass locally, and CI must be green.
4. A maintainer reviews and merges.

The repository is public. Never commit secrets, real mail or calendar data, hostnames or IPs:
configuration lives in `.env`, and fixtures are synthetic.

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes.

## License

The project is under the [Apache-2.0](LICENSE) license, and so are your contributions to it.
