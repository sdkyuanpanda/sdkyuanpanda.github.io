import fs from 'node:fs/promises';
import path from 'node:path';

const outDirArg = process.argv[2] || 'dist-gh';
const srcDistArg = process.argv[3] || 'dist';
const outDir = path.resolve(process.cwd(), outDirArg);
const srcDistDir = path.resolve(process.cwd(), srcDistArg);
const rawTarget = (process.env.MIT_TARGET_URL || 'https://www.mit.edu/~sdkyuan').trim();
const targetBase = rawTarget.replace(/\/+$/, '');
const displayTarget = targetBase.replace(/^https?:\/\/(www\.)?/, '');

const baseStyles = `
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Helvetica Neue", Arial, sans-serif;
      font-size: 16px;
      line-height: 1.5;
      color: #111;
      background: #fff;
    }
    a {
      color: #005a92;
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
`;

function renderRouteRedirectHtml(routePath) {
  const cleanRoute = routePath.replace(/^\/+|\/+$/g, '');
  const destUrl = cleanRoute ? `${targetBase}/${cleanRoute}/` : `${targetBase}/`;
  const displayDest = cleanRoute ? `${displayTarget}/${cleanRoute}/` : displayTarget;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Samuel Yuan</title>
    <meta name="description" content="Samuel Yuan is a CS BS student at MIT. He likes local models and continual learning." />
    <meta property="og:title" content="Samuel Yuan" />
    <meta property="og:description" content="Samuel Yuan is a CS BS student at MIT. He likes local models and continual learning." />
    <meta property="og:site_name" content="Samuel Yuan" />
    <link rel="canonical" href="${destUrl}" />
    <meta http-equiv="refresh" content="0; url=${destUrl}" />
    <script>
      window.location.replace(${JSON.stringify(destUrl)} + window.location.search + window.location.hash);
    </script>
    <style>${baseStyles}</style>
  </head>
  <body>
    <p>Redirecting to <a href="${destUrl}">${displayDest}</a></p>
  </body>
</html>
`;
}

const notFoundHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Samuel Yuan</title>
    <noscript>
      <meta http-equiv="refresh" content="0; url=${targetBase}/" />
    </noscript>
    <script>
      (function () {
        var base = ${JSON.stringify(`${targetBase}/`)};
        var baseUrl = new URL(base);
        var rawPath = (window.location.pathname || '/').replace(/\\\\/g, '/').replace(/^\\/+/, '');
        var safeSegs = rawPath.split('/').filter(function (s) {
          var d = s.toLowerCase();
          return s !== '' && s !== '.' && s !== '..' && d !== '%2e' && d !== '%2e%2e';
        });
        var trail = rawPath === '' || rawPath.endsWith('/');
        var rel = safeSegs.join('/') + (safeSegs.length && trail ? '/' : '');
        var dest = new URL(rel, baseUrl);
        dest.search = window.location.search;
        dest.hash = window.location.hash;
        if (dest.origin === baseUrl.origin && dest.pathname.indexOf(baseUrl.pathname) === 0) {
          window.location.replace(dest.href);
        } else {
          window.location.replace(base);
        }
      })();
    </script>
    <style>${baseStyles}</style>
  </head>
  <body>
    <p>Redirecting to <a href="${targetBase}/">${displayTarget}</a></p>
  </body>
</html>
`;

const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${targetBase}/sitemap-index.xml
`;

async function discoverRoutes(dir, relPrefix = '') {
  const routes = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return routes;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || entry.name === '_astro') continue;
    const subRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const subDir = path.join(dir, entry.name);
    try {
      await fs.access(path.join(subDir, 'index.html'));
      routes.push(subRel);
    } catch {
      // Directory without index.html
    }
    routes.push(...(await discoverRoutes(subDir, subRel)));
  }

  return routes.sort((a, b) => a.localeCompare(b));
}

async function generateRedirect() {
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  const routes = await discoverRoutes(srcDistDir);

  await Promise.all([
    fs.writeFile(path.join(outDir, 'index.html'), renderRouteRedirectHtml(''), 'utf8'),
    fs.writeFile(path.join(outDir, '404.html'), notFoundHtml, 'utf8'),
    fs.writeFile(path.join(outDir, 'robots.txt'), robotsTxt, 'utf8'),
    fs.writeFile(path.join(outDir, '.nojekyll'), '', 'utf8'),
    ...routes.map(async (route) => {
      const routeDir = path.join(outDir, route);
      await fs.mkdir(routeDir, { recursive: true });
      await fs.writeFile(path.join(routeDir, 'index.html'), renderRouteRedirectHtml(route), 'utf8');
    }),
  ]);

  console.log(
    `[generate-gh-redirect] Wrote root + ${routes.length} per-route redirect stub(s) (${routes.join(', ') || 'none'}) to ${outDir} -> ${targetBase}/`
  );
}

generateRedirect().catch((err) => {
  console.error('[generate-gh-redirect] Failed:', err);
  process.exit(1);
});
