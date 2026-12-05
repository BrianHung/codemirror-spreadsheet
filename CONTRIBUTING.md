# Contributing

This project follows a [code of conduct](CODE_OF_CONDUCT.md). Report a vulnerability as [SECURITY.md](SECURITY.md) says, not in an issue.

## Repository layout

| Path | Contents |
| --- | --- |
| `packages/lezer-spreadsheet` | [`lezer-spreadsheet`](packages/lezer-spreadsheet/README.md): the grammar, the tokenizer and the dialects |
| `packages/codemirror-spreadsheet` | [`codemirror-spreadsheet`](packages/codemirror-spreadsheet/README.md): the editor |
| `apps/demo` | The documentation site and its browser tests |
| `.changeset` | Pending release notes |

## Commands

Run these from the repository root, with Node 22 or later and pnpm. None of them needs another to have run first.

The site's `@brianhung/docs-ui` is on GitHub Packages: before `pnpm install`, add a token with `read:packages` to your user `~/.npmrc` as `//npm.pkg.github.com/:_authToken=<token>`.

```bash
pnpm install
pnpm dev             # generate the parser and start the site
pnpm test            # unit tests of both packages, including the formula corpus
pnpm e2e             # Playwright tests of the site; once: pnpm --filter demo exec playwright install chromium
pnpm typecheck       # every workspace
pnpm check           # Biome lint and format check; `pnpm format` formats
pnpm build           # both packages to dist/
pnpm lint:packages   # publint and "are the types wrong" on the built packages
pnpm changeset       # describe a change for the next release
```

## Tests

A test states one behavior a user or host relies on. Before adding one, check that no existing test already fails when that behavior breaks.

Parse trees are checked by fixtures in Lezer's `fileTests` format under `packages/lezer-spreadsheet/test`. To add one, print its tree with `pnpm exec tsx scripts/print.ts` in that package (formulas on stdin, one per line).

## Releasing

A change to a published package comes with a changeset (`pnpm changeset`). The two packages version together.

The [Release workflow](.github/workflows/release.yaml) runs only by hand:

1. Run it with `version`, review the "Version packages" pull request, and merge it. Wait for CI on `main`.
2. Run it with `publish` on `main`. It requires a successful CI run on the commit and publishes with npm trusted publishing, so there is no npm token.
