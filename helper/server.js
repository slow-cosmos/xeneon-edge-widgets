// Xeneon Edge 위젯 도우미 (Node.js 18+, 외부 패키지 없음)
// 위젯은 브라우저처럼 동작해서 Steam/Riot API를 직접 부를 수 없어요(CORS, API 키 노출).
// 이 프로그램이 PC 안(localhost)에서 대신 불러와 위젯에 전달해요.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const CACHE_DIR = path.join(DIR, 'cache');
if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR);

function readConfig() {
  // 처음 실행이면 config.example.json 을 복사해서 config.json 을 만들어요
  const cfgPath = path.join(DIR, 'config.json');
  if (!fs.existsSync(cfgPath) && fs.existsSync(path.join(DIR, 'config.example.json'))) fs.copyFileSync(path.join(DIR, 'config.example.json'), cfgPath);
  const raw = fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}
let CFG;
try { CFG = readConfig(); } catch (e) {
  console.error('[오류] config.json을 읽을 수 없어요: ' + e.message);
  process.exit(1);
}
const PORT = CFG.port || 8765;
const riotCfg = CFG.riot || {};
const steamCfg = CFG.steam || {};
const ytCfg = CFG.ytmusic || {};

// 테스트용: EDGE_MOCK=http://localhost:9999 이면 모든 외부 주소를 목업 서버로 돌려요.
const MOCK = process.env.EDGE_MOCK;
const B = MOCK ? {
  steam: MOCK + '/steam', steamCdn: MOCK + '/steamcdn',
  riotRegion: MOCK + '/riot', riotPlatform: MOCK + '/riot',
  ddragon: MOCK + '/ddragon', cdragon: MOCK + '/cdragon',
  lrclib: MOCK + '/lrclib', pear: MOCK + '/pear',
  cdragonRoot: MOCK + '/cdragon', steamStore: MOCK + '/steamstore', steamMedia: MOCK + '/steammedia', steamCdnOld: MOCK + '/steamcdnold', ytm: MOCK + '/ytm', netease: MOCK + '/netease',
  nxAccounts: MOCK + '/nxacc', nxApi: MOCK + '/nxapi', steamAssets: MOCK + '/steamassets',
} : {
  steam: 'https://api.steampowered.com',
  steamCdn: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps',
  riotRegion: `https://${riotCfg.region || 'asia'}.api.riotgames.com`,
  riotPlatform: `https://${riotCfg.platform || 'kr'}.api.riotgames.com`,
  ddragon: 'https://ddragon.leagueoflegends.com',
  cdragon: 'https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem',
  lrclib: 'https://lrclib.net',
  pear: `http://localhost:${ytCfg.port || 26538}`,
  cdragonRoot: 'https://raw.communitydragon.org/latest/plugins',
  steamStore: 'https://store.steampowered.com',
  steamMedia: 'https://media.steampowered.com/steamcommunity/public/images/apps',
  steamCdnOld: 'https://cdn.cloudflare.steamstatic.com/steam/apps',
  ytm: 'https://music.youtube.com',
  netease: 'https://music.163.com',
  steamAssets: 'https://shared.akamai.steamstatic.com/store_item_assets',
  nxAccounts: 'https://accounts.nintendo.com',
  nxApi: 'https://app-api.znej.nintendo.com',
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => Date.now();
const LOG_FILE = path.join(CACHE_DIR, 'helper.log');
function log(...a) {
  const line = new Date().toLocaleString('ko-KR') + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
  console.log(line);
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 512 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {}
}
function isPlaceholder(v) { return !v || /여기에|YOUR|xxxx/i.test(String(v)); }

class HttpError extends Error { constructor(status, msg) { super(msg || ('HTTP ' + status)); this.status = status; } }

async function getJSON(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || 15000);
  try {
    const res = await fetch(url, { method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body, signal: ctrl.signal });
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) { const e = new HttpError(res.status, text.slice(0, 200)); e.retryAfter = +res.headers.get('retry-after') || 0; throw e; }
    return text ? JSON.parse(text) : null;
  } finally { clearTimeout(t); }
}

function loadJSONFile(name, def) {
  try { return JSON.parse(fs.readFileSync(path.join(CACHE_DIR, name), 'utf8')); } catch { return def; }
}
function saveJSONFile(name, data) {
  try { fs.writeFileSync(path.join(CACHE_DIR, name), JSON.stringify(data)); } catch (e) { log('캐시 저장 실패', e.message); }
}

/* ============================== STEAM ============================== */
let steamCache = { at: 0, data: null };
async function steamSummary() {
  if (isPlaceholder(steamCfg.apiKey) || isPlaceholder(steamCfg.steamId)) throw new HttpError(400, 'config.json에 Steam API 키와 SteamID64를 넣어주세요.');
  const ttl = (steamCfg.refreshMinutes || 5) * 60000;
  if (steamCache.data && now() - steamCache.at < ttl) return steamCache.data;
  const k = encodeURIComponent(steamCfg.apiKey), id = encodeURIComponent(steamCfg.steamId);
  let ps, og;
  try {
    [ps, og] = await Promise.all([
      getJSON(`${B.steam}/ISteamUser/GetPlayerSummaries/v2/?key=${k}&steamids=${id}`),
      getJSON(`${B.steam}/IPlayerService/GetOwnedGames/v1/?key=${k}&steamid=${id}&include_appinfo=1&include_played_free_games=1&format=json`),
    ]);
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw new HttpError(e.status, 'Steam API 키가 올바르지 않아요.');
    throw e;
  }
  const p = (ps && ps.response && ps.response.players && ps.response.players[0]) || {};
  const r = (og && og.response) || {};
  const games = (r.games || []).map(g => ({
    appid: g.appid, name: g.name || ('App ' + g.appid),
    total: (g.playtime_forever || 0) / 60, recent: (g.playtime_2weeks || 0) / 60,
    imgs: steamImages(g),
  }));
  const round1 = x => Math.round(x * 10) / 10;
  const data = {
    ok: true,
    name: p.personaname || '', avatar: p.avatarfull || p.avatarmedium || '',
    privateGames: !r.games,
    gameCount: r.game_count || games.length,
    totalHours: Math.round(games.reduce((s, g) => s + g.total, 0)),
    recentHours: round1(games.reduce((s, g) => s + g.recent, 0)),
    recent: games.filter(g => g.recent > 0).sort((a, b) => b.recent - a.recent).map(g => ({ ...g, total: Math.round(g.total), recent: round1(g.recent) })),
    top: games.filter(g => g.total > 0).sort((a, b) => b.total - a.total).slice(0, 30).map(g => ({ ...g, total: Math.round(g.total), recent: round1(g.recent) })),
    updatedAt: now(),
  };
  steamCache = { at: now(), data };
  fetchSteamHeaders([...data.top, ...data.recent].map(g => g.appid));
  return data;
}

// 게임 이미지: 스토어에 등록된 정확한 주소(header_image)를 한 번 조회해서 저장해둬요.
let steamImgStore = loadJSONFile('steam-images.json', {});
function steamImages(g) {
  const known = steamImgStore[g.appid];
  return [
    known && known.url,
    `${B.steamCdn}/${g.appid}/header.jpg`,
    `${B.steamCdnOld}/${g.appid}/header.jpg`,
    `${B.steamCdnOld}/${g.appid}/capsule_184x69.jpg`,
    g.img_icon_url ? `${B.steamMedia}/${g.appid}/${g.img_icon_url}.jpg` : null,
  ].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
}
let steamHeaderBusy = false;
async function fetchSteamHeaders(appids) {
  if (steamHeaderBusy) return;
  steamHeaderBusy = true;
  try {
    for (const id of appids) {
      const k = steamImgStore[id];
      if (k && (k.url || now() - k.at < 7 * 86400000)) continue;
      try {
        const j = await getJSON(`${B.steamStore}/api/appdetails?appids=${id}&filters=basic`, { timeout: 8000 });
        const d = j && j[id] && j[id].success && j[id].data;
        steamImgStore[id] = { url: (d && (d.header_image || d.capsule_image)) || null, at: now() };
      } catch (e) { steamImgStore[id] = { url: null, at: now() }; }
      await sleep(400);
    }
    saveJSONFile('steam-images.json', steamImgStore);
    steamCache.at = 0; // 다음 요청 때 새 이미지 주소 반영
  } finally { steamHeaderBusy = false; }
}

/* ============================== RIOT ============================== */
// 개발용 키 한도: 1초 20회, 2분 100회. 여유 있게 1초 15회, 2분 90회로 제한.
const riotCalls = [];
let essentialWaiting = 0;
async function riotSlot(essential) {
  if (essential) essentialWaiting++;
  try {
    for (;;) {
      const t = now();
      while (riotCalls.length && t - riotCalls[0] > 120000) riotCalls.shift();
      const lastSec = riotCalls.filter(x => t - x < 1000).length;
      const limit2m = riotCfg.limitPer2Min || 90;
      if (!essential && essentialWaiting > 0) { await sleep(200); continue; }
      if (riotCalls.length < limit2m && lastSec < 15) { riotCalls.push(t); return; }
      await sleep(riotCalls.length >= limit2m ? Math.max(250, 120000 - (t - riotCalls[0]) + 50) : 200);
    }
  } finally { if (essential) essentialWaiting--; }
}
async function riot(url, essential = true) {
  if (isPlaceholder(riotCfg.apiKey)) throw new HttpError(400, 'config.json에 Riot API 키를 넣어주세요.');
  for (let attempt = 0; attempt < 3; attempt++) {
    await riotSlot(essential);
    try {
      return await getJSON(url, { headers: { 'X-Riot-Token': riotCfg.apiKey } });
    } catch (e) {
      if (e.status === 429) { await sleep((e.retryAfter || 5) * 1000); continue; }
      if (e.status === 400 && /decrypting/i.test(e.message || '')) { account = null; throw new HttpError(503, 'API 키가 바뀌어서 계정 정보를 다시 받는 중이에요. 잠시 후 자동으로 다시 시도해요.'); }
      if (e.status === 401 || e.status === 403) throw new HttpError(e.status, 'Riot API 키가 만료됐거나 올바르지 않아요. (개발용 키는 24시간마다 다시 받아야 해요)');
      throw e;
    }
  }
  throw new HttpError(429, 'Riot API 호출 한도를 넘었어요. 잠시 후 다시 시도할게요.');
}

