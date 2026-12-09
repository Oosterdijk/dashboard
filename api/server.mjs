// Netwurker mini-API
// Serves the dashboard and a small JSON API for the homelab: Proxmox VE, Proxmox Backup Server,
// Coolify, device sync and ntfy alerts. Node 20+, no dependencies.
// All secrets come from environment variables and never reach the browser.

import http from 'node:http';
import https from 'node:https';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1.0.0';
const env = process.env;
const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = env.PUBLIC_DIR || join(ROOT, '..');
const DATA = env.DATA_DIR || join(ROOT, 'data');
const PORT = Number(env.PORT || 8080);
const yes = v => /^(1|true|yes|ja)$/i.test(v || '');

const cfg = {
  token: env.DASH_TOKEN || '',
  pve: env.PVE_URL && env.PVE_TOKEN ? { url: env.PVE_URL.replace(/\/$/, ''), auth: `PVEAPIToken=${env.PVE_TOKEN}`, insecure: yes(env.PVE_INSECURE) } : null,
  pbs: env.PBS_URL && env.PBS_TOKEN ? { url: env.PBS_URL.replace(/\/$/, ''), auth: `PBSAPIToken=${env.PBS_TOKEN}`, insecure: yes(env.PBS_INSECURE), store: env.PBS_DATASTORE || '' } : null,
  coolify: env.COOLIFY_URL && env.COOLIFY_TOKEN ? { url: env.COOLIFY_URL.replace(/\/$/, ''), auth: `Bearer ${env.COOLIFY_TOKEN}`, insecure: yes(env.COOLIFY_INSECURE) } : null,
  ntfy: env.NTFY_URL ? { url: env.NTFY_URL, token: env.NTFY_TOKEN || '' } : null,
  power: yes(env.ALLOW_POWER),
  backupMaxH: Number(env.BACKUP_MAX_AGE_H || 26),
  interval: Math.max(30, Number(env.MONITOR_INTERVAL_S || 60)),
  sites: (env.MONITOR_SITES || '').split(',').map(s => s.trim()).filter(Boolean),
};

if (!cfg.token || cfg.token.length < 16) {
  console.error('DASH_TOKEN ontbreekt of is korter dan 16 tekens. Genereer er een met: openssl rand -hex 24');
  process.exit(1);
}

// ---------- helpers ----------
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sha = s => createHash('sha256').update(String(s)).digest();
const tokenHash = sha(cfg.token);

function upstream(base, path, { method = 'GET', body, timeout = 10000 } = {}) {
  const u = new URL(base.url + path);
  const lib = u.protocol === 'https:' ? https : http;
  const headers = { Authorization: base.auth, Accept: 'application/json' };
  let data;
  if (body !== undefined) { data = typeof body === 'string' ? body : JSON.stringify(body); headers['Content-Type'] = typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
  return new Promise((resolve, reject) => {
    const r = lib.request(u, { method, headers, timeout, rejectUnauthorized: !base.insecure }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', c => { buf += c; if (buf.length > 5e6) r.destroy(new Error('antwoord te groot')); });
      res.on('end', () => {
        let json = null; try { json = buf ? JSON.parse(buf) : null; } catch { /* not json */ }
        if (res.statusCode >= 400) return reject(Object.assign(new Error(`${u.host} gaf ${res.statusCode}${json?.message ? ': ' + json.message : ''}`), { status: res.statusCode }));
        resolve(json);
      });
    });
    r.on('timeout', () => r.destroy(new Error(`${u.host} reageert niet (timeout)`)));
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

function send(res, status, obj, extra = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

async function readBody(req, max = 1_000_000) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('body te groot'), { status: 413 }); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('ongeldige JSON'), { status: 400 }); }
}

// brute-force brake: max 20 failed auth attempts per IP per 10 minutes
const fails = new Map();
function authed(req) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
  const f = fails.get(ip);
  if (f && f.n >= 20 && Date.now() - f.t < 600000) return 'blocked';
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (tok && timingSafeEqual(sha(tok), tokenHash)) { fails.delete(ip); return 'ok'; }
  const cur = f && Date.now() - f.t < 600000 ? f : { n: 0, t: Date.now() };
  cur.n++; fails.set(ip, cur);
  return 'no';
}

