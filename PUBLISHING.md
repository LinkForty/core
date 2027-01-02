# Publishing Guide for @linkforty/core

Merging to `main` releases the package. [semantic-release](https://semantic-release.gitbook.io/) picks the version, writes the changelog and publishes, so there are no manual release steps.

## What starts a release

Every push to `main`, including a merged pull request, starts the [release workflow](.github/workflows/release.yml). It builds the package, runs the tests and then runs semantic-release, which looks at the commits since the last release.

The commit types decide whether a version is published and which part of the version number goes up. The [Semantic Versioning table](.github/CI_CD_SETUP.md#semantic-versioning) lists them; the rules themselves are `releaseRules` in [`.releaserc.json`](.releaserc.json).

A merge with only `chore`, `test`, `build` or `ci` commits publishes nothing, unless one of them is marked as breaking, with `!` before the colon (`build!:`) or a `BREAKING CHANGE:` footer. Either one makes a major release with any commit type.

## What a release produces

- A `chore(release): <version> [skip ci]` commit on `main` that updates `CHANGELOG.md` and the version in `package.json` and `package-lock.json`
- A `v<version>` tag
- The new version of `@linkforty/core` on npm
- A GitHub release with the release notes

## Don't release by hand

Don't run `npm version` or `npm publish`, and don't push a version tag. semantic-release takes the highest version tag on `main` as the last release and looks only at the commits after it. Commits before a hand-made tag get no automatic npm release and no changelog entry.

## Look at the package contents

To see which files the npm package contains, without publishing anything:

```bash
npm ci
npm pack --dry-run
```

The list comes from `files` in `package.json`: the compiled `dist/` directory without its tests, `README.md`, `LICENSE`, `llms.txt` and `linkforty.config.example.json`. npm always adds `package.json`.

## Check a release

The run is on the [Actions page](https://github.com/LinkForty/core/actions/workflows/release.yml). If it fails, the workflow opens an issue with the label `release-failure`, unless one is already open.

After it passes, compare the version on npm with the newest one on the [releases page](https://github.com/LinkForty/core/releases):

```bash
npm view @linkforty/core version
```

Then install the package in an empty folder and import it:

```bash
mkdir /tmp/test-linkforty
cd /tmp/test-linkforty
npm init -y
npm install @linkforty/core

# Verify it works
node --input-type=module -e 'import { createServer } from "@linkforty/core"; console.log("✓ Package works!");'
```