let dd = { at: 0, v: null, champs: {} };
async function ddragon() {
  if (dd.v && now() - dd.at < 6 * 3600000) return dd;
  const versions = await getJSON(`${B.ddragon}/api/versions.json`);
  const v = versions[0];
  const cj = await getJSON(`${B.ddragon}/cdn/${v}/data/ko_KR/champion.json`);
  const champs = {};
  for (const c of Object.values(cj.data)) champs[c.key] = { id: c.id, name: c.name };
  dd = { at: now(), v, champs };
  return dd;
}
const champInfo = (d, champId, champName) => {
  const c = d.champs[String(champId)] || { id: champName, name: champName };
  return { name: c.name, img: `${B.ddragon}/cdn/${d.v}/img/champion/${c.id}.png` };
};

const QUEUES = { 420: '솔로랭크', 440: '자유랭크', 400: '일반', 430: '일반', 490: '빠른 대전', 480: '신속 대전', 450: '칼바람', 1700: '아레나', 1710: '아레나', 900: 'URF', 1900: 'URF', 1300: '돌격 넥서스', 0: '사용자 설정' };
const queueLabel = q => QUEUES[q] || '기타';
const FILTER = { all: null, solo: 420, flex: 440 };

let account = loadJSONFile('lol-account.json', null);
async function lolAccount() {
  const key = `${riotCfg.gameName}#${riotCfg.tagLine}`;
  // PUUID는 API 키(앱)마다 다르게 암호화돼요 → 키가 바뀌면 다시 받아요
  const kf = require('crypto').createHash('sha1').update(String(riotCfg.apiKey || '')).digest('hex').slice(0, 10);
  if (account && account.key === key && account.kf === kf && account.puuid) return account;
  if (isPlaceholder(riotCfg.gameName) || isPlaceholder(riotCfg.tagLine)) throw new HttpError(400, 'config.json에 Riot ID(닉네임과 태그)를 넣어주세요.');
  try {
    const a = await riot(`${B.riotRegion}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(riotCfg.gameName)}/${encodeURIComponent(riotCfg.tagLine)}`);
    account = { key, kf, puuid: a.puuid, gameName: a.gameName, tagLine: a.tagLine };
  } catch (e) {
    if (e.status === 404) throw new HttpError(404, `Riot ID "${key}"를 찾을 수 없어요.`);
    throw e;
  }
  saveJSONFile('lol-account.json', account);
  return account;
}

let matchStore = loadJSONFile('lol-matches.json', { puuid: null, matches: {} });
let storeDirty = false;
function compactMatch(m, puuid) {
  const i = m.info, p = i.participants.find(x => x.puuid === puuid);
  if (!p) return null;
  let dur = i.gameDuration || 0;
  if (!i.gameEndTimestamp && dur > 100000) dur = Math.round(dur / 1000); // 옛 형식(ms)
  return {
    id: m.metadata.matchId, q: i.queueId, start: i.gameStartTimestamp || i.gameCreation,
    end: i.gameEndTimestamp || ((i.gameStartTimestamp || i.gameCreation) + dur * 1000),
    dur, win: !!p.win, remake: !!p.gameEndedInEarlySurrender,
    champId: p.championId, champName: p.championName,
    k: p.kills, d: p.deaths, a: p.assists,
    cs: (p.totalMinionsKilled || 0) + (p.neutralMinionsKilled || 0),
    items: [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5, p.item6],
  };
}
async function getMatch(id, puuid, essential) {
  if (matchStore.matches[id]) return matchStore.matches[id];
  const m = await riot(`${B.riotRegion}/lol/match/v5/matches/${id}`, essential);
  const c = compactMatch(m, puuid);
  if (c) { matchStore.matches[id] = c; storeDirty = true; }
  return c;
}
setInterval(() => { if (storeDirty) { storeDirty = false; saveJSONFile('lol-matches.json', matchStore); } }, 10000);

function seasonStartMs() {
  const s = riotCfg.seasonStart || '2026-01-08';
  const t = Date.parse(s + 'T00:00:00+09:00');
  return isNaN(t) ? Date.parse('2026-01-08T00:00:00+09:00') : t;
}

// 이번 시즌 경기를 백그라운드에서 천천히 받아와요.
const season = { ids: [], done: 0, total: 0, syncing: false, lastSync: 0, error: null };
async function syncSeason() {
  if (season.syncing) return;
  season.syncing = true; season.error = null;
  try {
    const acc = await lolAccount();
    if (matchStore.puuid !== acc.puuid) { if (matchStore.key && matchStore.key !== acc.key) matchStore = { matches: {} }; matchStore.puuid = acc.puuid; matchStore.key = acc.key; storeDirty = true; }
    const startSec = Math.floor(seasonStartMs() / 1000);
    const ids = [];
    for (let start = 0; start < 5000; start += 100) {
      const page = await riot(`${B.riotRegion}/lol/match/v5/matches/by-puuid/${acc.puuid}/ids?startTime=${startSec}&start=${start}&count=100`, false);
      ids.push(...page);
      if (page.length < 100) break;
    }
    season.ids = ids; season.total = ids.length;
    season.done = ids.filter(id => matchStore.matches[id]).length;
    for (const id of ids) {
      if (matchStore.matches[id]) continue;
      try { await getMatch(id, acc.puuid, false); } catch (e) { if (e.status !== 404) throw e; }
      season.done++;
    }
    // 시즌 밖의 오래된 캐시는 정리
    const keep = new Set(ids);
    const s0 = seasonStartMs();
    for (const [id, m] of Object.entries(matchStore.matches)) if (!keep.has(id) && m.start < s0) { delete matchStore.matches[id]; storeDirty = true; }
    season.lastSync = now();
  } catch (e) { season.error = e.message; log('[롤] 시즌 동기화 오류:', e.message); }
  finally { season.syncing = false; }
}
setInterval(() => { if (now() - season.lastSync > 10 * 60000 && !isPlaceholder(riotCfg.apiKey)) syncSeason(); }, 30000);

function seasonStats(d) {
  const ms = season.ids.map(id => matchStore.matches[id]).filter(Boolean);
  const seconds = ms.reduce((s, m) => s + m.dur, 0);
  const by = {};
  for (const m of ms) {
    const c = by[m.champId] || (by[m.champId] = { champId: m.champId, champName: m.champName, seconds: 0, games: 0 });
    c.seconds += m.dur; c.games++;
  }
  const champs = Object.values(by).sort((a, b) => b.seconds - a.seconds).slice(0, 4)
    .map(c => ({ ...champInfo(d, c.champId, c.champName), hours: Math.round(c.seconds / 360) / 10, games: c.games }));
  return { seconds, games: ms.length, avgSec: ms.length ? Math.round(seconds / ms.length) : 0, champs, done: season.done, total: season.total, syncing: season.syncing || !season.lastSync, error: season.error };
}

const recentCache = {};
const lolSummaryCache = {};
async function lolSummary(filter) {
  const acc = await lolAccount();
  if (matchStore.puuid !== acc.puuid) { if (matchStore.key && matchStore.key !== acc.key) matchStore = { matches: {} }; matchStore.puuid = acc.puuid; matchStore.key = acc.key; storeDirty = true; }
  const d = await ddragon();
  const [sum, entries] = await Promise.all([
    riot(`${B.riotPlatform}/lol/summoner/v4/summoners/by-puuid/${acc.puuid}`),
    riot(`${B.riotPlatform}/lol/league/v4/entries/by-puuid/${acc.puuid}`),
  ]);
  const solo = (entries || []).find(e => e.queueType === 'RANKED_SOLO_5x5');
  const flex = (entries || []).find(e => e.queueType === 'RANKED_FLEX_SR');
  const e = filter === 'flex' ? (flex || solo) : (solo || flex);
  const rank = e ? { queue: e.queueType === 'RANKED_SOLO_5x5' ? '솔로랭크' : '자유랭크', tier: e.tier, division: e.rank, lp: e.leaguePoints, wins: e.wins, losses: e.losses, emblem: `${B.cdragon}/emblem-${String(e.tier).toLowerCase()}.png`, emblems: [
    `${B.cdragon}/emblem-${String(e.tier).toLowerCase()}.png`,
    `${B.cdragonRoot}/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/${String(e.tier).toLowerCase()}.svg`,
    `${B.cdragonRoot}/rcp-fe-lol-shared-components/global/default/${String(e.tier).toLowerCase()}.png`,
  ] } : null;

  const q = FILTER[filter] || null;
  const ck = filter || 'all';
  let ids;
  if (recentCache[ck] && now() - recentCache[ck].at < 60000) ids = recentCache[ck].ids;
  else {
    ids = await riot(`${B.riotRegion}/lol/match/v5/matches/by-puuid/${acc.puuid}/ids?start=0&count=20${q ? '&queue=' + q : ''}`);
    recentCache[ck] = { at: now(), ids };
  }
  const ms = [];
  for (const id of ids) { try { const m = await getMatch(id, acc.puuid, true); if (m) ms.push(m); } catch (err) { if (err.status !== 404) throw err; } }
  const valid = ms.slice(0, 10).filter(m => !m.remake);
  const w = valid.filter(m => m.win).length;
  const kills = valid.reduce((s, m) => s + m.k, 0), deaths = valid.reduce((s, m) => s + m.d, 0), assists = valid.reduce((s, m) => s + m.a, 0);
  const itemImg = id => id ? `${B.ddragon}/cdn/${d.v}/img/item/${id}.png` : null;

  return {
    ok: true,
    profile: { name: acc.gameName, tag: acc.tagLine, level: sum.summonerLevel, icon: `${B.ddragon}/cdn/${d.v}/img/profileicon/${sum.profileIconId}.png` },
    rank,
    last10: { games: valid.length, wins: w, losses: valid.length - w, kda: Math.round((kills + assists) / Math.max(1, deaths) * 100) / 100 },
    recent: ms.slice(0, 20).map(m => ({
      win: m.win, remake: m.remake, mins: Math.round(m.dur / 60), queue: queueLabel(m.q), endTs: m.end,
      ...champInfo(d, m.champId, m.champName),
      k: m.k, d: m.d, a: m.a, kda: Math.round((m.k + m.a) / Math.max(1, m.d) * 100) / 100,
      cs: m.cs, csPerMin: Math.round(m.cs / Math.max(1, m.dur / 60) * 10) / 10,
      items: m.items.map(itemImg),
    })),
    season: seasonStats(d),
    updatedAt: now(),
  };
}

