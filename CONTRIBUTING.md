# Contributing

1. Branch from `reboot-step3`.
2. Make the change, with a test in `tests/` for new logic.
3. Run the three checks below.
4. Open a pull request.

```bash
npm test
npm run typecheck
npm run build
```

## Branches

| Branch | What a push does |
| --- | --- |
| `reboot-step3` | Runs the tests and makes a private preview on Vercel |
| `main` | **Goes live.** Pull requests only, squash merge, tests must pass, and the product owner says yes first |

## Releasing

1. Set the same version in `package.json` and `src/lib/version.ts` (`VERSION`, `RELEASED`, `WHATS_NEW`).
2. Add it to `CHANGELOG.md`.
3. Merge to `main` after the go-ahead.

To undo a release: Vercel → Deployments → the previous production deployment → Instant Rollback.

## Keep out of the repo

This repo is public. Never commit `.env.local`, API keys, client footage or anything in `public/local/`. Never give a secret a `VITE_` prefix: that publishes it in the page.
