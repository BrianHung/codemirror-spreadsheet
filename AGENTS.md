# Working on this repository

Read [Contributing](CONTRIBUTING.md) for commands, design decisions and
the tests that cover each behavior.

- Before changing a module, read the corresponding TypeScript or grammar
  source in CodeMirror or Lezer. Use the [source guide](CONTRIBUTING.md#design)
  and explain any necessary departure there.
- Preserve the public API and syntax tree. Document public exports with
  `///`, including option defaults. List them in `src/README.md`, from
  which `pnpm build-docs` builds the website's reference. Each `README.md`
  is short and written by hand.
- Reproduce a bug before fixing it. Build before running a package's tests
  directly, since they import `dist`. Verify the regression fails with the
  fix removed and the project still type-checks.
- Check spreadsheet behavior in the real app. Never hand-edit
  `apps/demo/e2e/parity/*.json`. Keep the [regression guide](CONTRIBUTING.md#regression-tests)
  current when adding a case.
- Read Playwright's exit status directly. Piping its output through
  another command can hide a failure.
