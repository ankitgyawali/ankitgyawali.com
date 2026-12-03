// Local server for the docs/ folder. Gzips HTML at level 5 to approximate GitHub Pages.
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');

const HOST = process.env.SITE_SERVE_IP || '127.0.0.1';
const PORT = Number(process.argv[2] || 3555);
const ROOT = path.join(__dirname, 'docs');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

const escapeHtml = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function send(req, res, status, headers, body) {
  res.writeHead(status, { 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function sendError(req, res, status) {
  send(req, res, status, { 'Content-Type': 'text/plain; charset=utf-8' }, `${status} ${http.STATUS_CODES[status]}\n`);
}

function sendListing(req, res, dir, urlPath) {
  const items = fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
    .map((e) => {
      const slash = e.isDirectory() ? '/' : '';
      return `<li><a href="${encodeURIComponent(e.name)}${slash}">${escapeHtml(e.name)}${slash}</a></li>`;
    });
  const title = `Directory listing for ${escapeHtml(urlPath)}`;
  const body = `<!doctype html>\n<meta charset="utf-8">\n<title>${title}</title>\n<h1>${title}</h1>\n<hr>\n<ul>\n${items.join('\n')}\n</ul>\n<hr>\n`;
  send(req, res, 200, { 'Content-Type': TYPES['.html'] }, body);
}

function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(req, res, 501);

  const [rawPath, ...query] = req.url.split('?');
  const urlPath = decodeURIComponent(rawPath);
  let file = path.join(ROOT, urlPath);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return sendError(req, res, 404);

  let stat = fs.statSync(file);
  if (stat.isDirectory()) {
    if (!rawPath.endsWith('/')) {
      const location = [`${rawPath.replace(/^\/+/, '/')}/`, ...query].join('?');
      return send(req, res, 301, { Location: location }, '');
    }
    const index = ['index.html', 'index.htm'].map((n) => path.join(file, n)).find((f) => fs.existsSync(f));
    if (!index) return sendListing(req, res, file, urlPath);
    file = index;
    stat = fs.statSync(file);
  } else if (urlPath.endsWith('/')) {
    return sendError(req, res, 404);
  }
  if (!stat.isFile()) return sendError(req, res, 404);

  const ext = path.extname(file).toLowerCase();
  const accepts = (req.headers['accept-encoding'] || '').split(',').map((e) => e.split(';')[0].trim());

  if (ext === '.html' && accepts.includes('gzip')) {
    const body = zlib.gzipSync(fs.readFileSync(file), { level: 5 });
    return send(req, res, 200, {
      'Content-Type': TYPES['.html'],
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
      'Cache-Control': 'no-store', // always re-download while testing
    }, body);
  }

  const headers = {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Last-Modified': stat.mtime.toUTCString(),
  };
  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    return res.end();
  }
  const stream = fs.createReadStream(file);
  stream.on('open', () => {
    res.writeHead(200, headers);
    stream.pipe(res);
  });
  stream.on('error', () => (res.headersSent ? res.destroy() : sendError(req, res, 404)));
  res.on('close', () => stream.destroy());
}

http.createServer((req, res) => {
  res.on('finish', () => console.log(`${req.socket.remoteAddress} "${req.method} ${req.url}" ${res.statusCode}`));
  try {
    handle(req, res);
  } catch (err) {
    // Bad percent-encoding, missing file, unreadable path and the like.
    if (res.headersSent) return res.destroy();
    sendError(req, res, err instanceof URIError ? 400 : 404);
  }
}).listen(PORT, HOST, () => console.log(`Serving ${ROOT} at http://${HOST}:${PORT}/`));
