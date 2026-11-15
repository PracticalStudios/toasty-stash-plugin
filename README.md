# Toasty Stash plugin

Toasty Stash's Home, Feed, Reels and For you screens, as a plugin for the web interface of the Stash media server. It runs in desktop browsers.

Status: in development, not released. There is no release package yet, so you build it yourself.

## What is in this repository

- `src/` the plugin's screens and shared code (TypeScript and React).
- `backend/` the plugin's Python backend (standard library only). Stash starts it for each request.
- `plugin/toasty-stash.yml` the plugin definition Stash reads.
- `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.js`, `tools/` the build setup.
- `NOTICE` third-party material that was copied into the source.

## Build

You need Node.js and npm.

```
npm ci
npm run typecheck
npm run build
```

The build writes `plugin/dist/`. React and the other libraries Stash already provides are not bundled; the plugin reads them from Stash at run time.

## Install

1. In Stash's plugins folder, create a folder named `toasty-stash`.
2. Copy these into it:
   - `plugin/toasty-stash.yml` to `toasty-stash/toasty-stash.yml`
   - the built `plugin/dist/` folder to `toasty-stash/dist/`
   - the `.py` files of `backend/` to `toasty-stash/backend/`
3. In Stash, open Settings > Plugins and reload plugins.

Stash starts the backend with the command `python`, so Python 3 must be available to Stash under that name. If it is not, change the interpreter on the `exec:` line of the copied `toasty-stash.yml`.

## What it stores

The backend keeps its files in a `data` folder inside the installed plugin folder, on the machine that runs your Stash server:

- a user data file (`toasty-user.sqlite`) with your likes, what For you learned and your screen preferences;
- a copy of your library's list of scenes and galleries (`toasty-index.sqlite`; no video files).

The backend talks only to your Stash server, at the address Stash gives it, and reads your library through Stash's GraphQL interface. It does not contact any other address. In the browser, the plugin also uses the browser's local storage on your computer.

Stash's Settings > Tasks page lists the plugin's tasks, including one that deletes all of the plugin's data.
