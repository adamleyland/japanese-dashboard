import test from 'node:test';
import assert from 'node:assert/strict';
import { playReading, preloadReading, stopReading, readingIsPlaying } from '../lib/kaitenPronunciation.mjs';

test('Kaiten pronunciation preloads once, interrupts replay, and drops cancelled requests', async t => {
  const sources = [];
  const fallback = [];
  class AudioContext {
    decodeAudioData(data) { return data; }
    createBufferSource() {
      return {
        connect() {},
        start() { sources.push(this); },
        stop() { this.stopped = true; this.onended(); },
      };
    }
  }
  const prior = globalThis.window;
  globalThis.window = {
    AudioContext,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speak(voice) { fallback.push(voice); }, cancel() {} },
  };
  t.after(() => {
    stopReading();
    if (prior === undefined) delete globalThis.window;
    else globalThis.window = prior;
  });
  let resolveSlow;
  const slow = new Promise(resolve => { resolveSlow = resolve; });
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/index.json')) return Response.json({みず:'a', ゆうしょく:'b'});
    if (url.endsWith('/b.mp3')) return slow;
    assert.ok(url.endsWith('/a.mp3'));
    return new Response('sample');
  });
  assert.equal(readingIsPlaying(), false);
  await Promise.all([preloadReading('みず'),playReading('みず',true)]);
  assert.equal(fetch.mock.callCount(),2);
  assert.equal(readingIsPlaying(),true);
  await playReading('みず');
  assert.equal(fetch.mock.callCount(),2);
  assert.equal(sources.length,2);
  assert.equal(sources[0].stopped,true);
  const late = playReading('ゆうしょく',true);
  stopReading();
  resolveSlow(new Response('slow'));
  await late;
  assert.equal(sources[1].stopped,true);
  assert.equal(sources.length,2);
  await playReading('あだむ');
  assert.equal(fallback[0].lang,'ja-JP');
  assert.equal(fallback[0].text,'あだむ');
  assert.equal(fetch.mock.callCount(),3);
});
