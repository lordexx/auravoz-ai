import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { BUTLER_PERSONAS, DEFAULT_BUTLER_ID } from '../public/src/butlerVoicesCatalog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const RELEASES_DIR = path.join(ROOT_DIR, 'releases');
const PORT = Number(process.env.PORT || 4173);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.apk': 'application/vnd.android.package-archive',
  '.ico': 'image/x-icon'
};

// Caché LRU en memoria para respuestas Neural HD ultrarrápidas (<15ms en frases repetidas)
const ttsAudioCache = new Map();

async function synthesizeButlerMp3(personaId, text, extraPitchOffset = 0) {
  const persona = BUTLER_PERSONAS[personaId] || BUTLER_PERSONAS[DEFAULT_BUTLER_ID];
  const parsedHz = parseInt(persona.pitchHz, 10);
  const baseHz = Number.isFinite(parsedHz) ? parsedHz : 0;
  const finalHz = baseHz + extraPitchOffset;
  const finalPitch = `${finalHz >= 0 ? `+${finalHz}` : finalHz}Hz`;
  const cacheKey = `${persona.edgeVoice}|${finalPitch}|${persona.ratePct}|${text}`;

  if (ttsAudioCache.has(cacheKey)) {
    return ttsAudioCache.get(cacheKey);
  }

  const tts = new MsEdgeTTS();
  await tts.setMetadata(persona.edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, {
    pitch: finalPitch,
    rate: persona.ratePct
  });

  const chunks = [];
  await new Promise((resolve, reject) => {
    audioStream.on('data', (c) => chunks.push(Buffer.from(c)));
    audioStream.on('end', resolve);
    audioStream.on('error', reject);
  });
  tts.close();

  const mp3Buffer = Buffer.concat(chunks);
  if (ttsAudioCache.size > 80) {
    const oldest = ttsAudioCache.keys().next().value;
    ttsAudioCache.delete(oldest);
  }
  ttsAudioCache.set(cacheKey, mp3Buffer);
  return mp3Buffer;
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const cleanUrl = parsedUrl.pathname;

  // Endpoint en tiempo real de Voz Humana Neural HD de Mayordomo
  if (cleanUrl === '/api/neural-tts') {
    const persona = parsedUrl.searchParams.get('persona') || DEFAULT_BUTLER_ID;
    const text = (parsedUrl.searchParams.get('text') || '').trim().slice(0, 900);
    const offset = Number(parsedUrl.searchParams.get('offset') || 0);

    if (!text) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing text' }));
      return;
    }

    try {
      const mp3 = await synthesizeButlerMp3(persona, text, offset);
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': mp3.length,
        'Cache-Control': 'public, max-age=3600'
      });
      res.end(mp3);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (cleanUrl === '/download/AuraVoz-AI.apk') {
    const apkPath = path.join(RELEASES_DIR, 'AuraVoz-AI.apk');
    if (fs.existsSync(apkPath)) {
      const stat = fs.statSync(apkPath);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="AuraVoz-AI.apk"',
        'Content-Length': stat.size
      });
      fs.createReadStream(apkPath).pipe(res);
      return;
    }
  }

  const relativePath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const safePath = path.normalize(path.join(PUBLIC_DIR, relativePath));

  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let targetPath = safePath;
  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Permissions-Policy', 'microphone=(self), autoplay=(self)');

  fs.createReadStream(targetPath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`AuraVoz AI Neural Butler Server running at http://localhost:${PORT}`);
});
