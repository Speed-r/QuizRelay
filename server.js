'use strict';
/**
 * Quiz-Relay: Teilnehmer schicken Kamerabilder (JPEG) hierher, das Quiz holt sie per
 * Server-Sent-Events ab. Keine Abhängigkeiten, nur Node.js (ab Version 14).
 *
 * Umgebungsvariablen:
 *   QUIZ_KEYS  Schlüssel, kommagetrennt (je Quiz-Runde einer), z.B. "meinGeheimerSchluessel"
 *   PORT       Standard 3000
 */
const http = require('http');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
const KEYS = (process.env.QUIZ_KEYS || process.env.QUIZ_KEY || '').split(',').map(s => s.trim()).filter(Boolean);
if (KEYS.length === 0) {
  console.error('Fehler: QUIZ_KEYS ist nicht gesetzt (mindestens ein Schlüssel nötig).');
  process.exit(1);
}

const MAX_FRAME = 600 * 1024;
const MAX_TOKENS = 60;

// Pro Schlüssel: Einstellungen, Tokens und angeschlossene Quiz-Programme
const raeume = new Map();
for (const k of KEYS) raeume.set(k, { fps: 12, breite: 320, qualitaet: 60, tokens: new Map(), clients: new Set() });
// Token -> { key, name, nr, zeit }
const tokenInfo = new Map();

