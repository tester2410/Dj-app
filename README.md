# Daypiece

A phone-first list for the day. Pieces sit in Morning, Afternoon, Evening, or Anytime, and on a list: Work, Errands, Home, or Personal. The list stays in this browser (`localStorage`). There is no account and nothing is uploaded.

The same site installs on Android and iPhone. Add it to the home screen and it opens without the browser chrome.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4178](http://127.0.0.1:4178). The dev server listens on `0.0.0.0` port `4178`.

```bash
npm test
npm run lint
npm run build
npm start
```

`npm start` serves the production build on the same port. The service worker registers only in production, so dev refresh is not stuck on a cached page.

## On a phone

**Android (Chrome).** Open the Chrome menu, then Install app or Add to Home screen. The home-screen app shares Chrome’s saved list.

**iPhone (Safari).** Tap Share, then Add to Home Screen. The home-screen app keeps its own list, separate from the Safari tab.

The Phone tab in the app repeats these steps. On a computer it shows both. If the browser offers an install prompt, an Install button appears there.
