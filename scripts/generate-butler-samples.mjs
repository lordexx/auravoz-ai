import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { BUTLER_PERSONAS } from '../public/src/butlerVoicesCatalog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'audio', 'butler');
fs.mkdirSync(OUT_DIR, { recursive: true });

async function synthToBuffer(voice, text, pitch, rate) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, { pitch, rate });

  const chunks = [];
  await new Promise((resolve, reject) => {
    audioStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    audioStream.on('end', resolve);
    audioStream.on('error', reject);
  });
  tts.close();
  return Buffer.concat(chunks);
}

for (const key of ['jarvis_alvaro', 'alfred_jorge', 'alonso_exec', 'gonzalo_gentleman']) {
  const p = BUTLER_PERSONAS[key];
  console.log(`Generating studio neural voice sample: ${p.id} (${p.edgeVoice})...`);
  const buf = await synthToBuffer(p.edgeVoice, p.sampleText, p.pitchHz, p.ratePct);
  const filePath = path.join(OUT_DIR, `${p.id}.mp3`);
  fs.writeFileSync(filePath, buf);
  console.log(` -> Saved ${filePath} (${buf.length} bytes)`);
}

process.exit(0);
