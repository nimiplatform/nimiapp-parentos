# ParentOS · 成长底稿

Record measurements, journal entries and milestones for each child. The [user guide](NIMI_APP.md) and [中文使用指南](NIMI_APP.zh-CN.md) cover the family timeline, reports and browser access.

## Where information goes

The Electron app uses a Rust sidecar and SQLite for family records. Photos and recordings live in the local media directory. Keep a backup before changing computers. The browser works with the connected primary PC.

Measurements, reminders and notes work without a model. The Nimi button on the side selects the writing and transcription models independently. **AI features and data use** shows availability and where each request runs. A cloud service receives the records or audio needed for that request. Family records are not automatically backed up to the cloud.

The growth advisor provides general parenting information. It cannot diagnose a condition or prescribe treatment.

## Development

Install stable Rust and Cargo alongside the Node and pnpm versions in `package.json`. Sign in to Nimi Home and enable Developer Mode. Run `pnpm install --frozen-lockfile` and `pnpm dev`. Use `pnpm exec nimi-app dev --list-registrations` and `pnpm exec nimi-app dev --resume <selector>` to return to an existing family workspace. For the browser use `pnpm run dev:web`.

Run `pnpm run typecheck`, `pnpm test`, `pnpm run check:ai-boundary`, `pnpm run check:spec-consistency` and `pnpm run check:i18n`. The main build runs the renderer and Cargo checks. Use `pnpm run build:web:release` for hosted Web and `pnpm exec nimi-app check --storefront --production` for the store listing.

## Local files

Keep the app’s local data directory when moving a family archive. The desktop paths are `~/Library/Application Support/Nimi/ParentOS/` on macOS and `%APPDATA%/Nimi/ParentOS/` on Windows.

Earlier release links  [v0.1.9](https://github.com/nimiplatform/nimiapp-parentos/releases/tag/v0.1.9) · [#83](https://github.com/nimiplatform/nimi-app-registry/pull/83)
