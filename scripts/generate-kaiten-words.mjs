import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { KAITEN_VOCAB, sanitizeKaitenWordEntry } from '../data/kaitenVocab.js';

// Run with AivisSpeech (コハク, ノーマル) on localhost and FFmpeg on PATH.
// node scripts/generate-kaiten-words.mjs [port ...] resumes a partial run.
const dir = 'public/audio/kaiten/words';
fs.mkdirSync(dir, { recursive: true });
const dict = JSON.parse(fs.readFileSync('public/data/kaiten-dict.json', 'utf8'));
const entries = [...KAITEN_VOCAB, ...dict.map(([tier, word, reading, meaning]) => ({tier, word, reading, meaning}))];
const readings = [...new Set(entries.map(sanitizeKaitenWordEntry).filter(Boolean).map(e => e.reading))].sort();
const index = Object.fromEntries(readings.map(r => [r, createHash('sha256').update(r).digest('hex').slice(0,16)]));
if (new Set(Object.values(index)).size !== readings.length) throw Error('Duplicate clip ID');
const queue = readings.filter(r => !fs.existsSync(dir + '/' + index[r] + '.mp3'));
console.log(queue.length, 'pending of', readings.length);
function encode(wav) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-loglevel','error','-i','pipe:0','-ac','1','-ar','24000','-c:a','libmp3lame','-b:a','64k','-f','mp3','pipe:1'], { windowsHide:true });
    const chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stderr.pipe(process.stderr);
    child.on('error', reject);
    child.on('close', code => code ? reject(new Error('ffmpeg ' + code)) : resolve(Buffer.concat(chunks)));
    child.stdin.end(wav);
  });
}
async function worker(port) {
  const url = 'http://127.0.0.1:' + Number(port) + '/';
  const speaker = 1878365376;
  while (queue.length) {
    const text = queue.pop();
    try {
      const query = await fetch(url+'audio_query?speaker='+speaker+'&text='+encodeURIComponent(text), {method:'POST'});
      if (!query.ok) throw Error(query.status);
      const q = await query.json();
      const res = await fetch(url+'synthesis?speaker='+speaker, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          ...q,
          speedScale: 1.05,
          prePhonemeLength: 0.02,
          postPhonemeLength: 0.06,
          outputSamplingRate: 24000,
        }),
      });
      if (!res.ok) throw Error(res.status);
      const data = await encode(Buffer.from(await res.arrayBuffer()));
      if (data.length < 1000) throw Error('Empty clip');
      fs.writeFileSync(dir+'/'+index[text]+'.mp3', data);
      if (!(queue.length % 100)) console.log(queue.length,'left');
    } catch (err) {
      console.error(text, err.message);
      process.exitCode = 1;
      if (err.message.includes('spawn') || err.message.includes('fetch')) return;
    }
  }
}
const ports = process.argv.slice(2);
await Promise.all((ports.length ? ports : [10101]).map(worker));
if (!process.exitCode) fs.writeFileSync(dir+'/index.json', JSON.stringify(index)+'\n');
