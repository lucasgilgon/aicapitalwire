/* ==========================================================================
   ACW://TERMINAL — runtime configuration (loaded before app.js)

   quotesEndpoint: same-origin route with live delayed quotes (Yahoo Finance,
                   fetched server-side; src/app/api/quotes/route.ts). The
                   articles panel derives /api/feed/ from it.
   finnhubKey    : deliberately empty. A key here would be public, and the
                   browser would call Finnhub directly with every reader's IP.
   refreshSeconds: seconds between price refreshes (min 5).
   ========================================================================== */
const ACW_CONFIG = {
  quotesEndpoint: "/api/quotes/",
  finnhubKey: "",
  refreshSeconds: 60,
};
