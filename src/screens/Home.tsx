// HM-08: Home's screen file. The build registers its route (/plugins/toasty/home, TOASTY_ROUTES.homePage) and builds
// dist/app/screens/home.js, which the front-page patch (src/shell/frontPage.ts) also draws at "/". The screen is
// src/home/index.tsx.
export { default } from "../home/index";
export const routes = ["/plugins/toasty/home"];