// ---------- integrations ----------
async function proxmox() {
  const r = await upstream(cfg.pve, '/api2/json/cluster/resources');
  const all = r?.data || [];
  const nodes = all.filter(x => x.type === 'node').map(n => ({ node: n.node, status: n.status, cpu: n.cpu ?? 0, maxcpu: n.maxcpu ?? 0, mem: n.mem ?? 0, maxmem: n.maxmem ?? 0, disk: n.disk ?? 0, maxdisk: n.maxdisk ?? 0, uptime: n.uptime ?? 0 }));
  const guests = all.filter(x => x.type === 'qemu' || x.type === 'lxc').map(g => ({ vmid: g.vmid, name: g.name || String(g.vmid), type: g.type, node: g.node, status: g.status, cpu: g.cpu ?? 0, maxcpu: g.maxcpu ?? 0, mem: g.mem ?? 0, maxmem: g.maxmem ?? 0, uptime: g.uptime ?? 0, tags: g.tags || '', template: !!g.template })).filter(g => !g.template).sort((a, b) => a.vmid - b.vmid);
  const storage = all.filter(x => x.type === 'storage').map(s => ({ storage: s.storage, node: s.node, used: s.disk ?? 0, total: s.maxdisk ?? 0, status: s.status }));
  return { nodes, guests, storage };
}

async function pbs() {
  const stores = cfg.pbs.store ? [cfg.pbs.store] : ((await upstream(cfg.pbs, '/api2/json/admin/datastore'))?.data || []).map(d => d.store);
  let usage = [];
  try { usage = ((await upstream(cfg.pbs, '/api2/json/status/datastore-usage'))?.data || []).map(u => ({ store: u.store, total: u.total ?? 0, used: u.used ?? 0, avail: u.avail ?? 0 })); } catch (e) { log('pbs usage:', e.message); }
  const now = Date.now() / 1000; const groups = [];
  for (const store of stores) {
    const g = (await upstream(cfg.pbs, `/api2/json/admin/datastore/${encodeURIComponent(store)}/groups`))?.data || [];
    for (const x of g) {
      const last = x['last-backup'] || 0, ageH = last ? (now - last) / 3600 : null;
      groups.push({ store, type: x['backup-type'], id: x['backup-id'], comment: x.comment || '', count: x['backup-count'] ?? 0, last, ageH, stale: ageH === null || ageH > cfg.backupMaxH });
    }
  }
  groups.sort((a, b) => (b.stale - a.stale) || (a.last - b.last));
  return { usage: usage.filter(u => stores.includes(u.store)), groups, maxAgeH: cfg.backupMaxH };
}

