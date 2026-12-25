<p align="center">
  <img src="docs/images/mark-96.png" width="96" height="96" alt="Toasty Stash icon">
</p>

<h1 align="center">Toasty Stash plugin</h1>

Toasty Stash's Home, Feed, Reels and For you screens, as a plugin for the web interface of the Stash media server. It runs in desktop browsers.

To add it to Stash, see [Install](#install).

### Home and For you

<p align="center"><img src="docs/images/demo-home.webp" width="100%" alt="Animated clip of the desktop plugin: Home with For you picked, a grid of videos."></p>

### Watch page

<p align="center"><img src="docs/images/demo-watch.webp" width="100%" alt="Animated clip of the desktop plugin: a video on the watch page, with Up next beside it."></p>

### Reels

<p align="center"><img src="docs/images/demo-reels.webp" width="100%" alt="Animated clip of the desktop plugin: Reels, one video filling the screen, then the next."></p>

### Feed

<p align="center"><img src="docs/images/demo-feed.webp" width="100%" alt="Animated clip of the desktop plugin: the Feed, a column of video posts scrolling past."></p>

## Requirements

- A Stash server you run. Tested with Stash v0.31.1 and v0.32.1.
- Python 3 available to Stash on the machine that runs the server.
- A desktop browser.

## What is in this repository

- `src/` the plugin's screens and shared code (TypeScript and React).
- `backend/` the plugin's Python backend (standard library only). Stash starts it for each request.
- `plugin/toasty-stash.yml` the plugin definition Stash reads.
- `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.js`, `tools/` the build setup.
- `NOTICE` third-party material that was copied into the source.

## Install

1. In Stash, open **Settings > Plugins**.
2. Under **Available Plugins**, click **Add source** and enter:
   - Name: `Toasty Stash`
   - Source URL: `https://github.com/PracticalStudios/toasty-stash-desktop/releases/latest/download/index.yml`
   - Local path: `toasty-stash`
3. Confirm, then open the **Toasty Stash** source in the list, select **Toasty Stash** and click **Install**.
4. Reload the page in your browser.

To update later, go to **Settings > Plugins > Installed Plugins**, click **Check for updates**, select Toasty Stash and click **Update**. Your likes and settings are kept.

### Install by hand

Use one way or the other, not both.

1. Download `toasty-stash-desktop-<version>.zip` from the [Releases page](https://github.com/PracticalStudios/toasty-stash-desktop/releases/latest), under **Assets** (not "Source code").
2. Unzip it into Stash's plugins folder, so that the folder `toasty-stash` sits inside it.
3. In Stash, open **Settings > Plugins** and click **Reload plugins**.

### Python

Stash starts the backend with the command `python`, so Python 3 must be available to Stash under that name. If it is not, change the interpreter on the `exec:` line of `toasty-stash/toasty-stash.yml`.

If For you says Python didn't answer, enter the full path to the Python program in Stash's Settings > System (Python executable path), then reload. On Windows, the Microsoft Store shortcut named python is not Python.

## Build from source

You need Node.js and npm.

```
npm ci
npm run typecheck
npm run build
```

The build writes `plugin/dist/`. React and the other libraries Stash already provides are not bundled; the plugin reads them from Stash at run time. To install a build of your own, create a folder named `toasty-stash` in Stash's plugins folder and copy into it:

- `plugin/toasty-stash.yml` to `toasty-stash/toasty-stash.yml`
- the built `plugin/dist/` folder to `toasty-stash/dist/`
- the `.py` files of `backend/` to `toasty-stash/backend/`

## What it stores

The backend keeps its files in a `data` folder inside the installed plugin folder, on the machine that runs your Stash server:

- a user data file (`toasty-user.sqlite`) with your likes, what For you learned and your screen preferences;
- a copy of your library's list of scenes and galleries (`toasty-index.sqlite`; no video files).

The backend talks only to your Stash server, at the address Stash gives it, and reads your library through Stash's GraphQL interface. It does not contact any other address. In the browser, the plugin also uses the browser's local storage on your computer.

Stash's Settings > Tasks page lists the plugin's tasks, including one that deletes all of the plugin's data.

## Support

Toasty Stash is free. If you want to support its development, you can do it on Patreon: https://www.patreon.com/c/toastystash

## License

Toasty Stash plugin is free software under the GNU General Public License v3.0 (GPL-3.0). See [LICENSE](LICENSE). Third-party material and its licenses are listed in [NOTICE](NOTICE).

Toasty Stash is not affiliated with the [Stash](https://github.com/stashapp/stash) project.
