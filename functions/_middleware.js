// Cloudflare Pages Function, runs for every page request (see public/_routes.json).
//
// 1) The site now lives at https://mouxti.com. Any request that arrives on a
//    *.pages.dev hostname (the old deals-blog.pages.dev address and its preview
//    deployments) is permanently redirected to the same path and query on
//    mouxti.com. Bulk Redirects cannot do this because pages.dev is not a zone
//    in our account.
// 2) Hidden posts: these slugs are not built any more (see `hidden: true` in
//    posts/*/<slug>.md and the _<slug> route folders). Pages can keep serving a
//    previously cached copy of an old deployment's asset for the exact URL, so
//    answer 404 here, before the asset lookup. To un-hide a post, remove its slug
//    from HIDDEN_SLUGS as well.
const HIDDEN_SLUGS = [
  "cheapest-cars-cyprus",
  "student-deals-cyprus",
  "cheapest-internet-broadband-cyprus",
  "cheapest-gym-memberships-nicosia-limassol",
  "cheapest-fried-chicken-nicosia",
  "cheapest-electricity-plans-cyprus",
  "cheapest-cinema-tickets-cyprus",
  "best-value-meze-restaurants-cyprus",
  "supermarket-price-watch",
];

const JOBS_DEV_HOST = "jobs-dev.deals-blog.pages.dev";

// Jobs dev preview: no redirect to mouxti.com, jobs pages are served, never indexed.
async function jobsDev(context, url) {
  const roots = { "/": "/jobs", "/el": "/el/jobs", "/el/": "/el/jobs", "/ru": "/ru/jobs", "/ru/": "/ru/jobs" };
  if (roots[url.pathname]) {
    return new Response(null, {
      status: 302,
      headers: { Location: roots[url.pathname] + url.search, "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  const res = await context.next();
  const out = new Response(res.body, res);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
}

export function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === JOBS_DEV_HOST) return jobsDev(context, url);
  if (url.hostname.endsWith(".pages.dev")) {
    return Response.redirect("https://mouxti.com" + url.pathname + url.search, 301);
  }
  const m = url.pathname.match(/^\/(?:el\/|ru\/)?posts\/([^/]+)\/?$/);
  if (m && HIDDEN_SLUGS.includes(m[1])) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" },
    });
  }
  // Old fuel-page URL → new canonical URL (301).
  const fuelRe = /^(\/(?:el\/|ru\/)?)posts\/cheapest-petrol-stations-cyprus\/?$/;
  const fm = url.pathname.match(fuelRe);
  if (fm) {
    return Response.redirect("https://mouxti.com" + fm[1] + "fuel-prices-cyprus/" + url.search, 301);
  }
  if (/^\/(?:el\/|ru\/)?jobs\/?$/.test(url.pathname)) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" },
    });
  }
  return context.next();
}