async function coolify() {
  const apps = (await upstream(cfg.coolify, '/api/v1/applications')) || [];
  let deploying = [];
  try { deploying = ((await upstream(cfg.coolify, '/api/v1/deployments')) || []).map(d => d.application_id ?? d.application_uuid ?? d.application_name); } catch (e) { log('coolify deployments:', e.message); }
  return {
    apps: (Array.isArray(apps) ? apps : []).map(a => ({ uuid: a.uuid, name: a.name, fqdn: (a.fqdn || '').split(',')[0], status: a.status || 'unknown', branch: a.git_branch || '', repo: a.git_repository || '', deploying: deploying.includes(a.id) || deploying.includes(a.uuid) || deploying.includes(a.name), updated: a.updated_at || null })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ---------- sync store ----------
const SYNC_FILE = join(DATA, 'sync.json');
let syncState = { t: 0, data: {} };
async function loadSync() {
  try { syncState = JSON.parse(await readFile(SYNC_FILE, 'utf8')); } catch { /* first run */ }
}
async function saveSync() {
  await mkdir(DATA, { recursive: true });
  const tmp = SYNC_FILE + '.tmp';
  await writeFile(tmp, JSON.stringify(syncState));
  await rename(tmp, SYNC_FILE);
}

// ---------- monitor + ntfy ----------
const alerts = new Map(); // key -> {ok, since, msg, fails}
async function ntfy(title, msg, { priority = 3, tags = [] } = {}) {
  if (!cfg.ntfy) return;
  const u = new URL(cfg.ntfy.url), lib = u.protocol === 'https:' ? https : http;
  // HTTP headers must be ASCII: encode the title as RFC 2047, which ntfy decodes
  const headers = { Title: `=?UTF-8?B?${Buffer.from(title).toString('base64')}?=`, Priority: String(priority), Tags: tags.join(','), 'Content-Type': 'text/plain; charset=utf-8' };
  if (cfg.ntfy.token) headers.Authorization = `Bearer ${cfg.ntfy.token}`;
  await new Promise(resolve => {
    try {
      const r = lib.request(u, { method: 'POST', headers, timeout: 8000 }, res => { if (res.statusCode >= 400) log('ntfy gaf', res.statusCode); res.resume(); res.on('end', resolve); });
      r.on('error', e => { log('ntfy:', e.message); resolve(); });
      r.on('timeout', () => r.destroy(new Error('timeout')));
      r.end(msg);
    } catch (e) { log('ntfy:', e.message); resolve(); }
  });
}
function mark(key, ok, msg, needFails = 1) {
  const a = alerts.get(key) || { ok: true, since: Date.now(), msg: '', fails: 0 };
  a.fails = ok ? 0 : a.fails + 1;
  const nowOk = ok || a.fails < needFails;
  if (nowOk !== a.ok) {
    a.ok = nowOk; a.since = Date.now();
    log(`alert ${key}: ${nowOk ? 'hersteld' : 'PROBLEEM'} ${msg}`);
    ntfy(nowOk ? `✔ Hersteld: ${key}` : `✘ ${key}`, msg, { priority: nowOk ? 3 : 4, tags: [nowOk ? 'white_check_mark' : 'rotating_light'] }).catch(e => log('ntfy:', e.message));
  }
  a.msg = msg; alerts.set(key, a);
}
async function checkSite(u) {
  const t0 = Date.now();
  try {
    const r = await fetch(u, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'netwurker-monitor/1.0' } });
    r.body?.cancel?.();
    return r.status < 500 ? { ok: true, msg: `${r.status} in ${Date.now() - t0} ms` } : { ok: false, msg: `HTTP ${r.status}` };
  } catch (e) { return { ok: false, msg: e.name === 'TimeoutError' ? 'timeout na 10 s' : e.message }; }
}
async function monitor() {
  const sites = [...new Set([...cfg.sites, ...(Array.isArray(syncState.data?.sites) ? syncState.data.sites : [])])].filter(s => /^https?:\/\//.test(s)).slice(0, 20);
  await Promise.all(sites.map(async s => { const r = await checkSite(s); mark(`site ${new URL(s).hostname}`, r.ok, r.msg, 2); }));
  if (cfg.pve) {
    try { const p = await proxmox(); mark('proxmox api', true, 'bereikbaar'); for (const n of p.nodes) mark(`node ${n.node}`, n.status === 'online', `status ${n.status}`); }
    catch (e) { mark('proxmox api', false, e.message, 2); }
  }
  if (cfg.pbs) {
    try { const b = await pbs(); mark('pbs api', true, 'bereikbaar'); for (const g of b.groups) mark(`backup ${g.type}/${g.id}`, !g.stale, g.ageH === null ? 'nog nooit geback-upt' : `laatste back-up ${Math.round(g.ageH)} uur geleden`); }
    catch (e) { mark('pbs api', false, e.message, 2); }
  }
}

// ---------- static files ----------
const STATIC = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'], '/icon.svg': ['icon.svg', 'image/svg+xml'] };
const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (!p.startsWith('/api/')) {
      const f = STATIC[p];
      if (!f || req.method !== 'GET') { res.writeHead(404, SEC); return res.end('niet gevonden'); }
      const buf = await readFile(join(PUBLIC, f[0]));
      res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': f[0] === 'icon.svg' ? 'max-age=86400' : 'no-cache', ...SEC });
      return res.end(buf);
    }
    if (p === '/api/health') return send(res, 200, { ok: true, name: 'netwurker-api', version: VERSION });
    const a = authed(req);
    if (a === 'blocked') return send(res, 429, { error: 'te veel mislukte pogingen, wacht 10 minuten' });
    if (a !== 'ok') return send(res, 401, { error: 'token ontbreekt of klopt niet' });

    let m;
    if (p === '/api/status' && req.method === 'GET') {
      return send(res, 200, { version: VERSION, features: { proxmox: !!cfg.pve, pbs: !!cfg.pbs, coolify: !!cfg.coolify, ntfy: !!cfg.ntfy, power: cfg.power && !!cfg.pve, sync: true }, monitor: { interval: cfg.interval }, alerts: [...alerts].map(([k, v]) => ({ key: k, ok: v.ok, since: v.since, msg: v.msg })) });
    }
    if (p === '/api/proxmox' && req.method === 'GET') { if (!cfg.pve) return send(res, 404, { error: 'Proxmox niet ingesteld' }); return send(res, 200, await proxmox()); }
    if ((m = p.match(/^\/api\/proxmox\/([\w.-]{1,64})\/(qemu|lxc)\/(\d{1,9})\/(start|shutdown|stop|reboot)$/)) && req.method === 'POST') {
      if (!cfg.pve) return send(res, 404, { error: 'Proxmox niet ingesteld' });
      if (!cfg.power) return send(res, 403, { error: 'aan/uit staat uit (zet ALLOW_POWER=1)' });
      const [, node, type, vmid, action] = m;
      const r = await upstream(cfg.pve, `/api2/json/nodes/${node}/${type}/${vmid}/status/${action}`, { method: 'POST', body: '' });
      log(`power ${action} ${type}/${vmid} op ${node}`);
      return send(res, 200, { ok: true, task: r?.data || null });
    }
    if (p === '/api/pbs' && req.method === 'GET') { if (!cfg.pbs) return send(res, 404, { error: 'PBS niet ingesteld' }); return send(res, 200, await pbs()); }
    if (p === '/api/coolify' && req.method === 'GET') { if (!cfg.coolify) return send(res, 404, { error: 'Coolify niet ingesteld' }); return send(res, 200, await coolify()); }
    if ((m = p.match(/^\/api\/coolify\/([\w-]{1,64})\/deploy$/)) && req.method === 'POST') {
      if (!cfg.coolify) return send(res, 404, { error: 'Coolify niet ingesteld' });
      const r = await upstream(cfg.coolify, `/api/v1/deploy?uuid=${encodeURIComponent(m[1])}&force=false`);
      log(`deploy ${m[1]}`);
      return send(res, 200, { ok: true, result: r });
    }
    if (p === '/api/sync' && req.method === 'GET') return send(res, 200, syncState);
    if (p === '/api/sync' && req.method === 'PUT') {
      const b = await readBody(req);
      if (typeof b.t !== 'number' || typeof b.data !== 'object' || b.data === null || Array.isArray(b.data)) return send(res, 400, { error: 'verwacht {t:number, data:object}' });
      if (b.t < syncState.t && !b.force) return send(res, 409, { error: 'server heeft nieuwere data', t: syncState.t });
      syncState = { t: b.t, data: b.data };
      await saveSync();
      return send(res, 200, { ok: true, t: syncState.t });
    }
    if (p === '/api/notify/test' && req.method === 'POST') {
      if (!cfg.ntfy) return send(res, 404, { error: 'ntfy niet ingesteld (NTFY_URL)' });
      await ntfy('Netwurker test', 'Meldingen werken. Groeten van je dashboard.', { tags: ['wave'] });
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'onbekend endpoint' });
  } catch (e) {
    log('fout', p, e.message);
    return send(res, e.status && e.status < 500 ? e.status : 502, { error: e.message });
  }
});

await loadSync();
server.listen(PORT, () => {
  log(`netwurker-api ${VERSION} luistert op :${PORT} · proxmox ${!!cfg.pve} · pbs ${!!cfg.pbs} · coolify ${!!cfg.coolify} · ntfy ${!!cfg.ntfy} · power ${cfg.power}`);
  const tick = () => monitor().catch(e => log('monitor:', e.message)).finally(() => setTimeout(tick, cfg.interval * 1000));
  setTimeout(tick, 5000);
});
process.on('unhandledRejection', e => log('onverwachte fout:', e?.message || e));
process.on('uncaughtException', e => log('onverwachte fout:', e?.message || e));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { log('stoppen'); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