/** Gibt den gültigen Schlüssel zurück (oder null). */
function schluesselPruefen(key) {
  if (!key) return null;
  const a = Buffer.from(key);
  for (const k of raeume.keys()) {
    const b = Buffer.from(k);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return k;
  }
  return null;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function seite(name, token, r) {
  return '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Quiz-Kamera</title>'
    + '<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;'
    + 'background:#14204a;color:#fff;font-family:system-ui,Arial,sans-serif;text-align:center;padding:16px;box-sizing:border-box}'
    + 'video{width:min(90vw,480px);border-radius:16px;background:#000;transform:scaleX(-1)}'
    + 'button{margin-top:16px;padding:12px 28px;font-size:18px;border:0;border-radius:24px;background:#6d3fd0;color:#fff;cursor:pointer}'
    + '#s{margin-top:14px;color:#e8ba46;font-weight:bold}</style></head><body>'
    + '<h2>Quiz &ndash; ' + esc(name) + '</h2><video id="v" autoplay playsinline muted></video>'
    + '<button id="b">Kamera starten</button><div id="s"></div><script>'
    + 'const T="' + token + '",v=document.getElementById("v"),s=document.getElementById("s"),b=document.getElementById("b");'
    + 'const FPS=' + r.fps + ',W=' + r.breite + ',Q=' + (r.qualitaet / 100) + ';'
    + 'const c=document.createElement("canvas");let laeuft=false,flug=0,nr=0;'
    + 'async function bild(){if(flug>=2||v.readyState<2)return;flug++;try{'
    + 'const h=Math.round(W*v.videoHeight/v.videoWidth)||Math.round(W*0.75);c.width=W;c.height=h;'
    + 'c.getContext("2d").drawImage(v,0,0,W,h);'
    + 'const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",Q));'
    + 'const r=await fetch("/frame/"+T+"?n="+(++nr),{method:"POST",body:blob});'
    + 's.textContent=r.ok?"Kamera läuft – Fenster bitte offen lassen.":"Verbindung zum Quiz gestört …";'
    + '}catch(e){s.textContent="Verbindung zum Quiz gestört …";}finally{flug--;}}'
    + 'async function start(){try{const st=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},facingMode:"user",frameRate:{ideal:30}},audio:false});'
    + 'v.srcObject=st;b.style.display="none";await v.play();if(!laeuft){laeuft=true;setInterval(bild,Math.round(1000/FPS));}}'
    + 'catch(e){s.textContent="Kamera nicht verfügbar: "+e.message+((location.protocol!=="https:"&&location.hostname!=="localhost")?" (Die Seite muss über https geöffnet werden.)":"");}}'
    + 'b.onclick=start;start();</script></body></html>';
}

function text(res, code, body, typ) {
  res.writeHead(code, { 'Content-Type': typ || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function lesen(req, max, cb) {
  const teile = [];
  let n = 0, zuGross = false;
  req.on('data', d => {
    n += d.length;
    if (n > max) { zuGross = true; return; }
    teile.push(d);
  });
  req.on('end', () => cb(zuGross ? null : Buffer.concat(teile)));
  req.on('error', () => cb(null));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const pfad = u.pathname;

  // ---- Teilnehmerseite ----
  if (req.method === 'GET' && pfad.startsWith('/cam/')) {
    const token = pfad.slice(5);
    const info = tokenInfo.get(token);
    if (!info) return text(res, 404, 'Link ungültig oder das Quiz ist noch nicht gestartet.');
    return text(res, 200, seite(info.name, token, raeume.get(info.key)), 'text/html; charset=utf-8');
  }

  // ---- Bild vom Teilnehmer ----
  if (req.method === 'POST' && pfad.startsWith('/frame/')) {
    const token = pfad.slice(7);
    const info = tokenInfo.get(token);
    if (!info) return text(res, 404, 'x');
    return lesen(req, MAX_FRAME, buf => {
      if (!buf || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) { res.writeHead(400); return res.end(); }
      const nr = parseInt(u.searchParams.get('n') || '0', 10) || 0;
      const jetzt = Date.now();
      if (nr && info.nr > nr && info.nr - nr < 1000 && jetzt - info.zeit < 2000) { res.writeHead(204); return res.end(); }
      info.nr = nr; info.zeit = jetzt;
      const raum = raeume.get(info.key);
      const zeile = 'data: ' + token + ' ' + nr + ' ' + buf.toString('base64') + '\n\n';
      for (const c of raum.clients) c.write(zeile);
      res.writeHead(204);
      res.end();
    });
  }

  // ---- Quiz-Programm: Tokens und Einstellungen anmelden ----
  if (req.method === 'PUT' && pfad === '/api/register') {
    const key = schluesselPruefen(u.searchParams.get('key'));
    if (!key) return text(res, 403, 'Schlüssel falsch.');
    const raum = raeume.get(key);
    return lesen(req, 64 * 1024, buf => {
      if (!buf) return text(res, 413, 'zu groß');
      const zeilen = buf.toString('utf8').split('\n').map(z => z.replace(/\r$/, '')).filter(z => z.length);
      const kopf = (zeilen.shift() || '').split(' ').map(x => parseInt(x, 10));
      if (kopf[0] >= 1 && kopf[0] <= 30) raum.fps = kopf[0];
      if (kopf[1] >= 160 && kopf[1] <= 640) raum.breite = kopf[1];
      if (kopf[2] >= 20 && kopf[2] <= 95) raum.qualitaet = kopf[2];
      const neu = new Map();
      for (const z of zeilen.slice(0, MAX_TOKENS)) {
        const i = z.indexOf('\t');
        if (i < 1) continue;
        const token = z.slice(0, i), name = z.slice(i + 1);
        if (!/^[a-z0-9]{6,32}$/.test(token)) continue;
        // ein Token gehört nur zu einem Raum
        const alt = tokenInfo.get(token);
        if (alt && alt.key !== key) continue;
        neu.set(token, name);
      }
      for (const t of raum.tokens.keys()) if (!neu.has(t)) tokenInfo.delete(t);
      for (const [t, name] of neu) {
        const alt = tokenInfo.get(t);
        tokenInfo.set(t, { key, name, nr: alt ? alt.nr : 0, zeit: alt ? alt.zeit : 0 });
      }
      raum.tokens = neu;
      res.writeHead(204);
      res.end();
    });
  }

  // ---- Quiz-Programm: Bilder als Event-Strom empfangen ----
  if (req.method === 'GET' && pfad === '/api/strom') {
    const key = schluesselPruefen(u.searchParams.get('key'));
    if (!key) return text(res, 403, 'Schlüssel falsch.');
    const raum = raeume.get(key);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'Connection': 'keep-alive'
    });
    res.write(': verbunden\n\n');
    raum.clients.add(res);
    const hb = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(hb); raum.clients.delete(res); });
    return;
  }

  if (pfad === '/' || pfad === '/health') return text(res, 200, 'Quiz-Relay läuft.');
  text(res, 404, 'Nicht gefunden.');
});

server.keepAliveTimeout = 65000;
server.listen(PORT, () => console.log('Quiz-Relay läuft auf Port ' + PORT + ' (' + KEYS.length + ' Schlüssel)'));
