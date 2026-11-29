// 닌텐도 플레이 기록용 로그인 (한 번만 하면 돼요, 약 2년 유지)
// 비밀번호는 이 프로그램이 받지 않아요. 닌텐도 공식 로그인 페이지에서 직접 로그인해요.
// 받은 토큰은 이 폴더의 config.json 에만 저장돼요.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawn } = require('child_process');

const CLIENT = '5c38e31cd085304b';
const CFG_PATH = path.join(__dirname, 'config.json');
if (!fs.existsSync(CFG_PATH) && fs.existsSync(path.join(__dirname, 'config.example.json'))) fs.copyFileSync(path.join(__dirname, 'config.example.json'), CFG_PATH);
const b64u = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function main() {
  const verifier = b64u(crypto.randomBytes(32));
  const state = b64u(crypto.randomBytes(36));
  const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({
    state, redirect_uri: `npf${CLIENT}://auth`, client_id: CLIENT,
    scope: 'openid user user.mii user.email user.links[].id',
    response_type: 'session_token_code', session_token_code_challenge: challenge, session_token_code_challenge_method: 'S256',
  });
  const url = 'https://accounts.nintendo.com/connect/1.0.0/authorize?' + q.toString();

  console.log('');
  console.log('=== 닌텐도 플레이 기록 로그인 ===');
  console.log('');
  console.log('1) 브라우저에서 닌텐도 로그인 페이지가 열려요. (안 열리면 아래 주소를 복사해서 여세요)');
  console.log('');
  console.log(url);
  console.log('');
  console.log('2) 로그인하면 계정 선택 화면이 나와요.');
  console.log('   빨간 "이 사람으로 선택" 버튼을 누르지 말고, 버튼 위에서 마우스 오른쪽 클릭 → "링크 주소 복사".');
  console.log('3) 같이 열린 메모장에 Ctrl+V 로 붙여넣고 Ctrl+S 로 저장하면 끝이에요.');
  console.log('   (helper 폴더의 nintendo-link.txt 파일이에요. 저장하면 자동으로 진행돼요)');
  console.log('');
  try { if (process.platform === 'win32') spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref(); } catch {}

  const LINK = path.join(__dirname, 'nintendo-link.txt');
  fs.writeFileSync(LINK, '', 'utf8');
  let link = '';
  if (process.platform === 'win32') {
    try { spawn('notepad.exe', [LINK], { detached: true, stdio: 'ignore' }).unref(); } catch {}
    console.log('');
    console.log('메모장에 링크를 붙여넣고 저장(Ctrl+S)하기를 기다리는 중… (10분)');
    // 저장되면 바로 알아채요 (메모장은 닫지 않아도 돼요)
    for (let i = 0; i < 600 && !/session_token_code=/.test(link); i++) {
      await new Promise(r => setTimeout(r, 1000));
      try { link = fs.readFileSync(LINK, 'utf8').replace(/^\uFEFF/, '').trim(); } catch {}
    }
  }
  if (!link) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    link = await new Promise(r => rl.question('링크: ', a => { rl.close(); r(a.trim()); }));
  }
  try { fs.unlinkSync(LINK); } catch {}
  const code = (link.match(/session_token_code=([^&\s#]+)/) || [])[1];
  const st = (link.match(/[#&?]state=([^&\s#]+)/) || [])[1];
  if (!code) throw new Error('링크에서 로그인 코드를 찾지 못했어요. "npf' + CLIENT + '://auth#..." 로 시작하는 링크를 붙여넣어 주세요.');
  if (st && decodeURIComponent(st) !== state) throw new Error('다른 로그인 창의 링크예요. 이번에 열린 창에서 다시 복사해 주세요.');

  const res = await fetch('https://accounts.nintendo.com/connect/1.0.0/api/session_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({ client_id: CLIENT, session_token_code: decodeURIComponent(code), session_token_code_verifier: verifier }).toString(),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.session_token) throw new Error('토큰 발급에 실패했어요 (HTTP ' + res.status + '). 링크는 몇 분 안에 써야 해요. 처음부터 다시 해 주세요.');

  // 확인: 플레이 기록을 실제로 받아와 봐요 (게임 수만 표시)
  let note = '';
  try {
    const t = await (await fetch('https://accounts.nintendo.com/connect/1.0.0/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Accept': 'application/json' },
      body: JSON.stringify({ client_id: CLIENT, session_token: j.session_token, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token' }),
    })).json();
    const h = await fetch('https://app-api.znej.nintendo.com/api/v2.0/users/me/play_histories', {
      headers: { 'Authorization': 'Bearer ' + t.access_token, 'Accept': 'application/json', 'gentry-locale': 'ko-KR' } });
    if (h.ok) { const d = await h.json(); note = '플레이 기록 확인: 게임 ' + ((d.playHistories || []).length) + '개'; }
    else note = '플레이 기록 확인 실패 (HTTP ' + h.status + ') — 위젯에서 다시 시도해 볼게요.';
  } catch (e) { note = '플레이 기록 확인 중 오류: ' + e.message; }

  const raw = fs.readFileSync(CFG_PATH, 'utf8').replace(/^﻿/, '');
  const cfg = JSON.parse(raw);
  fs.writeFileSync(CFG_PATH + '.bak', raw, 'utf8');
  cfg.nintendo = Object.assign({}, cfg.nintendo, { sessionToken: j.session_token });
  fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2), 'utf8');

  console.log('');
  console.log('[완료] 로그인 정보를 config.json 에 저장했어요. (도우미 재시작은 필요 없어요)');
  console.log(note);
}

main().catch(e => { console.log(''); console.log('[!] ' + e.message); }).finally(() => console.log(''));
