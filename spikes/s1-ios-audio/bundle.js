/* global window, document, navigator, MediaMetadata, Blob, URL, fetch */
const PARTS_META = [
  { chapterNo: 1, title: 'Chương 1: Khởi đầu (mẫu)', url: './part1.mp3' },
  { chapterNo: 2, title: 'Chương 2: Ranh giới (mẫu)', url: './part2.mp3' },
  { chapterNo: 3, title: 'Chương 3: Kết gói (mẫu)', url: './part3.mp3' },
];

const player = document.getElementById('player');
const chapterLabel = document.getElementById('chapter-label');
const timeLabel = document.getElementById('time-label');
const logEl = document.getElementById('log');
const btnLoad = document.getElementById('btn-load');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');

let timeline = [];
let currentChapterNo = 0;
let objectUrl = null;

function log(msg) {
  const ts = new Date().toLocaleTimeString('vi-VN');
  logEl.textContent = `[${ts}] ${msg}\n` + logEl.textContent;
}

function formatSec(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function chapterAt(t) {
  for (let i = timeline.length - 1; i >= 0; i--) {
    if (t >= timeline[i].startSec - 0.05) return timeline[i];
  }
  return timeline[0];
}

function updateMediaSession(part) {
  if (!('mediaSession' in navigator) || !part) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: part.title,
    artist: 'NovelVerse S1 Spike',
    album: 'Gói phiên nghe (3 chương)',
  });
}

function jumpChapter(delta) {
  if (!timeline.length) return;
  const idx = timeline.findIndex((p) => p.chapterNo === currentChapterNo);
  const nextIdx = Math.max(0, Math.min(timeline.length - 1, idx + delta));
  const target = timeline[nextIdx];
  if (!target) return;
  player.currentTime = target.startSec + 0.05;
  log(`Chuyển tới ${target.title} (${target.startSec.toFixed(1)}s)`);
}

btnLoad.addEventListener('click', async () => {
  try {
    btnLoad.disabled = true;
    log('Đang tải 3 MP3 mẫu...');
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const blobs = [];
    timeline = [];
    let cursor = 0;

    for (const meta of PARTS_META) {
      const res = await fetch(meta.url);
      if (!res.ok) throw new Error(`HTTP ${res.status} cho ${meta.url}`);
      const buf = await res.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(buf.slice(0));
      timeline.push({ ...meta, startSec: cursor, durationSec: decoded.duration });
      cursor += decoded.duration;
      blobs.push(new Blob([buf], { type: 'audio/mpeg' }));
    }
    await audioCtx.close();

    if (objectUrl) URL.revokeObjectURL(objectUrl);
    const bundleBlob = new Blob(blobs, { type: 'audio/mpeg' });
    objectUrl = URL.createObjectURL(bundleBlob);
    player.src = objectUrl;
    currentChapterNo = timeline[0].chapterNo;
    chapterLabel.textContent = timeline[0].title;
    updateMediaSession(timeline[0]);
    btnPrev.disabled = false;
    btnNext.disabled = false;
    log(`Đã ghép xong ${timeline.length} chương, tổng ${formatSec(cursor)}. Bấm Play để thử.`);
  } catch (err) {
    log(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    btnLoad.disabled = false;
  }
});

btnPrev.addEventListener('click', () => jumpChapter(-1));
btnNext.addEventListener('click', () => jumpChapter(1));

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('previoustrack', () => jumpChapter(-1));
  navigator.mediaSession.setActionHandler('nexttrack', () => jumpChapter(1));
}

player.addEventListener('timeupdate', () => {
  const part = chapterAt(player.currentTime);
  if (!part) return;
  if (part.chapterNo !== currentChapterNo) {
    currentChapterNo = part.chapterNo;
    chapterLabel.textContent = part.title;
    updateMediaSession(part);
    log(`Qua ranh giới → ${part.title}`);
  }
  const total = timeline.at(-1) ? timeline.at(-1).startSec + timeline.at(-1).durationSec : 0;
  timeLabel.textContent = `${formatSec(player.currentTime)} / ${formatSec(total)}`;
});

player.addEventListener('ended', () => {
  log('Hết gói phiên nghe.');
});
