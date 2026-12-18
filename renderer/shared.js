/* 쌤의 하루칸 공통 정의 — main(Node)와 화면(브라우저)이 함께 씀 · made by junjunT */
(function (root) {
  const COLORS = {
    cream:    { name: '크림',      bg: '#FFF8E7', ink: '#3B3226', accent: '#E0913A' },
    lemon:    { name: '레몬',      bg: '#FFF3B0', ink: '#3A3420', accent: '#C99700' },
    peach:    { name: '복숭아',    bg: '#FFE2D3', ink: '#4A2E25', accent: '#E9724C' },
    sakura:   { name: '벚꽃',      bg: '#FFE4EC', ink: '#4A2633', accent: '#E2628B' },
    lavender: { name: '라벤더',    bg: '#ECE5FF', ink: '#30284A', accent: '#7B61D9' },
    sky:      { name: '하늘',      bg: '#DDEFFF', ink: '#1F3448', accent: '#2F86D6' },
    mint:     { name: '민트',      bg: '#DAF4EA', ink: '#1F3D33', accent: '#22A57A' },
    lime:     { name: '연두',      bg: '#EAF6D0', ink: '#2E3A1C', accent: '#6FA32B' },
    sand:     { name: '모래',      bg: '#F2E7D5', ink: '#3E3326', accent: '#A9773F' },
    snow:     { name: '눈',        bg: '#F3F7FB', ink: '#26323F', accent: '#4D7FB0' },
    white:    { name: '흰색',      bg: '#FFFFFF', ink: '#222222', accent: '#5B6272' },
    gray:     { name: '회색',      bg: '#E9EAEE', ink: '#2A2C33', accent: '#5B6272' },
    wongo:    { name: '원고지 블루', bg: '#F4F8FF', ink: '#1E3A66', accent: '#2F6FDB', grid: true },
    pop:      { name: '팝아트',    bg: '#FFE45C', ink: '#111111', accent: '#FF3D7F', pop: true },
    navy:     { name: '밤하늘',    bg: '#243049', ink: '#EEF2FA', accent: '#FFD36B', dark: true },
    choco:    { name: '초콜릿',    bg: '#45352E', ink: '#FBEFE3', accent: '#F4A87A', dark: true }
  };

  const SEASONS = {
    spring: { name: '봄',   cal: 'sakura', memo: 'lime',     deco: ['🌸', '🌷', '🌱'] },
    summer: { name: '여름', cal: 'sky',    memo: 'lemon',    deco: ['🌻', '🍉', '🌊'] },
    autumn: { name: '가을', cal: 'peach',  memo: 'sand',     deco: ['🍁', '🍂', '🌰'] },
    winter: { name: '겨울', cal: 'snow',   memo: 'lavender', deco: ['❄️', '⛄', '🎄'] },
    plain:  { name: '기본', cal: 'cream',  memo: 'cream',    deco: [] }
  };

  const SIZES = {
    cal:  { S: [270, 300], M: [330, 350], L: [400, 420], XL: [480, 500] },
    memo: { S: [250, 300], M: [310, 350], L: [380, 420], XL: [460, 500] },
    free: { S: [220, 220], M: [270, 280], L: [330, 340], XL: [400, 420] }
  };
  const SIZE_NAMES = { S: '작게', M: '보통', L: '크게', XL: '아주 크게' };

  function seasonOf(key, date) {
    if (key && key !== 'auto') return key;
    const m = (date || new Date()).getMonth() + 1;
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }

  function defaultState() {
    return {
      app: 'ssamharukan',
      version: 1,
      notes: {},            // 'YYYY-MM-DD': [{t:'글', k:0|1|2}]  k: 0 글, 1 할 일, 2 완료
      free: {},             // id: {title, color, size, lines, b:{x,y,w,h}, order}
      photo: { src: null, shape: 'circle' },
      win: {},              // cal / memo 창 위치·크기
      ui: { sel: null },
      settings: {
        season: 'auto',
        calColor: 'auto',
        memoColor: 'auto',
        layout: 'h',        // h 가로, v 세로, cal 달력만, memo 메모만
        attached: true,
        upcoming: true,
        upcomingFont: 13,
        memoFont: 14,
        weekStart: 0,
        holidays: true,
        alwaysOnTop: false,
        opacity: 1,
        autoStart: true
      }
    };
  }

  const MERGE_KEYS = ['notes', 'settings', 'ui', 'win', 'photo', 'free'];
  function applyPatch(S, p) {
    if (!p) return S;
    for (const k of Object.keys(p)) {
      if (MERGE_KEYS.includes(k) && p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])) {
        S[k] = S[k] || {};
        for (const kk of Object.keys(p[k])) {
          const v = p[k][kk];
          if (v === null) delete S[k][kk];
          else S[k][kk] = v;
        }
      } else {
        S[k] = p[k];
      }
    }
    return S;
  }

  function normalize(S) {
    const d = defaultState();
    if (!S || typeof S !== 'object') return d;
    for (const k of Object.keys(d)) if (S[k] === undefined) S[k] = d[k];
    S.settings = Object.assign({}, d.settings, S.settings || {});
    S.photo = Object.assign({}, d.photo, S.photo || {});
    return S;
  }

  const api = { COLORS, SEASONS, SIZES, SIZE_NAMES, seasonOf, defaultState, applyPatch, normalize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SD = api;
})(this);