/* ============================== YOUTUBE MUSIC (Pear Desktop) ============================== */
let pearToken = (loadJSONFile('pear-token.json', {}) || {}).token || ytCfg.token || null;
let authPromise = null;
async function pearAuth() {
  if (!authPromise) authPromise = (async () => {
    log('[유튜브 뮤직] 앱에 연결을 요청했어요. YouTube Music 앱에 뜨는 승인 창에서 허용을 눌러주세요.');
    const r = await getJSON(`${B.pear}/auth/xeneon-edge-widgets`, { method: 'POST', timeout: 90000 });
    pearToken = r && (r.accessToken || r.token);
    saveJSONFile('pear-token.json', { token: pearToken });
    return pearToken;
  })().finally(() => { authPromise = null; });
  return authPromise;
}
async function pearJSON(p, method, body) {
  const call = () => getJSON(`${B.pear}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(pearToken ? { Authorization: `Bearer ${pearToken}` } : {}) }, body: JSON.stringify(body), timeout: 5000 });
  try { return await call(); }
  catch (e) { if (e.status === 401 || e.status === 403) { await pearAuth(); return await call(); } throw e; }
}
async function pear(p, method = 'GET') {
  const call = () => getJSON(`${B.pear}${p}`, { method, headers: pearToken ? { Authorization: `Bearer ${pearToken}` } : {}, timeout: 5000 });
  try { return await call(); }
  catch (e) {
    if (e.status === 401 || e.status === 403) { await pearAuth(); return await call(); }
    if (e.name === 'AbortError' || e.cause || e.code === 'ECONNREFUSED' || /fetch failed/i.test(e.message)) throw new HttpError(503, 'YouTube Music 앱(Pear Desktop)이 꺼져 있거나 API Server 플러그인이 꺼져 있어요.');
    throw e;
  }
}
const txt = o => (o && (o.simpleText || (o.runs && o.runs.map(r => r.text).join('')))) || '';
function parseQueue(qd) {
  const items = (qd && (qd.items || (qd.queue && qd.queue.items))) || (Array.isArray(qd) ? qd : []);
  return items.map(it => {
    const r = it.playlistPanelVideoRenderer || (it.playlistPanelVideoWrapperRenderer && it.playlistPanelVideoWrapperRenderer.primaryRenderer && it.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer) || it;
    const thumbs = (r.thumbnail && r.thumbnail.thumbnails) || [];
    return {
      title: txt(r.title) || r.title || '', artist: txt(r.shortBylineText) || txt(r.longBylineText).split('•')[0].trim() || r.artist || '',
      len: txt(r.lengthText) || '', art: (thumbs[thumbs.length - 1] || {}).url || r.thumbnail || '', current: !!r.selected,
    };
  }).filter(x => x.title);
}
let queueCache = { vid: null, at: 0, list: [] };
let ytDiag = { vid: null, n: 0, at: 0 };
async function ytNow() {
  const s = await pear('/api/v1/song');
  if (!s || !(s.title || s.alternativeTitle)) return { ok: true, track: null, queue: [] };
  const track = {
    title: s.title || s.alternativeTitle, artist: s.artist || '', album: s.album || '',
    art: (s.imageSrc && ytArtAllowed.add(s.imageSrc), s.imageSrc || ''), duration: s.songDuration || 0, elapsed: s.elapsedSeconds, paused: !!s.isPaused, videoId: s.videoId || (s.title + '|' + s.artist),
  };
  // 진단: 앱이 알려주는 재생 위치를 곡마다 몇 번 기록
  if (ytDiag.vid !== track.videoId) ytDiag = { vid: track.videoId, n: 0, at: 0 };
  if (ytDiag.n < 6 && now() - ytDiag.at > 4000) {
    ytDiag.n++; ytDiag.at = now();
    log('[유튜브 뮤직 진단]', `${track.title} | 길이 ${track.duration}s | 앱이 알려준 위치 ${s.elapsedSeconds} | 일시정지 ${s.isPaused} | 필드: ${Object.keys(s).join(',')}`);
  }
  if (queueCache.vid !== track.videoId || now() - queueCache.at > 15000) {
    try {
      const list = parseQueue(await pear('/api/v1/queue'));
      let ci = list.findIndex(x => x.current);
      if (ci < 0) ci = list.findIndex(x => x.title === track.title);
      const withIdx = list.map((x, i) => ({ ...x, idx: i }));
      queueCache = { vid: track.videoId, at: now(), cur: ci, list: ci >= 0 ? withIdx.slice(Math.max(0, ci - 20), ci + 30).map(x => ({ ...x, current: x.idx === ci, prev: x.idx < ci })) : withIdx.slice(0, 30) };
    } catch (e) { queueCache = { vid: track.videoId, at: now(), list: [] }; }
  }
  return { ok: true, track, queue: queueCache.list };
}

const lyricsCache = new Map();

// YouTube Music 자체 가사 (앱과 같은 가사). 비공식 방식이라 바뀌면 LRCLIB로 넘어가요.
function findKey(o, key, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 40) return undefined;
  if (Object.prototype.hasOwnProperty.call(o, key)) return o[key];
  for (const v of Object.values(o)) { const r = findKey(v, key, depth + 1); if (r !== undefined) return r; }
  return undefined;
}
function findTabWith(o, bid, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 40) return null;
  if (o.tabRenderer && JSON.stringify(o.tabRenderer).includes(bid)) return o.tabRenderer;
  for (const v of Object.values(o)) { const r = findTabWith(v, bid, depth + 1); if (r) return r; }
  return null;
}
function findBrowseId(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 40) return null;
  if (typeof o.browseId === 'string' && o.browseId.startsWith('MPLYt')) return o.browseId;
  for (const v of Object.values(o)) { const r = findBrowseId(v, depth + 1); if (r) return r; }
  return null;
}
async function ytmPost(endpoint, body, mobile) {
  const client = mobile
    ? { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', androidSdkVersion: 30, hl: 'ko', gl: 'KR' }
    : { clientName: 'WEB_REMIX', clientVersion: '1.20251020.01.00', hl: 'ko', gl: 'KR' };
  return getJSON(`${B.ytm}/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST', timeout: 10000,
    headers: {
      'Content-Type': 'application/json', 'Origin': 'https://music.youtube.com', 'X-Goog-Api-Format-Version': '1',
      'User-Agent': mobile ? 'com.google.android.apps.youtube.music/7.21.50 (Linux; U; Android 11) gzip' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    },
    body: JSON.stringify({ context: { client }, ...body }),
  });
}
async function ytmLyrics(videoId) {
  if (!videoId || videoId.includes('|')) return null;
  const nx = await ytmPost('next', { videoId, isAudioOnly: true }, false);
  const bid = findBrowseId(nx);
  if (!bid) { log('[가사] YT Music: 이 곡은 가사 탭이 없어요', videoId); return null; }
  // 가사 탭이 회색(비활성)이면 YouTube Music에도 가사가 없는 곡이에요
  const tab = findTabWith(nx, bid);
  if (tab && (tab.unselectable || tab.unselectableReason)) { log('[가사] YT Music: 이 곡은 YouTube Music에도 가사가 없어요', videoId); return null; }
  let lastWeb = null, lastMobile = null;
  try {
    const r = await ytmPost('browse', { browseId: bid }, true);
    lastMobile = r;
    const t = findKey(r, 'timedLyricsData');
    if (Array.isArray(t) && t.length) {
      const lines = t.map(x => [(+((x.cueRange && x.cueRange.startTimeMilliseconds) || 0)) / 1000, String(x.lyricLine || '').trim()]).filter(l => l[1] && l[1] !== '♪');
      if (lines.length) return { type: 'synced', lines, source: 'ytm' };
    }
  } catch (e) { log('[가사] YT Music 싱크 가사 실패:', e.message); }
  try {
    const r = await ytmPost('browse', { browseId: bid }, false);
    lastWeb = r;
    const shelf = findKey(r, 'musicDescriptionShelfRenderer');
    const text = shelf && shelf.description && (shelf.description.runs || []).map(x => x.text).join('');
    if (text) return { type: 'plain', lines: text.split(/\r?\n/).filter(Boolean).map(t => [null, t]), source: 'ytm' };
  } catch (e) { log('[가사] YT Music 가사 실패:', e.message); }
  // 원인 분석용으로 YouTube Music 응답 전체를 저장해요 (마지막 실패 1건만)
  log('[가사] YT Music: 가사 내용을 읽지 못했어요', videoId, '');
  return null;
}
function parseLRC(lrc) {
  const out = [];
  for (const line of lrc.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const t of tags) out.push([+t[1] * 60 + +t[2], text]);
  }
  return out.sort((a, b) => a[0] - b[0]).filter(l => l[1] !== '');
}
// 제목·가수 정리: 괄호 속 부가 정보 제거, 여러 가수 중 첫 번째만
function cleanTitle(s) { return String(s || '').replace(/\s*[\(\[（【](official|mv|m\/v|lyrics?|audio|feat\.?|ft\.|from|prod|tv size|tv ver)[^\)\]）】]*[\)\]）】]/ig, '').trim(); }
function mainArtist(s) { return String(s || '').split(/\s*(?:,|、|&|＆| x | X | × | 및 | and | feat\.?\s| ft\.?\s| with )\s*/)[0].trim(); }
const norm = s => String(s || '').toLowerCase().replace(/[\s\-_'"’.,!?！？・~〜()（）\[\]【】]/g, '');

const lyricsInflight = new Map();
async function ytLyrics(videoId, title, artist, album, duration, refresh) {
  const key = `${videoId}|${title}|${artist}`;
  if (refresh) lyricsCache.delete(key);
  if (lyricsCache.has(key)) return lyricsCache.get(key);
  // 같은 곡을 동시에 여러 번 찾지 않도록 (iCUE 미리보기 + 실제 화면)
  if (lyricsInflight.has(key)) return lyricsInflight.get(key);
  const p = findLyrics(videoId, title, artist, album, duration).finally(() => lyricsInflight.delete(key));
  lyricsInflight.set(key, p);
  const out = await p;
  const name = { ytm: 'YouTube Music', lrclib: 'LRCLIB', netease: 'NetEase' }[out.source] || '없음';
  log('[가사]', `${title} - ${artist}`, '→', name, out.type, out.transient ? '(일시 오류, 다시 시도 예정)' : '');
  if (!out.transient) {
    lyricsCache.set(key, out);
    if (lyricsCache.size > 200) lyricsCache.delete(lyricsCache.keys().next().value);
  }
  return out;
}
async function findLyrics(videoId, title, artist, album, duration) {
  let ytm = null, plain = null, transient = false;
  // 1) YouTube Music 자체 가사
  try { ytm = await ytmLyrics(videoId); } catch (e) { log('[가사] YT Music 조회 실패:', e.status || '', String(e.message).slice(0, 80)); }
  if (ytm && ytm.type === 'synced') return ytm;
  if (ytm) plain = ytm;
  // 2) LRCLIB
  const lr = await lrclibLyrics(title, artist, album, duration);
  if (lr.type === 'synced') return lr;
  if (lr.transient) transient = true;
  if (!plain && lr.type === 'plain') plain = lr;
  // 3) NetEase (일본·한국·중국 노래 싱크 가사가 많아요)
  try {
    const ne = await neteaseLyrics(title, artist, duration);
    if (ne && ne.type === 'synced') return ne;
    if (!plain && ne && ne.type === 'plain') plain = ne;
  } catch (e) { log('[가사] NetEase 조회 실패:', e.status || '', String(e.message).slice(0, 80)); }
  if (plain) return plain;
  if (lr.type === 'instrumental') return lr;
  return transient ? { type: 'none', lines: [], transient: true } : { type: 'none', lines: [] };
}
async function lrclibGet(url, H) {
  try { return await getJSON(url, H); }
  catch (e) {
    if (e.status === 503 || e.status === 429 || !e.status) { await sleep(1500); return await getJSON(url, H); }
    throw e;
  }
}
async function lrclibLyrics(title, artist, album, duration) {
  const H = { headers: { 'User-Agent': 'XeneonEdgeWidgets/1.0 (personal)' }, timeout: 10000 };
  let transient = false;
  const t = cleanTitle(title), a = mainArtist(artist);
  let rec = null;
  try {
    rec = await lrclibGet(`${B.lrclib}/api/get?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}${duration ? '&duration=' + Math.round(duration) : ''}`, H);
  } catch (e) { if (e.status !== 404 && e.status !== 400) { transient = true; log('[가사] LRCLIB 일시 오류:', e.status || '', String(e.message).slice(0, 60)); } }
  if (!rec || (!rec.syncedLyrics && !rec.plainLyrics)) {
    try {
      const list = await lrclibGet(`${B.lrclib}/api/search?q=${encodeURIComponent(t + ' ' + a)}`, H) || [];
      const near = list.filter(x => !duration || Math.abs((x.duration || 0) - duration) < 4);
      rec = near.find(x => x.syncedLyrics) || (rec && (rec.syncedLyrics || rec.plainLyrics) ? rec : null) || near.find(x => x.plainLyrics) || null;
    } catch (e) { transient = true; log('[가사] LRCLIB 검색 일시 오류:', e.status || '', String(e.message).slice(0, 60)); }
  }
  if (!rec || !rec.syncedLyrics) {
    // 가수 이름 표기가 달라도(예: TUYU / ツユ) 제목 + 곡 길이로 싱크 가사를 한 번 더 찾아요
    try {
      const list = await lrclibGet(`${B.lrclib}/api/search?track_name=${encodeURIComponent(t)}`, H) || [];
      const hit = list.find(x => x.syncedLyrics && duration && Math.abs((x.duration || 0) - duration) < 3 && norm(x.trackName) === norm(t));
      if (hit) rec = hit;
    } catch (e) { transient = transient || e.status === 503; }
  }
  let out = { type: 'none', lines: [] };
  if (rec && rec.syncedLyrics) out = { type: 'synced', lines: parseLRC(rec.syncedLyrics) };
  else if (rec && rec.plainLyrics) out = { type: 'plain', lines: rec.plainLyrics.split(/\r?\n/).filter(Boolean).map(t => [null, t]) };
  else if (rec && rec.instrumental) out = { type: 'instrumental', lines: [] };
  if (out.type === 'synced' && !out.lines.length) out.type = 'none';
  if (out.type !== 'none') out.source = 'lrclib';
  else if (transient) out.transient = true;
  return out;
}
// NetEase Cloud Music (비공식). 곡 검색 → 길이가 비슷한 곡의 LRC 가사
async function neteaseLyrics(title, artist, duration) {
  const H = { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', 'Referer': 'https://music.163.com/' }, timeout: 8000 };
  const t = cleanTitle(title), a = mainArtist(artist);
  const search = async q => { const r = await getJSON(`${B.netease}/api/search/get/web?s=${encodeURIComponent(q)}&type=1&limit=10&offset=0`, H); return (r && r.result && r.result.songs) || []; };
  let songs = await search(t + ' ' + a);
  if (!songs.some(x => norm(x.name) === norm(t))) songs = songs.concat(await search(t));
  const score = s => {
    let sc = 0;
    if (norm(s.name) === norm(t)) sc += 3; else if (norm(s.name).includes(norm(t)) || norm(t).includes(norm(s.name))) sc += 1;
    if ((s.artists || []).some(x => norm(x.name) === norm(a) || norm(a).includes(norm(x.name)) || norm(x.name).includes(norm(a)))) sc += 2;
    if (duration && s.duration && Math.abs(s.duration / 1000 - duration) < 4) sc += 2;
    return sc;
  };
  const best = songs.map(s => [score(s), s]).sort((x, y) => y[0] - x[0])[0];
  if (!best || best[0] < 4) return null; // 확실하지 않으면 엉뚱한 가사 대신 없음
  const ly = await getJSON(`${B.netease}/api/song/lyric?id=${best[1].id}&lv=1&kv=1&tv=-1`, H);
  const lrc = ly && ly.lrc && ly.lrc.lyric;
  if (!lrc) return null;
  const credit = /^(作词|作曲|编曲|制作人|作詞|編曲|词|曲|lyrics?|composer|arranger|producer)\s*[:：]/i;
  const lines = parseLRC(lrc).filter(l => !credit.test(l[1]));
  if (lines.length >= 3) return { type: 'synced', lines, source: 'netease' };
  const plain = lrc.replace(/\[[^\]]*\]/g, '').split(/\r?\n/).map(x => x.trim()).filter(x => x && !credit.test(x));
  return plain.length ? { type: 'plain', lines: plain.map(x => [null, x]), source: 'netease' } : null;
}


/* ============================== QUICK DECK (스트림덱) ============================== */
const { spawn } = require('child_process');
const os = require('os');
const IS_WIN = process.platform === 'win32' || !!process.env.EDGE_PS;
const DECK_FILE = path.join(DIR, 'deck.json');
function deckConfig() {
  if (!fs.existsSync(DECK_FILE)) fs.copyFileSync(path.join(DIR, 'deck.default.json'), DECK_FILE);
  return JSON.parse(fs.readFileSync(DECK_FILE, 'utf8').replace(/^\uFEFF/, ''));
}
const expandEnv = s => String(s || '').replace(/%([^%]+)%/g, (m, k) => process.env[k] || process.env[k.toUpperCase()] || m);

// PowerShell 하나를 계속 켜두고 명령을 보내요 (매번 새로 켜면 느려서)
let ps = null, psBuf = '', psQueue = [], psBusy = null, psFailed = null;
function psStart() {
  if (!IS_WIN) throw new HttpError(501, '이 기능은 Windows에서만 동작해요.');
  const cs = path.join(DIR, 'deck-native.cs').replace(/'/g, "''");
  const dll = path.join(CACHE_DIR, 'deck-native.dll').replace(/'/g, "''");
  ps = spawn(process.env.EDGE_PS || 'powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { windowsHide: true });
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', d => { psBuf += d; psDrain(); });
  ps.stderr.on('data', d => { const t = String(d).trim(); if (t) log('[스트림덱] PowerShell:', t.slice(0, 300)); });
  ps.on('exit', () => { ps = null; if (psBusy) { psBusy.reject(new HttpError(500, 'PowerShell이 종료됐어요.')); psBusy = null; } });
  ps.stdin.write("[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Stop'\n");
  psQueue.unshift({ cmd: `if (-not (Test-Path '${dll}') -or (Get-Item '${cs}').LastWriteTime -gt (Get-Item '${dll}').LastWriteTime) { Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${cs}') -OutputAssembly '${dll}' -Language CSharp }; Add-Type -Path '${dll}'; 'ready'`, resolve: () => {}, reject: e => { psFailed = e.message; log('[스트림덱] 준비 실패:', e.message); }, init: true });
}
function psDrain() {
  if (psBusy) {
    const b = psBuf.indexOf('@@B\n') >= 0 ? psBuf.indexOf('@@B\n') : psBuf.indexOf('@@B\r\n');
    const e = psBuf.indexOf('@@E');
    if (b >= 0 && e > b) {
      const out = psBuf.slice(psBuf.indexOf('\n', b) + 1, e).replace(/\r/g, '').trim();
      psBuf = psBuf.slice(psBuf.indexOf('\n', e) + 1 || psBuf.length);
      const job = psBusy; psBusy = null; clearTimeout(job.timer);
      if (out.startsWith('PSERR\t')) job.reject(new HttpError(500, out.slice(6))); else job.resolve(out);
    }
  }
  if (!psBusy && psQueue.length && ps) {
    const job = psQueue.shift(); psBusy = job;
    job.timer = setTimeout(() => { if (psBusy === job) { psBusy = null; job.reject(new HttpError(504, 'PowerShell 응답이 없어요.')); try { ps.kill(); } catch {} } }, job.init ? 60000 : 8000);
    ps.stdin.write(`try { $r = $(${job.cmd}) | Out-String; Write-Output '@@B'; Write-Output $r } catch { Write-Output '@@B'; Write-Output ("PSERR` + "`t" + `" + $_.Exception.Message) }; Write-Output '@@E'\n`);
  }
}
function psRun(cmd) {
  return new Promise((resolve, reject) => {
    if (!ps) psStart();
    psQueue.push({ cmd, resolve, reject });
    psDrain();
  });
}
const VK = { CTRL: 0x11, CONTROL: 0x11, ALT: 0x12, SHIFT: 0x10, WIN: 0x5B, TAB: 0x09, ENTER: 0x0D, ESC: 0x1B, SPACE: 0x20,
  PRINTSCREEN: 0x2C, DELETE: 0x2E, HOME: 0x24, END: 0x23, PAGEUP: 0x21, PAGEDOWN: 0x22, LEFT: 0x25, UP: 0x26, RIGHT: 0x27, DOWN: 0x28,
  MEDIA_NEXT: 0xB0, MEDIA_PREV: 0xB1, MEDIA_PLAY: 0xB3, VOLUME_MUTE: 0xAD };
function vkOf(k) {
  const u = String(k).toUpperCase().trim();
  if (VK[u] != null) return VK[u];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(u)) return 0x6F + +u.slice(1);
  if (/^[A-Z0-9]$/.test(u)) return u.charCodeAt(0);
  throw new HttpError(400, `알 수 없는 키: ${k}`);
}
// 진단: 단축키가 안 먹을 때 앞에 떠 있는 창이 관리자 권한인지 확인해요 (관리자 창에는 일반 프로그램이 키를 보낼 수 없어요)
let fgDiagReady = false;
async function fgInfo() {
  try {
    if (!fgDiagReady) {
      await psRun(`Add-Type -Namespace XEDiag -Name FG -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);' -ErrorAction SilentlyContinue; 'ok'`);
      fgDiagReady = true;
    }
    const r = await psRun(`$h = [XEDiag.FG]::GetForegroundWindow(); $fp = 0; [void][XEDiag.FG]::GetWindowThreadProcessId($h, [ref]$fp); $p = Get-Process -Id $fp -ErrorAction SilentlyContinue; $el = 'same'; try { $null = $p.Handle } catch { $el = 'ADMIN' }; $me = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrators'); "$($p.ProcessName) / window-level: $el / helper-admin: $me"`);
    return String(r).trim();
  } catch (e) { return '확인 실패: ' + e.message; }
}
const sendKeys = keys => psRun(`[XE.Keys]::Combo([int[]]@(${keys.map(vkOf).join(',')}))`);
function startDetached(cmd, args) {
  const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  p.on('error', e => log('[스트림덱] 실행 실패:', cmd, e.message));
  p.unref();
}
// start로 열어야 창이 정상적으로 보여요 (직접 실행하면 숨김 옵션 때문에 안 보일 수 있어요)
function openTarget(t) {
  const p = spawn('cmd.exe', ['/d', '/s', '/c', `start "" "${String(t).replace(/"/g, '')}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
  p.on('error', e => log('[스트림덱] 열기 실패:', t, e.message));
  p.unref();
}
function findShortcut(names) {
  const dirs = [path.join(process.env.APPDATA || '', 'Microsoft/Windows/Start Menu/Programs'), path.join(process.env.ProgramData || 'C:/ProgramData', 'Microsoft/Windows/Start Menu/Programs')];
  const walk = (d, depth) => { let out = []; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory() && depth < 3) out = out.concat(walk(p, depth + 1)); else if (/\.lnk$/i.test(e.name)) out.push(p); } } catch {} return out; };
  const all = dirs.flatMap(d => walk(d, 0));
  for (const n of names || []) { const hit = all.find(p => path.basename(p, '.lnk').toLowerCase() === n.toLowerCase()) || all.find(p => path.basename(p).toLowerCase().includes(n.toLowerCase())); if (hit) return hit; }
  return null;
}
function parseVol(out) { const [v, m, name, mic] = String(out).split('\t'); return { ok: true, volume: +v || 0, muted: m === '1', device: (name || '').trim(), micMuted: (mic || '').trim() === '1' }; }

/* 휴 조명 (휴 브리지 로컬 API) — hue-pair.bat 이 config.json 의 hue 항목을 채워요 */
function hueCfg() { try { return readConfig().hue || {}; } catch { return CFG.hue || {}; } }
let hueState = { at: 0, on: null };
async function hueGroupUrl() {
  const h = hueCfg();
  if (!h.ip || !h.user) throw new HttpError(400, '휴 브리지 연결이 필요해요. helper 폴더의 hue-pair.bat 을 실행해 주세요.');
  return `${MOCK ? MOCK + '/hue' : 'http://' + h.ip}/api/${h.user}/groups/${encodeURIComponent(h.group || '0')}`;
}
async function hueGet(force) {
  if (!force && now() - hueState.at < 4000) return hueState.on;
  const g = await getJSON(await hueGroupUrl(), { timeout: 4000 });
  if (Array.isArray(g) && g[0] && g[0].error) throw new HttpError(401, '휴 브리지 연결이 끊겼어요. hue-pair.bat 을 다시 실행해 주세요.');
  hueState = { at: now(), on: !!(g && g.state && g.state.any_on) };
  return hueState.on;
}
async function hueToggle() {
  const cur = await hueGet(true);
  const r = await getJSON((await hueGroupUrl()) + '/action', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !cur }), timeout: 4000 });
  if (Array.isArray(r) && r[0] && r[0].error) throw new HttpError(500, '휴 조명을 바꾸지 못했어요: ' + (r[0].error.description || ''));
  hueState = { at: now(), on: !cur };
  return { ok: true, hueOn: !cur, message: !cur ? '조명 켜짐' : '조명 꺼짐' };
}
// 와이파이: 이미 연결돼 있으면 그대로, 아니면 저장된 와이파이(또는 지정한 이름)로 연결
async function wifiConnect(name) {
  const n = String(name || '').replace(/'/g, "''");
  const ssidRe = "'(?m)^\\s*SSID\\s*:\\s*(.+?)\\s*$'";
  const out = await psRun([
    `$i = (netsh wlan show interfaces | Out-String); $m = [regex]::Match($i, ${ssidRe});`,
    `if ($m.Success) { "ALREADY\`t" + $m.Groups[1].Value } else {`,
    `$t = '${n}';`,
    // 프로필 목록: 'All User Profile : 이름' (한국어 윈도우도 같은 들여쓰기 형식)
    `if (-not $t) { $p = (netsh wlan show profiles | Out-String); $pm = [regex]::Match($p, '(?m)^\\s{4}\\S[^:\\r\\n]*:\\s*(.+?)\\s*$'); if ($pm.Success) { $t = $pm.Groups[1].Value } };`,
    `if (-not $t) { "NOPROFILE\`t" } else { $r = (netsh wlan connect name="$t" | Out-String).Trim(); Start-Sleep -Milliseconds 2500; $i2 = (netsh wlan show interfaces | Out-String); $m2 = [regex]::Match($i2, ${ssidRe}); if ($m2.Success) { "OK\`t" + $m2.Groups[1].Value } else { "FAIL\`t" + $t + " / " + $r } } }`,
  ].join(' '));
  const [st, info] = String(out).trim().split('\t');
  if (st === 'ALREADY') return { ok: true, message: `이미 연결됨: ${info}` };
  if (st === 'OK') return { ok: true, message: `와이파이 연결됨: ${info}` };
  if (st === 'NOPROFILE') throw new HttpError(404, '저장된 와이파이가 없어요. 윈도우에서 한 번 연결해 주세요.');
  log('[스트림덱] 와이파이 연결 실패:', info);
  throw new HttpError(500, '와이파이에 연결하지 못했어요.');
}

// 윈도우 미디어 재생 상태 (유튜브 뮤직, 스포티파이, 브라우저 등 지금 재생 중인 앱 기준)
let mediaReady = false, mediaCache = { at: 0, status: 'Unknown' };
async function mediaStatus() {
  if (now() - mediaCache.at < 1500) return mediaCache.status;
  if (!mediaReady) {
    await psRun([
      "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
      "$global:XEAsTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
      "$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]",
      "$t = $global:XEAsTask.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]).Invoke($null, @([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()))",
      "$null = $t.Wait(5000); $global:XEMedia = $t.Result; 'ok'",
    ].join('; '));
    mediaReady = true;
  }
  const r = await psRun("$s = $global:XEMedia.GetCurrentSession(); if ($s) { [string]$s.GetPlaybackInfo().PlaybackStatus } else { 'None' }");
  mediaCache = { at: now(), status: String(r).trim() || 'Unknown' };
  return mediaCache.status;
}

/* ============================== 배터리 ============================== */
// 로지텍 기기는 G HUB(ws://127.0.0.1:9010)에서, 블루투스 기기는 윈도우에서 잔량을 읽어요.
const net = require('net');
function ghubSession(timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port: 9010 });
    const key = require('crypto').randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0), open = false, frag = [], waiters = [], done = false;
    const fail = e => { if (done) return; done = true; try { sock.destroy(); } catch {} reject(e); };
    const timer = setTimeout(() => fail(new HttpError(504, 'G HUB 응답이 없어요.')), timeoutMs);
    sock.on('error', () => fail(new HttpError(503, 'G HUB가 꺼져 있어요.')));
    sock.on('connect', () => sock.write(`GET / HTTP/1.1\r\nHost: localhost:9010\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: json\r\nOrigin: file://\r\n\r\n`));
    const sendText = str => {
      const data = Buffer.from(str, 'utf8'), mask = require('crypto').randomBytes(4);
      let head;
      if (data.length < 126) head = Buffer.from([0x81, 0x80 | data.length]);
      else if (data.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 0x80 | 126; head.writeUInt16BE(data.length, 2); }
      else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(data.length), 2); }
      const body = Buffer.alloc(data.length); for (let i = 0; i < data.length; i++) body[i] = data[i] ^ mask[i % 4];
      sock.write(Buffer.concat([head, mask, body]));
    };
    const onMessage = txt => { let j; try { j = JSON.parse(txt); } catch { return; } waiters = waiters.filter(w => !(w.path === j.path && (w.resolve(j), true))); };
    const api = {
      get: path => new Promise(res => { waiters.push({ path, resolve: res }); sendText(JSON.stringify({ msgId: '', verb: 'GET', path })); }),
      close: () => { done = true; clearTimeout(timer); try { sock.destroy(); } catch {} },
    };
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!open) {
        const i = buf.indexOf('\r\n\r\n'); if (i < 0) return;
        const head = buf.slice(0, i).toString();
        if (!/^HTTP\/1\.1 101/.test(head)) return fail(new HttpError(502, 'G HUB 연결을 거절했어요.'));
        open = true; buf = buf.slice(i + 4); resolve(api);
      }
      for (;;) {
        if (buf.length < 2) return;
        const fin = buf[0] & 0x80, op = buf[0] & 0x0f; let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf[1] & 0x80) off += 4; // 서버는 마스크를 안 쓰지만 혹시 몰라서
        if (buf.length < off + len) return;
        const payload = buf.slice(off, off + len); buf = buf.slice(off + len);
        if (op === 9) { sock.write(Buffer.from([0x8a, 0x80, 0, 0, 0, 0])); continue; }
        if (op === 8) return;
        if (op === 1 || op === 0) { frag.push(payload); if (fin) { const t = Buffer.concat(frag).toString('utf8'); frag = []; onMessage(t); } }
      }
    });
  });
}
const kindOf = (t, n) => { const x = (String(t || '') + ' ' + String(n || '')).toLowerCase(); return /mouse|마우스|g50|g30|g70|superlight/.test(x) ? 'mouse' : /keyboard|키보드|flow|keys|tkl/.test(x) ? 'keyboard' : /headset|headphone|헤드|g522|g733|g435|pro x/.test(x) ? 'headset' : 'other'; };
async function ghubBatteries() {
  const s = await ghubSession();
  try {
    const list = await Promise.race([s.get('/devices/list'), sleep(3000).then(() => null)]);
    const infos = ((list && list.payload && list.payload.deviceInfos) || []).filter(d => d && d.capabilities && d.capabilities.hasBatteryStatus);
    const out = [];
    for (const d of infos) {
      const r = await Promise.race([s.get(`/battery/${d.id}/state`), sleep(2000).then(() => null)]);
      const p = r && r.payload;
      const name = d.extendedDisplayName || d.displayName || d.id;
      out.push({ name, kind: kindOf(d.deviceType, name), pct: p && typeof p.percentage === 'number' ? p.percentage : null, charging: !!(p && p.charging), source: 'ghub' });
    }
    return out;
  } finally { s.close(); }
}
let btCache = { at: 0, list: [] };
async function btBatteries() {
  if (now() - btCache.at < 60000) return btCache.list;
  const out = await psRun("Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue; if ($p -and $p.Data -ne $null) { $_.FriendlyName + \"`t\" + $p.Data } }");
  const list = String(out).split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [n, v] = l.split('\t'); return { name: n, kind: kindOf('', n), pct: +v, charging: false, source: 'bt' }; }).filter(x => x.name && !isNaN(x.pct));
  btCache = { at: now(), list };
  return list;
}
// 로프리 2.4G 리시버: 제조사 전용 HID 명령으로 배터리를 물어봐요 (Flow Lite84에서 알려진 방식)
let lfCache = { at: 0, item: null }, lfDiagDone = false;
async function lofreeBattery() {
  if (now() - lfCache.at < 60000) return lfCache.item;
  const cs = path.join(DIR, 'hid-native.cs').replace(/'/g, "''");
  const out = String(await psRun(`if (-not ('XEHid.Hid' -as [type])) { Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${cs}') -Language CSharp }; [XEHid.Hid]::Lofree()`)).trim();
  const [st, a, b, c] = out.split('\t');
  let item = null;
  if (st === 'OK') item = { name: c || 'Lofree', kind: 'keyboard', pct: +a, charging: b === '1', source: 'lofree' };
  else if (!lfDiagDone) {
    lfDiagDone = true;
    log('[배터리] 로프리 리시버 응답 없음:', a || '');
    try { log('[배터리] 제조사 HID 목록:', String(await psRun('[XEHid.Hid]::List()')).trim().replace(/\n/g, ' | ') || '없음'); } catch (e) { log('[배터리] HID 목록 실패:', e.message); }
  }
  lfCache = { at: now(), item };
  return item;
}
let batCache = { at: 0, data: null };
async function batteries() {
  if (batCache.data && now() - batCache.at < 20000) return batCache.data;
  if (MOCK) {
    batCache = { at: now(), data: { ok: true, devices: [
      { name: 'Wireless Mouse', kind: 'mouse', pct: 72, charging: false, source: 'ghub' },
      { name: 'Bluetooth Keyboard', kind: 'keyboard', pct: 18, charging: false, source: 'bt' },
      { name: 'Wireless Headset', kind: 'headset', pct: 45, charging: true, source: 'ghub' }] } };
    return batCache.data;
  }
  const notes = [];
  let g = []; try { g = await ghubBatteries(); } catch (e) { notes.push(e.message); }
  let bt = []; try { bt = IS_WIN ? await btBatteries() : []; } catch (e) { notes.push('블루투스 확인 실패'); }
  // 로프리 플로우2 2.4G 리시버는 잔량 명령이 없어서 꺼 둬요 (config.json 의 battery.lofreeProbe 를 true 로 하면 시도)
  if (IS_WIN && (CFG.battery || {}).lofreeProbe && !g.concat(bt).some(x => x.kind === 'keyboard')) { try { const lf = await lofreeBattery(); if (lf) bt.push(lf); } catch (e) { notes.push('키보드 확인 실패'); log('[배터리] 로프리 확인 실패:', e.message); } }
  const order = { mouse: 0, keyboard: 1, headset: 2, other: 3 };
  const devices = g.concat(bt.filter(b => !g.some(x => x.name.toLowerCase() === b.name.toLowerCase()))).sort((a, b) => order[a.kind] - order[b.kind]);
  batCache = { at: now(), data: { ok: true, devices, note: notes.join(' · ') || undefined } };
  return batCache.data;
}

async function deckRun(i) {
  const cfg = deckConfig(); const b = cfg[i];
  if (!b) throw new HttpError(404, '버튼 설정이 없어요.');
  const a = b.action || {};
  log('[스트림덱] 버튼', i + 1, '→', a.type, a.target || (a.keys || []).join('+') || '');
  switch (a.type) {
    case 'url': case 'uri': openTarget(a.target); return { ok: true };
    case 'folder': {
      const p = expandEnv(a.target);
      if (!fs.existsSync(p)) throw new HttpError(404, `폴더가 없어요: ${p}`);
      // 백그라운드 프로그램이 연 창은 뒤에 숨겨질 수 있어서, Alt 키를 한 번 눌러 앞으로 가져올 권한을 얻은 뒤 열어요
      await psRun(`[XE.Keys]::Combo([int[]]@(0x12)); Invoke-Item -LiteralPath '${p.replace(/'/g, "''")}'`);
      return { ok: true };
    }
    case 'app': {
      const exe = (a.candidates || []).map(expandEnv).find(p => fs.existsSync(p));
      if (exe) { await psRun(`[XE.Keys]::Combo([int[]]@(0x12)); Start-Process -FilePath '${exe.replace(/'/g, "''")}'`); return { ok: true }; }
      const lnk = findShortcut(a.shortcutNames);
      if (lnk) { openTarget(lnk); return { ok: true }; }
      // 스토어(MSIX)로 설치된 앱은 실행 파일·바로가기 파일이 없어서 시작 메뉴 앱 목록에서 찾아 열어요
      for (const nm of (a.shortcutNames || [])) {
        const q = String(nm).replace(/'/g, "''");
        const r = await psRun(`$a = Get-StartApps | Where-Object { $_.Name -eq '${q}' } | Select-Object -First 1; if ($a) { [XE.Keys]::Combo([int[]]@(0x12)); Start-Process ('shell:AppsFolder\\' + $a.AppID); 'OK' } else { 'NO' }`);
        if (String(r).trim() === 'OK') return { ok: true };
      }
      if (a.fallback) { openTarget(a.fallback); return { ok: true }; }
      throw new HttpError(404, '앱을 찾지 못했어요. helper\\deck.json에 실행 파일 경로를 넣어주세요.');
    }
    case 'keys': await sendKeys(a.keys || []); fgInfo().then(x => log('[스트림덱] 앞 창:', x)); return { ok: true };
    case 'wifi': return wifiConnect(a.name);
    case 'hueLights': return hueToggle();
    // Win+D 를 눌러요 (백그라운드에서 ToggleDesktop 은 무시될 때가 있어서)
    case 'desktop': await psRun('[XE.Keys]::Combo([int[]]@(0x5B, 0x44))'); fgInfo().then(x => log('[스트림덱] 앞 창:', x)); return { ok: true };
    case 'mute': return parseVol(await psRun('[XE.Audio]::ToggleMute()'));
    case 'micMute': {
      const [m, name] = (await psRun('[XE.Audio]::ToggleMic()')).split('\t');
      if (m === '-') throw new HttpError(404, '마이크(기본 녹음 장치)를 찾지 못했어요.');
      return { ...parseVol(await psRun('[XE.Audio]::Get()')), message: m === '1' ? '마이크 꺼짐' : '마이크 켜짐' };
    }
    case 'audioSwitch': {
      const names = (a.devices || []).join('|').replace(/'/g, "''");
      const out = await psRun(`[XE.Audio]::Cycle('${names}')`);
      const [st, name] = out.split('\t');
      if (st !== 'OK') throw new HttpError(500, name || '장치를 바꾸지 못했어요.');
      log('[스트림덱] 출력 장치 →', name);
      return { ok: true, message: `출력: ${name}` };
    }
    default: throw new HttpError(400, `알 수 없는 동작: ${a.type}`);
  }
}
async function logAudioDevices() {
  try {
    const out = await psRun('[XE.Audio]::List()');
    const list = out.split('\n').filter(Boolean).map(l => { const [, n, d] = l.split('\t'); return (d === '1' ? '★' : '') + n; });
    log('[스트림덱] 재생 장치:', list.join(' / ') || '없음');
  } catch (e) { log('[스트림덱] 장치 목록 실패:', e.message); }
}

/* 앨범 이미지: 위젯이 색을 뽑을 수 있게 CORS 헤더를 붙여 전달 (재생 중이던 곡 이미지만) */
const ytArtAllowed = new Set();
const ytArtMem = new Map();
async function ytArt(u, res) {
  if (!ytArtAllowed.has(u)) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
  let hit = ytArtMem.get(u);
  if (!hit) {
    const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) { res.writeHead(r.status, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
    hit = { type: r.headers.get('content-type') || 'image/jpeg', buf: Buffer.from(await r.arrayBuffer()) };
    if (ytArtMem.size > 30) ytArtMem.delete(ytArtMem.keys().next().value);
    ytArtMem.set(u, hit);
  }
  res.writeHead(200, { 'Content-Type': hit.type, 'Content-Length': hit.buf.length, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=86400' });
  res.end(hit.buf);
}

/* ============================== STEAM WISHLIST ============================== */
// 찜 목록(공개 프로필 필요) + 한국 스토어 가격·할인 정보
let wishCache = { at: 0, data: null };
const steamAsset = (it) => {
  const a = it.assets || {};
  const f = a.header || a.main_capsule || a.small_capsule;
  if (a.asset_url_format && f) return `${B.steamAssets}/${a.asset_url_format.replace('${FILENAME}', f)}`;
  return null;
};
async function wishlistSummary(force) {
  if (isPlaceholder(steamCfg.apiKey) || isPlaceholder(steamCfg.steamId)) throw new HttpError(400, 'config.json에 Steam API 키와 SteamID64를 넣어주세요.');
  if (!force && wishCache.data && now() - wishCache.at < 30 * 60000) return wishCache.data;
  const k = encodeURIComponent(steamCfg.apiKey), id = encodeURIComponent(steamCfg.steamId);
  let w;
  try { w = await getJSON(`${B.steam}/IWishlistService/GetWishlist/v1/?key=${k}&steamid=${id}`); }
  catch (e) { if (e.status === 401 || e.status === 403) throw new HttpError(403, '찜 목록을 볼 수 없어요. 스팀 개인정보 설정에서 "게임 세부 정보"를 공개로 바꿔주세요.'); throw e; }
  const wl = ((w && w.response && w.response.items) || []).map(x => ({ appid: x.appid, priority: x.priority || 0, added: x.date_added || 0 }));
  const info = {};
  for (let i = 0; i < wl.length; i += 50) {
    const body = { ids: wl.slice(i, i + 50).map(x => ({ appid: x.appid })), context: { language: 'koreana', country_code: steamCfg.country || 'KR' },
      data_request: { include_assets: true, include_release: true, include_all_purchase_options: false } };
    try {
      const r = await getJSON(`${B.steam}/IStoreBrowseService/GetItems/v1/?key=${k}&input_json=${encodeURIComponent(JSON.stringify(body))}`);
      for (const it of ((r && r.response && r.response.store_items) || [])) info[it.appid || it.id] = it;
    } catch (e) { log('[찜 목록] 가격 정보 실패:', e.message); }
  }
  const items = wl.map(x => {
    const it = info[x.appid] || {};
    const bp = it.best_purchase_option || {};
    const disc = +bp.discount_pct || 0;
    const ends = (bp.active_discounts || []).map(d => +d.discount_end_date || 0).filter(Boolean);
    const rel = it.release || {};
    const coming = !!(rel.is_coming_soon || rel.coming_soon_display);
    return {
      appid: x.appid, name: it.name || ('App ' + x.appid), priority: x.priority, added: x.added,
      img: steamAsset(it) || `${B.steamCdn}/${x.appid}/header.jpg`, fallback: `${B.steamCdnOld}/${x.appid}/header.jpg`,
      disc, final: bp.formatted_final_price || (it.is_free ? '무료' : ''), orig: disc > 0 ? (bp.formatted_original_price || '') : '',
      end: ends.length ? Math.min(...ends) * 1000 : null, coming,
    };
  });
  const sale = items.filter(x => x.disc > 0).sort((a, b) => b.disc - a.disc || a.priority - b.priority);
  const all = items.slice().sort((a, b) => (a.priority || 1e9) - (b.priority || 1e9) || b.added - a.added);
  const data = { ok: true, updatedAt: now(), count: items.length, saleCount: sale.length, maxDisc: sale.length ? sale[0].disc : 0, sale, all };
  wishCache = { at: now(), data };
  return data;
}

/* ============================== NINTENDO ============================== */
// 공식 API가 없어서 'Nintendo Store' 앱이 쓰는 플레이 기록 주소를 써요(비공식).
// 로그인 토큰(sessionToken)은 nintendo-login.bat 이 config.json 에 저장해요.
const NX_CLIENT = '5c38e31cd085304b';
let nxToken = { token: null, exp: 0, st: null };
let nxCache = { at: 0, data: null };
let nxImgAllowed = new Set();
function nxCfg() { try { return readConfig().nintendo || {}; } catch { return CFG.nintendo || {}; } }
async function nxAccessToken(st) {
  if (nxToken.token && nxToken.st === st && now() < nxToken.exp) return nxToken.token;
  let j;
  try {
    j = await getJSON(`${B.nxAccounts}/connect/1.0.0/api/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Accept': 'application/json' },
      body: JSON.stringify({ client_id: NX_CLIENT, session_token: st, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token' }),
    });
  } catch (e) {
    if (e.status === 400 || e.status === 401) throw new HttpError(401, '닌텐도 로그인이 만료됐어요. nintendo-login.bat 을 다시 실행해 주세요.');
    throw e;
  }
  if (!j || !j.access_token) throw new HttpError(502, '닌텐도 토큰을 받지 못했어요.');
  nxToken = { token: j.access_token, st, exp: now() + Math.max(60, (j.expires_in || 900) - 60) * 1000 };
  return nxToken.token;
}
const nxMin = o => +(o && (o.totalPlayedMinutes ?? o.playedMinutes ?? o.minutesPlayed ?? o.playingMinutes ?? o.totalPlayingMinutes)) || 0;
// 최근 기록은 날짜별 배열이에요. 구조가 조금 달라도 게임별 분을 모을 수 있게 넓게 찾아요.
function nxRecent(list) {
  const per = {};
  const visit = (o, depth) => {
    if (!o || depth > 4) return;
    if (Array.isArray(o)) { o.forEach(x => visit(x, depth + 1)); return; }
    if (typeof o !== 'object') return;
    if (o.titleId && (o.totalPlayedMinutes != null || o.playedMinutes != null || o.minutesPlayed != null || o.playingMinutes != null)) {
      const k = o.titleId; per[k] = per[k] || { id: k, name: o.titleName, img: o.imageUrl, min: 0 }; per[k].min += nxMin(o); return;
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') visit(v, depth + 1);
  };
  visit(list, 0);
  return per;
}
const h1 = m => Math.round(m / 6) / 10;
async function nintendoSummary(force) {
  const cfg = nxCfg();
  if (isPlaceholder(cfg.sessionToken)) throw new HttpError(400, '닌텐도 로그인이 필요해요. helper 폴더의 nintendo-login.bat 을 실행해 주세요.');
  const ttl = (cfg.refreshMinutes || 10) * 60000;
  if (!force && nxCache.data && now() - nxCache.at < ttl) return nxCache.data;
  const tok = await nxAccessToken(cfg.sessionToken);
  let j;
  try {
    j = await getJSON(`${B.nxApi}/api/v2.0/users/me/play_histories`, { headers: {
      'Authorization': 'Bearer ' + tok, 'Accept': 'application/json', 'gentry-locale': cfg.locale || 'ko-KR', 'User-Agent': 'xeneon-edge-helper/1.0' } });
  } catch (e) {
    if (e.status === 401) { nxToken = { token: null, exp: 0, st: null }; throw new HttpError(401, '닌텐도 인증에 실패했어요. 잠시 후 다시 시도하거나 nintendo-login.bat 을 다시 실행해 주세요.'); }
    throw e;
  }
  saveJSONFile('nintendo-raw.json', j); // 문제 생겼을 때 구조 확인용(게임 기록만 들어 있어요)
  const hist = Array.isArray(j && j.playHistories) ? j.playHistories : [];
  const hidden = new Set(((j && j.hiddenTitleList) || []).map(x => (x && x.titleId) || x));
  // recentPlayHistories 는 '최근에 플레이한 날' 목록이라 오래된 날도 섞여 있어요 → 최근 7일만 써요
  const since = now() - 7 * 86400000;
  const recDays = ((j && j.recentPlayHistories) || []).filter(d => { const t = Date.parse(d && d.playedDate); return !t || t >= since - 86400000; });
  const rec = nxRecent(recDays);
  const games = hist.filter(g => !hidden.has(g.titleId)).map(g => ({
    id: g.titleId, name: g.titleName || '', img: g.imageUrl || null, min: nxMin(g),
    days: g.totalPlayedDays || 0, platform: g.platform || g.deviceType || '', last: g.lastPlayedAt || null,
    rmin: rec[g.titleId] ? rec[g.titleId].min : 0,
  }));
  for (const r of Object.values(rec)) if (!games.some(g => g.id === r.id)) games.push({ id: r.id, name: r.name || '', img: r.img || null, min: r.min, days: 0, platform: '', last: null, rmin: r.min });
  nxImgAllowed = new Set(games.map(g => g.img).filter(Boolean));
  const totMin = games.reduce((a, g) => a + g.min, 0), recMin = games.reduce((a, g) => a + g.rmin, 0);
  const view = g => ({ name: g.name, img: g.img ? '/nx/img?u=' + encodeURIComponent(g.img) : null, total: g.min >= 600 ? Math.round(g.min / 60) : h1(g.min), recent: h1(g.rmin), days: g.days, platform: g.platform });
  const data = {
    ok: true, updatedAt: (j && j.lastUpdatedAt) ? Date.parse(j.lastUpdatedAt) || now() : now(),
    totalHours: Math.round(totMin / 60), recentHours: h1(recMin), gameCount: games.filter(g => g.min > 0).length,
    top: games.filter(g => g.min > 0).sort((a, b) => b.min - a.min).slice(0, 30).map(view),
    recent: games.filter(g => g.rmin > 0).sort((a, b) => b.rmin - a.rmin).map(view),
  };
  nxCache = { at: now(), data };
  return data;
}
// 게임 이미지: 위젯이 닌텐도 이미지 주소를 직접 못 불러올 수 있어서 대신 받아줘요(목록에 있던 주소만).
const nxImgMem = new Map();
async function nxImage(u, res) {
  if (!nxImgAllowed.has(u)) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
  let hit = nxImgMem.get(u);
  if (!hit) {
    const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) { res.writeHead(r.status, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
    hit = { type: r.headers.get('content-type') || 'image/jpeg', buf: Buffer.from(await r.arrayBuffer()) };
    if (nxImgMem.size > 80) nxImgMem.delete(nxImgMem.keys().next().value);
    nxImgMem.set(u, hit);
  }
  res.writeHead(200, { 'Content-Type': hit.type, 'Content-Length': hit.buf.length, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=86400' });
  res.end(hit.buf);
}

/* ============================== 소리 크기 (시계 색깔 파동) ============================== */
// 따로 PowerShell 하나를 띄워 60ms마다 피크 값을 받아요. 시계가 10초 동안 안 물어보면 꺼요.
let meter = { proc: null, level: 0, at: 0, asked: 0, failed: null };
function meterStart() {
  if (meter.proc || !IS_WIN) return;
  const cs = path.join(DIR, 'meter-native.cs').replace(/'/g, "''");
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${cs}') -Language CSharp; while ($true) { [Console]::Out.WriteLine([XEMeter.M]::Peak().ToString([Globalization.CultureInfo]::InvariantCulture)); [Console]::Out.Flush(); Start-Sleep -Milliseconds 60 }`;
  const pr = spawn(process.env.EDGE_PS || 'powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true });
  meter.proc = pr; meter.failed = null;
  let buf = '';
  pr.stdout.setEncoding('utf8');
  pr.stdout.on('data', d => { buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop(); const v = parseFloat(lines.pop()); if (!isNaN(v)) { meter.level = v; meter.at = now(); } });
  pr.stderr.on('data', d => { const t = String(d).trim(); if (t) { meter.failed = t.slice(0, 200); log('[소리 크기] PowerShell:', meter.failed); } });
  pr.on('exit', () => { if (meter.proc === pr) meter.proc = null; });
}
setInterval(() => { if (meter.proc && now() - meter.asked > 10000) { try { meter.proc.kill(); } catch {} meter.proc = null; } }, 3000);

/* ============================== HTTP SERVER ============================== */
function send(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length,
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}
const routes = {
  'GET /health': async () => ({ ok: true, version: '2.0.0' }),
  'GET /deck/config': async () => ({ ok: true, buttons: deckConfig().map((b, i) => ({ i, icon: b.icon, color: b.color, type: (b.action || {}).type, devices: (b.action || {}).type === 'audioSwitch' ? (b.action.devices || []) : undefined })) }),
  'POST /deck/run': async q => deckRun(+q.get('i')),
  'GET /deck/volume': async () => parseVol(await psRun('[XE.Audio]::Get()')),
  'POST /deck/volume': async q => parseVol(await psRun(`[XE.Audio]::SetVolume(${Math.max(0, Math.min(100, Math.round(+q.get('v') || 0)))})`)),
  'GET /deck/hue': async () => { try { return { ok: true, on: await hueGet(false) }; } catch (e) { return { ok: true, on: null, error: e.message }; } },
  'GET /deck/battery': async () => batteries(),
  'GET /audio/level': async () => { if (MOCK) return { ok: true, level: Math.round((Math.sin(now() / 260) + 1) / 2 * 800) / 1000 }; meter.asked = now(); meterStart(); return { ok: true, level: now() - meter.at < 1000 ? Math.round(meter.level * 1000) / 1000 : 0 }; },
  'GET /deck/media/state': async () => { try { return { ok: true, status: await mediaStatus() }; } catch (e) { mediaReady = false; return { ok: true, status: 'Unknown' }; } },
  'POST /deck/speakermute': async () => parseVol(await psRun('[XE.Audio]::ToggleMute()')),
  'POST /deck/media': async q => { const k = { prev: 'MEDIA_PREV', play: 'MEDIA_PLAY', next: 'MEDIA_NEXT' }[q.get('k')]; if (!k) throw new HttpError(400, 'bad key'); await sendKeys([k]); mediaCache.at = 0; return { ok: true }; },

  'GET /steam/summary': async () => steamSummary(),
  'GET /steam/wishlist': async q => wishlistSummary(!!q.get('force')),
  'POST /steam/open': async q => { const a = parseInt(q.get('appid'), 10); if (!(a > 0)) throw new HttpError(400, 'bad appid'); if (IS_WIN) openTarget('steam://store/' + a); return { ok: true }; },
  'GET /nx/summary': async q => nintendoSummary(!!q.get('force')),
  // 롤 프로필 아이콘 → 전적 사이트 (config.json 의 riot.profileUrl 로 바꿀 수 있어요)
  'POST /lol/open': async () => {
    const url = riotCfg.profileUrl || `https://www.deeplol.gg/summoner/kr/${encodeURIComponent(riotCfg.gameName || '')}-${encodeURIComponent(riotCfg.tagLine || '')}`;
    if (!/^https:\/\//.test(url)) throw new HttpError(400, '주소가 올바르지 않아요.');
    if (IS_WIN) await psRun(`[XE.Keys]::Combo([int[]]@(0x12)); Start-Process '${url.replace(/'/g, "''")}'`);
    return { ok: true, url };
  },
  'GET /lol/summary': async q => {
    const f = ['all', 'solo', 'flex'].includes(q.get('queue')) ? q.get('queue') : 'all';
    const c = lolSummaryCache[f];
    // 4분 안에 다시 요청하면 저장해둔 결과를 바로 돌려줘요 (시즌 기록 진행률만 갱신)
    if (c && now() - c.at < 4 * 60000 && !q.get('force')) { const d = await ddragon(); return { ...c.data, season: seasonStats(d) }; }
    const r = await lolSummary(f);
    lolSummaryCache[f] = { at: now(), data: r };
    if (!season.syncing && now() - season.lastSync > 10 * 60000) syncSeason();
    return r;
  },
  'GET /yt/now': async () => ytNow(),
  'GET /yt/lyrics': async q => ({ ok: true, ...(await ytLyrics(q.get('videoId') || '', q.get('title') || '', q.get('artist') || '', q.get('album') || '', +q.get('duration') || 0, !!q.get('refresh'))) }),
  'POST /yt/toggle': async () => { await pear('/api/v1/toggle-play', 'POST'); return { ok: true }; },
  'POST /yt/next': async () => { await pear('/api/v1/next', 'POST'); return { ok: true }; },
  'POST /yt/prev': async () => { await pear('/api/v1/previous', 'POST'); return { ok: true }; },
  // 다음 곡 목록에서 고른 곡으로 이동
  'POST /yt/jump': async q => {
    const target = +q.get('index');
    if (!Number.isInteger(target) || target < 0) throw new HttpError(400, '잘못된 곡 번호예요.');
    try {
      await pearJSON('/api/v1/queue', 'PATCH', { index: target });
    } catch (e) {
      // 앱 버전에 따라 위 기능이 없으면, 현재 곡에서 '다음 곡'을 필요한 만큼 눌러요
      const cur = queueCache.cur;
      if (!(cur >= 0) || target <= cur || target - cur > 30) throw new HttpError(501, '이 곡으로 바로 이동할 수 없어요.');
      for (let i = 0; i < target - cur; i++) { await pear('/api/v1/next', 'POST'); await sleep(250); }
    }
    queueCache.at = 0;
    return { ok: true };
  },
};
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  // 할 일 목록: helper\todo.json 에 저장해요 (메모장으로 직접 고쳐도 돼요)
  if (req.url.startsWith('/todo')) {
    const TODO = path.join(DIR, 'todo.json');
    if (req.method === 'GET') { let items = []; try { items = JSON.parse(fs.readFileSync(TODO, 'utf8').replace(/^\uFEFF/, '')).items || []; } catch {} return send(res, 200, { ok: true, items }); }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 200000) req.destroy(); });
      req.on('end', () => {
        try {
          const items = (JSON.parse(body).items || []).filter(t => t && typeof t.text === 'string').slice(0, 200)
            .map(t => ({ id: String(t.id || '').slice(0, 40), text: t.text.slice(0, 200), done: !!t.done }));
          fs.writeFileSync(TODO, JSON.stringify({ items }, null, 2), 'utf8');
          send(res, 200, { ok: true });
        } catch (e) { send(res, 400, { ok: false, error: '저장하지 못했어요.' }); }
      });
      return;
    }
  }
  if (req.method === 'POST' && req.url.startsWith('/log')) {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', () => { log('[위젯 진단]', body.slice(0, 4000)); send(res, 200, { ok: true }); });
    return;
  }
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && u.pathname === '/yt/art') {
    try { return await ytArt(u.searchParams.get('u') || '', res); }
    catch (e) { res.writeHead(502, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
  }
  if (req.method === 'GET' && u.pathname === '/nx/img') {
    try { return await nxImage(u.searchParams.get('u') || '', res); }
    catch (e) { res.writeHead(502, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
  }
  const fn = routes[`${req.method} ${u.pathname}`];
  if (!fn) return send(res, 404, { ok: false, error: 'not found' });
  try { send(res, 200, await fn(u.searchParams)); }
  catch (e) {
    const status = e.status && e.status < 600 ? e.status : 500;
    if (status >= 500) log(`[오류] ${u.pathname}:`, e.message);
    send(res, status, { ok: false, error: e.message || String(e) });
  }
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`[오류] ${PORT}번 포트를 이미 쓰고 있어요. 도우미가 이미 실행 중인지 확인해 주세요.`);
  else console.error(e);
  process.exit(1);
});
// localhost가 IPv6(::1)로 연결될 때도 받도록 둘 다 열어요. (외부 네트워크에는 열지 않아요)
const server6 = http.createServer(server.listeners('request')[0]);
server6.on('error', () => {});
server6.listen(PORT, '::1');
server.listen(PORT, '127.0.0.1', () => {
  log(`Xeneon Edge 위젯 도우미 실행 중 → http://localhost:${PORT}`);
  log(`Steam: ${isPlaceholder(steamCfg.apiKey) ? '설정 필요' : '준비됨'} · 롤: ${isPlaceholder(riotCfg.apiKey) ? '설정 필요' : '준비됨'} · 닌텐도: ${isPlaceholder(nxCfg().sessionToken) ? '로그인 필요' : '준비됨'} · 유튜브 뮤직: 포트 ${ytCfg.port || 26538}`);
  if (!isPlaceholder(riotCfg.apiKey)) syncSeason();
  if (IS_WIN) setTimeout(logAudioDevices, 1500);
});
