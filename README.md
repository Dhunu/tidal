# Tidal

Tidal is a task tracker for teams: boards, list and sheet views, subtasks, comments, time periods, roles and an audit trail. It is a Next.js app that installs as a Progressive Web App (PWA) and keeps working offline for the shell.

> Status: early development (`0.1.0`). Expect breaking changes.

## Features

- Workspaces, projects and tasks, with boards, list and sheet views
- Subtasks, comments and a command palette
- Time periods per workspace
- Roles and permissions, team invites
- Automations and CSV import
- Activity log with a verifiable hash chain
- Admin console for platform administrators
- Optional live updates over Ably
- Installable as an app, with an offline page

## Requirements

- Node.js 20.9 or newer
- pnpm 12
- A MongoDB database (for the cloud features). A local MongoDB or a MongoDB Atlas cluster both work.

## Getting started

```bash
pnpm install
cp .env.example .env.local   # then fill in the values
pnpm dev                     # http://localhost:3000
```

Environment variables are listed in [`.env.example`](.env.example). Each one is documented there. Never commit `.env.local` or any real secret.

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | For cloud features | MongoDB connection string |
| `APP_URL` | No | Public address of the app, used in links |
| `SESSION_SECRET` | Yes | At least 32 random characters, signs sessions |
| `ABLY_API_KEY` | No | Live updates. Leave empty to turn them off |
| `EMAIL_API_KEY` | No | Invite and reset emails (planned) |

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the development server |
| `pnpm build` | Build for production |
| `pnpm start` | Serve the production build |
| `pnpm lint` | Run ESLint |
| `pnpm test` | Run the Vitest test suite |

The scripts in [`scripts/`](scripts) are maintenance tools (for example, creating the first superadmin). Run them with `pnpm tsx --env-file=.env.local scripts/<name>.ts`. Each script's header explains its arguments.

## Project layout

- `src/app/`: routes (App Router) and API handlers under `src/app/api/`
- `src/components/`: UI, grouped by feature
- `src/lib/`: domain rules (`permissions`, `periods`, `board-order`, `csv`) and `src/lib/cloud/` (data layer, auth, realtime)
- `public/`: PWA manifest assets, icons and the service worker

## License

Tidal is licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
