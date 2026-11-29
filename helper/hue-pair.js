// 휴 브리지 연결 (한 번만 하면 돼요)
// 브리지 가운데 버튼을 누르면 이 PC용 접속 키를 받아 config.json 에 저장해요.
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const CFG_PATH = path.join(__dirname, 'config.json');
if (!fs.existsSync(CFG_PATH) && fs.existsSync(path.join(__dirname, 'config.example.json'))) fs.copyFileSync(path.join(__dirname, 'config.example.json'), CFG_PATH);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ask = q => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, a => { rl.close(); r(a.trim()); }); });

async function findBridge() {
  try {
    const r = await fetch('https://discovery.meethue.com/', { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    if (Array.isArray(j) && j.length) return j[0].internalipaddress;
  } catch {}
  return null;
}

async function main() {
  console.log('');
  console.log('=== 휴 브리지 연결 ===');
  console.log('');
  let ip = await findBridge();
  if (ip) console.log('브리지를 찾았어요: ' + ip);
  else {
    console.log('브리지를 자동으로 찾지 못했어요.');
    console.log('Hue 앱 → 설정 → 브리지 → 브리지 정보의 IP 주소를 입력해 주세요 (예: 192.168.0.10)');
    ip = await ask('IP: ');
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error('IP 주소 형식이 아니에요.');

  console.log('');
  console.log('지금 휴 브리지 가운데의 둥근 버튼을 한 번 눌러 주세요. (60초 동안 기다려요)');
  let user = null;
  for (let i = 0; i < 30 && !user; i++) {
    try {
      const r = await fetch(`http://${ip}/api`, { method: 'POST', body: JSON.stringify({ devicetype: 'xeneon_edge#pc' }), signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      if (j[0] && j[0].success) user = j[0].success.username;
      else if (j[0] && j[0].error && j[0].error.type !== 101) throw new Error(j[0].error.description);
    } catch (e) { if (i === 0) console.log('브리지에 연결 중… (' + e.message + ')'); }
    if (!user) { process.stdout.write('.'); await sleep(2000); }
  }
  console.log('');
  if (!user) throw new Error('버튼 눌림을 확인하지 못했어요. 다시 실행해서 버튼을 눌러 주세요.');

  // 방 목록 보여주기 (기본은 전체 조명 = 0)
  try {
    const g = await (await fetch(`http://${ip}/api/${user}/groups`, { signal: AbortSignal.timeout(5000) })).json();
    const rooms = Object.entries(g).filter(([, v]) => v.type === 'Room' || v.type === 'Zone');
    if (rooms.length) {
      console.log('');
      console.log('방 목록 (특정 방만 켜고 끄려면 config.json 의 hue → group 을 이 번호로 바꾸세요):');
      rooms.forEach(([id, v]) => console.log(`  ${id}: ${v.name}`));
    }
  } catch {}

  const raw = fs.readFileSync(CFG_PATH, 'utf8').replace(/^﻿/, '');
  const cfg = JSON.parse(raw);
  cfg.hue = Object.assign({ group: '0' }, cfg.hue, { ip, user });
  fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
  console.log('');
  console.log('[완료] 휴 브리지 연결 정보를 config.json 에 저장했어요. (기본: 집 전체 조명, 도우미 재시작은 필요 없어요)');
}

main().catch(e => { console.log(''); console.log('[!] ' + e.message); }).finally(() => console.log(''));
