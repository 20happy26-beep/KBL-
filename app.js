/* =====================================================================
   KBL 경영 — v1.3.0
   컴프야V26 감성 KBL 카드 육성 감독 시뮬레이션 (vanilla JS, 빌드 도구 없음)
   데이터: data/players.json, data/teams.json, data/seasons.json, data/best5.json, data/national.json, data/retired.json
   저장: localStorage 'kbl-manage-save-v1'
   ===================================================================== */
(function (global) {
  'use strict';

  /* ---------------------------------------------------------------
     1. 상수 / 확률표 / 비용표
     --------------------------------------------------------------- */
  var VERSION = 'v1.3.0';
  var SAVE_KEY = 'kbl-manage-save-v1';
  var TOTAL_ROUNDS = 72;                                          // 최고 랭크(월드챔피언십 1리그) 라운드 수 = 일정 최대 길이

  // 리그 랭크 24단계 (v1.1.0) — 낮음→높음: 루키3·2·1 → 아마추어3·2·1 → … → 월드챔피언십3·2·1
  var RANK_WORDS = ['루키', '아마추어', '세미프로', '익스트림', '프로', '마스터', '그랜드마스터', '월드챔피언십'];
  var RANK_GAMES = [9, 18, 27, 36, 45, 54, 63, 72];               // v1.1.1: 랭크 묶음(단어)별 팀당 경기수 = 라운드 수
  var RANKS = (function () {
    var out = [];
    for (var g = 0; g < RANK_WORDS.length; g++) {
      for (var t = 3; t >= 1; t--) {
        var idx = g * 3 + (3 - t);
        out.push({ idx: idx, group: g, word: RANK_WORDS[g], tier: t, name: RANK_WORDS[g] + ' ' + t + '리그', short: RANK_WORDS[g] + ' ' + t, games: RANK_GAMES[g] });
      }
    }
    return out;
  })();

  // AI 난이도 스케일 (v1.1.0): 랭크가 오를수록 잠재·성급 계수·강화·훈련이 함께 오른다
  var AI_POT_MULT = 1.13;                                         // AI 팀 잠재 평균(2026–27 선발 5인 잠재 OVR) 보정
  var AI_ENH_OVR = 0.6;                                           // AI 강화 +1당 선발 평균 OVR 보너스
  var AI_TRAIN_OVR = 0.5;                                         // AI 훈련 LV 1당 선발 평균 OVR 보너스

  var AB_KEYS = ['sc', 'th', 'ps', 'rb', 'df', 'ft'];
  var AB_NAME = { sc: '득점', th: '3점', ps: '패스', rb: '리바운드', df: '수비', ft: '자유투' };
  var AB_WEIGHT = { sc: 0.30, th: 0.15, ps: 0.15, rb: 0.20, df: 0.15, ft: 0.05 };

  var STAR_COEF = [0.70, 0.78, 0.86, 0.93, 1.00];      // ★1~★5 능력치 계수
  var STAR_MAX_TRAIN = [2, 4, 6, 8, 10];               // ★별 최대 훈련 레벨 (라이브/시즌)
  var STAR_LB_EXP = [200, 400, 1000, 2000, 3000];       // ★별 한계 돌파 요구 경험치 (같은 카드 재료 경험치도 동일)

  var TRAIN_CARD_EXP = [0, 100, 500, 2000, 10000, 50000];        // 훈련 카드 ★별 경험치
  var TRAIN_REQ = [1000, 2000, 3000, 4500, 6000, 8000, 10000, 12500, 15000, 18000,
                   22000, 26000, 30000, 34000, 38000, 42000, 46000, 50000, 54000, 58000,
                   62000, 66000, 70000, 74000, 78000];          // 훈련 LV n → n+1 필요 경험치 (최대 25레벨)
  var TRAIN_MAX_PER_LV = 10;                                      // 한 번에 넣을 수 있는 훈련 카드 최대 장수

  var ENH_RATE_BASE = [95, 90, 85, 80, 70, 60, 50, 40, 30, 25];   // +n → +n+1 기본 성공 확률(%)
  var ENH_CARD_BONUS = [0, 2, 4, 7, 10, 15];                      // 강화 카드 ★별 성공 확률 보정(%p)
  var ENH_FAIL_BONUS = 3;                                         // 실패 1회당 누적 보정(%p)
  var ENH_FAIL_CAP = 10;                                          // 실패 보정 상한(%p)
  var ENH_FAIL_MAX_STREAK = 10;                                   // 보정 누적 카운트 상한
  var ENH_CRIT_BASE = 5;                                          // 강화 크리티컬 기본 확률(%)
  var ENH_CRIT_DUP = 10;                                          // 동일 선수 카드 1장당 크리티컬 +(%p)
  var ENH_MAX_MATERIALS = 10;                                     // 강화 재료 최대 10장
  var ENH_MAX_BASE = 5;                                           // 기본 최대 강화 (+5)
  var ENH_MAX_HARD = 10;                                          // 절대 최대 강화 (+10)
  var LB_MAX = 5;                                                 // 한계 돌파 최대 5회 (+5 → +10)
  var LIMIT_CARD_EXP = 2000;                                      // 한계 돌파 카드 1장 경험치
  var ENH_STAT_GAIN = 2;                                          // 강화 1단계당 총 능력치 상승 (+2, 0.5 단위)
  var TRAIN_STAT_GAIN = 3;                                        // 훈련 1레벨당 총 능력치 상승 (+3, 0.5 단위)

  var SKILL_BY_AB = { sc: '득점 본능', th: '스나이퍼', ps: '패스 마스터', rb: '리바운드 머신', df: '수비의 달인', ft: '자유투 장인' };
  var SKILL_UP_AT = [3, 5, 7, 9];                                 // 강화 +3·+5·+7·+9 에서 스킬 레벨 +1

  var SET_POINT = [0, 1, 2, 4, 6, 8];                              // 카드 ★별 세트덱 포인트 (★1 1 / ★2 2 / ★3 4 / ★4 6 / ★5 8)
  var AI_SET_BONUS = 15;                                          // AI 팀 세트덱 점수 (고정) — 내 팀 세트덱 점수와 같은 절대값
  var TEAM_POWER_K = 0.15;                                        // 전력 차(선발 평균 OVR + 세트덱 스케일) → 점수 마진 계수 (v1.0.1 재보정: 0.07 → 0.15)
  var HOME_COURT = 2.5;                                           // 홈 어드밴티지 (마진 +2.5점)
  var BASE_SCORE = 81;                                            // 기준 팀 득점

  // 라인업 슬롯: 가드 2 · 포워드 2 · 센터 1
  var LINEUP_SLOTS = [
    { key: 'G1', pos: 'G', name: '가드 1', short: '가드' },
    { key: 'G2', pos: 'G', name: '가드 2', short: '가드' },
    { key: 'F1', pos: 'F', name: '포워드 1', short: '포워드' },
    { key: 'F2', pos: 'F', name: '포워드 2', short: '포워드' },
    { key: 'C1', pos: 'C', name: '센터', short: '센터' }
  ];
  var POS_NAME = { G: '가드', F: '포워드', C: '센터' };

  // v1.2.1: 벤치 7인 (중간 교체 출전 로테이션) — 포지션 제한 없음 · 선발 5인과 중복 불가
  var BENCH_SLOTS = 7;
  var BENCH_POWER_W = 0.06;                                       // 벤치 평균 OVR 일부를 경기 시뮬 전력에 보너스 (최대 약 +3.6)
  // v1.2.1: 📅 출석체크 7일 주기 보상표 (7일 완주 후 다음날 Day1부터 다시)
  var ATTEND_REWARDS = [
    { pt: 2000 },
    { tc: [0, 0, 2, 0, 0, 0] },
    { pt: 3000 },
    { hc: [0, 0, 2, 0, 0, 0] },
    { pt: 5000 },
    { tc: [0, 0, 0, 1, 0, 0] },
    { scoutTicket: 1 }
  ];
  // v1.2.1: 🎆 2027 새해맞이 이벤트 — 실제 날짜 기준 기간 내 1회 참여 보상
  var NEWYEAR_EVENT = {
    start: '2026-12-28', end: '2027-01-07',
    reward: { pt: 20270, cash: 20270000, cube: 1, scoutTicket: 1 }
  };

  // 패치노트 (최신이 위)
  var PATCH_NOTES = [
    {
      version: 'v1.3.0', date: '2027-01-01', title: '영구결번(5성) 등급 & 영구결번 시즌 추가',
      items: [
        '🏆 <b>영구결번(★5) 등급</b> 추가 — KBL 10개 구단이 공식 지정한 <b>영구결번 선수 12명</b>이 <b>영구결번 시즌</b> 카드로 등장합니다.',
        '🃏 카드 성능 — <b>★5 고정</b> · <b>능력치 ×1.10</b>(시그니처 ×1.08 위) · 최대 훈련 10 (+돌파 5) · <b>강화 +5까지 하락 없음</b> · 승급 불가 · <b>세트덱 포인트 8</b>(그 구단 프랜차이즈로 합산).',
        '🎽 <b>영구결번 전용 카드 디자인</b> — 로열 네이비·골드 프레임, 금빛 <b>영구결번</b> 리본 배지, 등번호 메달(#6 · #10 · #12 · #32 …), 홀로그램 광택. 카드에는 <b>#등번호 · 헌액 연도 · 영구결번</b>이 표시됩니다.',
        '🏛 <b>「🏆 영구결번 헌액」</b> — 선수단 상단 · 홈 · 스카우트에서 열리는 별도 화면. 영구결번 레전드를 골라 <b>P 80,000 + ₩8,000만 + 💠 홀로그램 큐브 3개</b>로 <b>영구결번 ★5</b> 카드를 헌액합니다(선수당 1장 · 베이스 카드 불필요).',
        '🔎 선수단 <b>종류 필터</b>에 <b>영구결번</b> 추가 — 보유한 영구결번 카드만 모아 볼 수 있습니다. 기존 저장 데이터는 그대로 이어서 플레이됩니다.',
        '📋 포함 12명 — 허재(원주 DB #9) · 이상민(부산 KCC #11) · 추승균(부산 KCC #4) · 김유택(울산 현대모비스 #14) · 우지원(울산 현대모비스 #10) · 양동근(울산 현대모비스 #6) · 함지훈(울산 현대모비스 #12) · 전희철(서울 SK #13) · 문경은(서울 SK #10) · 김주성(원주 DB #32) · 양희종(안양 정관장 #11) · 김현준(서울 삼성 #10).'
      ]
    },
    {
      version: 'v1.2.3', date: '2026-12-28', title: '로딩 스플래시 — KBL 경영 타이틀 이미지',
      items: [
        '🏀 <b>로딩 스플래시</b> — 게임을 처음 열면 <b>KBL 경영 타이틀 이미지</b>(조명이 떨어지는 야간 경기장 위 불타는 농구공)가 화면 가득 뜨고, 데이터를 다 읽어 첫 화면이 준비되면 부드럽게 사라집니다.',
        '이미지: <code>assets/splash.jpg</code> (1080×1920) · 사라질 때 페이드 아웃.'
      ]
    },
    {
      version: 'v1.2.2', date: '2026-12-28', title: '리그 화면 서브 탭 분리 — 팀순위 · 기록 · 일정 · 경기 진행',
      items: [
        '⚔️ <b>리그 화면 서브 탭 4개</b> — 하단 <b>리그</b> 탭을 누르면 화면 위에 <b>💠 팀순위 · 📊 기록 · 📅 일정 · 🏟 경기 진행</b> 서브 탭 바가 나옵니다. 기본은 <b>팀순위</b>이고, 고른 서브 탭은 세션 동안 유지됩니다.',
        '💠 <b>팀순위</b> — 기존 리그 순위표(경기 · 승 · 패 · 승률 · 득점 · 실점 · 득실)와 <b>🏆 포스트시즌 대진 브래킷</b>(있을 때)을 모았습니다. 시즌이 끝났으면 시상 결과 · 새 시즌 시작 버튼도 있습니다.',
        '📊 <b>기록</b> (새 화면) — ① 팀별 <b>경기당 평균 득점 · 실점 · 득실</b> ② 이번 시즌 내 팀 경기 박스스코어를 누적한 <b>내 팀 선수 기록</b>(출전 경기 · 누적·경기당 평균 득점 · 리바운드 · 어시스트) ③ <b>한 경기 최다 득점</b> 하이라이트(팀 · 선수). 스틸 · 블록은 박스스코어에 없어 기록하지 않습니다.',
        '📅 <b>일정</b> — 전체 라운드 일정/결과(라운드별 5경기 · 점수 · 승자 · OT)를 한 화면에. <b>다음 라운드</b>를 강조하고 <b>「🏀 내 팀 경기만」</b> 토글로 내 팀 경기만 볼 수 있습니다. <b>🏆 포스트시즌 일정</b>(시리즈별 경기 · 결과 · 예정)도 함께 표시합니다.',
        '🏟 <b>경기 진행</b> — 기존 리그 화면의 다음 경기 패널(정규리그 · 포스트시즌)과 <b>[다음 경기 진행] / [라운드 진행 (5경기)]</b> 버튼, <b>최근 경기</b> 결과 목록. 시즌 종료 시 우승 패널과 <b>[새 시즌 시작]</b>도 여기에 있습니다. 홈의 다음 경기 패널 · 버튼은 그대로입니다.',
        '💾 <b>저장</b> — <code>save.league.myStats</code>(시즌 선수 누적 기록) 추가. 시즌이 바뀌면 초기화되고, v1.2.2 이전에 치른 경기는 최근 8경기만 저장되어 있어 누적에 포함되지 않습니다(다음 경기부터 쌓입니다).'
      ]
    },
    {
      version: 'v1.2.1', date: '2026-12-28', title: '벤치 7인 로테이션 · 새해맞이 이벤트 · 출석체크 · 서브 화면 분리',
      items: [
        '🔄 <b>벤치 7인</b> — 라인업 화면에 <b>선발 5인 + 벤치 7자리</b>를 추가했습니다. 벤치에는 <b>포지션 제한 없이</b> 아무 카드나(조커 제외) 넣을 수 있고, 선발 카드와 같은 카드를 동시에 넣을 수 없습니다. 벤치 자리를 누르면 보유 카드 목록이 열리고, 다른 벤치 자리의 선수를 고르면 서로 바뀝니다. <b>⚡ 자동 편성</b>은 선발을 채운 뒤 남은 최고 OVR 카드로 벤치까지 채웁니다.',
        '🏀 <b>경기 중 교체 출전</b> — 벤치 7명이 경기 중 로테이션으로 출전합니다. 선발은 28~34분, 벤치는 각 6~12분(팀 합계 200분)을 뛰고 박스스코어에 <b>출전 시간</b>과 함께 모두 기록됩니다. 벤치 OVR이 낮으면 공격·리바운드·어시 기여가 자연스럽게 줄어듭니다. 경기 결과 창에 <b>「🔄 벤치: OO 10점 …」</b> 요약이 표시됩니다.',
        '⚡ <b>전력</b> — 내 팀 전력 = 선발 5인 평균 OVR + 세트덱(그대로)에, 시뮬레이션에서만 <b>벤치 보너스</b>(벤치 평균 OVR·인원 비례, 최대 약 +3.6)가 소폭 더해집니다. 리그·포스트시즌 경기 모두 적용됩니다.',
        '🎆 <b>2027 새해맞이 이벤트</b> — 별도 전체 화면! (2026-12-28 ~ 2027-01-07) 밤하늘·폭죽 연출과 함께 <b>참여 보상 1회</b>: 포인트 20,270 + 자금 ₩2,027만 + 💠 홀로그램 큐브 ×1 + 🎟 스카우트권 ×1. 홈 배너 · 이벤트 탭에서 들어갑니다.',
        '📅 <b>출석체크</b> — 별도 전체 화면! 하루 1회 출석하고 7일 주기 보상판(Day1~Day7: P 2,000 / 훈련 2★ ×2 / P 3,000 / 강화 2★ ×2 / P 5,000 / 훈련 3★ ×1 / 🎟 스카우트권 ×1)을 받습니다. 7일 완주 후 다음날 Day1부터 다시 시작, 연속 출석 일수와 초기화까지 남은 시간을 표시합니다.',
        '📄 <b>서브 화면 분리</b> — 🇰🇷 국가대표 소집 · ⭐ BEST5 영입 · 🎫 패스를 모달이 아닌 <b>전체 화면(page)</b>으로 옮겼습니다(상단 <b>← 뒤로</b> 버튼). 기존의 선택·확인·연출 동작은 그대로입니다.',
        '💾 <b>저장</b> — <code>save.bench</code>(7칸) · <code>save.attend</code> · <code>save.newyear</code> 추가. v1.2.0.6 저장(bench 없음)은 불러올 때 남은 최고 OVR 카드로 벤치를 자동 편성합니다. 소모·중복된 카드는 방어합니다.'
      ]
    },
    {
      version: 'v1.2.0.6', date: '2026-12-28', title: '아마추어 3리그 이상 포스트시즌 — 4강 · 결승',
      items: [
        '🏆 <b>포스트시즌</b> — <b>아마추어 3리그 ~ 월드챔피언십 1리그</b>는 정규리그가 끝나면 바로 시즌을 끝내지 않고 <b>포스트시즌</b>을 치릅니다. 정규리그 상위 4팀이 진출 — <b>4강: 1위 vs 4위 · 2위 vs 3위 (3판 2선)</b> → <b>결승: 4강 승자끼리 (5판 3선)</b>. 상위 시드가 4강 1·3차전, 결승 1·3·5차전 홈 경기입니다. 루키 3~1리그는 지금처럼 정규리그 1위가 우승·승격(포스트시즌 없음).',
        '🎮 <b>진행</b> — 홈·리그의 <b>「다음 경기 진행」</b> 버튼으로 포스트시즌 경기도 한 경기씩 진행합니다. 결과 창에 <b>시리즈 전적</b>(예: 4강 2-1)이 함께 표시되고, 내 팀이 없는 시리즈(다른 쪽 4강 · 내 팀 탈락 후 남은 대진)는 <b>자동 시뮬</b>로 진행됩니다. 내 팀이 탈락하거나 결승이 끝나면 남은 경기를 자동으로 마치고 시상식이 열립니다.',
        '⚔️ <b>리그 화면</b>에 <b>🏆 포스트시즌 대진 브래킷</b>(4강 2경기 + 결승, 시리즈 스코어)을 추가했습니다. 홈·리그의 다음 경기 패널에는 <b>「🏆 포스트시즌 4강 1차전 · vs OO (시리즈 0-0)」</b>처럼 표시되고, 포스트시즌 중에는 「라운드 진행 (5경기)」 버튼이 나오지 않습니다.',
        '🥇 <b>보상·승격</b> — <b>포스트시즌 우승 = 시즌 우승</b> → 다음 랭크 승격 + 우승 보상(seasonPrizeFor 우승 티어). 포스트시즌에서 탈락하면 승격 없음(같은 랭크 유지)이고 보상은 정규리그 최종 순위(2~4위 / 5위 이하) 기준입니다. 시상식에 <b>포스트시즌 결과 요약</b>(4강 탈락 · 결승 탈락(준우승) · 우승)을 표시합니다. 루키 3리그 우승 5성 선수 선택권은 루키 3리그 전용 그대로입니다.',
        '💾 <b>저장</b> — 포스트시즌 대진·시리즈 스코어·진행 상태를 <code>save.league.po</code>에 저장합니다. v1.2.0.5 저장 호환: 정규리그 진행 중이면 po=null, 이미 정규리그가 끝난 저장은 불러올 때 포스트시즌 대진을 새로 편성합니다(이미 시즌이 종료된 저장은 그대로). 깨진 po 데이터는 방어합니다.',
        '📖 도움말에 <b>🏆 포스트시즌</b> 규칙을 추가했습니다.'
      ]
    },
    {
      version: 'v1.2.0.5', date: '2026-12-28', title: 'BEST5 영입 절차 · 상점 탭 · 조커 카드 · 홀로그램 큐브',
      items: [
        '⭐ <b>BEST5 영입</b> — 스카우트에서 BEST5를 빼고, <b>「⭐ BEST5 영입」</b> 전용 화면(💠 홀로그램 큐브 재료)<b>으로 옮겼습니다</b>. 선택한 시즌의 베이스 카드 1장 + 💠 홀로그램 큐브 N개(선수 OVR에 따라 1~5개) + P 30,000 + ₩5,000만 + 3★ 카드 10장(아무거나)을 넣으면 그 카드가 <b>BEST5 ★5</b>로 변신합니다(강화·훈련·스킬 유지, 능력치 ×1.05).',
        '💠 <b>홀로그램 큐브</b> — 새 재화. 주간 패스 7일차 ×1, 월간 패스 7·14·21·28일차 ×1 · 30일차 ×2 보상으로 얻고, 상점에서도 살 수 있습니다. 상단바·홈·보유 재화에 표시됩니다.',
        '🛒 <b>상점 탭</b> (하단 탭 7개: 홈·선수단·라인업·스카우트·리그·이벤트·상점) — 포인트·자금으로 <b>훈련 돌파권 · 한계 돌파 카드 · 훈련 재분배권 · 훈련/강화 카드(2★·3★·4★) · 홀로그램 큐브</b>와 <b>조커 카드 ★1~★5</b>를 수량을 골라 구매합니다(구매 확인 → 즉시 지급).',
        '🃏 <b>조커 카드 ★1~★5</b> — OVR <b>?</b> · 능력치 없음. <b>어떤 카드든 1장 대체</b>합니다: 국가대표 소집의 4★·3★ 자리, BEST5 영입의 3★ 자리, 훈련 카드·강화 카드 재료 자리에서 <b>「🃏 조커 사용」</b> 토글로 빈자리를 채웁니다. <b>경기 출전·라인업 등록 불가</b>(선수단·라인업 목록에 나오지 않음).',
        '🎯 스카우트 탭은 <b>라이브 · 시즌</b> 2종만 남았습니다 (국대 스카우트 · BEST5 스카우트 삭제).'
      ]
    },
    {
      version: 'v1.2.0.4', date: '2026-12-28', title: '국가대표 소집 (국대 스카우트 폐지)',
      items: [
        '🇰🇷 <b>국가대표 소집</b> — 스카우트의 국대 세그먼트를 없애고, 선수단 상단 · 홈의 <b>「🇰🇷 국가대표 소집」</b> 화면으로 옮겼습니다. 국대 후보 38명 목록에서 선수를 고르고 <b>그 선수의 베이스 카드 1장</b>(국대가 아닌 보유 카드) + <b>P 50,000</b> + <b>₩5,000만</b> + <b>4★ 카드 1장(아무거나)</b> + <b>3★ 카드 5장(아무거나)</b>을 넣으면 베이스 카드가 <b>국대 ★5</b>(능력치 ×1.05)로 변신합니다. 강화 · 훈련 레벨 · 스킬은 유지됩니다.',
        '🎬 <b>소집 연출</b> — 어두운 화면 → 태극기 · 광채 · 플래시 → <b>「🇰🇷 대한민국 대표팀 소집!」</b> → 국대 카드 등장 (CSS 애니메이션 · 동작 줄이기 설정 시 즉시 표시).',
        '✅ 이미 국대 카드를 가진 선수는 <b>소집 완료</b>로 표시됩니다. 국대 카드는 소집으로만 획득합니다.'
      ]
    },
    {
      version: 'v1.2.0.3', date: '2026-12-28', title: '리그 탭 랭크 사다리 → 안내로 이동',
      items: [
        '⚔️ <b>리그 탭 정리</b> — 리그 화면 맨 위의 24칸 <b>랭크 사다리</b>와 <b>🤖 AI 난이도</b> 패널을 리그 화면에서 뺐습니다. 리그 탭을 열면 바로 <b>다음 경기 · 리그 순위 · 일정</b>이 보입니다.',
        '🏆 <b>리그 랭크 안내</b> — 리그 탭 머리의 <b>「🏆 리그 랭크 안내」</b> 버튼(또는 도움말 <b>?</b> → <b>🏆 리그 랭크</b> 탭)에서 24단계 랭크 사다리와 현재·다음 랭크의 AI 난이도를 확인할 수 있습니다.',
        '🏅 상단바·홈의 현재 랭크 배지(예: 루키 3리그)는 그대로 유지됩니다.'
      ]
    },
    {
      version: 'v1.2.0.2', date: '2026-12-28', title: '선발 배지 위치 · 성급/종류별 카드 배경 장식',
      items: [
        '🏅 <b>선발 배지 위치</b> — 선발 카드의 <b>선발</b> 배지를 얼굴 한가운데(사진 상단)에서 <b>카드 오른쪽 아래(사진 우하단 · 연도 배지 위)</b>로 옮겨 선수 얼굴을 가리지 않습니다. NEW · 중복 배지와도 겹치지 않습니다.',
        '⭐ <b>성급별 배경 장식</b> — ★3 은은한 사선 무늬·광택, ★4 원형 광채 + 별 반짝임, ★5 금빛 테두리 + 방사형 광선 + 별 반짝임으로 단계적으로 화려해집니다.',
        '🔥 <b>종류별 배경 패턴</b> — 임팩트(불꽃 사선) · BEST5(레드/골드 무늬) · 국대(태극 느낌) · 올스타(별무늬) · 시그니처(홀로그램) · 시즌(사선 무늬)이 각자 색 콘셉트에 맞는 무늬를 더합니다. 사진(얼굴)은 가리지 않고 카드 몸체·사진 배경에만 들어갑니다.',
        '🖼️ 카드 상세의 사진(<code>.detail-photo</code>)에도 같은 장식이 적용됩니다.'
      ]
    },
    {
      version: 'v1.2.0.1', date: '2026-12-28', title: '과거 시즌 선수 사진 추가',
      items: [
        '🖼️ <b>과거 시즌 카드까지 선수 사진</b> — 이제 카드의 <b>선수 id</b>로 KBL 공식 사진 URL(<code>https://kbl.or.kr/files/kbl/players-photo/{id}.png</code>)을 불러옵니다. 2026–27 명단에 없는 은퇴·과거 선수(김주성 · 양동근 · 문태종 · 라건아 등)도 카드에 얼굴이 나옵니다.',
        '사진이 없는 선수(404)는 기존처럼 <b>실루엣</b>으로 자동 대체됩니다. 카드 종류·시즌 구분 없이 모든 카드에 적용됩니다. — 시즌 데이터 고유 선수 id <b>1,085명 전원 200 OK</b> 확인.'
      ]
    },
    {
      version: 'v1.2.0', date: '2026-12-28', title: '국대 카드 ★5 · 주간/월간 패스 · 시즌 스카우트 무작위 · 스카우트 가격 인상',
      items: [
        '🇰🇷 <b>국대 카드(★5) 추가</b> — 실제 국가대표(태극마크) 선발 이력이 있는 38명(2014 인천 금메달 · 2019 월드컵 · 2022 아시안컵 · 2023 항저우 AG · 2024 파리 올림픽 사전예선 · 2025 아시안컵 · 2026 아이치·나고야 AG 금메달)을 각자의 <b>베스트 시즌 기록</b> 기준으로 국대 ★5 카드로 만들었습니다. 능력치 ×1.05 · 최대 훈련 10 (+돌파 5) · 강화 +5까지 하락 없음 · 승급 불가.',
        '🎯 <b>🇰🇷 국대 스카우트</b> 추가 — 국대 풀 38명 중 1장(전원 ★5). 1회 ₩3,000만 / 10회 ₩2억 7,000만.',
        '📅 <b>시즌 스카우트 연도 선택 제거</b> — 누르면 30개 시즌 중 무작위(균등)로 뽑습니다. 등급 확률(★5 8% · ★4 27% · ★3 65%)은 유지.',
        '🎫 <b>주간·월간 패스</b> (이벤트 탭) — 게임 <b>자금</b>으로 구매. 주간 패스 ₩2,000만(7일) / 월간 패스 ₩8,000만(30일). 구매 즉시 보상 + 기간 동안 <b>매일 1회</b> 일일 보상, 남은 일수 D-N과 오늘 수령 여부 표시, 기간 종료 후 재구매 가능. 실제 날짜 기준(localStorage에 만료 시각 저장).',
        '💰 <b>스카우트 가격 인상</b> — 라이브·시즌 1회 ₩800만 / 10회 ₩6,400만, BEST5 1회 ₩2,500만 / 10회 ₩2억 2,000만. 도움말·확률표 가격 문구도 갱신.'
      ]
    },
    {
      version: 'v1.1.2.1', date: '2026-12-28', title: '주요 선수 라이브 ★1 카드 중복 지급 제거',
      items: [
        '🎁 시작 시 임팩트 ★4로 영입한 주요 선수(외국인 1명 · 국내 1명)의 <b>라이브 ★1 카드 중복 지급을 없앴습니다</b> — 그 두 선수는 임팩트 ★4 카드 1장만 받습니다.',
        '예: KT 14명 → 라이브 ★1 12장 + 임팩트 ★4 2장(배스 · 문정현) = 선수 14명.',
        '🎁 선수단 지급 완료(STEP 3 / 3) 문구도 실제 카드 장수에 맞게 표시합니다. (이미 시작한 세이브는 그대로 유지)'
      ]
    },
    {
      version: 'v1.1.2', date: '2026-12-28', title: '강화 화면 스크롤이 맨 위로 튀는 문제 수정',
      items: [
        '⚒ 카드 상세 · 강화 화면에서 <b>강화 카드 수량(+/-) · 동일 선수 카드 선택 · 강화 적용</b> 후 다시 그려질 때 스크롤이 맨 위로 튀던 문제를 수정했습니다.',
        '이제 모달이 다시 그려져도 보던 스크롤 위치(내용 영역 · 강화 로그 · BEST5 · 선수단 지급 그리드)를 그대로 유지합니다. 모달을 새로 열거나 탭을 바꿀 때는 맨 위부터 시작합니다.'
      ]
    },
    {
      version: 'v1.1.1', date: '2026-12-28', title: '랭크 묶음별 시즌 경기수',
      items: [
        '⚔️ <b>랭크 묶음별 시즌 경기수</b> — <b>루키 9 / 아마추어 18 / 세미프로 27 / 익스트림 36 / 프로 45 / 마스터 54 / 그랜드마스터 63 / 월드챔피언십 72</b> 경기(라운드). 랭크 묶음(단어)이 바뀔 때마다 9경기씩 늘어나고, 같은 묶음 안 3·2·1부는 경기수가 같습니다.',
        '📅 라운드 수 = 팀당 경기수 (10구단 · 라운드당 5경기). 홈·리그의 <b>라운드 x / N</b> 표기, 일정, 시즌 종료 판정이 모두 현재 랭크 기준으로 바뀝니다.',
        '⚖️ 짧은 시즌도 상대별로 최대한 고르게, 홈/원정 균형을 맞춘 일정을 씁니다 (예: 루키 9라운드 = 9개 상대와 1경기씩, 아마추어 18라운드 = 홈·원정 1경기씩).'
      ]
    },
    {
      version: 'v1.1.0', date: '2026-12-28', title: '리그 랭크 24단계 · AI 난이도 · 우승 승격 · 5성 선수 선택권',
      items: [
        '🪜 <b>리그 랭크 24단계</b> — 루키 3리그에서 시작해 <b>루키 3~1 → 아마추어 3~1 → 세미프로 3~1 → 익스트림 3~1 → 프로 3~1 → 마스터 3~1 → 그랜드마스터 3~1 → 월드챔피언십 3~1</b>. 시작 랭크는 <b>루키 3리그</b>입니다.',
        '🏅 홈 헤더(상단·히어로)와 <b>리그 탭</b>에 현재 랭크 배지, 리그 탭에 24단계 <b>랭크 사다리</b>(현재 강조 · 다음 랭크 · 최고 랭크)를 추가.',
        '🤖 <b>AI 난이도 스케일</b> — 랭크가 높을수록 AI의 <b>카드 성급(★1→★5)</b> · <b>강화(+0→+10)</b> · <b>훈련(LV 0→25)</b> · <b>선발 평균 OVR(50대→90대)</b>가 함께 올라갑니다. 리그 탭에서 현재·다음 랭크의 AI 난이도를 확인할 수 있습니다.',
        '🏆 <b>승격</b> — 시즌 우승(1위)하면 <b>다음 랭크로 승격</b>. 우승하지 못하면 같은 랭크 유지(강등 없음), 최고 랭크(월드챔피언십 1리그) 우승은 최고 랭크 유지.',
        '⭐ <b>루키 3리그 우승 보상 — 5성 선수 선택권</b>: 6인(배스·킹·워니·칸터·마레이·알루마) 중 1명을 <b>라이브 ★5</b>로 영입. 티켓으로 저장되어 홈·이벤트 탭에서 사용합니다.',
        '🎁 <b>랭크별 시즌 보상</b> — 자금 · 포인트 · 훈련/강화 카드 · 희귀 아이템이 랭크가 높을수록 커집니다.',
        '🎬 <b>시작 흐름 변경</b> — 개막 5성 선택 이벤트를 시작에서 제거: 감독 이름 → 구단 선택 → 🤝 외국인 1명 → 🇰🇷 국내 1명 → 🎁 선수단 지급(3단계)으로 끝. AI 시즌 성장(+3%)은 없어지고 매 시즌 그 랭크의 난이도로 리셋됩니다.',
        '💾 v1.0.1 저장 호환 — 랭크가 없던 저장은 <b>루키 3리그</b>로 이어 가고, 진행 라운드가 새 경기수(9)를 넘으면 그 시즌을 종료 처리한 뒤 새 시즌을 시작합니다.'
      ]
    },
    {
      version: 'v1.0.1', date: '2026-12-28', title: '라인업 설정 + 전력 = 선발 5인 평균 OVR',
      items: [
        '👥 <b>라인업 설정</b> 추가 — <b>가드 2 · 포워드 2 · 센터 1</b> 선발 5인을 직접 선택. 자리를 누르면 그 포지션 카드만 고를 수 있고, 다른 자리의 선수를 고르면 서로 바뀝니다(스왑).',
        '⚡ <b>자동 편성</b> 버튼 — 포지션별 최고 OVR 카드로 선발 5인을 한 번에 채웁니다.',
        '🏅 선발로 지정된 카드에 <b>선발 배지</b> (선수단 그리드 · 라인업 화면).',
        '📊 <b>전력 계산 변경</b> — 내 팀 전력 = <b>선발 5인 평균 OVR</b>(소수 1자리) + <b>세트덱 점수</b>. 예: 선발 OVR 80+79+58+58+44 → 평균 63.8 + 세트덱 14 = 전력 77.8.',
        '🏀 경기 시뮬레이션 · 박스스코어 · 선수 득점 분배도 <b>선발 5인</b> 기준으로 변경.',
        '📈 리그 평균 · AI 팀 전력도 선발 5인 평균 OVR 기준으로 다시 맞추고, 예상 승률 계산식을 새 전력 스케일에 맞춰 재보정했습니다.',
        '🃏 세트덱은 선발 5인 카드 기준 그대로 (같은 teamId, 전신 포함 2장 이상 → 카드 세트덱 포인트 합).',
        '📜 도움말에 <b>패치노트</b> 탭 추가.'
      ]
    },
    {
      version: 'v1.0.0', date: '2026-12-28', title: '최초 공개',
      items: [
        '🏀 <b>2026–27 KBL 선수 132명</b> · 31개 시즌 카드 4,219장 · BEST5 152장 데이터.',
        '🎴 카드 6종 — 라이브 · 시즌 · 임팩트 · 시그니처 · BEST5 · 올스타.',
        '🎓 훈련 · ⚒ 강화 · 🔓 한계 돌파 · ⬆️ 승급.',
        '🃏 세트덱 — 카드 ★별 세트덱 포인트, 같은 프랜차이즈 2장 이상부터 합산.',
        '🎯 스카우트 3종 — 라이브 · 시즌 · BEST5.',
        '⚔️ 10구단 72라운드 정규리그 · 박스스코어 · 시즌 시상.',
        '🎁 가이드 미션 8단계 · 스카우트권 · 포지션 선택권 · 선수 선택 영입권 · BEST5 선택팩.'
      ]
    }
  ];

  // 카드 종류 8종 (v1.2.0: 국대 / v1.3.0: 영구결번 추가)
  var TYPE_SPEC = {
    live: { key: 'live', name: '라이브', coef: 1.00, train: 'star', protect: 99, fixedStar: 0, promote: true },
    season: { key: 'season', name: '시즌', coef: 1.00, train: 'star', protect: 5, fixedStar: 0, promote: true },
    impact: { key: 'impact', name: '임팩트', coef: 1.04, train: 8, protect: 7, fixedStar: 4, promote: false },
    signature: { key: 'signature', name: '시그니처', coef: 1.08, train: 15, protect: 5, fixedStar: 5, promote: false },
    best5: { key: 'best5', name: 'BEST5', coef: 1.05, train: 10, protect: 3, fixedStar: 5, promote: false },
    allstar: { key: 'allstar', name: '올스타', coef: 1.05, train: 10, protect: 99, fixedStar: 5, promote: false },
    national: { key: 'national', name: '🇰🇷 국대', coef: 1.05, train: 10, protect: 5, fixedStar: 5, promote: false },
    retired: { key: 'retired', name: '영구결번', coef: 1.10, train: 10, protect: 5, fixedStar: 5, promote: false }
  };
  var TYPE_ORDER = ['live', 'season', 'impact', 'allstar', 'best5', 'signature', 'national', 'retired'];
  // v1.3.0: 영구결번 — 시즌 값(가상 시즌 키) · 헌액 비용
  var RETIRED_SEASON_KEY = '영구결번';
  var RETIRED_COST = { pt: 80000, cash: 80000000, cube: 3 };

  // 스카우트 설정 (자금 = 원) — v1.2.0.4·v1.2.0.5: 라이브 / 시즌 2종 (국대 소집 · BEST5 영입은 전용 메뉴로 분리)
  var SCOUT = {
    live: { cost1: 8000000, cost10: 64000000, typeRate: { live: 90, impact: 6, allstar: 3, signature: 1 }, starRate: { 5: 3, 4: 10, 3: 22, 2: 30, 1: 35 } },
    season: { cost1: 8000000, cost10: 64000000, starRate: { 5: 8, 4: 27, 3: 65 } }
  };
  var SCOUT_SPECIAL_MIN_STAR = 4;

  // v1.2.0.4 · v1.2.0.5: 국가대표 소집 / BEST5 영입 비용
  var NATIONAL_COST = { pt: 50000, cash: 50000000, star4: 1, star3: 5 };
  var BEST5_COST = { pt: 30000, cash: 50000000, star3: 10 };
  // 홀로그램 큐브 요구 수량 (BEST5) — 선수 시즌 OVR 기준 결정적 산정: ≤74 1개 / 75~79 2개 / 80~84 3개 / 85~89 4개 / ≥90 5개
  function best5CubeReqOf(ovr) { return clamp(1 + Math.ceil((Number(ovr) - 74) / 5), 1, 5); }

  // v1.2.0.5: 상점 (포인트 = 'pt' / 자금 = 'cash')
  var SHOP_ITEMS = [
    { id: 'tbreak', cat: 'item', ico: '🎫', name: '훈련 돌파권', desc: '최대 훈련 레벨 +5 (1장)', cur: 'cash', price: 5000000 },
    { id: 'limitCard', cat: 'item', ico: '💎', name: '한계 돌파 카드', desc: '한계 돌파 경험치 +2,000', cur: 'cash', price: 4000000 },
    { id: 'reroll', cat: 'item', ico: '🔄', name: '훈련 재분배권', desc: '훈련 능력치 무작위 재분배', cur: 'cash', price: 3000000 },
    { id: 'cube', cat: 'item', ico: '💠', name: '홀로그램 큐브', desc: 'BEST5 영입 재료 · 선수마다 요구 수량 다름', cur: 'cash', price: 10000000 },
    { id: 'tc2', cat: 'card', ico: '🎴', name: '훈련 카드 2★', desc: '훈련 경험치 +500', cur: 'pt', price: 1500 },
    { id: 'tc3', cat: 'card', ico: '🎴', name: '훈련 카드 3★', desc: '훈련 경험치 +2,000', cur: 'pt', price: 5000 },
    { id: 'tc4', cat: 'card', ico: '🎴', name: '훈련 카드 4★', desc: '훈련 경험치 +10,000', cur: 'pt', price: 18000 },
    { id: 'hc2', cat: 'card', ico: '⚒', name: '강화 카드 2★', desc: '강화 성공 확률 +4%p', cur: 'pt', price: 1500 },
    { id: 'hc3', cat: 'card', ico: '⚒', name: '강화 카드 3★', desc: '강화 성공 확률 +7%p', cur: 'pt', price: 5000 },
    { id: 'hc4', cat: 'card', ico: '⚒', name: '강화 카드 4★', desc: '강화 성공 확률 +10%p', cur: 'pt', price: 18000 },
    { id: 'joker1', cat: 'joker', ico: '🃏', star: 1, name: '조커 카드 ★1', cur: 'cash', price: 2000000 },
    { id: 'joker2', cat: 'joker', ico: '🃏', star: 2, name: '조커 카드 ★2', cur: 'cash', price: 5000000 },
    { id: 'joker3', cat: 'joker', ico: '🃏', star: 3, name: '조커 카드 ★3', cur: 'cash', price: 9000000 },
    { id: 'joker4', cat: 'joker', ico: '🃏', star: 4, name: '조커 카드 ★4', cur: 'cash', price: 15000000 },
    { id: 'joker5', cat: 'joker', ico: '🃏', star: 5, name: '조커 카드 ★5', cur: 'cash', price: 30000000 }
  ];
  function shopItemById(id) { for (var i = 0; i < SHOP_ITEMS.length; i++) if (SHOP_ITEMS[i].id === id) return SHOP_ITEMS[i]; return null; }     // 특수 카드(임팩트/올스타/시그니처) 풀: 라이브 realStar 4~5 (26명)

  // v1.2.0: 주간·월간 패스 — 게임 자금으로 구매, 실제 날짜 기준으로 기간·일일 수령 관리
  var PASS_MS_DAY = 24 * 60 * 60 * 1000;
  function buildMonthlyDaily() {
    var out = [];
    for (var d = 1; d <= 30; d++) {
      var r = { pt: 5000 };
      if (d === 30) { r.posPick = 1; r.tc = { 4: 1 }; r.hc = { 4: 1 }; r.cube = 2; }
      else if (d % 2 === 1) { r.tc = { 2: 2 }; }
      else { r.hc = { 2: 2 }; }
      if (d === 7 || d === 14 || d === 21 || d === 28) { r.scoutTicket = 1; r.cube = 1; }
      out.push(r);
    }
    return out;
  }
  var PASS_DEFS = {
    weekly: {
      key: 'weekly', name: '주간 패스', ico: '🎫', days: 7, cost: 20000000,
      desc: '7일 동안 매일 보상 · 7일차 스카우트권 + 💠 홀로그램 큐브',
      immediateText: '포인트 5,000 + 훈련 카드 2★ 2장 + 강화 카드 2★ 2장',
      immediate: { pt: 5000, tc: { 2: 2 }, hc: { 2: 2 } },
      dailySummary: '매일 포인트 2,000 + 훈련/강화 카드 · 7일차 스카우트권 1장 + 💠 홀로그램 큐브 1개',
      daily: [
        { pt: 2000, tc: { 1: 2 } },
        { pt: 2000, hc: { 1: 2 } },
        { pt: 2000, tc: { 2: 1 } },
        { pt: 2000, hc: { 2: 1 } },
        { pt: 2000, tc: { 2: 1 } },
        { pt: 2000, hc: { 2: 2 } },
        { pt: 2000, scoutTicket: 1, cube: 1 }
      ]
    },
    monthly: {
      key: 'monthly', name: '월간 패스', ico: '👑', days: 30, cost: 80000000,
      desc: '30일 동안 매일 보상 · 7·14·21·28일차 스카우트권 + 💠 큐브 · 30일 완주 보너스',
      immediateText: '포인트 15,000 + 훈련 카드 3★ 2장 + 강화 카드 3★ 2장',
      immediate: { pt: 15000, tc: { 3: 2 }, hc: { 3: 2 } },
      dailySummary: '매일 포인트 5,000 + 훈련/강화 카드 2★ 2장 · 7·14·21·28일차 스카우트권 1장 + 💠 큐브 1개 · 30일차 포지션 선택권 + 4★ 카드 + 💠 큐브 2개',
      daily: buildMonthlyDaily()
    }
  };

  // 경기 보상 (승리 / 패배는 정확히 절반)
  var REWARD = {
    win: { pt: 2000, cash: 3000000, tc: [0, 4, 2, 1, 0, 0], hc: [0, 4, 2, 1, 0, 0], rareChance: 12 },
    lose: { pt: 1000, cash: 1500000, tc: [0, 2, 1, 0, 0, 0], hc: [0, 2, 1, 0, 0, 0], rareChance: 4 }
  };
  var RARE_KEYS = ['tbreak', 'limitCard', 'reroll'];
  var RARE_NAME = { tbreak: '훈련 돌파권', limitCard: '한계 돌파 카드', reroll: '훈련 재분배권' };
  var TICKET_NAME = { scoutTicket: '스카우트권', playerPick: '선수 선택 영입권', posPick: '포지션 선택권', best5Pack: 'BEST5 선택팩', fiveStarTicket: '5성 선수 선택권' };
  var POS_STAR_RATE = { 5: 5, 4: 15, 3: 30, 2: 30, 1: 20 };     // 포지션 선택권 성급 확률(%)

  // 가이드 미션 8단계 (인덱스 0~7)
  var GUIDE_MISSIONS = [
    { id: 0, ico: '🎓', title: '선수 1명 훈련하기', goal: '훈련 1레벨 달성', reward: { pt: 3000, tc2: 2 }, rewardText: '포인트 3,000 + 훈련 카드 2★ 2장' },
    { id: 1, ico: '⚒', title: '선수 1명 강화하기', goal: '강화 +1 달성', reward: { hc2: 2 }, rewardText: '강화 카드 2★ 2장' },
    { id: 2, ico: '🎯', title: '스카우트 1회 뽑기', goal: '스카우트 1회', reward: { scoutTicket: 1 }, rewardText: '스카우트권 1장' },
    { id: 3, ico: '⚔️', title: '리그 경기 1경기 진행하기', goal: '경기 1회', reward: { cash: 5000000, pt: 3000 }, rewardText: '자금 ₩500만 + 포인트 3,000' },
    { id: 4, ico: '🔥', title: '선수 1명 강화 +3 달성하기', goal: '강화 +3', reward: { posPick: 1 }, rewardText: '포지션 선택권 1장' },
    { id: 5, ico: '📈', title: '선수 1명 훈련 3레벨 달성하기', goal: '훈련 LV 3', reward: { posPick: 1 }, rewardText: '포지션 선택권 1장' },
    { id: 6, ico: '🏀', title: '리그 5경기 진행하기', goal: '경기 5회', reward: { playerPick: 1, scoutTicket: 1 }, rewardText: '선수 선택 영입권 1장 + 스카우트권 1장' },
    { id: 7, ico: '🏅', title: '최종: 가이드 미션 모두 완료', goal: '1~7번 미션 모두 받기', reward: { best5Pack: 1 }, rewardText: '🏅 그 팀 BEST5 선수 선택팩 (1인)' }
  ];

  // 시즌 종료 보상 (v1.1.0: 랭크가 높을수록 커진다) — rankIdx 0(루키3) ~ 23(월드챔피언십1)
  //  champion = 우승(1위) / top4 = 2~4위 / rest = 5위 이하
  function seasonPrizeFor(rankIdx, tier) {
    var r = clamp(Math.floor(Number(rankIdx) || 0), 0, RANKS.length - 1);
    var tc = [0, 0, 0, 0, 0, 0], hc = [0, 0, 0, 0, 0, 0];
    if (tier === 'champion') {
      tc[2] = 5 + r; tc[3] = 1 + Math.floor(r / 3); tc[4] = Math.floor(r / 6);
      for (var i = 2; i <= 4; i++) hc[i] = tc[i];
      return { tier: 'champion', cash: 50000000 + 2500000 * r, pt: 20000 + 1000 * r, tbreak: 2 + Math.floor(r / 8), limitCard: 3 + Math.floor(r / 6), reroll: 2 + Math.floor(r / 8), tc: tc, hc: hc };
    }
    if (tier === 'top4') {
      tc[2] = 2 + Math.floor(r / 2); tc[3] = Math.floor(r / 4); tc[4] = Math.floor(r / 12);
      for (var j = 2; j <= 4; j++) hc[j] = tc[j];
      return { tier: 'top4', cash: 20000000 + 800000 * r, pt: 8000 + 300 * r, tbreak: 1 + Math.floor(r / 12), limitCard: 1 + Math.floor(r / 6), reroll: 1 + Math.floor(r / 12), tc: tc, hc: hc };
    }
    tc[2] = 1 + Math.floor(r / 4); tc[3] = Math.floor(r / 8);
    for (var k = 2; k <= 4; k++) hc[k] = tc[k];
    return { tier: 'rest', cash: 8000000 + 300000 * r, pt: 3000 + 100 * r, tbreak: 0, limitCard: 1 + Math.floor(r / 12), reroll: 0, tc: tc, hc: hc };
  }

  var START_RES = { pt: 10000, cash: 50000000, tc: [0, 15, 5, 0, 0, 0], hc: [0, 15, 5, 0, 0, 0], tbreak: 1, limitCard: 1, reroll: 1, scoutTicket: 0, playerPick: 0, posPick: 0, best5Pack: 0, fiveStarTicket: 0, cube: 0, joker: [0, 0, 0, 0, 0, 0] };

  var EVENT_FIVE_NAMES = ['패리스 배스', '루이스 킹', '자밀 워니', '케렘 칸터', '아셈 마레이', '케베 알루마'];
  var LIVE_KEY_FALLBACK = 'S49G01';

  var SILHOUETTE = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%20120%20146'%3E%3Crect%20width='120'%20height='146'%20fill='%23131c2c'/%3E%3Ccircle%20cx='60'%20cy='52'%20r='24'%20fill='%23283850'/%3E%3Cpath%20d='M16%20146c0-28%2018-46%2044-46s44%2018%2044%2046z'%20fill='%23283850'/%3E%3C/svg%3E";

  /* ---------------------------------------------------------------
     2. 유틸
     --------------------------------------------------------------- */
  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtInt(n) {
    n = Math.round(Number(n) || 0);
    var neg = n < 0; var s = String(Math.abs(n)); var out = '';
    for (var i = 0; i < s.length; i++) { if (i > 0 && (s.length - i) % 3 === 0) out += ','; out += s.charAt(i); }
    return (neg ? '-' : '') + out;
  }
  function fmtCash(n) {
    n = Math.round(Number(n) || 0);
    if (n >= 100000000) { var e = n / 100000000; return (e % 1 === 0 ? String(e) : e.toFixed(1)) + '억'; }
    if (n >= 10000) { var m = n / 10000; return (m % 1 === 0 ? fmtInt(m) : m.toFixed(1)) + '만'; }
    return fmtInt(n);
  }
  function r1(x) { return Math.round(x * 10) / 10; }
  function fmtAb(x) { var v = r1(x); return v % 1 === 0 ? String(v) : v.toFixed(1); }
  function pctStr(p) { var s = p.toFixed(3); return s.charAt(0) === '0' ? s.slice(1) : s; }
  function fmtSign(x) { var v = r1(x); return (v > 0 ? '+' : '') + fmtAb(v); }
  function fmt1(x) { return (Math.round((Number(x) || 0) * 10) / 10).toFixed(1); }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function randInt(n) { return Math.floor(Math.random() * n); }
  function pick(arr) { return arr[randInt(arr.length)]; }
  function sumArr(a, from) { var t = 0; for (var i = (from || 0); i < a.length; i++) t += Number(a[i]) || 0; return t; }
  function zeroAb() { var o = {}; for (var i = 0; i < 6; i++) o[AB_KEYS[i]] = 0; return o; }
  function sumAb(o) { var t = 0; for (var i = 0; i < 6; i++) t += (o && o[AB_KEYS[i]]) || 0; return r1(t); }
  function addAb(target, add) { for (var i = 0; i < 6; i++) { var k = AB_KEYS[i]; target[k] = r1((target[k] || 0) + (add[k] || 0)); } return target; }
  function weightedAb(ab) { var t = 0; for (var i = 0; i < 6; i++) { var k = AB_KEYS[i]; t += (ab[k] || 0) * AB_WEIGHT[k]; } return t; }
  function tierOf(ovr) { return ovr >= 81 ? 5 : (ovr >= 74 ? 4 : (ovr >= 65 ? 3 : (ovr >= 55 ? 2 : 1))); }

  function weightedPick(weights) {
    var total = 0, i;
    for (i = 0; i < weights.length; i++) total += weights[i];
    var r = Math.random() * total;
    for (i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0) return i; }
    return weights.length - 1;
  }
  // 총합 total(0.5 단위)을 6능력치에 분배. weights가 있으면 가중, 없으면 균등.
  function allocRandom(total, weights) {
    var out = zeroAb();
    var units = Math.round(total / 0.5);
    for (var u = 0; u < units; u++) {
      var idx = weights ? weightedPick(weights) : randInt(6);
      var k = AB_KEYS[idx];
      out[k] = r1(out[k] + 0.5);
    }
    return out;
  }
  function allocText(alloc) {
    var parts = [];
    for (var i = 0; i < 6; i++) { var k = AB_KEYS[i]; var v = alloc && alloc[k] ? alloc[k] : 0; if (v > 0) parts.push(AB_NAME[k] + ' +' + fmtAb(v)); }
    return parts.join(', ');
  }
  // 정수 배분 (합계 = total)
  function distribute(total, weights) {
    var sum = 0, i;
    for (i = 0; i < weights.length; i++) sum += weights[i];
    if (sum <= 0) sum = 1;
    var raw = [], base = [], rem = total;
    for (i = 0; i < weights.length; i++) { raw.push(total * weights[i] / sum); base.push(Math.floor(raw[i])); rem -= Math.floor(raw[i]); }
    var order = [];
    for (i = 0; i < weights.length; i++) order.push({ i: i, f: raw[i] - Math.floor(raw[i]) });
    order.sort(function (a, b) { return b.f - a.f; });
    for (i = 0; i < rem; i++) base[order[i % order.length].i] += 1;
    return base;
  }

  function hexLum(hex) {
    var c = String(hex || '#888888').replace('#', '');
    if (c.length === 3) c = c.charAt(0) + c.charAt(0) + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2);
    var r = parseInt(c.slice(0, 2), 16) || 0, g = parseInt(c.slice(2, 4), 16) || 0, b = parseInt(c.slice(4, 6), 16) || 0;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  function lighten(hex, t) {
    var c = String(hex || '#888888').replace('#', '');
    if (c.length === 3) c = c.charAt(0) + c.charAt(0) + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2);
    var r = parseInt(c.slice(0, 2), 16) || 0, g = parseInt(c.slice(2, 4), 16) || 0, b = parseInt(c.slice(4, 6), 16) || 0;
    r = Math.round(r + (255 - r) * t); g = Math.round(g + (255 - g) * t); b = Math.round(b + (255 - b) * t);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function teamInk(t) {
    if (!t) return '#ffb83d';
    var base = hexLum(t.color) >= hexLum(t.color2) ? t.color : t.color2;
    var l = hexLum(base);
    if (l < 0.45) base = lighten(base, Math.min(0.9, (0.45 - l) / (1 - l)));
    return base;
  }

  /* ---------------------------------------------------------------
     3. 데이터
     --------------------------------------------------------------- */
  var DATA = {
    players: [], livePlayerById: {}, teams: [], teamByCode: {}, teamById: {},
    seasons: [], seasonByKey: {}, pastSeasons: [], liveKey: LIVE_KEY_FALLBACK, liveSeason: null,
    liveByStar: [[], [], [], [], [], []], liveRows: [], specialPool: [],
    best5Pool: [], best5BySeason: {}, seasonStarPool: {}, eventFiveIds: [], teamIds: {},
    nationalPool: [], nationalById: {},
    retiredPool: [], retiredById: {},
    posPickPool: { G: {}, F: {}, C: {} }
  };
  var SCHEDULE = [];   // 72 라운드 × 5경기

  function setRawSeasons(seasonsJson) {
    var raw = seasonsJson.seasons || [];
    for (var i = 0; i < raw.length; i++) {
      var rs = raw[i];
      var season = { key: rs.key, label: rs.label, order: i, rows: [], rowsById: {}, starPool: { 3: [], 4: [], 5: [] } };
      for (var j = 0; j < rs.rows.length; j++) {
        var r = rs.rows[j];
        var row = {
          id: String(r[0]), name: r[1], team: r[2], pos: r[3], ovr: r[4],
          ab: { sc: r[5], th: r[6], ps: r[7], rb: r[8], df: r[9], ft: r[10] },
          pts: r[11], reb: r[12], ast: r[13], flag: r[14], teamId: r[15] || '',
          seasonKey: rs.key, seasonLabel: rs.label
        };
        season.rows.push(row);
        season.rowsById[row.id] = row;
      }
      DATA.seasons.push(season);
      DATA.seasonByKey[season.key] = season;
    }
  }

  function initData(playersJson, teamsJson, seasonsJson, best5Json, nationalJson, retiredJson) {
    // teams
    DATA.teams = (teamsJson && teamsJson.teams) || [];
    for (var i = 0; i < DATA.teams.length; i++) {
      DATA.teamByCode[DATA.teams[i].code] = DATA.teams[i];
      DATA.teamById[DATA.teams[i].id] = DATA.teams[i];
    }
    DATA.teamIds = (seasonsJson && seasonsJson.teamIds) || {};
    // live players (2026-27)
    DATA.players = (playersJson && playersJson.players) || [];
    for (i = 0; i < DATA.players.length; i++) DATA.livePlayerById[String(DATA.players[i].id)] = DATA.players[i];
    // seasons
    setRawSeasons(seasonsJson || { seasons: [] });
    var liveKey = LIVE_KEY_FALLBACK;
    if (!DATA.seasonByKey[liveKey]) liveKey = DATA.seasons.length ? DATA.seasons[DATA.seasons.length - 1].key : '';
    DATA.liveKey = liveKey;
    DATA.liveSeason = DATA.seasonByKey[liveKey] || null;
    for (i = 0; i < DATA.seasons.length; i++) {
      var s = DATA.seasons[i];
      if (s.key === liveKey) {
        DATA.liveRows = s.rows;
        for (var j = 0; j < s.rows.length; j++) {
          var row = s.rows[j];
          var tier = Math.max(1, Math.min(5, tierOf(row.ovr)));
          DATA.liveByStar[tier].push(row);
        }
      } else {
        DATA.pastSeasons.push(s);
        var sp = { 3: [], 4: [], 5: [] };
        for (var k = 0; k < s.rows.length; k++) {
          var r2 = s.rows[k];
          var st = Math.max(3, tierOf(r2.ovr));
          if (st > 5) st = 5;
          sp[st].push(r2);
        }
        DATA.seasonStarPool[s.key] = sp;
        s.starPool = sp;
      }
    }
    // special pool (2026-27 realStar 4~5)
    DATA.specialPool = [];
    for (i = 0; i < DATA.players.length; i++) if (DATA.players[i].realStar >= SCOUT_SPECIAL_MIN_STAR) DATA.specialPool.push(DATA.players[i]);
    // event five (opening live ★5)
    DATA.eventFiveIds = [];
    for (i = 0; i < EVENT_FIVE_NAMES.length; i++) {
      for (j = 0; j < DATA.players.length; j++) {
        if (DATA.players[j].name === EVENT_FIVE_NAMES[i]) { DATA.eventFiveIds.push(String(DATA.players[j].id)); break; }
      }
    }
    // 포지션 선택권 풀: [포지션][성급] = [{ seasonKey, rows: [...] }] (시즌별 균등 추출)
    DATA.posPickPool = { G: {}, F: {}, C: {} };
    var posKeys = ['G', 'F', 'C'];
    for (i = 0; i < posKeys.length; i++) { for (j = 1; j <= 5; j++) DATA.posPickPool[posKeys[i]][j] = []; }
    for (i = 0; i < DATA.seasons.length; i++) {
      var ps = DATA.seasons[i];
      var psLive = ps.key === liveKey;
      var buckets = { G: {}, F: {}, C: {} };
      for (j = 0; j < ps.rows.length; j++) {
        var prow = ps.rows[j];
        var pst = psLive ? Math.max(1, tierOf(prow.ovr)) : Math.max(3, tierOf(prow.ovr));
        if (!DATA.posPickPool[prow.pos]) continue;
        if (!buckets[prow.pos][pst]) buckets[prow.pos][pst] = [];
        buckets[prow.pos][pst].push(prow);
      }
      for (var pk2 in buckets) {
        if (!Object.prototype.hasOwnProperty.call(buckets, pk2)) continue;
        for (var st2 in buckets[pk2]) {
          if (!Object.prototype.hasOwnProperty.call(buckets[pk2], st2)) continue;
          DATA.posPickPool[pk2][st2].push({ seasonKey: ps.key, rows: buckets[pk2][st2] });
        }
      }
    }
    // best5 pool — best5.json 에 있는 실제 수상자만
    DATA.best5Pool = [];
    DATA.best5BySeason = {};
    var bs = (best5Json && best5Json.seasons) || [];
    for (i = 0; i < bs.length; i++) {
      var e = bs[i];
      var season = DATA.seasonByKey[e.key];
      if (!season) continue;
      var list = [];
      for (j = 0; j < (e.players || []).length; j++) {
        var pl = e.players[j];
        var brow = season.rowsById[String(pl.id)];
        if (!brow) continue;
        if (brow.name !== pl.name) continue; // 이름까지 일치하는 행만
        var entry = { id: brow.id, name: brow.name, seasonKey: e.key, seasonLabel: season.label, row: brow };
        DATA.best5Pool.push(entry);
        list.push(entry);
      }
      DATA.best5BySeason[e.key] = list;
    }
    // v1.2.0: 국대 풀 — national.json (실제 국가대표 선발 선수 · 베스트 시즌 행 기준)
    DATA.nationalPool = [];
    DATA.nationalById = {};
    var nats = (nationalJson && nationalJson.players) || [];
    for (i = 0; i < nats.length; i++) {
      var ne = nats[i];
      var nseason = DATA.seasonByKey[ne.seasonKey];
      if (!nseason) continue;
      var nrow = nseason.rowsById[String(ne.id)];
      if (!nrow) continue;
      if (nrow.name !== ne.name) continue; // 이름까지 일치하는 행만
      var nentry = { id: nrow.id, name: nrow.name, seasonKey: ne.seasonKey, seasonLabel: nseason.label, note: ne.note || '', row: nrow };
      DATA.nationalPool.push(nentry);
      DATA.nationalById[nrow.id] = nentry;
    }
    // v1.3.0: 영구결번 풀 — retired.json (구단 공식 영구결번 선수 · '영구결번' 시즌 · ★5 고정)
    DATA.retiredPool = [];
    DATA.retiredById = {};
    var rjs = retiredJson || {};
    var rlist = rjs.players || [];
    var rskey = RETIRED_SEASON_KEY;
    var rseason = DATA.seasonByKey[rskey];
    if (!rseason) {
      rseason = { key: rskey, label: '영구결번', order: -1, rows: [], rowsById: {}, starPool: { 3: [], 4: [], 5: [] } };
      DATA.seasonByKey[rskey] = rseason;   // 가상 시즌(스카우트 풀에는 넣지 않는다 — DATA.seasons 에는 추가하지 않음)
    }
    for (i = 0; i < rlist.length; i++) {
      var rp = rlist[i];
      if (!rp || !rp.id || !rp.name || !rp.ab) continue;
      var rteam = teamById(rp.teamId);
      var rrow = {
        id: String(rp.id), name: rp.name, team: rp.teamName || (rteam ? rteam.name : (rp.teamId || '')),
        pos: rp.pos || 'F', ovr: Number(rp.ovr) || 80,
        ab: { sc: Number(rp.ab.sc) || 0, th: Number(rp.ab.th) || 0, ps: Number(rp.ab.ps) || 0, rb: Number(rp.ab.rb) || 0, df: Number(rp.ab.df) || 0, ft: Number(rp.ab.ft) || 0 },
        pts: Number(rp.pts) || 0, reb: Number(rp.reb) || 0, ast: Number(rp.ast) || 0, flag: 0, teamId: rp.teamId || '',
        seasonKey: rskey, seasonLabel: '영구결번',
        number: rp.number, retiredYear: rp.retiredYear, retiredDate: rp.retiredDate || '', memo: rp.memo || '',
        peakSeason: rp.peakSeason || '', peakLabel: rp.peakLabel || '', noPhoto: !!rp.noPhoto
      };
      rseason.rows.push(rrow);
      rseason.rowsById[rrow.id] = rrow;
      var rentry = {
        id: rrow.id, name: rrow.name, number: rrow.number, retiredYear: rrow.retiredYear, retiredDate: rrow.retiredDate,
        teamId: rrow.teamId, teamName: rrow.team, pos: rrow.pos, memo: rrow.memo, peakSeason: rrow.peakSeason, peakLabel: rrow.peakLabel, row: rrow
      };
      DATA.retiredPool.push(rentry);
      DATA.retiredById[rrow.id] = rentry;
    }
    SCHEDULE = buildSchedule();
  }

  function livePlayer(id) { return DATA.livePlayerById[id] || null; }
  function teamByCode(code) { return DATA.teamByCode[code] || null; }
  function teamById(id) { return DATA.teamById[id] || null; }
  function teamName(code) { var t = teamByCode(code); return t ? t.name : code; }
  function teamShort(code) { var t = teamByCode(code); return t ? t.short : code; }
  function franchiseName(id) { var t = teamById(id); if (t) return t.name; return DATA.teamIds[id] || id || '—'; }
  function franchiseShort(id) { var t = teamById(id); if (t) return t.short; return DATA.teamIds[id] || id || '—'; }
  function franchiseColor(id) { var t = teamById(id); return t ? t.color : '#64748b'; }
  function liveCountByTeamId(id) { var n = 0; for (var i = 0; i < DATA.liveRows.length; i++) if (DATA.liveRows[i].teamId === id) n++; return n; }
  function seasonLabel(key) { var s = DATA.seasonByKey[key]; return s ? s.label : key; }
  function seasonOrder(key) { var s = DATA.seasonByKey[key]; return s ? s.order : -1; }

  /* ---------------------------------------------------------------
     3-b. 리그 랭크 (v1.1.0) · 랭크별 경기수 (v1.1.1) · AI 난이도
     --------------------------------------------------------------- */
  function rankOf(i) { return RANKS[clamp(Math.floor(Number(i) || 0), 0, RANKS.length - 1)]; }
  function curRank() { return clamp(Math.floor(Number(save && save.rank) || 0), 0, RANKS.length - 1); }
  function curRankInfo() { return RANKS[curRank()]; }
  // 랭크 묶음(단어)별 팀당 경기수 = 라운드 수 (루키 9 … 월드챔피언십 72)
  function rankGamesFor(rankIdx) { return RANK_GAMES[Math.floor(clamp(Math.floor(Number(rankIdx) || 0), 0, RANKS.length - 1) / 3)]; }
  // 이번 시즌의 라운드 수 (시즌 시작 시 고정 · 승격 후에도 이번 시즌 표기는 유지)
  function seasonTotal() {
    if (save && save.league && save.league.total >= 1) return save.league.total;
    return rankGamesFor(curRank());
  }

  // AI 성급: 랭크 0~4 ★1, 5~9 ★2, 10~14 ★3, 15~19 ★4, 20~23 ★5
  function aiStarOf(r) { return clamp(1 + Math.floor(clamp(r, 0, RANKS.length - 1) / 5), 1, 5); }
  // AI 성급 계수: STAR_COEF[0.70 … 1.00] 사이를 랭크에 따라 매끄럽게 올린다 (★5면 1.00)
  function aiStarCoef(r) {
    r = clamp(r, 0, RANKS.length - 1);
    var star = aiStarOf(r);
    if (star >= 5) return STAR_COEF[4];
    var bandStart = (star - 1) * 5;
    var frac = clamp((r - bandStart) / 5, 0, 1);
    return Math.round((STAR_COEF[star - 1] + (STAR_COEF[star] - STAR_COEF[star - 1]) * frac) * 10000) / 10000;
  }
  function aiEnhOf(r) { return Math.round(10 * clamp(r, 0, RANKS.length - 1) / (RANKS.length - 1)); }
  function aiTrainOf(r) { return Math.round(25 * clamp(r, 0, RANKS.length - 1) / (RANKS.length - 1)); }
  function aiDifficulty(rankIdx) {
    rankIdx = clamp(Math.floor(Number(rankIdx) || 0), 0, RANKS.length - 1);
    var star = aiStarOf(rankIdx), enh = aiEnhOf(rankIdx), train = aiTrainOf(rankIdx);
    return {
      rank: rankIdx, rankInfo: RANKS[rankIdx], star: star, coef: aiStarCoef(rankIdx), enh: enh, train: train,
      enhBonus: r1(AI_ENH_OVR * enh), trainBonus: r1(AI_TRAIN_OVR * train)
    };
  }

  /* ---------------------------------------------------------------
     4. 리그 일정 / 경기 시뮬레이션
     --------------------------------------------------------------- */
  function buildSchedule() {
    var codes = [];
    for (var i = 0; i < DATA.teams.length; i++) codes.push(DATA.teams[i].code);
    var n = codes.length;
    if (n < 2 || n % 2 !== 0) return [];
    var arr = codes.slice();
    var single = [];
    var homeCnt = {};
    for (i = 0; i < n; i++) homeCnt[codes[i]] = 0;
    for (var r = 0; r < n - 1; r++) {
      var round = [];
      for (var j = 0; j < n / 2; j++) {
        var a = arr[j], b = arr[n - 1 - j];
        // 홈 경기가 적은 팀을 우선 홈으로 → 9라운드(단일 RR)에서도 팀당 홈 4~5경기로 균형
        var home;
        if (homeCnt[a] < homeCnt[b]) home = a;
        else if (homeCnt[b] < homeCnt[a]) home = b;
        else home = ((r + j) % 2 === 0) ? a : b;
        round.push(home === a ? { h: a, a: b } : { h: b, a: a });
        homeCnt[home]++;
      }
      single.push(round);
      var last = arr.pop(); arr.splice(1, 0, last);
    }
    // 8사이클 × 9라운드 = 72라운드 (사이클마다 홈/원정 반전 → 짝수 사이클에서 홈/원정 균형)
    // prefix N=9·18·…·72 모두 팀당 N경기 · 상대별 최대한 고르게 · 홈/원정 균형
    var sched = [];
    for (var c = 0; c < 8; c++) {
      var flip = (c % 2 === 1);
      for (i = 0; i < single.length; i++) sched.push(single[i].map(function (g) { return flip ? { h: g.a, a: g.h } : { h: g.h, a: g.a }; }));
    }
    return sched;
  }

  function scheduleFor(teamCode) {
    var total = 0, home = 0, away = 0, vs = {};
    for (var r = 0; r < SCHEDULE.length; r++) {
      for (var i = 0; i < SCHEDULE[r].length; i++) {
        var g = SCHEDULE[r][i];
        if (g.h === teamCode) { total++; home++; vs[g.a] = vs[g.a] || { h: 0, a: 0 }; vs[g.a].h++; }
        else if (g.a === teamCode) { total++; away++; vs[g.h] = vs[g.h] || { h: 0, a: 0 }; vs[g.h].a++; }
      }
    }
    return { total: total, home: home, away: away, vs: vs };
  }

  // AI 팀 선발 5인: 가드 2 · 포워드 2 · 센터 1 (해당 포지션 선수가 없으면 남은 선수 중 최고 OVR로 대체)
  function aiStartingFive(teamCode) {
    var t = teamByCode(teamCode);
    if (!t) return [];
    var rows = [], i;
    for (i = 0; i < DATA.liveRows.length; i++) if (DATA.liveRows[i].teamId === t.id) rows.push(DATA.liveRows[i]);
    var hasPos = { G: false, F: false, C: false };
    for (i = 0; i < rows.length; i++) if (hasPos[rows[i].pos] !== undefined) hasPos[rows[i].pos] = true;
    var need = ['G', 'G', 'F', 'F', 'C'], used = {}, out = [];
    for (var s = 0; s < need.length; s++) {
      var pos = need[s], pick = null;
      if (hasPos[pos]) {
        for (i = 0; i < rows.length; i++) {
          if (used[rows[i].id] || rows[i].pos !== pos) continue;
          if (!pick || weightedAb(rows[i].ab) > weightedAb(pick.ab)) pick = rows[i];
        }
      }
      if (!pick) {
        for (i = 0; i < rows.length; i++) {
          if (used[rows[i].id]) continue;
          if (!pick || weightedAb(rows[i].ab) > weightedAb(pick.ab)) pick = rows[i];
        }
      }
      if (pick) { used[pick.id] = true; out.push(pick); }
    }
    return out;
  }
  // AI 팀 잠재 평균 = AI 선발 5인의 2026–27 잠재 OVR 가중평균
  function aiPotAvg(teamCode) {
    var five = aiStartingFive(teamCode);
    if (!five.length) return 65.2;
    var sum = 0;
    for (var i = 0; i < five.length; i++) sum += weightedAb(five[i].ab);
    return r1(sum / five.length);
  }
  // AI 선발 평균 OVR (랭크 기준) = 잠재 평균 × AI_POT_MULT × 성급 계수 + 강화 보너스 + 훈련 보너스
  function aiStarterAvgFor(teamCode, rankIdx) {
    var d = aiDifficulty(rankIdx);
    return r1(aiPotAvg(teamCode) * AI_POT_MULT * d.coef + AI_ENH_OVR * d.enh + AI_TRAIN_OVR * d.train);
  }
  // AI 팀 전력 = AI 선발 5인 평균 OVR(랭크 난이도 반영) + AI 세트덱 점수 15
  function aiBasePower(teamCode) { return r1(aiStarterAvgFor(teamCode, curRank()) + AI_SET_BONUS); }
  function aiPower(teamCode) { return aiBasePower(teamCode); }
  // 랭크별 AI 난이도 요약 (10팀 범위)
  function rankDifficultySummary(rankIdx) {
    var d = aiDifficulty(rankIdx), min = 999, max = 0, sum = 0, n = 0;
    for (var i = 0; i < DATA.teams.length; i++) {
      var v = aiStarterAvgFor(DATA.teams[i].code, rankIdx);
      if (v < min) min = v; if (v > max) max = v; sum += v; n++;
    }
    if (!n) { min = 0; max = 0; sum = 0; n = 1; }
    var avg = r1(sum / n);
    return {
      rank: d.rank, rankInfo: d.rankInfo, star: d.star, coef: d.coef, enh: d.enh, train: d.train,
      avg: avg, min: r1(min), max: r1(max),
      powerAvg: r1(avg + AI_SET_BONUS), powerMin: r1(min + AI_SET_BONUS), powerMax: r1(max + AI_SET_BONUS)
    };
  }
  function tri() { return Math.random() + Math.random() + Math.random() - 1.5; }
  function winProb(myPower, oppPower, home) {
    var m = TEAM_POWER_K * (myPower - oppPower) + (home ? HOME_COURT : -HOME_COURT);
    return 1 / (1 + Math.exp(-1.702 * m / 7.07));
  }
  function simulateGame(homeCode, awayCode) {
    var hp = (save && homeCode === save.teamCode) ? mySimPower() : aiPower(homeCode);
    var ap = (save && awayCode === save.teamCode) ? mySimPower() : aiPower(awayCode);
    var hcond = (Math.random() * 2 - 1) * 6, acond = (Math.random() * 2 - 1) * 6;
    var d = (hp + hcond) - (ap + acond);
    var m = TEAM_POWER_K * d + HOME_COURT;
    var hs = Math.round(BASE_SCORE + m / 2 + tri() * 10);
    var as = Math.round(BASE_SCORE - m / 2 + tri() * 10);
    hs = clamp(hs, 55, 125); as = clamp(as, 55, 125);
    var ot = 0, guard = 0;
    while (hs === as && guard < 10) { guard++; ot++; hs += 4 + randInt(9); as += 4 + randInt(9); }
    if (hs === as) { if (Math.random() < 0.5) hs += 1; else as += 1; }
    return { h: homeCode, a: awayCode, hs: hs, as: as, ot: ot, hp: hp, ap: ap, hcond: hcond, acond: acond };
  }

  function computeStandings() {
    var map = {};
    for (var i = 0; i < DATA.teams.length; i++) map[DATA.teams[i].code] = { code: DATA.teams[i].code, w: 0, l: 0, pf: 0, pa: 0, gp: 0, rank: 0 };
    var res = (save && save.league && save.league.results) || [];
    for (var r = 0; r < res.length; r++) {
      for (var g = 0; g < res[r].length; g++) {
        var x = res[r][g];
        var H = map[x.h], A = map[x.a];
        if (!H || !A) continue;
        H.pf += x.hs; H.pa += x.as; A.pf += x.as; A.pa += x.hs; H.gp++; A.gp++;
        if (x.hs > x.as) { H.w++; A.l++; } else { A.w++; H.l++; }
      }
    }
    var list = [];
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) list.push(map[k]);
    for (i = 0; i < list.length; i++) {
      var o = list[i];
      o.pct = o.gp ? o.w / o.gp : 0;
      o.diff = o.pf - o.pa;
      o.pfAvg = o.gp ? o.pf / o.gp : 0;
      o.paAvg = o.gp ? o.pa / o.gp : 0;
      o.name = teamName(o.code); o.short = teamShort(o.code);
    }
    list.sort(function (a, b) {
      if (b.pct !== a.pct) return b.pct - a.pct;
      if (b.w !== a.w) return b.w - a.w;
      if (b.diff !== a.diff) return b.diff - a.diff;
      if (b.pf !== a.pf) return b.pf - a.pf;
      return a.code < b.code ? -1 : 1;
    });
    for (i = 0; i < list.length; i++) list[i].rank = i + 1;
    return list;
  }

  /* ---------------------------------------------------------------
     4-b. 포스트시즌 (v1.2.0.6) — 아마추어 3리그(idx 3) 이상: 4강(3판 2선) → 결승(5판 3선)
     save.league.po = { rankBefore, seeds:[1~4위], rounds:[ { key:'sf', series:[sf1(1vs4), sf2(2vs3)] }, { key:'final', series:[결승] } ], champion, done }
     시리즈 = { id, name, bestOf, high, low, winsH, winsL, games:[{n,h,a,hs,as,ot,condH,condA}], winner }
     --------------------------------------------------------------- */
  var PO_MIN_RANK = 3;                                             // 아마추어 3리그 = 인덱스 3 (루키 3~1은 정규리그 1위 = 우승)
  function poEligible(rankIdx) { return (rankIdx === undefined ? curRank() : rankIdx) >= PO_MIN_RANK; }
  function poSeriesNeed(bestOf) { return Math.ceil(bestOf / 2); }
  function poValidTeam(code) { return !!(code && teamByCode(code)); }
  function poMakeSeries(id, name, bestOf, high, low) {
    return { id: id, name: name, bestOf: bestOf, high: high || null, low: low || null, winsH: 0, winsL: 0, games: [], winner: null };
  }
  function poFinalSeries(po) { return po.rounds[1].series[0]; }
  function poCreate() {
    if (!save || save.league.done) return null;
    var rk = curRank();
    if (!poEligible(rk)) return null;
    var st = computeStandings();
    if (!st || st.length < 4) return null;
    var seeds = [st[0].code, st[1].code, st[2].code, st[3].code];
    save.league.po = {
      rankBefore: rk, seeds: seeds, done: false, champion: null,
      rounds: [
        { key: 'sf', name: '4강', bestOf: 3, series: [poMakeSeries('sf1', '4강', 3, seeds[0], seeds[3]), poMakeSeries('sf2', '4강', 3, seeds[1], seeds[2])] },
        { key: 'final', name: '결승', bestOf: 5, series: [poMakeSeries('final', '결승', 5, null, null)] }
      ]
    };
    return save.league.po;
  }
  // 포스트시즌 단계(정규리그 종료 후 ~ 시즌 종료 전, po 있고 아직 done 아님)
  function poPhase() {
    return !!(save && !save.league.done && save.league.po && save.league.round >= seasonTotal() && !save.league.po.done);
  }
  function poPopulateFinal(po) {
    var sf = po.rounds[0].series, f = poFinalSeries(po);
    if (f.high && f.low) return;
    if (!sf[0].winner || !sf[1].winner) return;
    var a = sf[0].winner, b = sf[1].winner;
    var ia = po.seeds.indexOf(a), ib = po.seeds.indexOf(b);
    if (ia >= 0 && ib >= 0 && ib < ia) { var t = a; a = b; b = t; }
    f.high = a; f.low = b;
  }
  // 다음에 치를 시리즈 (4강 sf1 → sf2 → 결승, 시리즈는 끝날 때까지)
  function poNextSeries(po) {
    poPopulateFinal(po);
    var r, i, rounds = po.rounds;
    for (r = 0; r < rounds.length; r++) {
      var sr = rounds[r].series;
      for (i = 0; i < sr.length; i++) {
        if (sr[i].winner) continue;
        if (rounds[r].key === 'final' && (!sr[i].high || !sr[i].low)) return null;
        return sr[i];
      }
    }
    return null;
  }
  // 홈 배정: 1·3·5차전 = 상위 시드(high) 홈, 2·4차전 = 하위 시드(low) 홈
  function poSimGame(series) {
    var n = series.games.length + 1;
    var homeIsHigh = (n % 2 === 1);
    var h = homeIsHigh ? series.high : series.low;
    var a = homeIsHigh ? series.low : series.high;
    var sim = simulateGame(h, a);
    series.games.push({ n: n, h: h, a: a, hs: sim.hs, as: sim.as, ot: sim.ot, condH: r1(sim.hcond), condA: r1(sim.acond) });
    if (sim.hs > sim.as) { if (homeIsHigh) series.winsH++; else series.winsL++; }
    else { if (homeIsHigh) series.winsL++; else series.winsH++; }
    var need = poSeriesNeed(series.bestOf);
    if (series.winsH >= need) series.winner = series.high;
    else if (series.winsL >= need) series.winner = series.low;
    return series.games[series.games.length - 1];
  }
  function poAutoSeries(series) { var g = 0; while (!series.winner && g++ < 12) poSimGame(series); }
  function poAutoComplete(po) {
    var guard = 0, s;
    while (guard++ < 40) {
      s = poNextSeries(po);
      if (!s) break;
      poAutoSeries(s);
      poPopulateFinal(po);
    }
    var f = poFinalSeries(po);
    if (f.winner) po.champion = f.winner;
    return po;
  }
  // 내 팀이 아직 포스트시즌에 살아 있는가 (내 경기가 남아 있는가)
  function poMyAlive(po) {
    if (!po || po.done) return false;
    var mine = save.teamCode;
    var sf = po.rounds[0].series, i;
    for (i = 0; i < sf.length; i++) {
      if (sf[i].high === mine || sf[i].low === mine) {
        if (!sf[i].winner) return true;
        if (sf[i].winner !== mine) return false;
        poPopulateFinal(po);
        var f = poFinalSeries(po);
        return !f.winner;
      }
    }
    return false;
  }
  // 내 4강이 끝났고 내가 이겼으면 다른 쪽 4강을 자동 완료해 결승 대진을 확정
  function poSyncLite(po) {
    var sf = po.rounds[0].series, mine = save.teamCode;
    for (var i = 0; i < sf.length; i++) {
      if ((sf[i].high === mine || sf[i].low === mine) && sf[i].winner === mine) {
        poAutoSeries(sf[1 - i]);
        poPopulateFinal(po);
      }
    }
  }
  function poFixtureOf(s, roundKey) {
    var mine = save.teamCode;
    var gameNo = s.games.length + 1;
    var iAmHigh = (s.high === mine);
    var homeHigh = (gameNo % 2 === 1);
    return {
      po: true, series: s, roundKey: roundKey, roundName: s.name, gameNo: gameNo, bestOf: s.bestOf,
      need: poSeriesNeed(s.bestOf), home: homeHigh === iAmHigh, opp: iAmHigh ? s.low : s.high,
      myWins: iAmHigh ? s.winsH : s.winsL, oppWins: iAmHigh ? s.winsL : s.winsH
    };
  }
  function poNextFixture() {
    if (!save || save.league.done || !poPhase()) return null;
    var po = save.league.po;
    poPopulateFinal(po);
    var mine = save.teamCode, rounds = po.rounds, r, i;
    for (r = 0; r < rounds.length; r++) {
      if (rounds[r].key === 'final') {
        var f = rounds[r].series[0];
        if (!f.high || !f.low || f.winner) continue;
        if (f.high === mine || f.low === mine) return poFixtureOf(f, 'final');
        continue;
      }
      var sr = rounds[r].series;
      for (i = 0; i < sr.length; i++) {
        if (sr[i].winner) continue;
        if (sr[i].high === mine || sr[i].low === mine) return poFixtureOf(sr[i], 'sf');
      }
    }
    return null;
  }
  function poSeriesScoreText(s, forTeam) {
    var w = (s.high === forTeam) ? s.winsH : s.winsL;
    var l = (s.high === forTeam) ? s.winsL : s.winsH;
    return w + '-' + l;
  }
  function poMyRegularRank() {
    var st = computeStandings();
    for (var i = 0; i < st.length; i++) if (st[i].code === save.teamCode) return st[i].rank;
    return 0;
  }
  // 내 팀 포스트시즌 결과 요약 (시상식 · 결과 창용)
  function poResultOf(po) {
    if (!po) return null;
    var mine = save.teamCode;
    if (po.seeds.indexOf(mine) < 0) return { stage: 'miss', label: '포스트시즌 진출 실패 (정규리그 ' + poMyRegularRank() + '위)' };
    var sf = po.rounds[0].series, mySf = null, i;
    for (i = 0; i < sf.length; i++) if (sf[i].high === mine || sf[i].low === mine) mySf = sf[i];
    if (mySf && mySf.winner && mySf.winner !== mine) return { stage: 'sf', label: '4강 탈락 (4강 ' + poSeriesScoreText(mySf, mine) + ')' };
    var f = poFinalSeries(po);
    if (f && (f.high === mine || f.low === mine)) {
      if (f.winner === mine) return { stage: 'champion', label: '포스트시즌 우승 (결승 ' + poSeriesScoreText(f, mine) + ')' };
      if (f.winner) return { stage: 'final', label: '결승 탈락 · 준우승 (결승 ' + poSeriesScoreText(f, mine) + ')' };
    }
    if (!po.done) return { stage: 'ongoing', label: '포스트시즌 진행 중' };
    return { stage: 'out', label: '포스트시즌 종료' };
  }
  // 저장된 po 검증 · 복구 (깨졌으면 null → 비호환/손상 방어)
  function poRepair(po) {
    if (!po || typeof po !== 'object') return null;
    if (!(po.seeds instanceof Array) || po.seeds.length !== 4) return null;
    var uniq = {}, i, g;
    for (i = 0; i < 4; i++) { if (!poValidTeam(po.seeds[i]) || uniq[po.seeds[i]]) return null; uniq[po.seeds[i]] = 1; }
    if (!(po.rounds instanceof Array) || po.rounds.length !== 2) return null;
    var r0 = po.rounds[0], r1 = po.rounds[1];
    if (!r0 || !r1 || !(r0.series instanceof Array) || r0.series.length !== 2 || !(r1.series instanceof Array) || r1.series.length !== 1) return null;
    r0.key = 'sf'; r0.name = '4강'; r0.bestOf = 3; r1.key = 'final'; r1.name = '결승'; r1.bestOf = 5;
    var sf = r0.series, f = r1.series[0];
    if (!sf[0] || sf[0].high !== po.seeds[0] || sf[0].low !== po.seeds[3]) return null;
    if (!sf[1] || sf[1].high !== po.seeds[1] || sf[1].low !== po.seeds[2]) return null;
    if (!f || typeof f !== 'object') return null;
    sf[0].id = 'sf1'; sf[1].id = 'sf2'; f.id = 'final';
    sf[0].name = sf[1].name = '4강'; f.name = '결승';
    sf[0].bestOf = sf[1].bestOf = 3; f.bestOf = 5;
    for (i = 0; i < 2; i++) {
      var s = sf[i], wh = 0, wl = 0;
      if (!(s.games instanceof Array)) s.games = [];
      for (g = 0; g < s.games.length; g++) {
        var gm = s.games[g];
        if (!gm || typeof gm !== 'object' || typeof gm.hs !== 'number' || typeof gm.as !== 'number' || gm.hs === gm.as) return null;
        if (!((gm.h === s.high && gm.a === s.low) || (gm.h === s.low && gm.a === s.high))) return null;
        if (gm.h === s.high) { if (gm.hs > gm.as) wh++; else wl++; } else { if (gm.hs > gm.as) wl++; else wh++; }
      }
      s.winsH = wh; s.winsL = wl;
      s.winner = wh >= 2 ? s.high : (wl >= 2 ? s.low : null);
    }
    // 결승 대진은 4강 승자로 다시 채운다 (기존 결승 기록이 새 대진과 안 맞으면 초기화)
    f.high = null; f.low = null; f.winner = null; f.winsH = 0; f.winsL = 0;
    if (!(f.games instanceof Array)) f.games = [];
    if (sf[0].winner && sf[1].winner) {
      var hi = sf[0].winner, lo = sf[1].winner;
      if (po.seeds.indexOf(hi) > po.seeds.indexOf(lo)) { var t = hi; hi = lo; lo = t; }
      f.high = hi; f.low = lo;
      var fwh = 0, fwl = 0, okF = true;
      for (g = 0; g < f.games.length; g++) {
        var fg = f.games[g];
        if (!fg || typeof fg !== 'object' || typeof fg.hs !== 'number' || typeof fg.as !== 'number' || fg.hs === fg.as) { okF = false; break; }
        if (!((fg.h === hi && fg.a === lo) || (fg.h === lo && fg.a === hi))) { okF = false; break; }
        if (fg.h === hi) { if (fg.hs > fg.as) fwh++; else fwl++; } else { if (fg.hs > fg.as) fwl++; else fwh++; }
      }
      if (!okF) { f.games = []; fwh = 0; fwl = 0; }
      f.winsH = fwh; f.winsL = fwl;
      f.winner = fwh >= 3 ? hi : (fwl >= 3 ? lo : null);
    } else {
      f.games = [];
    }
    po.champion = f.winner || null;
    po.done = !!po.done;
    if (po.done && !po.champion) return null;
    return po;
  }

  function nextFixture() {
    if (!save) return null;
    var r = save.league.round;
    if (save.league.done || r >= seasonTotal() || !SCHEDULE[r]) return null;
    var games = SCHEDULE[r];
    for (var i = 0; i < games.length; i++) {
      if (games[i].h === save.teamCode) return { round: r + 1, home: true, opp: games[i].a, game: games[i] };
      if (games[i].a === save.teamCode) return { round: r + 1, home: false, opp: games[i].h, game: games[i] };
    }
    return null;
  }

  // v1.2.1: 박스스코어 — 선발 5인 + 벤치 7인 로테이션 출전 (총 200분 = 40분×5)
  // 선발 28~34분 · 벤치 각 6~12분, 출전 시간 비중만큼 득점·리바운드·어시 배분 (낮은 OVR은 자연스레 적게 기여)
  function makeBoxScore(teamScore, lineupArr, benchArr) {
    var rows = [], i, j;
    for (i = 0; i < lineupArr.length; i++) {
      var c = lineupArr[i].card, calc = lineupArr[i].calc, src = calc.src;
      rows.push({ uid: c.uid, name: src.name, pos: src.pos, ovr: calc.ovr, star: c.star, type: c.type, calc: calc, bench: false, mins: 0 });
    }
    var bArr = (benchArr instanceof Array) ? benchArr : [];
    for (i = 0; i < bArr.length; i++) {
      var bc = bArr[i].card, bcalc = bArr[i].calc, bsrc = bcalc.src;
      rows.push({ uid: bc.uid, name: bsrc.name, pos: bsrc.pos, ovr: bcalc.ovr, star: bc.star, type: bc.type, calc: bcalc, bench: true, mins: 0 });
    }
    var nStart = lineupArr.length, nBench = bArr.length;
    // 벤치 출전 시간 (6~12분) — 합이 58분을 넘으면 비례 축소 → 선발이 최소 28분가량 확보
    var bRaw = [], bSum = 0;
    for (i = 0; i < nBench; i++) { var bm = 6 + Math.random() * 6; bRaw.push(bm); bSum += bm; }
    if (bSum > 58) { var bsc = 58 / bSum; bSum = 0; for (i = 0; i < nBench; i++) { bRaw[i] *= bsc; bSum += bRaw[i]; } }
    if (nStart > 0) {
      var startTotal = Math.max(nStart * 24, 200 - bSum);
      var sRaw = [], sSum = 0;
      for (i = 0; i < nStart; i++) { var sm = 28 + Math.random() * 6; sRaw.push(sm); sSum += sm; }
      var sScale = startTotal / sSum, sNow = 0;
      for (i = 0; i < nStart; i++) { sRaw[i] = clamp(sRaw[i] * sScale, 26, 36); sNow += sRaw[i]; }
      var sAdj = (startTotal - sNow) / nStart;
      for (i = 0; i < nStart; i++) rows[i].mins = r1(sRaw[i] + sAdj);
    }
    for (i = 0; i < nBench; i++) rows[nStart + i].mins = r1(bRaw[i]);
    var wPts = [], wReb = [], wAst = [];
    for (j = 0; j < rows.length; j++) {
      var r = rows[j];
      var mf = Math.pow(Math.max(1, r.mins) / 32, 1.05);
      wPts.push(Math.pow(Math.max(1, r.ovr), 2.2) * (r.pos === 'G' ? 1.06 : 1) * mf * (0.72 + Math.random() * 0.56));
      wReb.push(Math.pow(r.calc.final.rb, 2) * (r.pos === 'C' ? 1.55 : (r.pos === 'F' ? 1.05 : 0.55)) * mf * (0.72 + Math.random() * 0.56));
      wAst.push(Math.pow(r.calc.final.ps, 2) * (r.pos === 'G' ? 1.6 : (r.pos === 'F' ? 1.0 : 0.65)) * mf * (0.72 + Math.random() * 0.56));
    }
    var pts = distribute(teamScore, wPts);
    var reb = distribute(30 + randInt(13), wReb);
    var ast = distribute(14 + randInt(12), wAst);
    var out = [];
    for (j = 0; j < rows.length; j++) {
      out.push({ uid: rows[j].uid, name: rows[j].name, pos: rows[j].pos, ovr: rows[j].ovr, star: rows[j].star, type: rows[j].type, pts: pts[j], reb: reb[j], ast: ast[j], mins: rows[j].mins, bench: !!rows[j].bench });
    }
    return out;
  }

  /* ---------------------------------------------------------------
     5. 저장 (localStorage)
     --------------------------------------------------------------- */
  var save = null;

  function defaultSave(manager, teamCode) {
    return {
      v: 1, manager: manager, teamCode: teamCode, createdAt: Date.now(), updatedAt: Date.now(), seasonNo: 1, nextUid: 1, rank: 0,
      res: { pt: START_RES.pt, cash: START_RES.cash, tc: START_RES.tc.slice(), hc: START_RES.hc.slice(), tbreak: START_RES.tbreak, limitCard: START_RES.limitCard, reroll: START_RES.reroll, scoutTicket: 0, playerPick: 0, posPick: 0, best5Pack: 0, fiveStarTicket: 0, cube: 0, joker: [0, 0, 0, 0, 0, 0] },
      roster: [], dex: [],
      lineup: [null, null, null, null, null],
      bench: [null, null, null, null, null, null, null],
      attend: { lastDate: '', streak: 0, total: 0 },
      newyear: { claimed: false, claimedDate: '' },
      event: { foreignPick: null, domesticPick: null, giftSeen: false, openingClaimed: false, openingPick: null },
      pass: { weekly: { boughtAt: 0, expiresAt: 0, claimed: 0, lastClaim: '' }, monthly: { boughtAt: 0, expiresAt: 0, claimed: 0, lastClaim: '' } },
      guide: { claimed: [false, false, false, false, false, false, false, false] },
      league: { round: 0, total: RANK_GAMES[0], results: [], myLog: [], myStats: [], done: false, champion: null, prize: null, po: null },
      career: { matches: 0, wins: 0, seasons: 0, scouts: 0 }
    };
  }

  function validCard(c) {
    if (!c || typeof c !== 'object') return false;
    if (typeof c.uid !== 'string' || !c.uid) return false;
    if (!TYPE_SPEC[c.type]) return false;
    if (!(c.star >= 1 && c.star <= 5)) return false;
    var s = DATA.seasonByKey[c.seasonKey];
    if (!s || !s.rowsById[String(c.id)]) return false;
    if (!c.trainPts || typeof c.trainPts !== 'object') return false;
    if (!(c.enhAlloc instanceof Array)) return false;
    return true;
  }

  function validateSave(o) {
    if (!o || typeof o !== 'object' || o.v !== 1) return false;
    if (typeof o.manager !== 'string' || o.manager.length < 2 || o.manager.length > 10) return false;
    if (!teamByCode(o.teamCode)) return false;
    if (!(o.roster instanceof Array) || o.roster.length < 1) return false;
    for (var i = 0; i < o.roster.length; i++) if (!validCard(o.roster[i])) return false;
    if (!o.res || typeof o.res !== 'object') return false;
    if (typeof o.res.pt !== 'number' || typeof o.res.cash !== 'number') return false;
    if (!(o.res.tc instanceof Array) || o.res.tc.length < 6) return false;
    if (!(o.res.hc instanceof Array) || o.res.hc.length < 6) return false;
    if (!o.event || typeof o.event !== 'object') return false;
    if (!o.league || typeof o.league !== 'object' || !(o.league.results instanceof Array)) return false;
    if (!(o.dex instanceof Array)) return false;
    if (typeof o.nextUid !== 'number' || o.nextUid < 1) return false;
    return true;
  }

  function normalizeSave(o) {
    o.seasonNo = Number(o.seasonNo) || 1;
    o.updatedAt = Date.now();
    for (var i = 0; i < o.roster.length; i++) {
      var c = o.roster[i];
      c.enh = clamp(Number(c.enh) || 0, 0, ENH_MAX_HARD);
      c.trainLv = Math.max(0, Number(c.trainLv) || 0);
      c.tbreak = Math.max(0, Number(c.tbreak) || 0);
      c.trainExp = Math.max(0, Number(c.trainExp) || 0);
      c.failStreak = Math.max(0, Number(c.failStreak) || 0);
      c.lbExp = Math.max(0, Number(c.lbExp) || 0);
      c.limitLv = clamp(Number(c.limitLv) || 0, 0, LB_MAX);
      for (var k = 0; k < 6; k++) if (typeof c.trainPts[AB_KEYS[k]] !== 'number') c.trainPts[AB_KEYS[k]] = 0;
      while (c.enhAlloc.length > c.enh) c.enhAlloc.pop();
      while (c.enhAlloc.length < c.enh) c.enhAlloc.push(allocRandom(ENH_STAT_GAIN, abWeightsOf(c)));
    }
    o.res.tbreak = Math.max(0, Number(o.res.tbreak) || 0);
    o.res.limitCard = Math.max(0, Number(o.res.limitCard) || 0);
    o.res.reroll = Math.max(0, Number(o.res.reroll) || 0);
    o.res.scoutTicket = Math.max(0, Number(o.res.scoutTicket) || 0);
    o.res.playerPick = Math.max(0, Number(o.res.playerPick) || 0);
    o.res.posPick = Math.max(0, Number(o.res.posPick) || 0);
    o.res.best5Pack = Math.max(0, Number(o.res.best5Pack) || 0);
    o.res.fiveStarTicket = Math.max(0, Number(o.res.fiveStarTicket) || 0);
    // v1.2.0.5: 홀로그램 큐브 · 조커 카드 (★1~5 보유 수량 · 선수단/라인업과 무관한 재화)
    o.res.cube = Math.max(0, Math.floor(Number(o.res.cube) || 0));
    if (!(o.res.joker instanceof Array)) o.res.joker = [0, 0, 0, 0, 0, 0];
    for (i = 0; i <= 5; i++) o.res.joker[i] = Math.max(0, Math.floor(Number(o.res.joker[i]) || 0));
    while (o.res.joker.length < 6) o.res.joker.push(0);
    if (o.res.joker.length > 6) o.res.joker.length = 6;
    // v1.1.0: 리그 랭크 (v1.0.1 저장 = 랭크 없음 → 0 루키3리그). 깨진 값 방어
    var legacyRank = (o.rank === undefined || o.rank === null || o.rank === '' || !isFinite(Number(o.rank)));
    var rk = Math.floor(Number(o.rank));
    if (!isFinite(rk) || rk < 0) rk = 0;
    if (rk > RANKS.length - 1) rk = RANKS.length - 1;
    o.rank = rk;
    // v1.0.1 저장 호환: 시작 흐름이 끝났는데 개막 5성 선택만 받지 못한 저장 → 5성 선수 선택권 1장으로 지급
    if (legacyRank && o.event && o.event.foreignPick && o.event.domesticPick && !o.event.openingClaimed && o.res.fiveStarTicket < 1) o.res.fiveStarTicket = 1;
    if (!o.guide || !(o.guide.claimed instanceof Array)) o.guide = { claimed: [false, false, false, false, false, false, false, false] };
    while (o.guide.claimed.length < 8) o.guide.claimed.push(false);
    if (!o.career) o.career = { matches: 0, wins: 0, seasons: 0, scouts: 0 };
    o.career.scouts = Math.max(0, Number(o.career.scouts) || 0);
    for (i = 1; i <= 5; i++) {
      o.res.tc[i] = Math.max(0, Number(o.res.tc[i]) || 0);
      o.res.hc[i] = Math.max(0, Number(o.res.hc[i]) || 0);
    }
    o.event = o.event || {};
    if (o.event.foreignPick === undefined) o.event.foreignPick = null;
    if (o.event.domesticPick === undefined) o.event.domesticPick = null;
    o.event.giftSeen = !!o.event.giftSeen;
    o.event.openingClaimed = !!o.event.openingClaimed;
    if (o.event.openingPick === undefined) o.event.openingPick = null;
    // v1.2.0: 주간·월간 패스 상태 (없는 저장은 빈 패스로 초기화)
    if (!o.pass || typeof o.pass !== 'object') o.pass = {};
    for (var pk in PASS_DEFS) {
      if (!Object.prototype.hasOwnProperty.call(PASS_DEFS, pk)) continue;
      var pp = o.pass[pk];
      if (!pp || typeof pp !== 'object') pp = {};
      pp.boughtAt = Math.max(0, Number(pp.boughtAt) || 0);
      pp.expiresAt = Math.max(0, Number(pp.expiresAt) || 0);
      pp.claimed = clamp(Math.floor(Number(pp.claimed) || 0), 0, PASS_DEFS[pk].days);
      pp.lastClaim = typeof pp.lastClaim === 'string' ? pp.lastClaim : '';
      o.pass[pk] = pp;
    }
    o.league.round = clamp(Number(o.league.round) || 0, 0, TOTAL_ROUNDS);
    if (!(o.league.total >= 1) || RANK_GAMES.indexOf(Number(o.league.total)) < 0) o.league.total = rankGamesFor(o.rank);
    if (!(o.league.myLog instanceof Array)) o.league.myLog = [];
    // v1.2.2: 시즌 선수 누적 기록 save.league.myStats — 없는 저장은 빈 목록, 깨진 항목은 버린다
    if (!(o.league.myStats instanceof Array)) o.league.myStats = [];
    var cleanStats = [];
    for (var si = 0; si < o.league.myStats.length; si++) {
      var se = o.league.myStats[si];
      if (!se || typeof se !== 'object' || typeof se.uid !== 'string' || !se.uid) continue;
      se.name = typeof se.name === 'string' ? se.name : '';
      se.pos = (se.pos === 'G' || se.pos === 'F' || se.pos === 'C') ? se.pos : '';
      se.gp = Math.max(0, Math.floor(Number(se.gp) || 0));
      se.pts = Math.max(0, Number(se.pts) || 0);
      se.reb = Math.max(0, Number(se.reb) || 0);
      se.ast = Math.max(0, Number(se.ast) || 0);
      se.mins = Math.max(0, Number(se.mins) || 0);
      se.hiPts = Math.max(0, Number(se.hiPts) || 0);
      se.hiPtsGame = typeof se.hiPtsGame === 'string' ? se.hiPtsGame : '';
      cleanStats.push(se);
    }
    o.league.myStats = cleanStats;
    o.league.done = !!o.league.done;
    if (o.league.champion === undefined) o.league.champion = null;
    if (o.league.prize === undefined) o.league.prize = null;
    if (o.league.results.length !== o.league.round) o.league.round = o.league.results.length;
    // v1.2.0.6: 포스트시즌 상태 save.league.po — 없는 저장(v1.2.0.5)은 null로 시작, 깨진 값은 방어
    if (o.league.po === undefined || o.league.po === null) o.league.po = null;
    else {
      var fixedPo = poRepair(o.league.po);
      if (!fixedPo) o.league.po = null;
      else if (!o.league.done && (o.league.round < o.league.total || o.rank < PO_MIN_RANK)) o.league.po = null;
      else o.league.po = fixedPo;
    }

    // v1.0.1: 선발 라인업 (없으면 포지션별 최고 OVR 자동 편성, 깨진 값은 방어)
    o.lineup = normalizeLineupArr(o.roster, o.lineup);
    // v1.2.1: 벤치 7인 — 없는 저장(v1.2.0.6 이하)은 남은 최고 OVR로 자동 편성, 깨진 값·중복·소모 카드는 방어
    var benchLegacy = !(o.bench instanceof Array);
    o.bench = normalizeBenchArr(o.roster, benchLegacy ? null : o.bench, o.lineup, benchLegacy);
    // v1.2.1: 출석체크 · 새해 이벤트 상태
    if (!o.attend || typeof o.attend !== 'object') o.attend = { lastDate: '', streak: 0, total: 0 };
    o.attend.lastDate = typeof o.attend.lastDate === 'string' ? o.attend.lastDate : '';
    o.attend.streak = Math.max(0, Math.floor(Number(o.attend.streak) || 0));
    o.attend.total = Math.max(0, Math.floor(Number(o.attend.total) || 0));
    if (!o.newyear || typeof o.newyear !== 'object') o.newyear = { claimed: false, claimedDate: '' };
    o.newyear.claimed = !!o.newyear.claimed;
    o.newyear.claimedDate = typeof o.newyear.claimedDate === 'string' ? o.newyear.claimedDate : '';
    return o;
  }

  function saveGame() {
    if (!save) return;
    save.updatedAt = Date.now();
    try { global.localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 저장 실패는 조용히 무시 */ }
  }

  function loadSaveFromStorage() {
    save = null;
    var raw = null;
    try { raw = global.localStorage.getItem(SAVE_KEY); } catch (e) { raw = null; }
    if (!raw) return;
    try {
      var obj = JSON.parse(raw);
      if (!validateSave(obj)) {
        ui.loadNotice = '저장 데이터가 손상되어 새로 시작합니다.';
        try { global.localStorage.removeItem(SAVE_KEY); } catch (e2) { /* ignore */ }
        return;
      }
      save = normalizeSave(obj);
    } catch (e3) {
      ui.loadNotice = '저장 데이터를 읽지 못해 새로 시작합니다.';
      try { global.localStorage.removeItem(SAVE_KEY); } catch (e4) { /* ignore */ }
      save = null;
    }
  }

  function newSave(manager, teamCode) {
    save = defaultSave(manager, teamCode);
    // 선택 팀 전원 라이브 ★1 카드
    var team = teamByCode(teamCode);
    if (team) {
      for (var i = 0; i < DATA.liveRows.length; i++) {
        var row = DATA.liveRows[i];
        if (row.teamId === team.id) addCard(row.id, DATA.liveKey, 'live', 1);
      }
    }
    // v1.2.1: 새 저장은 선발 5인 + 벤치 7인을 자동 편성해 둔다
    save.lineup = autoLineupArr(save.roster);
    save.bench = normalizeBenchArr(save.roster, null, save.lineup, true);
    return save;
  }

  /* ---------------------------------------------------------------
     6. 카드 계산
     --------------------------------------------------------------- */
  function cardSrc(c) {
    var s = DATA.seasonByKey[c.seasonKey];
    if (!s) return null;
    return s.rowsById[String(c.id)] || null;
  }
  function abWeightsOf(c) {
    var src = cardSrc(c); var w = [];
    for (var i = 0; i < 6; i++) w.push(src ? src.ab[AB_KEYS[i]] : 50);
    return w;
  }
  function protectOf(c) {
    var spec = TYPE_SPEC[c.type] || TYPE_SPEC.live;
    if (c.type === 'season') return c.star >= 3 ? 5 : 99;
    return spec.protect;
  }
  function baseMaxTrainOf(c) {
    var spec = TYPE_SPEC[c.type] || TYPE_SPEC.live;
    if (spec.train === 'star') return STAR_MAX_TRAIN[clamp(c.star, 1, 5) - 1];
    return spec.train;
  }
  function maxTrainOf(c) { return baseMaxTrainOf(c) + 5 * (c.tbreak || 0); }
  function trainReqOf(c) {
    var maxT = maxTrainOf(c);
    if (c.trainLv >= maxT) return 0;
    return TRAIN_REQ[Math.min(c.trainLv, TRAIN_REQ.length - 1)];
  }
  function trainCostOf(c) { return 1000 * (c.trainLv + 1); }
  function skillLvOf(c) { var lv = 1; for (var i = 0; i < SKILL_UP_AT.length; i++) if (c.enh >= SKILL_UP_AT[i]) lv++; return lv; }

  function cardCalc(c) {
    var src = cardSrc(c);
    if (!src) src = { id: c.id, name: '?', team: '?', pos: 'F', ovr: 45, ab: { sc: 40, th: 40, ps: 40, rb: 40, df: 40, ft: 40 }, pts: 0, reb: 0, ast: 0, flag: 0, teamId: '', seasonKey: c.seasonKey, seasonLabel: '?' };
    var spec = TYPE_SPEC[c.type] || TYPE_SPEC.live;
    var star = clamp(Number(c.star) || 1, 1, 5);
    var mult = STAR_COEF[star - 1] * spec.coef;
    var base = {}, enhPts = {}, final = {};
    var i, k, j;
    for (i = 0; i < 6; i++) { k = AB_KEYS[i]; base[k] = Math.round(src.ab[k] * mult); enhPts[k] = 0; }
    var list = c.enhAlloc || [];
    for (i = 0; i < list.length; i++) { var al = list[i]; for (j = 0; j < 6; j++) { k = AB_KEYS[j]; enhPts[k] += (al[k] || 0); } }
    var ovrSum = 0;
    for (i = 0; i < 6; i++) {
      k = AB_KEYS[i];
      enhPts[k] = r1(enhPts[k]);
      final[k] = r1(base[k] + ((c.trainPts && c.trainPts[k]) || 0) + enhPts[k]);
      ovrSum += final[k] * AB_WEIGHT[k];
    }
    var skillKey = AB_KEYS[0], best = -1;
    for (i = 0; i < 6; i++) { k = AB_KEYS[i]; if (src.ab[k] > best) { best = src.ab[k]; skillKey = k; } }
    var maxTrain = maxTrainOf(c);
    var maxEnh = ENH_MAX_BASE + Math.min(LB_MAX, c.limitLv || 0);
    return {
      src: src, spec: spec, base: base, enhPts: enhPts, final: final, ovr: Math.round(ovrSum),
      trainSum: sumAb(c.trainPts || {}), enhSum: sumAb(enhPts),
      skill: { key: skillKey, name: SKILL_BY_AB[skillKey], lv: skillLvOf(c) },
      maxTrain: maxTrain, baseMaxTrain: baseMaxTrainOf(c), maxEnh: maxEnh, protect: protectOf(c),
      trainReq: trainReqOf(c), atMaxTrain: c.trainLv >= maxTrain, atMaxEnh: c.enh >= maxEnh
    };
  }

  function makePreview(id, seasonKey, type, star) {
    return { uid: 'preview', id: String(id), seasonKey: seasonKey, type: type, star: star, enh: 0, trainLv: 0, tbreak: 0, trainExp: 0, trainPts: zeroAb(), enhAlloc: [], failStreak: 0, lbExp: 0, limitLv: 0 };
  }

  function findCard(uid) {
    if (!save) return null;
    for (var i = 0; i < save.roster.length; i++) if (save.roster[i].uid === uid) return save.roster[i];
    return null;
  }
  function dexKey(id, seasonKey, type) { return String(id) + '|' + seasonKey + '|' + type; }
  function cardKey(c) { return dexKey(c.id, c.seasonKey, c.type); }

  function addCard(id, seasonKey, type, star) {
    id = String(id);
    var key = dexKey(id, seasonKey, type);
    var isNew = save.dex.indexOf(key) < 0;
    if (isNew) save.dex.push(key);
    var card = {
      uid: 'c' + (save.nextUid++), id: id, seasonKey: seasonKey, type: type, star: star,
      enh: 0, trainLv: 0, tbreak: 0, trainExp: 0, trainPts: zeroAb(), enhAlloc: [], failStreak: 0, lbExp: 0, limitLv: 0
    };
    save.roster.push(card);
    return { card: card, isNew: isNew };
  }
  function removeCardByUid(uid) {
    for (var i = 0; i < save.roster.length; i++) if (save.roster[i].uid === uid) { save.roster.splice(i, 1); return true; }
    return false;
  }
  function removeCardsByUids(uids) {
    if (!uids || !uids.length) return;
    save.roster = save.roster.filter(function (c) { return uids.indexOf(c.uid) < 0; });
  }

  /* ---- v1.2.0.5: 조커 카드 (save.res.joker[1..5]) · 홀로그램 큐브 ---- */
  function jokerCount() {
    if (!save || !save.res || !save.res.joker) return 0;
    var t = 0;
    for (var s = 1; s <= 5; s++) t += Math.max(0, Number(save.res.joker[s]) || 0);
    return t;
  }
  // 조커 n장 사용 — 낮은 ★부터 소모. 소모 내역 배열 반환
  function consumeJokers(n) {
    var left = Math.max(0, Number(n) || 0), used = [], s;
    if (!left || !save || !save.res || !save.res.joker) return used;
    for (s = 1; s <= 5 && left > 0; s++) {
      var have = Math.max(0, Number(save.res.joker[s]) || 0);
      var take = Math.min(have, left);
      if (take > 0) { save.res.joker[s] -= take; left -= take; used.push('★' + s + '×' + take); }
    }
    return used;
  }
  function cubeCount() { return Math.max(0, Math.floor(Number(save && save.res && save.res.cube) || 0)); }

  /* ---------------------------------------------------------------
     7. 라인업 / 세트덱 / 팀 전력
     --------------------------------------------------------------- */
  function setPointOf(c) { return SET_POINT[clamp(Number(c.star) || 1, 1, 5)]; }
  // 세트덱 점수 = 라인업에서 같은 teamId(전신 포함) 카드가 2장 이상인 팀 카드들의 세트덱 포인트 합
  function calcSetDeck(cardArr) {
    var counts = {}, points = {}, i;
    for (i = 0; i < cardArr.length; i++) {
      var tid = cardArr[i].calc.src.teamId || '';
      if (!tid) continue;
      counts[tid] = (counts[tid] || 0) + 1;
      points[tid] = (points[tid] || 0) + setPointOf(cardArr[i].card);
    }
    var total = 0, bestId = '', bestN = 0, bestPts = -1, parts = [];
    for (var k in counts) {
      if (!Object.prototype.hasOwnProperty.call(counts, k)) continue;
      var n = counts[k], pts = points[k];
      if (n >= 2) { total += pts; parts.push({ id: k, name: franchiseName(k), n: n, pts: pts }); }
      if (n > bestN || (n === bestN && (pts > bestPts || (pts === bestPts && k < bestId)))) { bestId = k; bestN = n; bestPts = pts; }
    }
    parts.sort(function (a, b) { return b.pts - a.pts; });
    var bd = [];
    for (var pi = 0; pi < parts.length; pi++) bd.push(parts[pi].name + ' ' + parts[pi].n + '장 +' + parts[pi].pts);
    var qualified = bestN >= 2;
    return {
      teamId: bestId, count: bestN, points: qualified ? bestPts : 0, bonus: qualified ? bestPts : 0,
      totalBonus: total, counts: counts, qualified: qualified, breakdown: bd.join(' · '),
      name: bestId ? franchiseName(bestId) : '', short: bestId ? franchiseShort(bestId) : ''
    };
  }

  /* ---- 라인업 (선발 5인: 가드 2 · 포워드 2 · 센터 1) ---- */
  function rosterPosCount(roster, pos) {
    var n = 0;
    for (var i = 0; i < roster.length; i++) { var s = cardSrc(roster[i]); if (s && s.pos === pos) n++; }
    return n;
  }
  // 선수단에 그 포지션 카드가 하나도 없으면 빈 자리에 아무 포지션이나 넣을 수 있다 (예: DB는 센터 카드가 없음)
  function slotIsFlex(roster, slotIdx) { return rosterPosCount(roster, LINEUP_SLOTS[slotIdx].pos) === 0; }

  function sortLineupPool(roster) {
    var arr = [];
    for (var i = 0; i < roster.length; i++) arr.push({ card: roster[i], calc: cardCalc(roster[i]) });
    arr.sort(function (a, b) {
      if (b.calc.ovr !== a.calc.ovr) return b.calc.ovr - a.calc.ovr;
      if (b.card.star !== a.card.star) return b.card.star - a.card.star;
      if (b.card.enh !== a.card.enh) return b.card.enh - a.card.enh;
      return a.card.uid < b.card.uid ? -1 : 1;
    });
    return arr;
  }

  // 기존 배치(raw) 중 유효한 자리만 남기고, 빈자리는 포지션별 최고 OVR로 채운다. 깨진 값·중복·포지션 불일치는 비운다.
  function normalizeLineupArr(roster, raw) {
    var arr = [], i, j;
    for (i = 0; i < 5; i++) arr.push(raw instanceof Array && typeof raw[i] === 'string' ? raw[i] : null);
    var byUid = {};
    for (i = 0; i < roster.length; i++) byUid[roster[i].uid] = roster[i];
    var used = {};
    for (i = 0; i < 5; i++) {
      var c = arr[i] ? byUid[arr[i]] : null;
      if (!c || used[c.uid]) { arr[i] = null; continue; }
      var src = cardSrc(c);
      if (!src) { arr[i] = null; continue; }
      if (!slotIsFlex(roster, i) && src.pos !== LINEUP_SLOTS[i].pos) { arr[i] = null; continue; }
      used[c.uid] = true;
    }
    var pool = sortLineupPool(roster);
    for (i = 0; i < 5; i++) {
      if (arr[i]) continue;
      var pick = null;
      if (!slotIsFlex(roster, i)) {
        for (j = 0; j < pool.length; j++) {
          if (!used[pool[j].card.uid] && pool[j].calc.src.pos === LINEUP_SLOTS[i].pos) { pick = pool[j]; break; }
        }
      }
      if (!pick) {
        for (j = 0; j < pool.length; j++) { if (!used[pool[j].card.uid]) { pick = pool[j]; break; } }
      }
      arr[i] = pick ? pick.card.uid : null;
      if (pick) used[pick.card.uid] = true;
    }
    return arr;
  }
  function autoLineupArr(roster) { return normalizeLineupArr(roster, null); }

  /* ---- 벤치 7인 (v1.2.1: 포지션 제한 없음 · 선발 5인과 중복 불가 · 조커 제외) ---- */
  // raw 중 유효한 자리만 남긴다(소모·중복·선발과 겹침·모르는 uid → 빈 자리). fill=true면 빈 자리를 남은 최고 OVR로 채운다.
  function normalizeBenchArr(roster, raw, lineupArr, fill) {
    var arr = [], i;
    var byUid = {};
    for (i = 0; i < roster.length; i++) byUid[roster[i].uid] = roster[i];
    var used = {};
    if (lineupArr instanceof Array) for (i = 0; i < lineupArr.length && i < 5; i++) if (lineupArr[i]) used[lineupArr[i]] = true;
    for (i = 0; i < BENCH_SLOTS; i++) {
      var uid = (raw instanceof Array && typeof raw[i] === 'string') ? raw[i] : null;
      var c = uid ? byUid[uid] : null;
      if (!c || used[c.uid] || !cardSrc(c)) { arr.push(null); continue; }
      used[c.uid] = true;
      arr.push(uid);
    }
    if (fill) {
      var pool = sortLineupPool(roster);
      var pi = 0;
      for (i = 0; i < BENCH_SLOTS; i++) {
        if (arr[i]) continue;
        var pick = null;
        while (pi < pool.length) {
          var cand = pool[pi++];
          if (!used[cand.card.uid]) { pick = cand; break; }
        }
        if (!pick) break;
        arr[i] = pick.card.uid;
        used[pick.card.uid] = true;
      }
    }
    return arr;
  }
  function autoBenchArr(roster, lineupArr) { return normalizeBenchArr(roster, null, lineupArr, true); }

  // save.lineup을 유효한 상태로 맞춘다 (선수 소모·포지션 불일치 등이 있으면 그 자리만 자동 보충).
  function repairLineup() {
    if (!save) return [null, null, null, null, null];
    save.lineup = normalizeLineupArr(save.roster, save.lineup);
    return save.lineup;
  }
  // v1.2.1: save.bench를 유효한 상태로 맞춘다 (빈 자리는 그대로 둔다 — 사용자가 일부러 비울 수 있음)
  function repairBench() {
    if (!save) return [null, null, null, null, null, null, null];
    if (!(save.bench instanceof Array)) save.bench = autoBenchArr(save.roster, save.lineup);
    else save.bench = normalizeBenchArr(save.roster, save.bench, save.lineup, false);
    return save.bench;
  }
  function benchUidMap() {
    var map = {}, bch = repairBench();
    for (var i = 0; i < bch.length; i++) if (bch[i]) map[bch[i]] = i;
    return map;
  }

  var _lineupCache = { key: '', val: null };
  function lineup() {
    if (!save) return { lineup: [], bench: [], benchCount: 0, benchAvg: 0, benchBonus: 0, all: [], ovrSum: 0, ovrAvg: 0, count: 0, set: calcSetDeck([]), power: 0, complete: false };
    var lu = repairLineup();
    var bch = repairBench();
    var i;
    var sig = '';
    for (i = 0; i < save.roster.length; i++) sig += save.roster[i].uid + '.' + save.roster[i].star + '.' + save.roster[i].enh + '.' + save.roster[i].trainLv + '.' + save.roster[i].limitLv + ';';
    var key = save.createdAt + '|' + save.seasonNo + '|lu:' + lu.join(',') + '|bc:' + bch.join(',') + '|' + sig.length + '|' + sig.slice(0, 4000) + '|' + sig.slice(-200);
    if (_lineupCache.key === key && _lineupCache.val) return _lineupCache.val;
    var all = sortLineupPool(save.roster);
    var byUid = {};
    for (i = 0; i < all.length; i++) byUid[all[i].card.uid] = all[i];
    var starters = [], ovrSum = 0;
    for (i = 0; i < 5; i++) {
      var it = lu[i] ? byUid[lu[i]] : null;
      if (!it) continue;
      var sl = LINEUP_SLOTS[i];
      starters.push({
        slot: i, slotKey: sl.key, slotPos: sl.pos, slotName: sl.name, slotShort: sl.short,
        flex: it.calc.src.pos !== sl.pos, card: it.card, calc: it.calc, ovr: it.calc.ovr
      });
      ovrSum += it.calc.ovr;
    }
    var n = starters.length;
    var ovrAvg = n ? r1(ovrSum / n) : 0;
    var set = calcSetDeck(starters);
    var power = r1(ovrAvg + set.totalBonus);
    // v1.2.1: 벤치 7인 — 평균 OVR에 비례해 시뮬 전력에 소폭 보너스 (전력 공식 자체는 유지)
    var bench = [], benchOvrSum = 0;
    for (i = 0; i < BENCH_SLOTS; i++) {
      var bi = bch[i] ? byUid[bch[i]] : null;
      if (!bi) continue;
      bench.push({ idx: i, card: bi.card, calc: bi.calc, ovr: bi.calc.ovr, pos: bi.calc.src.pos });
      benchOvrSum += bi.calc.ovr;
    }
    var benchCount = bench.length;
    var benchAvg = benchCount ? r1(benchOvrSum / benchCount) : 0;
    var benchBonus = benchCount ? r1(Math.max(0, benchAvg - 30) * BENCH_POWER_W * (benchCount / BENCH_SLOTS)) : 0;
    var val = { lineup: starters, bench: bench, benchCount: benchCount, benchAvg: benchAvg, benchBonus: benchBonus, simPower: r1(power + benchBonus), all: all, ovrSum: ovrSum, ovrAvg: ovrAvg, count: n, set: set, power: power, complete: n === 5 };
    _lineupCache = { key: key, val: val };
    return val;
  }
  function myPower() { return lineup().power; }
  // v1.2.1: 경기 시뮬레이션에 쓰는 내 팀 전력 = 선발 평균 + 세트덱 + 벤치 보너스(소폭)
  function mySimPower() { var L = lineup(); return r1(L.power + L.benchBonus); }
  function teamPowerFor(code) { return save && code === save.teamCode ? myPower() : aiPower(code); }
  function leaguePowers() {
    var out = {};
    for (var i = 0; i < DATA.teams.length; i++) { var code = DATA.teams[i].code; out[code] = teamPowerFor(code); }
    return out;
  }
  function leagueAvgPower() {
    var p = leaguePowers(), s = 0, n = 0;
    for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) { s += p[k]; n++; }
    return n ? r1(s / n) : 0;
  }

  /* ---- 라인업 편성 액션 ---- */
  // 한 자리에 선수를 넣는다. 그 선수가 이미 다른 자리에 있으면 두 자리를 맞바꾼다(스왑).
  function actLineupPick(slotIdx, uid) {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var slot = LINEUP_SLOTS[slotIdx];
    if (!slot) return { ok: false, msg: '알 수 없는 자리입니다.' };
    var c = findCard(uid);
    if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var src = cardSrc(c);
    if (!src) return { ok: false, msg: '카드 정보를 찾을 수 없습니다.' };
    var flex = slotIsFlex(save.roster, slotIdx);
    if (!flex && src.pos !== slot.pos) return { ok: false, msg: slot.name + ' 자리에는 ' + POS_NAME[slot.pos] + '(' + slot.pos + ') 카드만 넣을 수 있습니다.' };
    var arr = repairLineup().slice();
    if (arr[slotIdx] === uid) return { ok: true, msg: slot.name + ' 자리는 이미 ' + src.name + ' 선발입니다.', same: true };
    var from = -1;
    for (var i = 0; i < 5; i++) if (arr[i] === uid) from = i;
    var outName = '';
    if (from >= 0) {
      var outCard = arr[slotIdx] ? findCard(arr[slotIdx]) : null;
      arr[from] = arr[slotIdx];
      arr[slotIdx] = uid;
      outName = outCard ? cardSrc(outCard).name : '';
    } else {
      arr[slotIdx] = uid;
    }
    save.lineup = normalizeLineupArr(save.roster, arr);
    // v1.2.1: 선발이 된 카드가 벤치에 남아 있지 않도록 정리
    if (save.bench instanceof Array) save.bench = normalizeBenchArr(save.roster, save.bench, save.lineup, false);
    saveGame();
    var msg = from >= 0 ? (slot.name + ' ↔ ' + LINEUP_SLOTS[from].name + ' 스왑: ' + src.name + ' · ' + (outName || '빈 자리')) : (slot.name + ' 선발: ' + src.name + ' (' + slot.pos + ' · OVR ' + cardCalc(c).ovr + ')');
    return { ok: true, msg: msg, swapped: from >= 0, fromSlot: from };
  }

  // 포지션별 최고 OVR로 선발 5인 자동 편성 + v1.2.1: 남은 최고 OVR로 벤치 7인까지 채우기
  function actAutoLineup() {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    save.lineup = autoLineupArr(save.roster);
    save.bench = autoBenchArr(save.roster, save.lineup);
    saveGame();
    var L = lineup();
    return { ok: true, msg: '⚡ 자동 편성 완료 — 선발 평균 OVR ' + fmtAb(L.ovrAvg) + ' + 세트덱 ' + L.set.totalBonus + ' = 전력 ' + fmtAb(L.power) + ' · 벤치 ' + L.benchCount + '인 (평균 OVR ' + fmtAb(L.benchAvg) + ')', lineup: L };
  }

  // v1.2.1: 벤치 자리(0~6)에 선수를 넣는다. 선발 카드는 불가, 다른 벤치 자리에 있으면 스왑. 포지션 제한 없음.
  function actBenchPick(benchIdx, uid) {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    if (!(benchIdx >= 0 && benchIdx < BENCH_SLOTS)) return { ok: false, msg: '알 수 없는 벤치 자리입니다.' };
    var c = findCard(uid);
    if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var src = cardSrc(c);
    if (!src) return { ok: false, msg: '카드 정보를 찾을 수 없습니다.' };
    var lu = repairLineup();
    for (var i = 0; i < 5; i++) if (lu[i] === uid) return { ok: false, msg: '선발 5인에 있는 선수는 벤치에 넣을 수 없습니다. 선발 자리를 먼저 바꿔 주세요.' };
    var arr = repairBench().slice();
    if (arr[benchIdx] === uid) return { ok: true, msg: src.name + ' 선수는 이미 벤치 ' + (benchIdx + 1) + '번 자리입니다.', same: true };
    var from = -1;
    for (i = 0; i < BENCH_SLOTS; i++) if (arr[i] === uid) from = i;
    var outName = '';
    if (from >= 0) {
      var outCard = arr[benchIdx] ? findCard(arr[benchIdx]) : null;
      arr[from] = arr[benchIdx];
      arr[benchIdx] = uid;
      outName = outCard ? cardSrc(outCard).name : '';
    } else {
      arr[benchIdx] = uid;
    }
    save.bench = normalizeBenchArr(save.roster, arr, save.lineup, false);
    saveGame();
    var msg = from >= 0 ? ('벤치 ' + (from + 1) + ' ↔ 벤치 ' + (benchIdx + 1) + ' 스왑: ' + src.name + ' · ' + (outName || '빈 자리')) : ('벤치 ' + (benchIdx + 1) + ': ' + src.name + ' (' + src.pos + ' · OVR ' + cardCalc(c).ovr + ')');
    return { ok: true, msg: msg, swapped: from >= 0, fromSlot: from };
  }

  // 자리 선택 모달에 보여 줄 후보 (그 포지션 카드, 없으면 전체) — OVR 순
  function lineupPickCandidates(slotIdx) {
    if (!save) return [];
    var slot = LINEUP_SLOTS[slotIdx];
    if (!slot) return [];
    var flex = slotIsFlex(save.roster, slotIdx);
    var pool = sortLineupPool(save.roster);
    if (flex) return pool;
    return pool.filter(function (it) { return it.calc.src.pos === slot.pos; });
  }
  // v1.2.1: 벤치 자리 후보 — 선발 5인을 뺀 모든 보유 카드(포지션 무관) · OVR 순
  function benchPickCandidates() {
    if (!save) return [];
    var lu = repairLineup(), used = {};
    for (var i = 0; i < lu.length; i++) if (lu[i]) used[lu[i]] = true;
    return sortLineupPool(save.roster).filter(function (it) { return !used[it.card.uid]; });
  }
  function setDeckText(L) {
    if (!L || !L.set || !L.set.teamId || L.set.totalBonus <= 0) {
      if (L && L.set && L.set.teamId) return '세트덱 없음 (최다 ' + L.set.name + ' ' + L.set.count + '장 — 같은 팀 2장부터)';
      return '세트덱 없음';
    }
    if (L.set.totalBonus === L.set.points) return '세트덱: ' + L.set.name + ' ' + L.set.count + '장 · 세트덱 점수 +' + L.set.points;
    return '세트덱: ' + L.set.name + ' ' + L.set.count + '장 · 세트덱 점수 +' + L.set.totalBonus + ' (' + (L.set.breakdown || '') + ')';
  }

  /* ---------------------------------------------------------------
     8. 훈련 / 강화 / 한계 돌파 / 승급 액션
     --------------------------------------------------------------- */
  function actTrainInsert(uid, sel, allowJoker) {
    var c = findCard(uid); if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var calc = cardCalc(c);
    if (c.trainLv >= calc.maxTrain) return { ok: false, msg: '훈련 최대 레벨입니다. 먼저 돌파하세요.' };
    if (c.trainExp >= calc.trainReq) return { ok: false, msg: '게이지가 가득 찼습니다. 먼저 레벨업하세요.' };
    var n = 0, expGain = 0, s, needJoker = 0;
    var useJk = allowJoker !== false;
    for (s = 1; s <= 5; s++) {
      var want = Math.max(0, sel[s] || 0);
      var use = Math.min(want, save.res.tc[s] || 0);
      if (!useJk && want > use) want = use;
      if (want > 0) { n += want; expGain += want * TRAIN_CARD_EXP[s]; needJoker += want - use; }
    }
    if (n <= 0) return { ok: false, msg: '훈련 카드를 선택해 주세요.' };
    if (n > TRAIN_MAX_PER_LV) return { ok: false, msg: '한 번에 최대 ' + TRAIN_MAX_PER_LV + '장까지 넣을 수 있습니다.' };
    if (needJoker > jokerCount()) return { ok: false, msg: '조커 카드가 부족합니다. (필요 ' + needJoker + '장 · 보유 ' + jokerCount() + '장)' };
    for (s = 1; s <= 5; s++) save.res.tc[s] -= Math.min(sel[s] || 0, save.res.tc[s] || 0);
    var jokerUsed = needJoker > 0 ? consumeJokers(needJoker) : [];
    var before = c.trainExp;
    c.trainExp = Math.min(calc.trainReq, before + expGain);
    var wasted = (before + expGain) - c.trainExp;
    saveGame();
    return { ok: true, cards: n, expGain: expGain, wasted: wasted, full: c.trainExp >= calc.trainReq, trainExp: c.trainExp, req: calc.trainReq, jokerUsed: needJoker, jokerList: jokerUsed };
  }

  function actTrainLevelUp(uid) {
    var c = findCard(uid); if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var calc = cardCalc(c);
    if (c.trainLv >= calc.maxTrain) return { ok: false, msg: '훈련 최대 레벨 달성 — 돌파 필요' };
    if (c.trainExp < calc.trainReq) return { ok: false, msg: '게이지가 아직 가득 차지 않았습니다.' };
    var cost = trainCostOf(c);
    if (save.res.pt < cost) return { ok: false, msg: '포인트가 부족합니다. (필요 P ' + fmtInt(cost) + ')' };
    save.res.pt -= cost;
    c.trainLv += 1;
    c.trainExp = 0;
    var alloc = allocRandom(TRAIN_STAT_GAIN, null);
    addAb(c.trainPts, alloc);
    saveGame();
    return { ok: true, level: c.trainLv, alloc: alloc, allocText: allocText(alloc), cost: cost, atMax: c.trainLv >= calc.maxTrain };
  }

  function actTrainBreak(uid) {
    var c = findCard(uid); if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var calc = cardCalc(c);
    if (c.trainLv < calc.maxTrain) return { ok: false, msg: '최대 레벨에 도달해야 돌파할 수 있습니다.' };
    if ((save.res.tbreak || 0) <= 0) return { ok: false, msg: '훈련 돌파권이 없습니다.' };
    save.res.tbreak -= 1;
    c.tbreak = (c.tbreak || 0) + 1;
    saveGame();
    return { ok: true, maxTrain: maxTrainOf(c) };
  }

  function actTrainReroll(uid) {
    var c = findCard(uid); if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var calc = cardCalc(c);
    if (c.trainLv < calc.baseMaxTrain) return { ok: false, msg: '최대 레벨에 도달해야 재분배할 수 있습니다.' };
    if ((save.res.reroll || 0) <= 0) return { ok: false, msg: '재분배권이 없습니다.' };
    var total = sumAb(c.trainPts);
    if (total <= 0) return { ok: false, msg: '재분배할 훈련 능력치가 없습니다.' };
    save.res.reroll -= 1;
    var alloc = allocRandom(total, null);
    c.trainPts = alloc;
    saveGame();
    return { ok: true, alloc: alloc, allocText: allocText(alloc), total: total };
  }

  function enhPreview(c, sel) {
    var calc = cardCalc(c);
    var count = 0, bonus = 0, dupCount = 0, needJoker = 0, s, i;
    var allowJk = !!sel.joker;
    for (s = 1; s <= 5; s++) {
      var want = Math.max(0, sel.cards[s] || 0);
      var owned = save.res.hc[s] || 0;
      if (!allowJk && want > owned) want = owned;
      var jk = Math.max(0, want - owned);
      needJoker += jk;
      count += want; bonus += want * ENH_CARD_BONUS[s];
    }
    var seen = {};
    for (i = 0; i < sel.dups.length; i++) {
      var uid = sel.dups[i];
      if (seen[uid]) continue; seen[uid] = 1;
      if (uid === c.uid) continue;
      var d = findCard(uid);
      if (!d || d.id !== c.id || d.type === 'retired') continue;
      if (count >= ENH_MAX_MATERIALS) continue;
      count++; dupCount++; bonus += ENH_CARD_BONUS[d.star];
    }
    var failBonus = Math.min(ENH_FAIL_CAP, (c.failStreak || 0) * ENH_FAIL_BONUS);
    var baseRate = c.enh < ENH_RATE_BASE.length ? ENH_RATE_BASE[c.enh] : 0;
    var jt = jokerCount();
    return {
      count: count, bonus: bonus, failBonus: failBonus, base: baseRate,
      rate: Math.min(100, baseRate + bonus + failBonus),
      crit: Math.min(100, ENH_CRIT_BASE + dupCount * ENH_CRIT_DUP),
      dupCount: dupCount, atMax: c.enh >= calc.maxEnh, maxEnh: calc.maxEnh,
      needJoker: needJoker, jokerTotal: jt, jokerOk: needJoker <= jt
    };
  }

  function actEnhance(uid, sel) {
    var c = findCard(uid); if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var calc = cardCalc(c);
    if (c.enh >= calc.maxEnh) return { ok: false, msg: calc.maxEnh < ENH_MAX_HARD ? '최대 강화(+' + calc.maxEnh + ') 도달 — 한계 돌파가 필요합니다.' : '최대 강화 +10 달성!' };
    var pv = enhPreview(c, sel);
    if (pv.count < 1) return { ok: false, msg: '강화 재료를 1장 이상 넣어 주세요.' };
    if (!pv.jokerOk) return { ok: false, msg: '조커 카드가 부족합니다. (필요 ' + pv.needJoker + '장 · 보유 ' + pv.jokerTotal + '장)' };
    // 재료 소비
    for (var s = 1; s <= 5; s++) save.res.hc[s] -= Math.min(sel.cards[s] || 0, save.res.hc[s] || 0);
    if (pv.needJoker > 0) consumeJokers(pv.needJoker);
    var usedDups = [], seen = {};
    for (var i = 0; i < sel.dups.length; i++) {
      var du = sel.dups[i];
      if (seen[du] || du === c.uid) continue; seen[du] = 1;
      if (usedDups.length + pv.count - pv.dupCount >= ENH_MAX_MATERIALS) break;
      var d = findCard(du);
      if (!d || d.id !== c.id || d.type === 'retired') continue;
      usedDups.push(du);
    }
    removeCardsByUids(usedDups);

    var roll = Math.random() * 100;
    var critRoll = Math.random() * 100;
    var from = c.enh;
    var res = { ok: true, success: false, crit: false, from: from, to: from, rate: pv.rate, critRate: pv.crit, dropped: 0, skillUp: false, skillLv: calc.skill.lv, skillName: calc.skill.name, needLimit: false, reachedMax: false, maxEnh: calc.maxEnh };
    if (roll < pv.rate) {
      var crit = critRoll < pv.crit;
      var target = Math.min(calc.maxEnh, c.enh + (crit ? 2 : 1));
      var gained = target - c.enh;
      var allocSum = zeroAb();
      for (i = 0; i < gained; i++) {
        var al = allocRandom(ENH_STAT_GAIN, abWeightsOf(c));
        c.enhAlloc.push(al);
        addAb(allocSum, al);
        c.enh += 1;
      }
      c.failStreak = 0;
      res.success = true; res.crit = crit && gained > 1; res.to = c.enh; res.alloc = allocSum; res.allocText = allocText(allocSum);
      var newSkillLv = skillLvOf(c);
      res.skillUp = newSkillLv > calc.skill.lv; res.skillLv = newSkillLv;
      res.reachedMax = c.enh >= calc.maxEnh;
      res.needLimit = res.reachedMax && calc.maxEnh < ENH_MAX_HARD;
    } else {
      c.failStreak = Math.min(ENH_FAIL_MAX_STREAK, (c.failStreak || 0) + 1);
      var protect = protectOf(c);
      if (c.enh > protect) {
        var dropWant = Math.random() < 0.5 ? 1 : 2;
        var targetEnh = Math.max(protect, c.enh - dropWant);
        res.dropped = c.enh - targetEnh;
        while (c.enhAlloc.length > targetEnh) c.enhAlloc.pop();
        c.enh = targetEnh;
      }
      res.to = c.enh;
      res.failBonusAfter = Math.min(ENH_FAIL_CAP, c.failStreak * ENH_FAIL_BONUS);
    }
    saveGame();
    return res;
  }

  function actEnhanceAuto(uid, sel) {
    var logs = [], stopReason = '', guard = 0;
    while (guard < 60) {
      guard++;
      var c = findCard(uid); if (!c) { stopReason = '카드를 찾을 수 없습니다.'; break; }
      var calc = cardCalc(c);
      if (c.enh >= calc.maxEnh) { stopReason = calc.maxEnh < ENH_MAX_HARD ? '최대 강화 도달 — 한계 돌파 필요' : '최대 강화 +10 달성'; break; }
      var pv = enhPreview(c, sel);
      if (pv.count < 1) { stopReason = '강화 재료가 부족합니다'; break; }
      var r = actEnhance(uid, sel);
      if (!r.ok) { stopReason = r.msg; break; }
      logs.push(r);
    }
    return { ok: logs.length > 0, logs: logs, stopReason: stopReason };
  }

  function lbReqOf(c) { return STAR_LB_EXP[clamp(c.star, 1, 5) - 1] * ((c.limitLv || 0) === 4 ? 2 : 1); }

  function actLimitBreak(uid, sel) {
    var c = findCard(uid); if (!c) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var calc = cardCalc(c);
    if ((c.limitLv || 0) >= LB_MAX) return { ok: false, msg: '이미 최대 강화 +10을 달성했습니다.' };
    if (c.enh < calc.maxEnh) return { ok: false, msg: '최대 강화(+' + calc.maxEnh + ')에 도달해야 한계 돌파할 수 있습니다.' };
    var req = lbReqOf(c);
    var lc = Math.min(sel.lc || 0, save.res.limitCard || 0);
    var dups = [], seen = {};
    for (var i = 0; i < sel.dups.length; i++) {
      var du = sel.dups[i];
      if (seen[du] || du === c.uid) continue; seen[du] = 1;
      var d = findCard(du);
      if (!d || d.id !== c.id || d.type === 'retired') continue;
      dups.push(d);
    }
    var gain = lc * LIMIT_CARD_EXP;
    for (i = 0; i < dups.length; i++) gain += STAR_LB_EXP[clamp(dups[i].star, 1, 5) - 1];
    var total = (c.lbExp || 0) + gain;
    if (total < req) return { ok: false, msg: '한계 돌파 경험치가 부족합니다. (' + fmtInt(req - total) + ' 더 필요)' };
    save.res.limitCard -= lc;
    removeCardsByUids(dups.map(function (x) { return x.uid; }));
    c.lbExp = total - req;
    c.limitLv = (c.limitLv || 0) + 1;
    saveGame();
    return { ok: true, limitLv: c.limitLv, maxEnh: ENH_MAX_BASE + c.limitLv, leftover: c.lbExp, gain: gain, req: req, usedCard: lc, usedDups: dups.length };
  }

  function actPromote(uid, matUid) {
    var c = findCard(uid), m = findCard(matUid);
    if (!c || !m) return { ok: false, msg: '카드를 찾을 수 없습니다.' };
    var spec = TYPE_SPEC[c.type] || TYPE_SPEC.live;
    if (!spec.promote) return { ok: false, msg: '특수 카드(' + spec.name + ')는 성급이 고정이라 승급할 수 없습니다.' };
    if (m.uid === c.uid) return { ok: false, msg: '같은 카드는 재료로 쓸 수 없습니다.' };
    if (m.type !== c.type) return { ok: false, msg: '같은 종류의 카드만 승급 재료로 쓸 수 있습니다.' };
    if (m.id !== c.id || m.seasonKey !== c.seasonKey) return { ok: false, msg: '같은 선수 · 같은 시즌의 카드만 승급 재료로 쓸 수 있습니다.' };
    if (c.star >= 5) return { ok: false, msg: '이미 최고 등급(★5)입니다. 더 이상 승급할 수 없고, 승급 소재로 쓸 수 없습니다.' };
    var from = c.star, mCalc = cardCalc(m), mStar = m.star;
    removeCardByUid(matUid);
    c.star = from + 1;
    saveGame();
    return { ok: true, from: from, to: c.star, matStar: mStar, matOvr: mCalc.ovr };
  }

  /* ---------------------------------------------------------------
     9. 스카우트
     --------------------------------------------------------------- */
  function rollLiveStar() {
    var r = Math.random() * 100, acc = 0;
    for (var s = 5; s >= 1; s--) { acc += SCOUT.live.starRate[s]; if (r < acc) return s; }
    return 1;
  }
  function drawLive() {
    var r = Math.random() * 100;
    var tr = SCOUT.live.typeRate;
    if (r < tr.live) {
      var star = rollLiveStar();
      var pool = DATA.liveByStar[star];
      if (!pool || !pool.length) pool = DATA.liveRows;
      var row = pool[randInt(pool.length)];
      return { id: row.id, seasonKey: DATA.liveKey, type: 'live', star: star };
    }
    var r2 = r - tr.live;
    var p = DATA.specialPool[randInt(DATA.specialPool.length)];
    if (r2 < tr.impact) return { id: p.id, seasonKey: DATA.liveKey, type: 'impact', star: 4 };
    if (r2 < tr.impact + tr.allstar) return { id: p.id, seasonKey: DATA.liveKey, type: 'allstar', star: 5 };
    return { id: p.id, seasonKey: DATA.liveKey, type: 'signature', star: 5 };
  }
  // v1.2.0: 시즌 스카우트 연도 선택 제거 — 매 스카우트마다 과거 30개 시즌 중 무작위(균등)
  function resolveSeasonPick() {
    var past = DATA.pastSeasons;
    if (!past.length) return DATA.liveKey;
    return past[randInt(past.length)].key;
  }
  function drawSeason(seasonKey) {
    var r = Math.random() * 100;
    var star = r < SCOUT.season.starRate[5] ? 5 : (r < SCOUT.season.starRate[5] + SCOUT.season.starRate[4] ? 4 : 3);
    var sp = DATA.seasonStarPool[seasonKey];
    var pool = sp ? sp[star] : null;
    if (!pool || !pool.length) {
      var season = DATA.seasonByKey[seasonKey];
      var row = pick(season.rows);
      return { id: row.id, seasonKey: seasonKey, type: 'season', star: Math.max(3, tierOf(row.ovr)) };
    }
    var row2 = pool[randInt(pool.length)];
    return { id: row2.id, seasonKey: seasonKey, type: 'season', star: star };
  }
  // v1.2.0.4·v1.2.0.5: 국대 스카우트 · BEST5 스카우트 삭제 (국가대표 소집 · BEST5 영입 전용 메뉴로 분리)
  function scoutModeName(mode) {
    return mode === 'season' ? '시즌' : '라이브';
  }

  function actScout(mode, n) {
    if (mode !== 'live' && mode !== 'season') return { ok: false, msg: '알 수 없는 스카우트입니다.', items: [] };
    var cfg = SCOUT[mode];
    if (!cfg) return { ok: false, msg: '알 수 없는 스카우트입니다.', items: [] };
    n = n >= 10 ? 10 : 1;
    var cost = n >= 10 ? cfg.cost10 : cfg.cost1;
    if (save.res.cash < cost) return { ok: false, msg: '자금이 부족합니다. (필요 ₩ ' + fmtCash(cost) + ')', items: [] };
    save.res.cash -= cost;
    save.career.scouts = (save.career.scouts || 0) + 1;
    var seasonKey = mode === 'season' ? resolveSeasonPick() : null;
    var items = [];
    for (var i = 0; i < n; i++) {
      var def = mode === 'live' ? drawLive() : drawSeason(seasonKey);
      if (!def) break;
      var added = addCard(def.id, def.seasonKey, def.type, def.star);
      items.push({ uid: added.card.uid, isNew: added.isNew, id: def.id, seasonKey: def.seasonKey, type: def.type, star: def.star });
    }
    saveGame();
    return { ok: true, items: items, cost: cost, mode: mode, seasonKey: seasonKey };
  }

  /* ---------------------------------------------------------------
     9-b. 가이드 미션 / 티켓(스카우트권 · 포지션 선택권 · 선수 선택 영입권 · BEST5 선택팩)
     --------------------------------------------------------------- */
  function hasCardWhere(fn) {
    for (var i = 0; i < save.roster.length; i++) {
      var c = save.roster[i];
      var calc = cardCalc(c);
      if (fn(c, calc)) return true;
    }
    return false;
  }
  function missionDone(i) {
    if (!save) return false;
    var car = save.career || {};
    switch (i) {
      case 0: return hasCardWhere(function (c) { return c.trainLv >= 1; });
      case 1: return hasCardWhere(function (c) { return c.enh >= 1; });
      case 2: return (car.scouts || 0) >= 1;
      case 3: return (car.matches || 0) >= 1;
      case 4: return hasCardWhere(function (c) { return c.enh >= 3; });
      case 5: return hasCardWhere(function (c) { return c.trainLv >= 3; });
      case 6: return (car.matches || 0) >= 5;
      case 7: {
        for (var k = 0; k < 7; k++) if (!save.guide.claimed[k]) return false;
        return true;
      }
    }
    return false;
  }
  function missionClaimed(i) { return !!(save.guide && save.guide.claimed && save.guide.claimed[i]); }
  function guideProgress() { var n = 0; for (var i = 0; i < 8; i++) if (missionClaimed(i)) n++; return n; }
  function guideClaimable() { var n = 0; for (var i = 0; i < 8; i++) if (!missionClaimed(i) && missionDone(i)) n++; return n; }

  function missionClaim(i) {
    if (i < 0 || i >= GUIDE_MISSIONS.length) return { ok: false, msg: '알 수 없는 미션입니다.' };
    if (missionClaimed(i)) return { ok: false, msg: '이미 받은 보상입니다.' };
    if (!missionDone(i)) return { ok: false, msg: '아직 미션을 완료하지 않았습니다.' };
    var m = GUIDE_MISSIONS[i]; var r = m.reward; var got = [];
    if (r.pt) { save.res.pt += r.pt; got.push('P +' + fmtInt(r.pt)); }
    if (r.cash) { save.res.cash += r.cash; got.push('₩ +' + fmtCash(r.cash)); }
    if (r.tc2) { save.res.tc[2] += r.tc2; got.push('훈련 카드 2★ ×' + r.tc2); }
    if (r.hc2) { save.res.hc[2] += r.hc2; got.push('강화 카드 2★ ×' + r.hc2); }
    if (r.scoutTicket) { save.res.scoutTicket += r.scoutTicket; got.push('스카우트권 ×' + r.scoutTicket); }
    if (r.playerPick) { save.res.playerPick += r.playerPick; got.push('선수 선택 영입권 ×' + r.playerPick); }
    if (r.posPick) { save.res.posPick += r.posPick; got.push('포지션 선택권 ×' + r.posPick); }
    if (r.best5Pack) { save.res.best5Pack += r.best5Pack; got.push('BEST5 선택팩 ×' + r.best5Pack); }
    save.guide.claimed[i] = true;
    saveGame();
    return { ok: true, got: got, text: got.join(' · ') };
  }

  // 스카우트권: 라이브 스카우트 1회를 자금 대신 무료로
  function useScoutTicket() {
    if ((save.res.scoutTicket || 0) <= 0) return { ok: false, msg: '스카우트권이 없습니다.' };
    save.res.scoutTicket -= 1;
    var def = drawLive();
    var added = addCard(def.id, def.seasonKey, def.type, def.star);
    save.career.scouts = (save.career.scouts || 0) + 1;
    saveGame();
    return { ok: true, items: [{ uid: added.card.uid, isNew: added.isNew, id: def.id, seasonKey: def.seasonKey, type: def.type, star: def.star }], cost: 0, mode: 'live', seasonKey: null };
  }

  /* ---------------------------------------------------------------
     9-c. 주간·월간 패스 (v1.2.0) — 자금 구매 · 실제 날짜 기준
     --------------------------------------------------------------- */
  function passTodayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function passState(kind) {
    var def = PASS_DEFS[kind]; if (!def) return null;
    var p = (save.pass && save.pass[kind]) || { boughtAt: 0, expiresAt: 0, claimed: 0, lastClaim: '' };
    var now = Date.now();
    var active = p.expiresAt > now;
    var msLeft = active ? p.expiresAt - now : 0;
    var daysLeft = active ? Math.max(1, Math.ceil(msLeft / PASS_MS_DAY)) : 0;
    var today = passTodayStr();
    var claimed = clamp(Number(p.claimed) || 0, 0, def.days);
    var doneAll = claimed >= def.days;
    return {
      def: def, active: active, expiresAt: p.expiresAt, boughtAt: p.boughtAt, claimed: claimed, lastClaim: p.lastClaim,
      daysLeft: daysLeft, msLeft: msLeft, today: today, doneAll: doneAll,
      canClaim: active && !doneAll && p.lastClaim !== today,
      todayDone: active && (p.lastClaim === today || doneAll), p: p
    };
  }
  function grantReward(r) {
    var got = [];
    if (!r) return got;
    var s;
    if (r.pt) { save.res.pt += r.pt; got.push('포인트 +' + fmtInt(r.pt)); }
    if (r.cash) { save.res.cash += r.cash; got.push('자금 +₩' + fmtCash(r.cash)); }
    if (r.tc) for (s = 1; s <= 5; s++) if (r.tc[s]) { save.res.tc[s] += r.tc[s]; got.push('훈련 카드 ' + s + '★ ×' + r.tc[s]); }
    if (r.hc) for (s = 1; s <= 5; s++) if (r.hc[s]) { save.res.hc[s] += r.hc[s]; got.push('강화 카드 ' + s + '★ ×' + r.hc[s]); }
    if (r.tbreak) { save.res.tbreak += r.tbreak; got.push('훈련 돌파권 ×' + r.tbreak); }
    if (r.limitCard) { save.res.limitCard += r.limitCard; got.push('한계 돌파 카드 ×' + r.limitCard); }
    if (r.reroll) { save.res.reroll += r.reroll; got.push('훈련 재분배권 ×' + r.reroll); }
    if (r.scoutTicket) { save.res.scoutTicket += r.scoutTicket; got.push('스카우트권 ×' + r.scoutTicket); }
    if (r.playerPick) { save.res.playerPick += r.playerPick; got.push('선수 선택 영입권 ×' + r.playerPick); }
    if (r.posPick) { save.res.posPick += r.posPick; got.push('포지션 선택권 ×' + r.posPick); }
    if (r.best5Pack) { save.res.best5Pack += r.best5Pack; got.push('BEST5 선택팩 ×' + r.best5Pack); }
    if (r.fiveStarTicket) { save.res.fiveStarTicket += r.fiveStarTicket; got.push('5성 선수 선택권 ×' + r.fiveStarTicket); }
    if (r.cube) { save.res.cube = (save.res.cube || 0) + r.cube; got.push('💠 홀로그램 큐브 ×' + r.cube); }
    return got;
  }
  function passRewardText(r) {
    if (!r) return '';
    var parts = [], s;
    if (r.pt) parts.push('포인트 ' + fmtInt(r.pt));
    if (r.cash) parts.push('자금 ₩' + fmtCash(r.cash));
    if (r.tc) for (s = 1; s <= 5; s++) if (r.tc[s]) parts.push('훈련 카드 ' + s + '★ ×' + r.tc[s]);
    if (r.hc) for (s = 1; s <= 5; s++) if (r.hc[s]) parts.push('강화 카드 ' + s + '★ ×' + r.hc[s]);
    if (r.tbreak) parts.push('훈련 돌파권 ×' + r.tbreak);
    if (r.limitCard) parts.push('한계 돌파 카드 ×' + r.limitCard);
    if (r.reroll) parts.push('훈련 재분배권 ×' + r.reroll);
    if (r.scoutTicket) parts.push('스카우트권 ×' + r.scoutTicket);
    if (r.playerPick) parts.push('선수 선택 영입권 ×' + r.playerPick);
    if (r.posPick) parts.push('포지션 선택권 ×' + r.posPick);
    if (r.best5Pack) parts.push('BEST5 선택팩 ×' + r.best5Pack);
    if (r.fiveStarTicket) parts.push('5성 선수 선택권 ×' + r.fiveStarTicket);
    if (r.cube) parts.push('💠 홀로그램 큐브 ×' + r.cube);
    return parts.join(' + ');
  }
  function buyPass(kind) {
    var def = PASS_DEFS[kind]; if (!def) return { ok: false, msg: '알 수 없는 패스입니다.' };
    var st = passState(kind);
    if (st.active) return { ok: false, msg: def.name + '이(가) 아직 이용 중입니다. (남은 기간 D-' + st.daysLeft + ')' };
    if (save.res.cash < def.cost) return { ok: false, msg: '자금이 부족합니다. (필요 ₩ ' + fmtCash(def.cost) + ')' };
    save.res.cash -= def.cost;
    var now = Date.now();
    if (!save.pass) save.pass = {};
    save.pass[kind] = { boughtAt: now, expiresAt: now + def.days * PASS_MS_DAY, claimed: 0, lastClaim: '' };
    var got = grantReward(def.immediate);
    saveGame();
    return { ok: true, def: def, got: got, text: got.join(' · ') };
  }
  function claimPassDaily(kind) {
    var def = PASS_DEFS[kind]; if (!def) return { ok: false, msg: '알 수 없는 패스입니다.' };
    var st = passState(kind);
    if (!st.active) return { ok: false, msg: def.name + ' 기간이 끝났습니다. 다시 구매해 주세요.' };
    if (st.claimed >= def.days) return { ok: false, msg: def.name + ' 일일 보상을 모두 받았습니다.' };
    if (st.lastClaim === st.today) return { ok: false, msg: '오늘의 보상은 이미 받았습니다. 내일 다시 받아 주세요.' };
    var day = st.claimed + 1;
    var r = def.daily[day - 1];
    var got = grantReward(r);
    st.p.claimed = day; st.p.lastClaim = st.today;
    saveGame();
    return { ok: true, day: day, got: got, text: got.join(' · ') };
  }

  // 포지션 선택권: G/F/C 선택 → 전체 31시즌 풀에서 1장 (성급 5/15/30/30/20%)
  function drawPositionPick(pos) {
    var r = Math.random() * 100, star;
    if (r < POS_STAR_RATE[5]) star = 5;
    else if (r < POS_STAR_RATE[5] + POS_STAR_RATE[4]) star = 4;
    else if (r < POS_STAR_RATE[5] + POS_STAR_RATE[4] + POS_STAR_RATE[3]) star = 3;
    else if (r < POS_STAR_RATE[5] + POS_STAR_RATE[4] + POS_STAR_RATE[3] + POS_STAR_RATE[2]) star = 2;
    else star = 1;
    var buckets = DATA.posPickPool[pos] && DATA.posPickPool[pos][star];
    if (!buckets || !buckets.length) { star = 3; buckets = DATA.posPickPool[pos][3]; }
    var bucket = buckets[randInt(buckets.length)];
    var row = bucket.rows[randInt(bucket.rows.length)];
    var isLive = bucket.seasonKey === DATA.liveKey;
    return { id: row.id, seasonKey: bucket.seasonKey, type: isLive ? 'live' : 'season', star: star, pos: pos };
  }
  function usePosPick(pos) {
    if ((save.res.posPick || 0) <= 0) return { ok: false, msg: '포지션 선택권이 없습니다.' };
    if (pos !== 'G' && pos !== 'F' && pos !== 'C') return { ok: false, msg: '포지션을 선택해 주세요.' };
    var def = drawPositionPick(pos);
    if (!def) return { ok: false, msg: '선수를 찾지 못했습니다.' };
    save.res.posPick -= 1;
    var added = addCard(def.id, def.seasonKey, def.type, def.star);
    saveGame();
    return { ok: true, uid: added.card.uid, isNew: added.isNew, def: def };
  }

  // 선수 선택 영입권: 2026-27 라이브 선수 5명 중 1명 → 라이브 ★4
  function playerPickCandidates(n) {
    var pool = DATA.liveRows.slice();
    var out = [];
    for (var i = 0; i < n && pool.length; i++) { out.push(pool.splice(randInt(pool.length), 1)[0]); }
    return out;
  }
  function usePlayerPick(id) {
    if ((save.res.playerPick || 0) <= 0) return { ok: false, msg: '선수 선택 영입권이 없습니다.' };
    var row = null; for (var i = 0; i < DATA.liveRows.length; i++) if (DATA.liveRows[i].id === String(id)) { row = DATA.liveRows[i]; break; }
    if (!row) return { ok: false, msg: '선수를 찾지 못했습니다.' };
    save.res.playerPick -= 1;
    var added = addCard(row.id, DATA.liveKey, 'live', 4);
    saveGame();
    return { ok: true, uid: added.card.uid, isNew: added.isNew };
  }

  // 최종 보상: 우리 팀(teamId, 전신 포함) 역대 BEST5 수상자 중 1명 → BEST5 ★5
  function best5PackCandidates() {
    var team = teamByCode(save.teamCode);
    var out = [];
    if (!team) return out;
    for (var i = 0; i < DATA.best5Pool.length; i++) {
      var e = DATA.best5Pool[i];
      if (e.row.teamId === team.id) out.push(e);
    }
    out.sort(function (a, b) { return seasonOrder(b.seasonKey) - seasonOrder(a.seasonKey); });
    return out;
  }
  function useBest5Pack(key, id) {
    if ((save.res.best5Pack || 0) <= 0) return { ok: false, msg: 'BEST5 선택팩이 없습니다.' };
    var cands = best5PackCandidates();
    var hit = null;
    for (var i = 0; i < cands.length; i++) if (cands[i].seasonKey === key && cands[i].id === String(id)) { hit = cands[i]; break; }
    if (!hit) return { ok: false, msg: '이 팀의 BEST5 수상자가 아닙니다.' };
    save.res.best5Pack -= 1;
    var added = addCard(hit.id, hit.seasonKey, 'best5', 5);
    saveGame();
    return { ok: true, uid: added.card.uid, isNew: added.isNew, entry: hit };
  }

  /* ---------------------------------------------------------------
     9-d. 국가대표 소집 (v1.2.0.4) · BEST5 영입 · 상점 · 조커 (v1.2.0.5)
     --------------------------------------------------------------- */
  function sortBaseCards(arr) {
    var starters = starterUidMap();
    arr.sort(function (a, b) {
      var sa = starters[a.uid] !== undefined ? 1 : 0, sb = starters[b.uid] !== undefined ? 1 : 0;
      if (sa !== sb) return sa - sb;
      var oa = cardCalc(a).ovr, ob = cardCalc(b).ovr;
      if (oa !== ob) return oa - ob;
      return a.uid < b.uid ? -1 : 1;
    });
    return arr;
  }
  // 베이스 카드: 그 선수의 국대가 아닌 보유 카드 (비선발 → 낮은 OVR 먼저) — v1.3.0: 영구결번 카드는 베이스로 쓰지 않음
  function baseCardsOfPlayer(id) {
    var out = [], i;
    if (!save) return out;
    for (i = 0; i < save.roster.length; i++) {
      var c = save.roster[i];
      if (String(c.id) === String(id) && c.type !== 'national' && c.type !== 'retired') out.push(c);
    }
    return sortBaseCards(out);
  }
  function ownsNationalCard(id) {
    if (!save) return false;
    for (var i = 0; i < save.roster.length; i++) if (String(save.roster[i].id) === String(id) && save.roster[i].type === 'national') return true;
    return false;
  }
  // BEST5 베이스 카드: 그 BEST5의 선수 id + 시즌 seasonKey 일치 (BEST5·국대 제외)
  function baseCardsOfBest5(entry) {
    var out = [], i;
    if (!save) return out;
    for (i = 0; i < save.roster.length; i++) {
      var c = save.roster[i];
      if (String(c.id) === String(entry.id) && c.seasonKey === entry.seasonKey && c.type !== 'best5' && c.type !== 'national') out.push(c);
    }
    return sortBaseCards(out);
  }
  function ownsBest5Card(entry) {
    if (!save) return false;
    for (var i = 0; i < save.roster.length; i++) {
      var c = save.roster[i];
      if (String(c.id) === String(entry.id) && c.seasonKey === entry.seasonKey && c.type === 'best5') return true;
    }
    return false;
  }
  function best5KeyOf(e) { return String(e.id) + '|' + e.seasonKey; }
  function findNationalEntry(id) {
    for (var i = 0; i < DATA.nationalPool.length; i++) if (String(DATA.nationalPool[i].id) === String(id)) return DATA.nationalPool[i];
    return null;
  }
  function findBest5Entry(key) {
    for (var i = 0; i < DATA.best5Pool.length; i++) if (best5KeyOf(DATA.best5Pool[i]) === key) return DATA.best5Pool[i];
    return null;
  }
  // ★ 일치 재료 카드 후보 (국대 카드 제외 · 제외 uid 제외 · 비선발 → 낮은 OVR 순)
  function matCandidates(star, excludeUids) {
    var starters = starterUidMap(), out = [], i;
    if (!save) return out;
    var ex = excludeUids || [];
    for (i = 0; i < save.roster.length; i++) {
      var c = save.roster[i];
      if (c.star !== star || c.type === 'national') continue;
      if (ex.indexOf(c.uid) >= 0) continue;
      out.push({ card: c, calc: cardCalc(c), starter: starters[c.uid] !== undefined });
    }
    out.sort(function (a, b) {
      if (a.starter !== b.starter) return a.starter ? 1 : -1;
      if (a.calc.ovr !== b.calc.ovr) return a.calc.ovr - b.calc.ovr;
      return a.card.uid < b.card.uid ? -1 : 1;
    });
    return out;
  }
  function cleanMatSel(uids, star, excludeUids) {
    var out = [];
    if (!(uids instanceof Array)) return out;
    for (var i = 0; i < uids.length; i++) {
      var c = findCard(uids[i]);
      if (!c || c.star !== star || c.type === 'national') continue;
      if (excludeUids && excludeUids.indexOf(c.uid) >= 0) continue;
      if (out.indexOf(c.uid) >= 0) continue;
      out.push(c.uid);
    }
    return out;
  }

  function nationalStatus(entry) {
    var sel = ui.nationalSel;
    var bases = baseCardsOfPlayer(entry.id);
    var base = null, i;
    for (i = 0; i < bases.length; i++) if (bases[i].uid === sel.baseUid) base = bases[i];
    if (!base && bases.length) { sel.baseUid = bases[0].uid; base = bases[0]; }
    if (!base) sel.baseUid = '';
    var ex = base ? [base.uid] : [];
    sel.mat4 = cleanMatSel(sel.mat4, 4, ex);
    sel.mat3 = cleanMatSel(sel.mat3, 3, ex);
    if (sel.mat4.length > NATIONAL_COST.star4) sel.mat4 = sel.mat4.slice(0, NATIONAL_COST.star4);
    if (sel.mat3.length > NATIONAL_COST.star3) sel.mat3 = sel.mat3.slice(0, NATIONAL_COST.star3);
    var ptOk = save.res.pt >= NATIONAL_COST.pt;
    var cashOk = save.res.cash >= NATIONAL_COST.cash;
    var joker4 = Math.max(0, NATIONAL_COST.star4 - sel.mat4.length);
    var joker3 = Math.max(0, NATIONAL_COST.star3 - sel.mat3.length);
    var jokerNeed = joker4 + joker3;
    var jokerTotal = jokerCount();
    return {
      entry: entry, bases: bases, base: base, mat4: sel.mat4, mat3: sel.mat3, ptOk: ptOk, cashOk: cashOk,
      joker4: joker4, joker3: joker3, jokerNeed: jokerNeed, jokerTotal: jokerTotal, jokerOk: jokerNeed <= jokerTotal,
      baseOk: !!base, ready: !!base && ptOk && cashOk && (jokerNeed <= jokerTotal)
    };
  }

  function best5Status(entry) {
    var sel = ui.best5Sel;
    var bases = baseCardsOfBest5(entry);
    var base = null, i;
    for (i = 0; i < bases.length; i++) if (bases[i].uid === sel.baseUid) base = bases[i];
    if (!base && bases.length) { sel.baseUid = bases[0].uid; base = bases[0]; }
    if (!base) sel.baseUid = '';
    var ex = base ? [base.uid] : [];
    sel.mat3 = cleanMatSel(sel.mat3, 3, ex);
    if (sel.mat3.length > BEST5_COST.star3) sel.mat3 = sel.mat3.slice(0, BEST5_COST.star3);
    var ptOk = save.res.pt >= BEST5_COST.pt;
    var cashOk = save.res.cash >= BEST5_COST.cash;
    var cubeReq = best5CubeReqOf(entry.row.ovr);
    var cubeHave = cubeCount();
    var cubeOk = cubeHave >= cubeReq;
    var joker3 = Math.max(0, BEST5_COST.star3 - sel.mat3.length);
    var jokerTotal = jokerCount();
    return {
      entry: entry, bases: bases, base: base, mat3: sel.mat3, ptOk: ptOk, cashOk: cashOk,
      cubeReq: cubeReq, cubeHave: cubeHave, cubeOk: cubeOk,
      joker3: joker3, jokerTotal: jokerTotal, jokerOk: joker3 <= jokerTotal,
      baseOk: !!base, ready: !!base && ptOk && cashOk && cubeOk && (joker3 <= jokerTotal)
    };
  }

  // 자동 선택 (일반 재료 카드만 — 조커는 빈자리에 자동 대체)
  function nationalAutoFill(entry) {
    var st = nationalStatus(entry);
    var ex = st.base ? [st.base.uid] : [];
    if (st.mat4.length < NATIONAL_COST.star4) {
      var c4 = matCandidates(4, ex.concat(st.mat3));
      if (c4.length) st.mat4.push(c4[0].card.uid);
    }
    var c3 = matCandidates(3, ex.concat(st.mat4));
    for (var i = 0; i < c3.length && st.mat3.length < NATIONAL_COST.star3; i++) st.mat3.push(c3[i].card.uid);
    return st;
  }
  function best5AutoFill(entry) {
    var st = best5Status(entry);
    var ex = st.base ? [st.base.uid] : [];
    var c3 = matCandidates(3, ex);
    for (var i = 0; i < c3.length && st.mat3.length < BEST5_COST.star3; i++) st.mat3.push(c3[i].card.uid);
    return st;
  }

  /* ---- v1.3.0: 🏆 영구결번 헌액 (구단 공식 영구결번 선수 → 영구결번 ★5 카드) ---- */
  function findRetiredEntry(id) {
    if (id === undefined || id === null) return null;
    return DATA.retiredById[String(id)] || null;
  }
  function ownsRetiredCard(id) {
    if (!save) return false;
    for (var i = 0; i < save.roster.length; i++) {
      if (String(save.roster[i].id) === String(id) && save.roster[i].type === 'retired') return true;
    }
    return false;
  }
  function retiredStatus(entry) {
    var owned = entry ? ownsRetiredCard(entry.id) : false;
    var ptOk = save.res.pt >= RETIRED_COST.pt;
    var cashOk = save.res.cash >= RETIRED_COST.cash;
    var cubeHave = cubeCount();
    var cubeOk = cubeHave >= RETIRED_COST.cube;
    return {
      entry: entry, owned: owned, ptOk: ptOk, cashOk: cashOk,
      cubeReq: RETIRED_COST.cube, cubeHave: cubeHave, cubeOk: cubeOk,
      ready: !!entry && !owned && ptOk && cashOk && cubeOk
    };
  }
  function retiredMissingText(st) {
    if (!st) return '';
    var miss = [];
    if (st.owned) return '이미 헌액 완료';
    if (!st.ptOk) miss.push('포인트 부족 (P ' + fmtInt(RETIRED_COST.pt) + ' 필요)');
    if (!st.cashOk) miss.push('자금 부족 (₩' + fmtCash(RETIRED_COST.cash) + ' 필요)');
    if (!st.cubeOk) miss.push('💠 홀로그램 큐브 부족 (' + st.cubeReq + '개 필요 · 보유 ' + st.cubeHave + '개)');
    return miss.length ? '아직 부족: ' + miss.join(' · ') : '';
  }
  // 🏆 영구결번 헌액 실행 — 영구결번 ★5 카드 지급 (선수당 1장)
  function actRetiredInduct() {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var entry = ui.retiredSel ? findRetiredEntry(ui.retiredSel) : null;
    if (!entry) return { ok: false, msg: '헌액할 영구결번 선수를 먼저 선택해 주세요.' };
    if (ownsRetiredCard(entry.id)) return { ok: false, msg: '이미 영구결번 카드를 보유한 선수입니다. (헌액 완료)' };
    var st = retiredStatus(entry);
    if (!st.ptOk) return { ok: false, msg: '포인트가 부족합니다. (필요 P ' + fmtInt(RETIRED_COST.pt) + ')' };
    if (!st.cashOk) return { ok: false, msg: '자금이 부족합니다. (필요 ₩ ' + fmtCash(RETIRED_COST.cash) + ')' };
    if (!st.cubeOk) return { ok: false, msg: '홀로그램 큐브가 부족합니다. (필요 💠' + RETIRED_COST.cube + ' · 보유 💠' + st.cubeHave + ')' };
    save.res.pt -= RETIRED_COST.pt;
    save.res.cash -= RETIRED_COST.cash;
    save.res.cube -= RETIRED_COST.cube;
    var added = addCard(entry.id, RETIRED_SEASON_KEY, 'retired', 5);
    saveGame();
    return { ok: true, uid: added.card.uid, isNew: added.isNew, entry: entry, name: entry.name };
  }

  // 🇰🇷 국가대표 소집 실행 — 베이스 카드가 국대 ★5로 변신 (강화·훈련·스킬 유지)
  function actNationalCall() {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var entry = ui.nationalSel ? findNationalEntry(ui.nationalSel.id) : null;
    if (!entry) return { ok: false, msg: '국가대표 후보를 먼저 선택해 주세요.' };
    if (ownsNationalCard(entry.id)) return { ok: false, msg: '이미 국대 카드를 보유한 선수입니다. (소집 완료)' };
    var st = nationalStatus(entry);
    if (!st.baseOk) return { ok: false, msg: '베이스 카드(그 선수의 국대가 아닌 카드)가 필요합니다.' };
    if (!st.ptOk) return { ok: false, msg: '포인트가 부족합니다. (필요 P ' + fmtInt(NATIONAL_COST.pt) + ')' };
    if (!st.cashOk) return { ok: false, msg: '자금이 부족합니다. (필요 ₩ ' + fmtCash(NATIONAL_COST.cash) + ')' };
    if (!st.jokerOk) return { ok: false, msg: '재료 카드 · 조커가 부족합니다. (조커 필요 ' + st.jokerNeed + '장 · 보유 ' + st.jokerTotal + '장)' };
    save.res.pt -= NATIONAL_COST.pt;
    save.res.cash -= NATIONAL_COST.cash;
    removeCardsByUids(st.mat4.concat(st.mat3));
    var usedJ = st.jokerNeed > 0 ? consumeJokers(st.jokerNeed) : [];
    var base = findCard(st.base.uid);
    if (!base) return { ok: false, msg: '베이스 카드를 찾을 수 없습니다.' };
    base.type = 'national';
    base.star = 5;
    var dk = dexKey(base.id, base.seasonKey, 'national');
    if (save.dex.indexOf(dk) < 0) save.dex.push(dk);
    repairLineup();
    saveGame();
    return { ok: true, uid: base.uid, entry: entry, name: entry.name, jokerUsed: st.jokerNeed, jokerList: usedJ, mats: st.mat4.length + st.mat3.length };
  }

  // ⭐ BEST5 영입 실행 — 베이스 카드가 BEST5 ★5로 변신
  function actBest5Recruit() {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var entry = ui.best5Sel ? findBest5Entry(ui.best5Sel.key) : null;
    if (!entry) return { ok: false, msg: 'BEST5 후보를 먼저 선택해 주세요.' };
    if (ownsBest5Card(entry)) return { ok: false, msg: '이미 이 시즌의 BEST5 카드를 보유한 선수입니다. (영입 완료)' };
    var st = best5Status(entry);
    if (!st.baseOk) return { ok: false, msg: '베이스 카드(같은 선수 · 같은 시즌 카드)가 필요합니다.' };
    if (!st.cubeOk) return { ok: false, msg: '홀로그램 큐브가 부족합니다. (필요 💠' + st.cubeReq + ' · 보유 💠' + st.cubeHave + ')' };
    if (!st.ptOk) return { ok: false, msg: '포인트가 부족합니다. (필요 P ' + fmtInt(BEST5_COST.pt) + ')' };
    if (!st.cashOk) return { ok: false, msg: '자금이 부족합니다. (필요 ₩ ' + fmtCash(BEST5_COST.cash) + ')' };
    if (!st.jokerOk) return { ok: false, msg: '재료 카드 · 조커가 부족합니다. (조커 필요 ' + st.joker3 + '장 · 보유 ' + st.jokerTotal + '장)' };
    save.res.pt -= BEST5_COST.pt;
    save.res.cash -= BEST5_COST.cash;
    save.res.cube -= st.cubeReq;
    removeCardsByUids(st.mat3);
    var usedJ = st.joker3 > 0 ? consumeJokers(st.joker3) : [];
    var base = findCard(st.base.uid);
    if (!base) return { ok: false, msg: '베이스 카드를 찾을 수 없습니다.' };
    base.type = 'best5';
    base.star = 5;
    var dk = dexKey(base.id, base.seasonKey, 'best5');
    if (save.dex.indexOf(dk) < 0) save.dex.push(dk);
    repairLineup();
    saveGame();
    return { ok: true, uid: base.uid, entry: entry, name: entry.name, jokerUsed: st.joker3, jokerList: usedJ, cubeUsed: st.cubeReq, mats: st.mat3.length };
  }

  // 🛒 상점 구매
  function actShopBuy(itemId, qty) {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var item = shopItemById(itemId);
    if (!item) return { ok: false, msg: '알 수 없는 상품입니다.' };
    qty = clamp(Math.floor(Number(qty) || 1), 1, 99);
    var cost = item.price * qty;
    if (item.cur === 'pt') {
      if (save.res.pt < cost) return { ok: false, msg: '포인트가 부족합니다. (필요 P ' + fmtInt(cost) + ')' };
      save.res.pt -= cost;
    } else {
      if (save.res.cash < cost) return { ok: false, msg: '자금이 부족합니다. (필요 ₩ ' + fmtCash(cost) + ')' };
      save.res.cash -= cost;
    }
    if (item.cat === 'joker') {
      save.res.joker[item.star] = (save.res.joker[item.star] || 0) + qty;
    } else if (item.id === 'cube') {
      save.res.cube = (save.res.cube || 0) + qty;
    } else if (item.id.charAt(0) === 't' && item.id.charAt(1) === 'c') {
      save.res.tc[Number(item.id.charAt(2))] += qty;
    } else if (item.id.charAt(0) === 'h' && item.id.charAt(1) === 'c') {
      save.res.hc[Number(item.id.charAt(2))] += qty;
    } else {
      save.res[item.id] = (save.res[item.id] || 0) + qty;
    }
    saveGame();
    return { ok: true, item: item, qty: qty, cost: cost, cur: item.cur };
  }

  /* ---------------------------------------------------------------
     10. 경기 / 시즌 진행
     --------------------------------------------------------------- */
  function grantMatchReward(win) {
    var R = win ? REWARD.win : REWARD.lose;
    save.res.pt += R.pt;
    save.res.cash += R.cash;
    var tc = [0, 0, 0, 0, 0, 0], hc = [0, 0, 0, 0, 0, 0], i;
    for (i = 1; i <= 5; i++) {
      tc[i] = R.tc[i] || 0; hc[i] = R.hc[i] || 0;
      save.res.tc[i] += tc[i]; save.res.hc[i] += hc[i];
    }
    var rare = [];
    if (Math.random() * 100 < R.rareChance) {
      var kind = RARE_KEYS[randInt(RARE_KEYS.length)];
      save.res[kind] = (save.res[kind] || 0) + 1;
      rare.push(kind);
    }
    return { pt: R.pt, cash: R.cash, tc: tc, hc: hc, rare: rare };
  }

  // v1.2.2: 시즌 내 팀 선수 누적 기록 — 경기 박스스코어(득점·리바운드·어시스트·출전 시간)를 선수 uid별로 합산
  function accumulateMyStats(box, gameLabel) {
    if (!save || !save.league || !(box instanceof Array)) return;
    if (!(save.league.myStats instanceof Array)) save.league.myStats = [];
    var arr = save.league.myStats, map = {}, i;
    for (i = 0; i < arr.length; i++) if (arr[i] && arr[i].uid) map[arr[i].uid] = arr[i];
    for (i = 0; i < box.length; i++) {
      var b = box[i];
      if (!b || typeof b.uid !== 'string' || !b.uid) continue;
      var e = map[b.uid];
      if (!e) { e = { uid: b.uid, name: b.name || '', pos: b.pos || '', gp: 0, pts: 0, reb: 0, ast: 0, mins: 0, hiPts: 0, hiPtsGame: '' }; arr.push(e); map[b.uid] = e; }
      var p = Number(b.pts) || 0, rb = Number(b.reb) || 0, as = Number(b.ast) || 0, mn = Number(b.mins) || 0;
      e.name = b.name || e.name; e.pos = b.pos || e.pos;
      e.gp += 1; e.pts = r1(e.pts + p); e.reb = r1(e.reb + rb); e.ast = r1(e.ast + as); e.mins = r1(e.mins + mn);
      if (p > (e.hiPts || 0)) { e.hiPts = p; e.hiPtsGame = gameLabel; }
    }
  }

  function doPlayRound(mode) {
    if (!save) return;
    if (save.league.done) { toast('시즌이 종료되었습니다. 새 시즌을 시작하세요.', 'warn'); return; }
    if (save.league.round >= seasonTotal()) {
      if (poPhase()) { doPlayPo(); return; }
      if (poEligible(curRank())) {
        // v1.2.0.6: 정규리그 종료 후 포스트시즌 단계 (po 없으면 편성 / 내 팀 없으면 자동 종료)
        finishSeasonIfNeeded();
        if (poPhase()) doPlayPo();
        return;
      }
      toast('정규시즌이 종료되었습니다. 새 시즌을 시작하세요.', 'warn'); return;
    }
    var r = save.league.round;
    var roundGames = SCHEDULE[r];
    if (!roundGames) { toast('일정을 불러오지 못했습니다.', 'warn'); return; }
    var results = [], myIdx = -1, mySim = null, i;
    for (i = 0; i < roundGames.length; i++) {
      var g = roundGames[i];
      var sim = simulateGame(g.h, g.a);
      results.push({ h: g.h, a: g.a, hs: sim.hs, as: sim.as, ot: sim.ot });
      if (g.h === save.teamCode || g.a === save.teamCode) { myIdx = i; mySim = sim; }
    }
    save.league.results.push(results);
    save.league.round = r + 1;
    var data = { mode: mode === 'round' ? 'round' : 'game', round: r + 1, games: [] };
    for (i = 0; i < roundGames.length; i++) {
      data.games.push({ h: results[i].h, a: results[i].a, hs: results[i].hs, as: results[i].as, ot: results[i].ot, mine: i === myIdx });
    }
    if (myIdx >= 0) {
      var mg = roundGames[myIdx], mr = results[myIdx];
      var home = mg.h === save.teamCode;
      var us = home ? mr.hs : mr.as, them = home ? mr.as : mr.hs;
      var win = us > them;
      var L = lineup();
      var box = makeBoxScore(us, L.lineup, L.bench);
      var reward = grantMatchReward(win);
      var condDelta = home ? mySim.hcond : mySim.acond;
      var condText = Math.abs(condDelta) < 2 ? '보통' : (condDelta > 0 ? '좋음' : '나쁨');
      var oppCode = home ? mg.a : mg.h;
      var oppPow = teamPowerFor(oppCode);
      accumulateMyStats(box, '라운드 ' + (r + 1) + ' vs ' + teamShort(oppCode));
      save.league.myLog.push({
        seasonNo: save.seasonNo, round: r + 1, home: home, opp: oppCode, us: us, them: them, win: win, ot: mr.ot,
        cond: condText, box: box, myPower: L.power, oppPower: oppPow
      });
      if (save.league.myLog.length > 8) save.league.myLog = save.league.myLog.slice(save.league.myLog.length - 8);
      save.career.matches += 1;
      if (win) save.career.wins += 1;
      data.my = { home: home, oppCode: oppCode, us: us, them: them, win: win, ot: mr.ot, box: box, condText: condText, myPower: L.power, oppPower: oppPow, set: L.set, ovrSum: L.ovrSum, ovrAvg: L.ovrAvg };
      data.reward = reward;
    }
    data.finished = save.league.round >= seasonTotal();
    // v1.2.0.6: 아마추어 3리그 이상은 정규리그 종료 → 포스트시즌 4강 편성
    if (data.finished && poEligible(curRank())) {
      var po0 = save.league.po ? poRepair(save.league.po) : null;
      if (!po0) po0 = poCreate();
      save.league.po = po0;
      if (po0 && poMyAlive(po0)) data.poStart = true;
    }
    saveGame();
    renderHeader();
    ui.modal = { kind: 'roundResult', data: data };
    renderModal();
    if (data.finished) {
      if (data.poStart) ui.afterClose = function () { ui.tab = 'league'; ui.leagueTab = 'play'; ui.page = null; render(); toast('🏆 정규리그 종료 — 포스트시즌 4강 대진이 편성되었습니다.', 'ok'); };
      else ui.afterClose = function () { finishSeasonIfNeeded(); };
    }
  }

  function finishSeasonIfNeeded() {
    if (!save || save.league.done || save.league.round < seasonTotal()) return;
    // v1.2.0.6: 아마추어 3리그 이상 — 정규리그 후 포스트시즌 (내 팀이 살아 있으면 경기 대기, 아니면 자동 완료 후 시상식)
    if (poEligible(curRank())) {
      var po = save.league.po ? poRepair(save.league.po) : null;
      if (!po) po = poCreate();
      if (po) {
        save.league.po = po;
        if (poMyAlive(po)) { saveGame(); return; }
        poAutoComplete(po);
        finishPostseason();
        return;
      }
    }
    var st = computeStandings();
    var champ = st[0].code;
    var myRank = 1;
    for (var i = 0; i < st.length; i++) if (st[i].code === save.teamCode) myRank = st[i].rank;
    var rankBefore = curRank();
    var mine = champ === save.teamCode;
    var tier = mine ? 'champion' : (myRank <= 4 ? 'top4' : 'rest');
    save.league.done = true;
    save.league.champion = champ;
    var prize = seasonPrizeFor(rankBefore, tier);
    save.res.cash += prize.cash;
    save.res.pt += prize.pt;
    save.res.tbreak = (save.res.tbreak || 0) + prize.tbreak;
    save.res.limitCard = (save.res.limitCard || 0) + prize.limitCard;
    save.res.reroll = (save.res.reroll || 0) + prize.reroll;
    for (var s = 1; s <= 5; s++) {
      if (prize.tc[s]) save.res.tc[s] = (save.res.tc[s] || 0) + prize.tc[s];
      if (prize.hc[s]) save.res.hc[s] = (save.res.hc[s] || 0) + prize.hc[s];
    }
    // v1.1.0: 우승 시 다음 랭크로 승격 (최고 랭크 우승은 유지 · 강등 없음). 루키 3리그 우승 → 5성 선수 선택권 1장
    var promoted = false, fiveStar = false;
    if (mine) {
      if (rankBefore < RANKS.length - 1) { save.rank = rankBefore + 1; promoted = true; }
      if (rankBefore === 0) { save.res.fiveStarTicket = (save.res.fiveStarTicket || 0) + 1; fiveStar = true; }
    }
    save.league.prize = {
      rank: myRank, champion: champ, tier: tier, rankBefore: rankBefore, rankAfter: curRank(), promoted: promoted, fiveStarTicket: fiveStar ? 1 : 0,
      cash: prize.cash, pt: prize.pt, tbreak: prize.tbreak, limitCard: prize.limitCard, reroll: prize.reroll, tc: prize.tc, hc: prize.hc
    };
    save.career.seasons = (save.career.seasons || 0) + 1;
    saveGame();
    renderHeader();
    ui.modal = { kind: 'seasonEnd' };
    renderModal();
    toast('🏆 시즌 ' + save.seasonNo + ' 종료! 우승: ' + teamName(champ) + (promoted ? ' · ' + RANKS[save.rank].name + '로 승격!' : ''), 'ok');
  }

  // v1.2.0.6: 포스트시즌 종료 처리 — 포스트시즌 우승 = 시즌 우승 (승격·우승 보상), 탈락 시 정규리그 최종 순위 기준 보상
  function finishPostseason() {
    if (!save || save.league.done) return;
    var po = save.league.po;
    if (!po) return;
    poAutoComplete(po);
    var f = poFinalSeries(po);
    var champ = f.winner || po.champion;
    if (!champ) return;
    po.champion = champ;
    po.done = true;
    var st = computeStandings();
    var myRank = 1, i;
    for (i = 0; i < st.length; i++) if (st[i].code === save.teamCode) myRank = st[i].rank;
    var rankBefore = (po.rankBefore !== undefined && po.rankBefore !== null) ? po.rankBefore : curRank();
    var mine = champ === save.teamCode;
    var tier = mine ? 'champion' : (myRank <= 4 ? 'top4' : 'rest');
    save.league.done = true;
    save.league.champion = champ;
    var prize = seasonPrizeFor(rankBefore, tier);
    save.res.cash += prize.cash;
    save.res.pt += prize.pt;
    save.res.tbreak = (save.res.tbreak || 0) + prize.tbreak;
    save.res.limitCard = (save.res.limitCard || 0) + prize.limitCard;
    save.res.reroll = (save.res.reroll || 0) + prize.reroll;
    for (var s = 1; s <= 5; s++) {
      if (prize.tc[s]) save.res.tc[s] = (save.res.tc[s] || 0) + prize.tc[s];
      if (prize.hc[s]) save.res.hc[s] = (save.res.hc[s] || 0) + prize.hc[s];
    }
    // 우승 시 다음 랭크 승격 (5성 선수 선택권은 루키 3리그 우승 전용 — 포스트시즌은 아마추어 이상이라 해당 없음)
    var promoted = false, fiveStar = false;
    if (mine) {
      if (rankBefore < RANKS.length - 1) { save.rank = rankBefore + 1; promoted = true; }
      if (rankBefore === 0) { save.res.fiveStarTicket = (save.res.fiveStarTicket || 0) + 1; fiveStar = true; }
    }
    var poRes = poResultOf(po);
    save.league.prize = {
      rank: myRank, champion: champ, tier: tier, rankBefore: rankBefore, rankAfter: curRank(), promoted: promoted, fiveStarTicket: fiveStar ? 1 : 0,
      cash: prize.cash, pt: prize.pt, tbreak: prize.tbreak, limitCard: prize.limitCard, reroll: prize.reroll, tc: prize.tc, hc: prize.hc,
      po: poRes
    };
    save.career.seasons = (save.career.seasons || 0) + 1;
    saveGame();
    renderHeader();
    ui.modal = { kind: 'seasonEnd' };
    renderModal();
    toast('🏆 시즌 ' + save.seasonNo + ' 종료! 포스트시즌 우승: ' + teamName(champ) + (promoted ? ' · ' + RANKS[save.rank].name + '로 승격!' : ''), 'ok');
  }

  // v1.2.0.6: 포스트시즌 한 경기 진행 — 내 팀 경기 1경기(앞의 내 팀 없는 시리즈는 자동 완료)
  function doPlayPo() {
    if (!save || save.league.done) return;
    var po = save.league.po;
    if (!po && poEligible(curRank())) po = poCreate();
    if (!po) { toast('포스트시즌 대진을 찾을 수 없습니다.', 'warn'); return; }
    save.league.po = po;
    if (!poMyAlive(po)) { finishSeasonIfNeeded(); return; }
    var mine = save.teamCode;
    var autoList = [], mySeries = null, myGame = null, guard = 0;
    while (guard++ < 40) {
      var s = poNextSeries(po);
      if (!s) break;
      if (s.high === mine || s.low === mine) {
        var before = s.games.length;
        poSimGame(s);
        mySeries = s; myGame = s.games[before];
        break;
      }
      // 내 팀이 없는 시리즈(다른 쪽 4강 등)는 자동 시뮬로 끝까지 진행
      poAutoSeries(s);
      poPopulateFinal(po);
      autoList.push({ id: s.id, name: s.name, high: s.high, low: s.low, winsH: s.winsH, winsL: s.winsL, winner: s.winner });
    }
    if (!myGame || !mySeries) { finishSeasonIfNeeded(); return; }
    poSyncLite(po);
    var home = myGame.h === mine;
    var us = home ? myGame.hs : myGame.as, them = home ? myGame.as : myGame.hs;
    var win = us > them;
    var L = lineup();
    var box = makeBoxScore(us, L.lineup, L.bench);
    var reward = grantMatchReward(win);
    var condDelta = home ? myGame.condH : myGame.condA;
    var condText = Math.abs(condDelta) < 2 ? '보통' : (condDelta > 0 ? '좋음' : '나쁨');
    var oppCode = home ? myGame.a : myGame.h;
    var oppPow = teamPowerFor(oppCode);
    var iAmHigh = mySeries.high === mine;
    var myWins = iAmHigh ? mySeries.winsH : mySeries.winsL;
    var oppWins = iAmHigh ? mySeries.winsL : mySeries.winsH;
    var label = mySeries.name + ' ' + myGame.n + '차전';
    accumulateMyStats(box, label + ' vs ' + teamShort(oppCode));
    save.league.myLog.push({
      seasonNo: save.seasonNo, round: myGame.n, poLabel: label, home: home, opp: oppCode, us: us, them: them, win: win, ot: myGame.ot,
      cond: condText, box: box, myPower: L.power, oppPower: oppPow
    });
    if (save.league.myLog.length > 8) save.league.myLog = save.league.myLog.slice(save.league.myLog.length - 8);
    save.career.matches += 1;
    if (win) save.career.wins += 1;
    var alive = poMyAlive(po);
    var data = {
      mode: 'po', roundName: mySeries.name, gameNo: myGame.n, bestOf: mySeries.bestOf, need: poSeriesNeed(mySeries.bestOf),
      seriesDone: !!mySeries.winner, seriesWinner: mySeries.winner,
      myWins: myWins, oppWins: oppWins,
      my: { home: home, oppCode: oppCode, us: us, them: them, win: win, ot: myGame.ot, box: box, condText: condText, myPower: L.power, oppPower: oppPow, set: L.set, ovrSum: L.ovrSum, ovrAvg: L.ovrAvg },
      auto: autoList, alive: alive, finished: !alive, champion: po.champion || null,
      resultLabel: alive ? '' : ((poResultOf(po) || {}).label || ''), reward: reward
    };
    saveGame();
    renderHeader();
    ui.modal = { kind: 'poResult', data: data };
    renderModal();
    if (!alive) ui.afterClose = function () { finishSeasonIfNeeded(); };
  }

  function doNewSeason() {
    if (!save) return;
    if (!save.league.done) { toast('정규시즌이 아직 끝나지 않았습니다.', 'warn'); return; }
    save.seasonNo += 1;
    save.league = { round: 0, total: rankGamesFor(curRank()), results: [], myLog: [], myStats: [], done: false, champion: null, prize: null, po: null };
    saveGame();
    ui.modal = null; ui.confirmBack = null; ui.afterClose = null;
    ui.page = null;
    ui.tab = 'league';
    ui.leagueTab = 'standings';
    renderModal();
    render();
    toast('시즌 ' + save.seasonNo + ' 개막! ' + curRankInfo().name + ' 새 정규리그(' + seasonTotal() + '라운드)가 편성되었습니다.', 'ok');
  }

  /* ---------------------------------------------------------------
     11. UI 상태
     --------------------------------------------------------------- */
  var ui = {
    tab: 'home', page: null, posFilter: 'ALL', typeFilter: 'ALL', sortBy: 'ovr', rosterLimit: 48,
    leagueTab: 'standings', leagueMineOnly: false,
    onboardName: '', onboardTeam: null, loadNotice: null, helpTab: 'guide',
    modal: null, confirmBack: null, afterClose: null,
    trainSel: [0, 0, 0, 0, 0, 0], enhSel: { cards: [0, 0, 0, 0, 0, 0], dups: [], joker: false }, lbSel: { lc: 0, dups: [] },
    trainJoker: false,
    nationalSel: { id: null, baseUid: '', mat4: [], mat3: [] }, natFilter: 'all',
    best5Sel: { key: null, baseUid: '', mat3: [] }, b5Filter: 'owned',
    retiredSel: null,
    shopQty: {},
    lastTrain: null, lastEnh: null, enhLog: [], lastPromo: null,
    scoutMode: 'live', seasonPick: 'random', scoutResult: null,
    dataError: null, booted: false
  };

  function resetDetailState() {
    ui.trainSel = [0, 0, 0, 0, 0, 0];
    ui.enhSel = { cards: [0, 0, 0, 0, 0, 0], dups: [], joker: false };
    ui.trainJoker = false;
    ui.lbSel = { lc: 0, dups: [] };
    ui.lastTrain = null; ui.lastEnh = null; ui.enhLog = []; ui.lastPromo = null;
  }

  /* ---------------------------------------------------------------
     12. 토스트 / 모달 / 테마
     --------------------------------------------------------------- */
  function toast(msg, type) {
    var root = byId('toastRoot'); if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = String(msg);
    root.appendChild(el);
    while (root.children.length > 3) root.removeChild(root.children[0]);
    global.setTimeout(function () {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      else if (el && root.contains && root.contains(el)) root.removeChild(el);
    }, 2600);
  }

  function openModal(spec) { ui.modal = spec; renderModal(); }
  function closeModal() {
    var after = ui.afterClose; ui.afterClose = null;
    ui.modal = null; ui.confirmBack = null;
    modalScrollMem = {};
    var root = byId('modalRoot'); if (root) { root.innerHTML = ''; if (root.removeAttribute) root.removeAttribute('data-mkey'); }
    if (document.body && document.body.classList) document.body.classList.remove('modal-open');
    resetDetailState();
    render();
    if (after) { try { after(); } catch (e) { /* ignore */ } }
  }
  function modalDismissible(m) {
    if (!m) return true;
    if (m.kind === 'stage') return !(m.stage === 'foreign' || m.stage === 'domestic');
    return true;
  }
  function cancelConfirm() {
    var back = ui.confirmBack || null;
    ui.confirmBack = null;
    ui.modal = back;
    renderModal();
  }
  function confirmAction(opts) {
    ui.confirmBack = ui.modal;
    ui.modal = { kind: 'confirm', opts: opts };
    renderModal();
  }
  function confirmOk() {
    var m = ui.modal;
    var back = ui.confirmBack || null;
    ui.confirmBack = null;
    ui.modal = back;
    if (m && m.opts && typeof m.opts.onOk === 'function') m.opts.onOk();
    else renderModal();
  }

  function applyTeamTheme() {
    var t = (save && teamByCode(save.teamCode)) || (ui.onboardTeam && teamByCode(ui.onboardTeam));
    if (!t) return;
    var st = document.documentElement.style;
    st.setProperty('--team', t.color);
    st.setProperty('--team2', t.color2);
    st.setProperty('--team-ink', teamInk(t));
  }

  // v1.1.2: 모달을 다시 그릴 때 스크롤 위치 유지 — 모달 세션 안에서 모달별 스크롤을 기억하고,
  // 새 모달(키가 바뀐 모달)은 맨 위부터 시작한다.
  var MODAL_SCROLL_SEL = '.sheet-body, .enh-log, .best5-grid, .gift-grid, .table-wrap, .rank-ladder, .rc-cand-list, .mat-pick-list, [data-scroll]';
  var modalScrollMem = {};
  function modalKeyOf(m) {
    if (!m) return '';
    var k = String(m.kind || '');
    if (m.kind === 'detail') return k + '|' + m.uid + '|' + (m.tab || 'train');
    if (m.kind === 'help') return k + '|' + (m.tab || 'guide');
    if (m.kind === 'stage') return k + '|' + (m.stage || '');
    if (m.uid !== undefined && m.uid !== null) return k + '|' + m.uid;
    if (m.kind === 'confirm' && m.opts) return k + '|' + (m.opts.title || m.opts.text || '');
    return k;
  }
  function modalScrollNodes(root) {
    return (root && root.querySelectorAll) ? root.querySelectorAll(MODAL_SCROLL_SEL) : [];
  }
  function captureModalScroll(root, key) {
    var nodes = modalScrollNodes(root), out = [];
    for (var i = 0; i < nodes.length; i++) out.push([nodes[i].scrollTop || 0, nodes[i].scrollLeft || 0]);
    if (key !== undefined) modalScrollMem[key] = out;
    return out;
  }
  function restoreModalScroll(root, saved) {
    if (!saved || !saved.length) return;
    var nodes = modalScrollNodes(root);
    for (var i = 0; i < nodes.length && i < saved.length; i++) {
      if (saved[i][0]) nodes[i].scrollTop = saved[i][0];
      if (saved[i][1]) nodes[i].scrollLeft = saved[i][1];
    }
  }

  function renderModal() {
    var root = byId('modalRoot'); if (!root) return;
    if (!ui.modal) {
      root.innerHTML = '';
      modalScrollMem = {};
      if (root.removeAttribute) root.removeAttribute('data-mkey');
      if (document.body && document.body.classList) document.body.classList.remove('modal-open');
      return;
    }
    var prevKey = root.getAttribute ? root.getAttribute('data-mkey') : null;
    if (prevKey) captureModalScroll(root, prevKey);
    var mkey = modalKeyOf(ui.modal);
    root.innerHTML = modalHTML(ui.modal);
    if (root.setAttribute) root.setAttribute('data-mkey', mkey);
    restoreModalScroll(root, modalScrollMem[mkey]);
    if (document.body && document.body.classList) document.body.classList.add('modal-open');
  }

  function playerPhotoURL(id) {
    return 'https://kbl.or.kr/files/kbl/players-photo/' + encodeURIComponent(String(id)) + '.png';
  }
  function photoFail(img) {
    if (!img) return;
    img.onerror = null;
    try { img.setAttribute('src', SILHOUETTE); } catch (e) { /* ignore */ }
    if (img.classList) img.classList.add('is-sil');
    return false;
  }

  /* ---------------------------------------------------------------
     13. 카드 / 공통 컴포넌트 HTML
     --------------------------------------------------------------- */
  function starsHTML(n) {
    var s = '';
    for (var i = 1; i <= 5; i++) s += '<span class="st' + (i <= n ? ' on' : '') + '">★</span>';
    return s;
  }
  function typeName(type) { var sp = TYPE_SPEC[type]; return sp ? sp.name : type; }

  function cardShellHTML(c, calc, attrs, opts) {
    opts = opts || {};
    var src = calc.src;
    var spec = calc.spec;
    if (attrs === undefined) attrs = 'data-act="card" data-uid="' + c.uid + '"';
    var lp = livePlayer(src.id);
    var liveMatch = !!(lp && lp.name === src.name);
    var isRet = c.type === 'retired';
    // v1.2.0.1: 과거 시즌 선수도 카드의 선수 id로 사진 URL을 항상 사용 (없으면 onerror → 실루엣)
    // v1.3.0: 영구결번 전용 사진이 없으면(noPhoto) 실루엣을 바로 사용
    var hasUrl = !!src.id && !src.noPhoto;
    var photo = hasUrl ? playerPhotoURL(src.id) : SILHOUETTE;
    var back = liveMatch && lp.back ? String(lp.back) : '';
    var yr = seasonLabel(c.seasonKey);
    var retNo = isRet && src.number !== undefined && src.number !== null ? String(src.number) : '';
    var retBadge = retNo ? ('#' + retNo + (src.retiredYear ? ' · ' + src.retiredYear : '')) : yr;
    var cls = 'pcard type-' + c.type + ' star-' + c.star + (opts.cls ? ' ' + opts.cls : '');
    var h = '<div class="' + cls + '" role="button" tabindex="0" ' + attrs + '>';
    h += '<div class="pcard-photo">';
    h += '<img class="pcard-img' + (hasUrl ? '' : ' is-sil') + '" src="' + esc(photo) + '" alt="' + esc(src.name) + '" loading="lazy" onerror="KBL.photoFail(this)">';
    h += '<span class="pcard-ovr"><small>OVR</small><b>' + calc.ovr + '</b></span>';
    h += '<span class="pcard-enh">+' + c.enh + '</span>';
    if (isRet && retNo) h += '<span class="ret-jersey" aria-label="등번호 ' + esc(retNo) + '">#' + esc(retNo) + '</span>';
    if (opts.tag) h += '<span class="pcard-tag ' + (opts.tagCls || '') + '">' + esc(opts.tag) + '</span>';
    h += '<div class="pcard-strip"><span class="tbadge t-' + c.type + '">' + esc(spec.name) + '</span><span class="ybadge">' + esc(isRet ? retBadge : yr) + '</span></div>';
    h += '</div>';
    h += '<div class="pcard-body">';
    h += '<div class="pcard-top"><span class="stars s' + c.star + '">' + starsHTML(c.star) + '</span><span class="lvchip' + (c.trainLv > 0 ? ' on' : '') + '">LV ' + c.trainLv + '</span></div>';
    h += '<div class="pcard-name">' + esc(src.name) + '</div>';
    h += '<div class="pcard-meta"><span class="poschip pos-' + src.pos + '">' + src.pos + '</span>'
      + (isRet && retNo ? '<span class="pcard-back ret">#' + esc(retNo) + '</span>' : (back ? '<span class="pcard-back">#' + esc(back) + '</span>' : ''))
      + '<span class="pcard-team"><i class="ftdot" style="background:' + esc(franchiseColor(src.teamId)) + '"></i>' + esc(src.team) + ' · ' + esc(yr) + '</span></div>';
    if (opts.foot) h += opts.foot;
    h += '</div></div>';
    return h;
  }

  function cardForRosterHTML(c, dupCount, isStarter) {
    var calc = cardCalc(c);
    var foot = '';
    if (dupCount > 1 || calc.skill) {
      foot = '<div class="pcard-foot"><span class="skill-mini">🎯 ' + esc(calc.skill.name) + ' Lv.' + calc.skill.lv + '</span>'
        + (dupCount > 1 ? '<span class="dupchip">×' + dupCount + '</span>' : '') + '</div>';
    }
    // v1.2.1: 선발(true) · 벤치('벤치') 배지
    var tag = isStarter === true ? '선발' : (isStarter === '벤치' ? '벤치' : '');
    var tagCls = isStarter === true ? 'is-starter' : (isStarter === '벤치' ? 'is-bench' : '');
    return cardShellHTML(c, calc, undefined, { foot: foot, tag: tag, tagCls: tagCls });
  }

  function starterUidMap() {
    var map = {}, lu = repairLineup();
    for (var i = 0; i < lu.length; i++) if (lu[i]) map[lu[i]] = i;
    return map;
  }

  function stepperHTML(act, dataAttrs, value, minusDisabled, plusDisabled) {
    return '<div class="stepper">'
      + '<button type="button" data-act="' + act + '" ' + dataAttrs + ' data-delta="-1"' + (minusDisabled ? ' disabled' : '') + ' aria-label="빼기">−</button>'
      + '<b>' + value + '</b>'
      + '<button type="button" data-act="' + act + '" ' + dataAttrs + ' data-delta="1"' + (plusDisabled ? ' disabled' : '') + ' aria-label="더하기">+</button>'
      + '</div>';
  }

  function sheetWrap(title, bodyHTML, opts) {
    opts = opts || {};
    return '<div class="sheet-head"><h2 class="sheet-title">' + title + '</h2>'
      + (opts.noClose ? '' : '<button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button>')
      + '</div><div class="sheet-body">' + bodyHTML + '</div>';
  }

  /* ---------------------------------------------------------------
     14. 시작 화면 (온보딩)
     --------------------------------------------------------------- */
  function renderOnboarding() {
    applyTeamTheme();
    var teams = DATA.teams.slice();
    var sel = ui.onboardTeam;
    var html = '';
    html += '<div class="onboard">';
    if (ui.loadNotice) html += '<div class="notice warn load-notice">' + esc(ui.loadNotice) + '</div>';
    html += '<section class="hero">'
      + '<div class="hero-ball" aria-hidden="true">🏀</div>'
      + '<p class="hero-kicker">컴프야V26 감성 · KBL 카드 육성 경영</p>'
      + '<h1 class="hero-title">KBL <span>경영</span></h1>'
      + '<p class="hero-sub">감독이 되어 구단을 맡고, 라이브 · 시즌 · 임팩트 · 시그니처 · BEST5 · 올스타 · 국대 카드를 훈련·강화로 키워 <b>루키 3리그</b>부터 24단계 리그 랭크를 올라 월드챔피언십 1리그 정상에 도전하세요.</p>'
      + '<div class="hero-tags"><span>🪜 리그 랭크 24단계</span><span>🃏 카드 7종</span><span>📅 31개 시즌</span><span>⭐ BEST5 152장</span></div>'
      + '</section>';
    html += '<section class="panel onboard-step">'
      + '<h2 class="step-title"><span class="step-no">1</span> 감독 이름</h2>'
      + '<input id="onboardName" class="text-input" type="text" maxlength="10" placeholder="2~10자 (예: 성현 감독)" autocomplete="off" spellcheck="false" value="' + esc(ui.onboardName) + '">'
      + '<p class="hint">2~10자로 입력해 주세요.</p>'
      + '</section>';
    html += '<section class="panel onboard-step">'
      + '<h2 class="step-title"><span class="step-no">2</span> 구단 선택</h2>'
      + '<div class="team-grid">';
    for (var i = 0; i < teams.length; i++) {
      var t = teams[i];
      var on = sel === t.code;
      var cnt = liveCountByTeamId(t.id);
      html += '<button type="button" class="team-card' + (on ? ' sel' : '') + '" data-act="onboard-team" data-team="' + t.code + '" style="--tc:' + esc(t.color) + ';--tc2:' + esc(t.color2) + ';--tink:' + esc(teamInk(t)) + '">'
        + '<span class="tc-bar"></span>'
        + '<span class="tc-main"><b class="tc-name">' + esc(t.name) + '</b><span class="tc-meta">' + t.rank + '위 · ' + t.w + '승 ' + t.l + '패 · 선수 ' + cnt + '명</span></span>'
        + '<span class="tc-check">' + (on ? '✓' : '') + '</span>'
        + '</button>';
    }
    html += '</div></section>';
    html += '<div class="onboard-cta">'
      + '<button type="button" id="btnStart" class="btn btn-primary btn-xl" data-act="onboard-start">감독 취임 →</button>'
      + '<p class="hint center">시작하면 선택 구단 선수 전원이 <b>라이브 ★1</b> 카드로 지급됩니다. 이어서 <b>외국인 1명 · 국내 1명(임팩트 ★4)</b>을 영입하면 그 두 선수의 라이브 ★1 카드는 빼고 지급합니다. 랭크는 <b>루키 3리그</b>부터 시작합니다.</p>'
      + '</div>';
    html += '<div class="onboard-foot"><button type="button" class="linkbtn" data-act="open-help">📖 게임 방법 · 확률표 보기</button></div>';
    html += '</div>';
    byId('view').innerHTML = html;
  }

  function startOnboarding() {
    var inp = byId('onboardName');
    var name = (inp && inp.value !== undefined ? inp.value : (ui.onboardName || '')).replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 10) { toast('감독 이름은 2~10자로 입력해 주세요.', 'warn'); return; }
    if (!ui.onboardTeam || !teamByCode(ui.onboardTeam)) { toast('구단을 선택해 주세요.', 'warn'); return; }
    newSave(name, ui.onboardTeam);
    saveGame();
    ui.tab = 'home';
    render();
    openStage('foreign');
    toast('🏀 ' + teamName(save.teamCode) + ' 감독 취임! 먼저 외국인 선수를 영입하세요.', 'ok');
  }

  /* ---------------------------------------------------------------
     15. 헤더 / 탭바 / 뷰 렌더
     --------------------------------------------------------------- */
  function itemCount() {
    if (!save) return 0;
    var r = save.res;
    return (r.tbreak || 0) + (r.limitCard || 0) + (r.reroll || 0) + (r.scoutTicket || 0) + (r.playerPick || 0) + (r.posPick || 0) + (r.best5Pack || 0) + (r.fiveStarTicket || 0);
  }

  function renderHeader() {
    if (!save) return;
    var team = teamByCode(save.teamCode);
    var tn = byId('hdTeamName'); if (tn) tn.textContent = team ? team.name : '';
    var mg = byId('hdManager'); if (mg) mg.textContent = '감독 ' + save.manager;
    var dot = byId('hdTeamDot');
    if (dot && team) dot.style.background = 'linear-gradient(135deg,' + team.color + ',' + team.color2 + ')';
    var vt = byId('verTag'); if (vt) vt.textContent = VERSION;
    var pt = byId('hdPt'); if (pt) pt.textContent = fmtInt(save.res.pt);
    var cash = byId('hdCash'); if (cash) cash.textContent = fmtCash(save.res.cash);
    var tc = byId('hdTc'); if (tc) tc.textContent = sumArr(save.res.tc, 1) + '장';
    var hc = byId('hdHc'); if (hc) hc.textContent = sumArr(save.res.hc, 1) + '장';
    var it = byId('hdItems'); if (it) it.textContent = itemCount() + '개';
    var cb = byId('hdCube'); if (cb) cb.textContent = fmtInt(cubeCount());
    var hr = byId('hdRank'); if (hr) hr.textContent = curRankInfo().name;
  }

  /* ---------------------------------------------------------------
     15-b. 서브 화면(page) · 출석체크 · 새해 이벤트 (v1.2.1)
     --------------------------------------------------------------- */
  function subpageHeadHTML(title, sub) {
    return '<section class="page-head subpage-head"><div class="subpage-bar"><button type="button" class="btn btn-ghost btn-sm page-back" data-act="page-back">← 뒤로</button></div>'
      + '<h1>' + title + '</h1>' + (sub ? '<p class="page-sub">' + sub + '</p>' : '') + '</section>';
  }
  // 국가대표 소집 · BEST5 영입 · 패스 화면에서 액션 후 다시 그리기 (페이지면 페이지, 아니면 모달)
  function refreshSub() {
    if (ui.page) render(true);
    else renderModal();
  }

  function passPageHTML() {
    return subpageHeadHTML('🎫 패스', '주간 · 월간 패스 — 게임 자금으로 구매 · 매일 1회 보상')
      + '<div class="subpage-body">' + passSectionHTML() + '</div>';
  }

  /* ---- 📅 출석체크 (하루 1회 · 실제 날짜 YYYY-MM-DD · 7일 주기 보상판) ---- */
  function attendYesterStr(now) { return passTodayStr(new Date((now || Date.now()) - 86400000)); }
  function attendState(now) {
    now = now || Date.now();
    var today = passTodayStr(new Date(now));
    var a = (save && save.attend) || { lastDate: '', streak: 0, total: 0 };
    var streak = Math.max(0, Math.floor(Number(a.streak) || 0));
    var lastDate = typeof a.lastDate === 'string' ? a.lastDate : '';
    var doneToday = lastDate === today;
    var cont = doneToday || lastDate === attendYesterStr(now);
    var chain = cont ? streak : 0;
    var broken = !cont && streak > 0;
    var canClaim = !doneToday;
    var nextDay = (chain % 7) + 1;
    var doneInCycle = doneToday ? (((streak - 1) % 7) + 1) : (chain % 7);
    if (doneInCycle < 0) doneInCycle = 0;
    return {
      today: today, doneToday: doneToday, streak: streak, chain: chain, broken: broken, canClaim: canClaim,
      nextDay: nextDay, doneInCycle: doneInCycle, todayDay: doneToday ? doneInCycle : nextDay,
      total: Math.max(0, Math.floor(Number(a.total) || 0)), lastDate: lastDate
    };
  }
  function attendCountdownText() {
    var now = new Date();
    var mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
    var s = Math.max(0, Math.floor((mid.getTime() - now.getTime()) / 1000));
    var hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return ('0' + hh).slice(-2) + ':' + ('0' + mm).slice(-2) + ':' + ('0' + ss).slice(-2);
  }
  function attendRewardShort(day) {
    var r = ATTEND_REWARDS[day - 1];
    if (!r) return '';
    if (r.pt) return 'P ' + fmtInt(r.pt);
    if (r.tc) { for (var s = 1; s <= 5; s++) if (r.tc[s]) return '훈련 ' + s + '★ ×' + r.tc[s]; }
    if (r.hc) { for (var t = 1; t <= 5; t++) if (r.hc[t]) return '강화 ' + t + '★ ×' + r.hc[t]; }
    if (r.scoutTicket) return '🎟 스카우트권 ×' + r.scoutTicket;
    return passRewardText(r);
  }
  function actAttendClaim() {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var st = attendState();
    if (!st.canClaim) return { ok: false, msg: '오늘 출석은 이미 완료했습니다. 내일 다시 출석해 주세요.' };
    if (!save.attend) save.attend = { lastDate: '', streak: 0, total: 0 };
    var day = st.nextDay;
    var got = grantReward(ATTEND_REWARDS[day - 1]);
    save.attend.lastDate = st.today;
    save.attend.streak = st.chain + 1;
    save.attend.total = st.total + 1;
    saveGame();
    return { ok: true, day: day, streak: save.attend.streak, got: got, text: got.join(' · '), cycleDone: (save.attend.streak % 7) === 0 };
  }
  function attendPageHTML() {
    var st = attendState();
    var h = '';
    h += '<section class="page-head subpage-head"><div class="subpage-bar"><button type="button" class="btn btn-ghost btn-sm page-back" data-act="page-back">← 뒤로</button></div><h1>📅 출석체크</h1><p class="page-sub">하루 1회 출석 · 7일 주기 보상판 · 7일 완주 후 다음날 Day1부터 다시</p></section>';
    h += '<div class="subpage-body">';
    h += '<section class="panel attend-hero' + (st.doneToday ? ' done' : ' has') + '">';
    h += '<div class="ah-nums">'
      + '<div class="ah-cell"><small>🔥 연속 출석</small><b>' + st.streak + '일</b></div>'
      + '<div class="ah-cell"><small>오늘 출석</small><b>' + (st.doneToday ? '완료 ✓' : '아직') + '</b></div>'
      + '<div class="ah-cell"><small>누적 출석</small><b>' + st.total + '일</b></div>'
      + '</div>';
    if (st.broken) h += '<div class="notice warn">어제 출석하지 않아 연속 출석이 끊겼습니다 — 오늘부터 다시 시작 (Day 1)!</div>';
    h += '<p class="ah-next">' + (st.doneToday
      ? '오늘 <b>Day ' + st.todayDay + '</b> 출석 완료! 다음 출석까지 <b class="attend-cd">' + attendCountdownText() + '</b>'
      : '오늘 출석하면 <b>Day ' + st.nextDay + '</b> 보상 — ' + esc(passRewardText(ATTEND_REWARDS[st.nextDay - 1])) + ' · 남은 시간 <b class="attend-cd">' + attendCountdownText() + '</b>') + '</p>';
    h += '</section>';

    h += '<section class="section"><div class="sec-head"><h2>7일 보상판 <small>이번 주기 ' + st.doneInCycle + ' / 7일</small></h2><span class="sec-sub">Day1 → Day7</span></div>';
    h += '<div class="attend-grid">';
    for (var i = 0; i < 7; i++) {
      var day = i + 1;
      var claimed = day <= st.doneInCycle;
      var isToday = st.doneToday ? (day === st.todayDay) : (day === st.nextDay);
      var cls = claimed ? ' done' : (isToday ? ' today' : '');
      var stateTxt = claimed ? (st.doneToday && day === st.todayDay ? '오늘 수령 ✓' : '수령 완료') : (isToday ? '오늘 받을 차례' : '도전 전');
      h += '<div class="attend-cell' + cls + '">'
        + '<span class="ac-day">Day ' + day + '</span>'
        + '<span class="ac-ico">' + (claimed ? '✅' : (isToday ? '🎁' : '🔒')) + '</span>'
        + '<b class="ac-reward">' + esc(attendRewardShort(day)) + '</b>'
        + '<small class="ac-state">' + stateTxt + '</small>'
        + '</div>';
    }
    h += '</div>';
    if (st.canClaim) {
      h += '<div class="btn-row"><button type="button" class="btn btn-gold btn-lg btn-block" data-act="attend-claim">📅 오늘 출석하고 Day ' + st.nextDay + ' 보상 받기</button></div>';
    } else {
      var nxt = (st.streak % 7) + 1;
      h += '<div class="notice ok">✅ 오늘 출석 완료! 다음 출석은 <b class="attend-cd">' + attendCountdownText() + '</b> 후 열립니다' + (st.streak % 7 === 0 ? ' — 7일 완주! 다음 주기는 Day 1부터' : ' (내일 Day ' + nxt + ')') + '.</div>';
    }
    h += '<p class="hint">출석은 기기 로컬 날짜(YYYY-MM-DD) 기준 · 하루 1회 · 매일 00:00에 새 출석이 열립니다. 7일 보상을 모두 받으면 다음날부터 다시 Day 1 주기가 시작됩니다. 어제 출석하지 않으면 연속 출석이 초기화됩니다.</p>';
    h += '</section>';
    h += '</div>';
    return h;
  }

  /* ---- 🎆 2027 새해맞이 이벤트 (2026-12-28 ~ 2027-01-07 · 1회 참여 보상) ---- */
  function newyearState(now) {
    now = now || Date.now();
    var today = passTodayStr(new Date(now));
    var ev = NEWYEAR_EVENT;
    var active = today >= ev.start && today <= ev.end;
    var claimed = !!(save && save.newyear && save.newyear.claimed);
    var claimedDate = (save && save.newyear && save.newyear.claimedDate) || '';
    var before = today < ev.start;
    return { today: today, active: active, before: before, after: !active && !before, claimed: claimed, claimedDate: claimedDate, canClaim: active && !claimed };
  }
  function actNewYearClaim() {
    if (!save) return { ok: false, msg: '게임을 시작해 주세요.' };
    var st = newyearState();
    if (st.claimed) return { ok: false, msg: '이미 참여 보상을 받았습니다.' };
    if (!st.active) return { ok: false, msg: (st.before ? '이벤트 기간 전입니다. ' : '이벤트 기간이 끝났습니다. ') + '(' + NEWYEAR_EVENT.start + ' ~ ' + NEWYEAR_EVENT.end + ')' };
    var got = grantReward(NEWYEAR_EVENT.reward);
    if (!save.newyear) save.newyear = { claimed: false, claimedDate: '' };
    save.newyear.claimed = true;
    save.newyear.claimedDate = st.today;
    saveGame();
    return { ok: true, got: got, text: got.join(' · '), date: st.today };
  }
  function newyearPageHTML() {
    var st = newyearState();
    var R = NEWYEAR_EVENT.reward;
    var h = '';
    h += '<section class="ny-page">';
    h += '<div class="ny-sky" aria-hidden="true"><i class="ny-star st1"></i><i class="ny-star st2"></i><i class="ny-star st3"></i><i class="ny-star st4"></i>'
      + '<span class="ny-fw fw1"></span><span class="ny-fw fw2"></span><span class="ny-fw fw3"></span><span class="ny-fw fw4"></span></div>';
    h += '<div class="ny-top"><button type="button" class="btn btn-ghost btn-sm page-back ny-back" data-act="page-back">← 뒤로</button><span class="ny-period">🎆 2026.12.28 ~ 2027.01.07</span></div>';
    h += '<div class="ny-hero">'
      + '<span class="ny-kicker">HAPPY NEW YEAR 2027</span>'
      + '<div class="ny-2027" aria-label="2027">2<span class="ny-zero">0</span>27</div>'
      + '<h1 class="ny-title">2027 새해맞이 이벤트</h1>'
      + '<p class="ny-msg">2027년에도 <b>KBL 경영</b>과 함께!</p>'
      + '</div>';
    h += '<div class="ny-reward-card">';
    h += '<div class="nyr-head"><span>🎁 참여 보상 (1회)</span><span class="nyr-state ' + (st.claimed ? 'done' : (st.active ? 'ready' : 'off')) + '">' + (st.claimed ? '✅ 수령 완료' : (st.active ? '🎁 받을 수 있음' : (st.before ? '기간 전' : '기간 종료'))) + '</span></div>';
    h += '<div class="nyr-grid">'
      + '<div class="nyr-item"><i>P</i><b>' + fmtInt(R.pt) + '</b><small>포인트</small></div>'
      + '<div class="nyr-item"><i>₩</i><b>' + fmtCash(R.cash) + '</b><small>자금 ₩' + fmtInt(R.cash) + '</small></div>'
      + '<div class="nyr-item"><i>💠</i><b>×' + R.cube + '</b><small>홀로그램 큐브</small></div>'
      + '<div class="nyr-item"><i>🎟</i><b>×' + R.scoutTicket + '</b><small>스카우트권</small></div>'
      + '</div>';
    if (st.claimed) h += '<div class="notice ok ny-done">✅ ' + esc(st.claimedDate || '') + ' 수령 완료 — 2027년에도 KBL 경영과 함께 응원해 주세요!</div>';
    else if (st.active) h += '<button type="button" class="btn btn-gold btn-lg btn-block ny-claim" data-act="newyear-claim">🎆 참여 보상 받기</button>';
    else if (st.before) h += '<div class="notice ny-off">이벤트 기간 전입니다 — <b>' + NEWYEAR_EVENT.start + ' ~ ' + NEWYEAR_EVENT.end + '</b>에 참여할 수 있습니다.</div>';
    else h += '<div class="notice warn ny-off">이벤트 기간이 끝났습니다 (' + NEWYEAR_EVENT.start + ' ~ ' + NEWYEAR_EVENT.end + '). 다음 이벤트를 기대해 주세요!</div>';
    h += '</div>';
    h += '<p class="hint center ny-foot">실제 날짜 기준 이벤트 · 1회 수령 · 오늘 날짜 ' + esc(st.today) + '</p>';
    h += '</section>';
    return h;
  }

  function renderTabbar() {
    var btns = document.querySelectorAll('#tabbar .tab');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (b.getAttribute('data-tab') === ui.tab) b.classList.add('on'); else b.classList.remove('on');
    }
  }

  function render(keepScroll) {
    var topbar = byId('topbar'), tabbar = byId('tabbar');
    if (!topbar || !tabbar) return;
    if (!save) {
      topbar.setAttribute('hidden', '');
      tabbar.setAttribute('hidden', '');
      renderOnboarding();
      if (!keepScroll) global.scrollTo(0, 0);
      return;
    }
    topbar.removeAttribute('hidden');
    tabbar.removeAttribute('hidden');
    applyTeamTheme();
    renderHeader();
    renderTabbar();
    var v = byId('view');
    // v1.2.1: 서브 화면(page) — 국가대표 소집 · BEST5 영입 · 패스 · 출석체크 · 새해 이벤트
    if (ui.page) {
      if (ui.page === 'national') v.innerHTML = nationalPageHTML();
      else if (ui.page === 'best5') v.innerHTML = best5PageHTML();
      else if (ui.page === 'retired') v.innerHTML = retiredPageHTML();
      else if (ui.page === 'pass') v.innerHTML = passPageHTML();
      else if (ui.page === 'attend') v.innerHTML = attendPageHTML();
      else if (ui.page === 'newyear') v.innerHTML = newyearPageHTML();
      else { ui.page = null; }
      if (ui.page) { if (!keepScroll) global.scrollTo(0, 0); return; }
    }
    if (ui.tab === 'home') v.innerHTML = homeHTML();
    else if (ui.tab === 'roster') v.innerHTML = rosterHTML();
    else if (ui.tab === 'lineup') v.innerHTML = lineupHTML();
    else if (ui.tab === 'scout') v.innerHTML = scoutHTML();
    else if (ui.tab === 'league') v.innerHTML = leagueHTML();
    else if (ui.tab === 'shop') v.innerHTML = shopHTML();
    else if (ui.tab === 'event') v.innerHTML = eventHTML();
    else { ui.tab = 'home'; v.innerHTML = homeHTML(); }
    if (!keepScroll) global.scrollTo(0, 0);
  }

  /* ---------------------------------------------------------------
     16. 홈 화면
     --------------------------------------------------------------- */
  function homeHTML() {
    var team = teamByCode(save.teamCode);
    var st = computeStandings();
    var myRow = null, i;
    for (i = 0; i < st.length; i++) if (st[i].code === save.teamCode) myRow = st[i];
    var L = lineup();
    var powers = leaguePowers();
    var avg = leagueAvgPower();
    var maxPow = 1;
    for (var k in powers) if (Object.prototype.hasOwnProperty.call(powers, k) && powers[k] > maxPow) maxPow = powers[k];
    if (L.power > maxPow) maxPow = L.power;
    var diffAvg = r1(L.power - avg);
    var h = '';

    // --- 히어로
    h += '<section class="home-hero">';
    h += '<div class="hh-top"><span class="hh-badge">' + esc(team.short) + '</span>'
      + '<span class="hh-rank">🪜 ' + esc(curRankInfo().name) + '</span>'
      + '<span class="hh-season">시즌 ' + save.seasonNo + ' · ' + (poPhase() ? '🏆 포스트시즌' : '라운드 ' + save.league.round + ' / ' + seasonTotal()) + '</span></div>';
    h += '<h1 class="hh-team">' + esc(team.name) + '</h1>';
    h += '<p class="hh-manager">감독 ' + esc(save.manager) + '</p>';
    h += '<div class="hh-record"><span class="rank-pill">리그 ' + myRow.rank + '위</span><span>' + myRow.w + '승 ' + myRow.l + '패</span><span>승률 ' + pctStr(myRow.pct) + '</span>'
      + '<span>득실 ' + (myRow.diff >= 0 ? '+' : '') + myRow.diff + '</span></div>';
    // 전력 박스
    h += '<div class="power-box">';
    h += '<div class="pb-nums">'
      + '<div class="pb-main"><small>내 팀 전력</small><b>' + fmtAb(L.power) + '</b></div>'
      + '<div class="pb-avg"><small>리그 평균</small><b>' + fmt1(avg) + '</b></div>'
      + '<div class="pb-diff ' + (diffAvg >= 0 ? 'up' : 'down') + '">' + fmtSign(diffAvg) + '<small>평균 대비</small></div>'
      + '</div>';
    h += '<div class="pbar"><span class="pbar-fill" style="width:' + Math.round(L.power / maxPow * 100) + '%"></span><span class="pbar-avg" style="left:' + Math.round(avg / maxPow * 100) + '%"></span></div>';
    h += '<div class="pbar-legend"><span>선발 평균 OVR ' + fmt1(L.ovrAvg) + '</span><span>' + (L.set.totalBonus > 0 ? '+ 세트덱 ' + L.set.totalBonus : '세트덱 없음') + '</span></div>';
    h += '<div class="lineup-row">';
    for (i = 0; i < L.lineup.length; i++) {
      var lu = L.lineup[i];
      h += '<button type="button" class="lu-chip" data-act="card" data-uid="' + lu.card.uid + '" style="--fc:' + esc(franchiseColor(lu.calc.src.teamId)) + '">'
        + '<i class="fdot"></i><span class="lu-pos pos-' + lu.slotPos + '">' + lu.slotPos + '</span><span class="lu-name">' + esc(lu.calc.src.name) + '</span><b>' + lu.calc.ovr + '</b>'
        + '<span class="lu-star">★' + lu.card.star + '</span></button>';
    }
    h += '</div>';
    // v1.2.1: 벤치 7인 chips
    if (L.benchCount > 0) {
      h += '<div class="lineup-row bench-row-home">';
      for (i = 0; i < L.bench.length; i++) {
        var bch = L.bench[i];
        h += '<button type="button" class="lu-chip bench-chip" data-act="card" data-uid="' + bch.card.uid + '" style="--fc:' + esc(franchiseColor(bch.calc.src.teamId)) + '">'
          + '<i class="fdot"></i><span class="lu-pos pos-' + bch.pos + '">' + bch.pos + '</span><span class="lu-name">' + esc(bch.calc.src.name) + '</span><b>' + bch.ovr + '</b></button>';
      }
      h += '</div>';
    }
    h += '<div class="setdeck' + (L.set.bonus >= 10 ? ' full' : (L.set.bonus > 0 ? ' on' : '')) + '">🃏 ' + esc(setDeckText(L)) + '</div>';
    h += '<button type="button" class="btn btn-outline btn-sm btn-block lineup-cta" data-act="tab" data-tab="lineup">👥 라인업 편성 → 선발 5인 + 벤치 7인 바꾸기</button>';
    h += '<p class="hint power-hint">내 팀 전력 = 선발 5인 평균 OVR ' + fmt1(L.ovrAvg) + ' + 세트덱 ' + L.set.totalBonus + ' = <b>' + fmtAb(L.power) + '</b>'
      + (L.benchCount > 0 ? ' · 경기 전력 <b>' + fmtAb(L.simPower) + '</b> (🔄 벤치 ' + L.benchCount + '인 평균 OVR ' + fmt1(L.benchAvg) + ' → +' + fmtAb(L.benchBonus) + ')' : ' · 벤치 비어 있음') + '</p>';
    h += '</div>';
    h += '</section>';

    // --- v1.2.1: 🎆 새해맞이 이벤트 배너 · 📅 출석체크 배너
    var ny = newyearState();
    if (ny.active || (ny.claimed && ny.claimedDate >= NEWYEAR_EVENT.start)) {
      h += '<section class="ny-banner' + (ny.claimed ? ' claimed' : '') + '"><div class="nyb-sky" aria-hidden="true"><i></i><i></i><i></i></div>'
        + '<span class="nyb-kicker">🎆 2026.12.28 ~ 2027.01.07</span>'
        + '<h2 class="nyb-title">2027 새해맞이 이벤트</h2>'
        + '<p class="nyb-desc">' + (ny.claimed ? '✅ 참여 보상을 받았습니다 — 2027년에도 KBL 경영과 함께!' : '참여하고 <b>포인트 20,270 · ₩2,027만 · 💠 큐브 ×1 · 🎟 스카우트권 ×1</b> 받기!') + '</p>'
        + '<button type="button" class="btn btn-gold btn-lg btn-block" data-act="open-newyear">' + (ny.claimed ? '🎆 새해 이벤트 화면 보기 →' : '🎆 이벤트 화면 열기 →') + '</button></section>';
    }
    var at = attendState();
    h += '<section class="panel attend-banner' + (at.canClaim ? ' has' : '') + '"><div class="sec-head"><h2>📅 출석체크 <span class="pill">' + (at.doneToday ? '오늘 출석 ✓' : 'Day ' + at.nextDay) + '</span></h2><span class="sec-sub">연속 ' + at.streak + '일 · 누적 ' + at.total + '일</span></div>'
      + '<p class="hint">' + (at.canClaim ? '오늘 출석하고 <b>Day ' + at.nextDay + '</b> 보상(' + esc(passRewardText(ATTEND_REWARDS[at.nextDay - 1])) + ')을 받으세요!' : '오늘 출석 완료! 내일 다시 — 7일 주기 보상판') + '</p>'
      + '<button type="button" class="btn ' + (at.canClaim ? 'btn-gold' : 'btn-outline') + ' btn-lg btn-block" data-act="open-attend">📅 출석체크 화면 열기 →</button></section>';

    // --- 5성 선수 선택권 보유 배너 (v1.1.0: 루키 3리그 우승 보상)
    if ((save.res.fiveStarTicket || 0) > 0) {
      h += '<section class="panel ticket-banner"><div class="sec-head"><h2>⭐ 5성 선수 선택권 <span class="pill">×' + save.res.fiveStarTicket + '</span></h2></div>'
        + '<p class="hint">루키 3리그 우승 보상 — 6인 중 1명을 <b>라이브 ★5</b>으로 영입하세요.</p>'
        + '<button type="button" class="btn btn-gold btn-lg btn-block" data-act="use-five-star">⭐ 5성 선수 선택하러 가기 →</button></section>';
    }

    // --- 🏛 특별 영입 (v1.2.0.4·v1.2.0.5: 국가대표 소집 · BEST5 영입)
    var natDone = 0, natReady = 0, retDone = 0;
    for (i = 0; i < DATA.nationalPool.length; i++) {
      var ne = DATA.nationalPool[i];
      if (ownsNationalCard(ne.id)) natDone++;
      else if (baseCardsOfPlayer(ne.id).length) natReady++;
    }
    for (i = 0; i < DATA.retiredPool.length; i++) if (ownsRetiredCard(DATA.retiredPool[i].id)) retDone++;
    h += '<section class="panel recruit-panel"><div class="sec-head"><h2>🏛 특별 영입</h2><span class="sec-sub">국가대표 소집 · BEST5 영입 · 영구결번 헌액</span></div>'
      + '<p class="hint">베이스 카드와 재료를 모아 <b>🇰🇷 국대 ★5</b> · <b>⭐ BEST5 ★5</b> 카드로 변신시킵니다. — 🇰🇷 소집 완료 <b>' + natDone + '</b>명 · 베이스 카드 보유 <b>' + natReady + '</b>명<br>🏆 <b>영구결번</b>은 구단 공식 영구결번 레전드를 P·₩·💠 큐브로 바로 헌액합니다 — 헌액 완료 <b>' + retDone + '</b>명</p>'
      + '<div class="btn-row"><button type="button" class="btn btn-outline btn-lg" data-act="open-national">🇰🇷 국가대표 소집</button>'
      + '<button type="button" class="btn btn-outline btn-lg" data-act="open-best5">⭐ BEST5 영입</button>'
      + '<button type="button" class="btn btn-outline btn-lg btn-ret" data-act="open-retired">🏆 영구결번 헌액</button></div></section>';

    // --- 가이드 미션 미니 카드
    var gProg = guideProgress(), gClaim = guideClaimable();
    h += '<section class="panel guide-mini' + (gClaim > 0 ? ' has' : '') + '">'
      + '<div class="gm-head"><span class="gm-ico">🎯</span><span class="gm-title">가이드 미션 <b>' + gProg + '</b> / 8</span>'
      + '<button type="button" class="linkbtn" data-act="tab" data-tab="event">미션 보러가기 →</button></div>'
      + '<div class="gauge gm-gauge"><span class="gauge-fill" style="width:' + Math.round(gProg / 8 * 100) + '%"></span></div>'
      + '<p class="gm-sub">' + (gClaim > 0 ? '🎁 받을 수 있는 보상 <b>' + gClaim + '개</b>!' : '미션을 완료하고 스카우트권 · 포지션 선택권 · BEST5 선택팩을 받으세요.') + '</p></section>';

    // --- 다음 경기
    var nx = nextFixture();
    var px = poPhase() ? poNextFixture() : null;
    if (save.league.done) {
      var ch = teamByCode(save.league.champion);
      var mine = save.league.champion === save.teamCode;
      h += '<section class="panel next-panel season-done' + (mine ? ' mine' : '') + '">'
        + '<div class="sec-head"><h2>🏆 시즌 ' + save.seasonNo + ' 종료</h2><span class="rank-badge sm">' + esc(rankOf(save.league.prize && save.league.prize.rankBefore !== undefined ? save.league.prize.rankBefore : curRank()).name) + '</span></div>'
        + '<p class="sd-line">우승: <b>' + esc(ch.name) + '</b>' + (mine ? ' — 🎉 우리 팀 우승!' : '') + '</p>'
        + (save.league.prize && save.league.prize.po ? '<p class="sd-line po-line">🏆 ' + esc(save.league.prize.po.label) + '</p>' : '')
        + '<p class="hint">우리 팀 최종 ' + myRow.rank + '위 (' + myRow.w + '승 ' + myRow.l + '패)' + (save.league.prize && save.league.prize.promoted ? ' · ⬆️ <b>' + esc(curRankInfo().name) + '</b>로 승격!' : '') + '</p>'
        + ((save.res.fiveStarTicket || 0) > 0 && save.league.prize && save.league.prize.fiveStarTicket ? '<button type="button" class="btn btn-gold btn-lg btn-block" data-act="use-five-star">⭐ 5성 선수 선택 →</button>' : '')
        + '<div class="btn-row"><button type="button" class="btn btn-ghost btn-lg" data-act="season-detail">시상 결과</button>'
        + '<button type="button" class="btn btn-primary btn-lg" data-act="new-season">새 시즌 시작 →</button></div></section>';
    } else if (px) {
      // v1.2.0.6: 포스트시즌 다음 경기
      var pOpp = teamByCode(px.opp);
      var pOppPow = teamPowerFor(px.opp);
      var pMyPow = r1(L.power + L.benchBonus);
      var pDiff = r1(pMyPow - pOppPow);
      var pWp = winProb(pMyPow, pOppPow, px.home);
      h += '<section class="panel next-panel po">'
        + '<div class="sec-head"><h2>다음 경기</h2><span class="sec-sub">🏆 포스트시즌 · ' + esc(px.roundName) + ' ' + px.gameNo + '차전</span></div>'
        + '<p class="po-next-line">🏆 포스트시즌 ' + esc(px.roundName) + ' ' + px.gameNo + '차전 · vs ' + esc(pOpp.name) + ' (시리즈 ' + px.myWins + '-' + px.oppWins + ')</p>'
        + '<div class="vs-row">'
        + '<div class="vs-side me"><small>' + esc(team.short) + '</small><b>내 팀</b><span>전력 ' + fmtAb(pMyPow) + '</span></div>'
        + '<div class="vs-mid"><span class="vs-vs">VS</span><span class="vs-venue ' + (px.home ? 'home' : 'away') + '">' + (px.home ? '홈' : '원정') + '</span></div>'
        + '<div class="vs-side opp"><small>' + esc(pOpp.short) + '</small><b>' + esc(pOpp.name) + '</b><span>전력 ' + fmtAb(pOppPow) + '</span></div>'
        + '</div>'
        + '<div class="vs-info"><span>시리즈 <b>' + px.myWins + '-' + px.oppWins + '</b></span><span>전력 차 <b class="' + (pDiff >= 0 ? 'up' : 'down') + '">' + fmtSign(pDiff) + '</b></span><span>예상 승률 <b>' + Math.round(pWp * 100) + '%</b></span></div>'
        + '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="play-round" data-mode="game">다음 경기 진행</button></div>'
        + '<p class="hint center">' + esc(px.roundName) + ' ' + px.bestOf + '판 ' + px.need + '선 — ' + px.need + '승 시 ' + (px.roundKey === 'final' ? '포스트시즌 우승!' : '결승 진출') + '</p>'
        + '</section>';
    } else if (nx) {
      var opp = teamByCode(nx.opp);
      var oppPow = teamPowerFor(nx.opp);
      var myPowN = r1(L.power + L.benchBonus);
      var d = r1(myPowN - oppPow);
      var wp = winProb(myPowN, oppPow, nx.home);
      h += '<section class="panel next-panel">'
        + '<div class="sec-head"><h2>다음 경기</h2><span class="sec-sub">라운드 ' + nx.round + ' / ' + seasonTotal() + '</span></div>'
        + '<div class="vs-row">'
        + '<div class="vs-side me"><small>' + esc(team.short) + '</small><b>내 팀</b><span>전력 ' + fmtAb(myPowN) + '</span></div>'
        + '<div class="vs-mid"><span class="vs-vs">VS</span><span class="vs-venue ' + (nx.home ? 'home' : 'away') + '">' + (nx.home ? '홈' : '원정') + '</span></div>'
        + '<div class="vs-side opp"><small>' + esc(opp.short) + '</small><b>' + esc(opp.name) + '</b><span>전력 ' + fmtAb(oppPow) + '</span></div>'
        + '</div>'
        + '<div class="vs-info"><span>전력 차 <b class="' + (d >= 0 ? 'up' : 'down') + '">' + fmtSign(d) + '</b></span><span>예상 승률 <b>' + Math.round(wp * 100) + '%</b></span></div>'
        + '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg" data-act="play-round" data-mode="game">다음 경기 진행</button>'
        + '<button type="button" class="btn btn-outline btn-lg" data-act="play-round" data-mode="round">라운드 진행 (5경기)</button></div>'
        + '</section>';
    }

    // --- 주력 선수
    var starterMap = starterUidMap();
    h += '<section class="section">';
    h += '<div class="sec-head"><h2>주력 선수 <small>OVR 상위 4장</small></h2><button type="button" class="linkbtn" data-act="tab" data-tab="roster">선수단 전체 →</button></div>';
    h += '<div class="card-grid home-cards">';
    for (i = 0; i < 4 && i < L.all.length; i++) h += cardForRosterHTML(L.all[i].card, 1, starterMap[L.all[i].card.uid] !== undefined);
    h += '</div></section>';

    // --- 보유 재화
    h += '<section class="panel res-panel">'
      + '<div class="sec-head"><h2>보유 재화 · 아이템</h2><button type="button" class="linkbtn" data-act="open-res">자세히 →</button></div>'
      + '<div class="res-grid">'
      + '<button type="button" class="res-cell" data-act="open-res"><small>포인트 P</small><b>' + fmtInt(save.res.pt) + '</b></button>'
      + '<button type="button" class="res-cell" data-act="open-res"><small>자금 ₩</small><b>' + fmtCash(save.res.cash) + '</b></button>'
      + '<button type="button" class="res-cell" data-act="open-res"><small>훈련 카드</small><b>' + sumArr(save.res.tc, 1) + '장</b><span>1★ ' + save.res.tc[1] + ' · 2★ ' + save.res.tc[2] + ' · 3★ ' + save.res.tc[3] + '</span></button>'
      + '<button type="button" class="res-cell" data-act="open-res"><small>강화 카드</small><b>' + sumArr(save.res.hc, 1) + '장</b><span>1★ ' + save.res.hc[1] + ' · 2★ ' + save.res.hc[2] + ' · 3★ ' + save.res.hc[3] + '</span></button>'
      + '<button type="button" class="res-cell" data-act="open-res"><small>💠 홀로그램 큐브</small><b>' + fmtInt(cubeCount()) + '개</b><span>BEST5 영입 재료</span></button>'
      + '<button type="button" class="res-cell" data-act="open-res"><small>🃏 조커 카드</small><b>' + jokerCount() + '장</b><span>★1 ' + save.res.joker[1] + ' · ★2 ' + save.res.joker[2] + ' · ★3 ' + save.res.joker[3] + ' · ★4 ' + save.res.joker[4] + ' · ★5 ' + save.res.joker[5] + '</span></button>'
      + '<button type="button" class="res-cell" data-act="open-res"><small>아이템 · 티켓</small><b>' + itemCount() + '개</b><span>스카우트권 ' + (save.res.scoutTicket || 0) + ' · 포지션권 ' + (save.res.posPick || 0) + ' · 영입권 ' + (save.res.playerPick || 0) + ' · BEST5팩 ' + (save.res.best5Pack || 0) + ' · 5성권 ' + (save.res.fiveStarTicket || 0) + '</span></button>'
      + '</div></section>';

    // --- 도움말 / 초기화
    h += '<section class="home-foot">'
      + '<button type="button" class="btn btn-ghost btn-block" data-act="open-help">📖 도움말 · 확률표 · 카드 종류</button>'
      + '<button type="button" class="btn btn-ghost btn-block" data-act="open-patch">📜 패치노트 <small>' + esc(VERSION) + '</small></button>'
      + '<button type="button" class="btn btn-danger-ghost btn-block" data-act="reset-game">↺ 처음부터 다시 하기</button>'
      + '</section>';
    return h;
  }

  /* ---------------------------------------------------------------
     17. 선수단 화면
     --------------------------------------------------------------- */
  function rosterCounts() {
    var map = {}, i;
    for (i = 0; i < save.roster.length; i++) { var k = cardKey(save.roster[i]); map[k] = (map[k] || 0) + 1; }
    return map;
  }

  function rosterHTML() {
    var counts = rosterCounts();
    var list = [];
    for (var i = 0; i < save.roster.length; i++) {
      var c = save.roster[i];
      var calc = cardCalc(c);
      if (ui.posFilter !== 'ALL' && calc.src.pos !== ui.posFilter) continue;
      if (ui.typeFilter !== 'ALL' && c.type !== ui.typeFilter) continue;
      list.push({ c: c, calc: calc, src: calc.src });
    }
    var sortBy = ui.sortBy;
    list.sort(function (a, b) {
      if (sortBy === 'star') { if (b.c.star !== a.c.star) return b.c.star - a.c.star; if (b.calc.ovr !== a.calc.ovr) return b.calc.ovr - a.calc.ovr; }
      else if (sortBy === 'enh') { if (b.c.enh !== a.c.enh) return b.c.enh - a.c.enh; if (b.calc.ovr !== a.calc.ovr) return b.calc.ovr - a.calc.ovr; }
      else if (sortBy === 'year') { var ya = seasonOrder(a.c.seasonKey), yb = seasonOrder(b.c.seasonKey); if (yb !== ya) return yb - ya; if (b.calc.ovr !== a.calc.ovr) return b.calc.ovr - a.calc.ovr; }
      else if (sortBy === 'name') { var cmp = a.src.name.localeCompare(b.src.name, 'ko'); if (cmp !== 0) return cmp; }
      if (b.calc.ovr !== a.calc.ovr) return b.calc.ovr - a.calc.ovr;
      if (b.c.star !== a.c.star) return b.c.star - a.c.star;
      if (b.c.enh !== a.c.enh) return b.c.enh - a.c.enh;
      return a.c.uid < b.c.uid ? -1 : 1;
    });
    var totalCards = save.roster.length;
    var uniquePlayers = 0, seen = {};
    for (i = 0; i < save.roster.length; i++) { var pk = save.roster[i].id; if (!seen[pk]) { seen[pk] = 1; uniquePlayers++; } }

    var h = '';
    h += '<section class="page-head"><div class="page-head-row"><h1>선수단</h1>'
      + '<div class="recruit-btns">'
      + '<button type="button" class="btn btn-gold btn-sm" data-act="open-national">🇰🇷 국가대표 소집</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="open-best5">⭐ BEST5 영입</button>'
      + '<button type="button" class="btn btn-outline btn-sm btn-ret" data-act="open-retired">🏆 영구결번</button>'
      + '</div></div><p class="page-sub">카드 <b>' + totalCards + '장</b> · 선수 <b>' + uniquePlayers + '명</b> · 필터 결과 <b>' + list.length + '장</b> · 🃏 조커 <b>' + jokerCount() + '장</b>(별도 재화 · 선수단 목록에 나오지 않음)</p></section>';
    h += '<div class="filterbar">';
    h += '<div class="chiprow" aria-label="포지션 필터">';
    var posOpts = [['ALL', '전체'], ['G', '가드 G'], ['F', '포워드 F'], ['C', '센터 C']];
    for (i = 0; i < posOpts.length; i++) h += '<button type="button" class="chip' + (ui.posFilter === posOpts[i][0] ? ' on' : '') + '" data-act="filter-pos" data-pos="' + posOpts[i][0] + '">' + posOpts[i][1] + '</button>';
    h += '</div>';
    h += '<div class="chiprow" aria-label="종류 필터">';
    h += '<button type="button" class="chip' + (ui.typeFilter === 'ALL' ? ' on' : '') + '" data-act="filter-type" data-type="ALL">전체</button>';
    for (i = 0; i < TYPE_ORDER.length; i++) {
      var tp = TYPE_ORDER[i];
      h += '<button type="button" class="chip t-' + tp + (ui.typeFilter === tp ? ' on' : '') + '" data-act="filter-type" data-type="' + tp + '">' + TYPE_SPEC[tp].name + '</button>';
    }
    h += '</div>';
    h += '<div class="chiprow" aria-label="정렬">';
    var sortOpts = [['ovr', 'OVR순'], ['star', '등급순'], ['enh', '강화순'], ['year', '연도순'], ['name', '이름순']];
    for (i = 0; i < sortOpts.length; i++) h += '<button type="button" class="chip' + (ui.sortBy === sortOpts[i][0] ? ' on' : '') + '" data-act="sort-by" data-sort="' + sortOpts[i][0] + '">' + sortOpts[i][1] + '</button>';
    h += '</div></div>';

    if (!list.length) {
      h += '<div class="empty-box"><p>조건에 맞는 카드가 없습니다.</p><button type="button" class="btn btn-ghost btn-sm" data-act="filter-reset">필터 초기화</button></div>';
      return h;
    }
    var limit = Math.min(list.length, ui.rosterLimit);
    var starters = starterUidMap();
    var bMap = benchUidMap();
    h += '<div class="card-grid">';
    for (i = 0; i < limit; i++) {
      var it = list[i];
      h += cardForRosterHTML(it.c, counts[cardKey(it.c)] || 1, starters[it.c.uid] !== undefined ? true : (bMap[it.c.uid] !== undefined ? '벤치' : false));
    }
    h += '</div>';
    if (limit < list.length) {
      h += '<div class="more-row"><button type="button" class="btn btn-outline btn-block" data-act="roster-more">더 보기 (+' + Math.min(48, list.length - limit) + '장 · 남은 ' + (list.length - limit) + '장)</button></div>';
    }
    return h;
  }

  /* ---------------------------------------------------------------
     17-b. 라인업 화면 (선발 5인)
     --------------------------------------------------------------- */
  function lineupSlotHTML(L, slotIdx) {
    var slot = LINEUP_SLOTS[slotIdx];
    var it = null;
    for (var k = 0; k < L.lineup.length; k++) if (L.lineup[k].slot === slotIdx) it = L.lineup[k];
    var flex = slotIsFlex(save.roster, slotIdx);
    var h = '<div class="slot-tile' + (it ? '' : ' empty') + '" role="button" tabindex="0" data-act="lineup-slot" data-slot="' + slotIdx + '">';
    h += '<div class="slot-head"><span class="slot-poschip pos-' + slot.pos + '">' + slot.pos + '</span><b class="slot-name">' + slot.name + '</b>'
      + (flex ? '<span class="slot-flex">' + POS_NAME[slot.pos] + ' 카드 없음</span>' : '')
      + (it && it.flex ? '<span class="slot-flex">대체</span>' : '') + '</div>';
    if (it) {
      h += cardShellHTML(it.card, it.calc, '', { cls: 'slot-card', tag: '선발', tagCls: 'is-starter' });
    } else {
      h += '<div class="slot-empty">비어 있음<br><small>눌러서 선발 선택</small></div>';
    }
    h += '<div class="slot-foot">' + (it ? '누르면 교체' : '선발 선택') + '</div>';
    h += '</div>';
    return h;
  }

  // v1.2.1: 벤치 7인 자리 타일 (포지션 제한 없음)
  function benchSlotHTML(L, idx) {
    var it = null;
    for (var k = 0; k < L.bench.length; k++) if (L.bench[k].idx === idx) it = L.bench[k];
    var h = '<div class="bench-tile' + (it ? '' : ' empty') + '" role="button" tabindex="0" data-act="bench-slot" data-slot="' + idx + '">';
    h += '<div class="bt-head"><span class="bt-no">🔄 벤치 ' + (idx + 1) + '</span>' + (it ? '<span class="bt-ovr">OVR <b>' + it.ovr + '</b></span>' : '') + '</div>';
    if (it) {
      h += '<div class="bt-main"><span class="poschip pos-' + it.pos + '">' + it.pos + '</span><b class="bt-name">' + esc(it.calc.src.name) + '</b></div>'
        + '<div class="bt-sub"><span class="stars s' + it.card.star + '">' + starsHTML(it.card.star) + '</span><span class="bt-team"><i class="ftdot" style="background:' + esc(franchiseColor(it.calc.src.teamId)) + '"></i>' + esc(it.calc.src.team) + '</span></div>';
    } else {
      h += '<div class="bt-empty">비어 있음<br><small>눌러서 벤치 선택</small></div>';
    }
    h += '</div>';
    return h;
  }

  function lineupHTML() {
    var L = lineup();
    var avg = leagueAvgPower();
    var diff = r1(L.power - avg);
    var h = '';
    h += '<section class="page-head"><h1>라인업</h1><p class="page-sub">선발 5인 — <b>가드 2 · 포워드 2 · 센터 1</b> + <b>🔄 벤치 7인</b> · 자리를 눌러 교체 · 다른 자리 선수를 고르면 스왑</p></section>';

    // 전력 요약
    h += '<section class="panel lineup-power">';
    h += '<div class="lp-nums">'
      + '<div class="lp-main"><small>내 팀 전력</small><b>' + fmtAb(L.power) + '</b></div>'
      + '<div class="lp-formula"><span>선발 평균 OVR <b>' + fmt1(L.ovrAvg) + '</b></span><span class="lp-op">+</span><span>세트덱 <b>' + L.set.totalBonus + '</b></span></div>'
      + '<div class="lp-diff ' + (diff >= 0 ? 'up' : 'down') + '">' + fmtSign(diff) + '<small>리그 평균 ' + fmt1(avg) + '</small></div>'
      + '</div>';
    h += '<div class="setdeck' + (L.set.bonus >= 10 ? ' full' : (L.set.bonus > 0 ? ' on' : '')) + '">🃏 ' + esc(setDeckText(L)) + '</div>';
    h += '<div class="bench-power-line">🔄 벤치 ' + L.benchCount + '인 평균 OVR <b>' + fmt1(L.benchAvg) + '</b> → 경기 전력 보너스 <b>+' + fmtAb(L.benchBonus) + '</b> · 경기 시뮬 전력 <b>' + fmtAb(L.simPower) + '</b></div>';
    h += '</section>';

    // 선발 슬롯 5개
    h += '<section class="section">';
    h += '<div class="sec-head"><h2>선발 5인 <small>가드 2 · 포워드 2 · 센터 1</small></h2><span class="sec-sub">평균 OVR ' + fmt1(L.ovrAvg) + '</span></div>';
    h += '<div class="slot-grid">';
    for (var i = 0; i < LINEUP_SLOTS.length; i++) h += lineupSlotHTML(L, i);
    h += '</div>';
    h += '<p class="hint">' + (L.count === 5 ? '선발 평균 OVR ' + fmt1(L.ovrAvg) + ' (OVR 합 ' + L.ovrSum + ' ÷ 5) + 세트덱 ' + L.set.totalBonus + ' = <b>전력 ' + fmtAb(L.power) + '</b>' : '선발이 부족합니다 — 카드가 5장 이상 필요합니다.') + '</p>';
    h += '<p class="hint">선수단에 그 포지션 카드가 하나도 없으면 그 자리만 아무 포지션이나 넣을 수 있습니다. 선발 카드에는 <b>선발</b> 배지가 붙습니다.</p>';
    h += '</section>';

    // v1.2.1: 벤치 7인
    h += '<section class="section bench-section">';
    h += '<div class="sec-head"><h2>🔄 벤치 7인 <small>경기 중 교체 출전 로테이션</small></h2><span class="sec-sub">' + L.benchCount + ' / ' + BENCH_SLOTS + '인 · 평균 OVR ' + fmt1(L.benchAvg) + '</span></div>';
    h += '<div class="bench-grid">';
    for (i = 0; i < BENCH_SLOTS; i++) h += benchSlotHTML(L, i);
    h += '</div>';
    h += '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="lineup-auto">⚡ 자동 편성 <small>선발 5인 포지션별 최고 OVR → 남은 최고 OVR로 벤치 7인</small></button></div>';
    h += '<p class="hint">벤치 선수는 포지션 제한 없이 아무 카드나 넣을 수 있습니다(조커 제외 · 선발 5인과 같은 카드 불가). 경기 중 <b>각 6~12분</b> 교체 출전하며 박스스코어에 출전 시간과 함께 기록됩니다. 벤치 평균 OVR이 높을수록 경기 전력에 <b>소폭(+최대 ' + fmtAb(r1((100 - 30) * BENCH_POWER_W)) + ')</b> 보탬이 됩니다.</p>';
    h += '</section>';
    return h;
  }

  function lineupPickHTML(m) {
    if (m && m.bench !== undefined && m.bench !== null) return benchPickHTML(m);
    var slotIdx = m.slot, slot = LINEUP_SLOTS[slotIdx];
    if (!slot) return sheetWrap('라인업', '<div class="notice">알 수 없는 자리입니다.</div>');
    var flex = slotIsFlex(save.roster, slotIdx);
    var arr = lineupPickCandidates(slotIdx);
    var lu = repairLineup();
    var h = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">라인업 · ' + slot.name + '</span><h2 class="sheet-title">' + slot.name + ' 선발 선택</h2>'
      + '<p class="stage-sub">' + (flex ? POS_NAME[slot.pos] + ' 카드가 선수단에 없어 아무 포지션이나 선택할 수 있습니다.' : POS_NAME[slot.pos] + ' (' + slot.pos + ') 카드만 고를 수 있습니다 · OVR 순')
      + '</p></div><button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body">';
    if (!arr.length) {
      h += '<div class="notice">고를 수 있는 카드가 없습니다.</div>';
    } else {
      h += '<div class="card-grid lineup-pick-grid">';
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i], c = it.card;
        var at = -1;
        for (var k = 0; k < 5; k++) if (lu[k] === c.uid) at = k;
        var tag = at === slotIdx ? '현재 선발' : (at >= 0 ? LINEUP_SLOTS[at].name + ' 자리' : '');
        var tagCls = at === slotIdx ? 'is-starter' : (at >= 0 ? 'is-move' : '');
        h += cardShellHTML(c, it.calc, 'data-act="lineup-pick" data-slot="' + slotIdx + '" data-uid="' + c.uid + '"', { tag: tag, tagCls: tagCls });
      }
      h += '</div>';
      h += '<p class="hint center">다른 자리의 선수를 고르면 두 자리가 서로 바뀝니다(스왑).</p>';
    }
    h += '<div class="btn-row"><button type="button" class="btn btn-ghost btn-block" data-act="modal-close">닫기</button></div></div>';
    return h;
  }

  // v1.2.1: 벤치 자리 선택 모달 — 선발 5인을 뺀 모든 보유 카드 (포지션 무관)
  function benchPickHTML(m) {
    var idx = m.bench;
    if (!(idx >= 0 && idx < BENCH_SLOTS)) return sheetWrap('벤치', '<div class="notice">알 수 없는 벤치 자리입니다.</div>');
    var arr = benchPickCandidates();
    var bch = repairBench();
    var h = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">라인업 · 🔄 벤치 ' + (idx + 1) + '</span><h2 class="sheet-title">벤치 ' + (idx + 1) + '번 자리 선택</h2>'
      + '<p class="stage-sub">포지션 제한 없음 · 선발 5인을 뺀 보유 카드(OVR 순) · 다른 벤치 자리 선수를 고르면 스왑</p></div>'
      + '<button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body">';
    if (!arr.length) {
      h += '<div class="notice">벤치에 넣을 수 있는 카드가 없습니다. (선발 5인을 뺀 카드가 없음)</div>';
    } else {
      h += '<div class="card-grid lineup-pick-grid">';
      for (var i = 0; i < arr.length; i++) {
        var c = arr[i].card, at = -1;
        for (var k = 0; k < BENCH_SLOTS; k++) if (bch[k] === c.uid) at = k;
        var tag = at === idx ? '현재 벤치' : (at >= 0 ? '벤치 ' + (at + 1) + ' 자리' : '');
        var tagCls = at === idx ? 'is-starter' : (at >= 0 ? 'is-move' : '');
        h += cardShellHTML(c, arr[i].calc, 'data-act="bench-pick" data-slot="' + idx + '" data-uid="' + c.uid + '"', { tag: tag, tagCls: tagCls });
      }
      h += '</div><p class="hint center">선발 5인에 있는 선수는 벤치에 넣을 수 없습니다 — 선발 자리를 먼저 바꿔 주세요.</p>';
    }
    h += '<div class="btn-row"><button type="button" class="btn btn-ghost btn-block" data-act="modal-close">닫기</button></div></div>';
    return h;
  }

  /* ---------------------------------------------------------------
     18. 스카우트 화면
     --------------------------------------------------------------- */
  function ratesHTML(title, rows) {
    var h = '<div class="rates"><div class="rates-title">' + esc(title) + '</div><div class="rate-chips">';
    for (var i = 0; i < rows.length; i++) {
      h += '<span class="rate-chip" style="--rc:' + rows[i][2] + '"><i>' + esc(rows[i][0]) + '</i><b>' + rows[i][1] + '%</b></span>';
    }
    return h + '</div></div>';
  }

  function segBtn(mode, label) {
    return '<button type="button" class="seg' + (ui.scoutMode === mode ? ' on' : '') + '" data-act="scout-mode" data-mode="' + mode + '">' + label + '</button>';
  }

  function scoutHTML() {
    var mode = ui.scoutMode;
    if (mode !== 'live' && mode !== 'season') mode = 'live';
    var h = '';
    h += '<section class="page-head"><h1>스카우트</h1><p class="page-sub">자금으로 카드를 뽑습니다 · 보유 자금 <b>₩ ' + fmtCash(save.res.cash) + '</b></p></section>';
    h += '<div class="segbar">' + segBtn('live', '🎟 라이브') + segBtn('season', '📅 시즌') + '</div>';

    if (mode === 'live') {
      var lc = SCOUT.live;
      h += '<section class="panel">';
      h += '<h2 class="sec-title">라이브 스카우트 <span class="pill">2026–27</span></h2>';
      h += '<p class="hint">2026–27 KBL 라이브 카드 132명 풀. 특수 카드(임팩트·올스타·시그니처)는 2026–27 기준 4~5성 선수 26명 중에서 등장합니다.</p>';
      h += ratesHTML('카드 종류 확률', [['라이브', lc.typeRate.live, '#94a3b8'], ['임팩트 ★4', lc.typeRate.impact, '#ff8a3d'], ['올스타 ★5', lc.typeRate.allstar, '#5cc8ff'], ['시그니처 ★5', lc.typeRate.signature, '#f7d774']]);
      h += ratesHTML('라이브 등급 확률', [['★5', lc.starRate[5], '#ffb83d'], ['★4', lc.starRate[4], '#c084fc'], ['★3', lc.starRate[3], '#38bdf8'], ['★2', lc.starRate[2], '#4ade80'], ['★1', lc.starRate[1], '#9ca3af']]);
      h += '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg" data-act="scout" data-mode="live" data-n="1">1회 스카우트 <small>₩ ' + fmtCash(lc.cost1) + '</small></button>'
        + '<button type="button" class="btn btn-gold btn-lg" data-act="scout" data-mode="live" data-n="10">10회 스카우트 <small>₩ ' + fmtCash(lc.cost10) + '</small></button></div>';
      h += '<p class="hint center">10회 스카우트는 1회×10보다 10% 할인!</p>';
      if ((save.res.scoutTicket || 0) > 0) h += '<button type="button" class="btn btn-ghost btn-lg btn-block" data-act="use-scout-ticket">🎫 스카우트권 사용 (보유 ' + save.res.scoutTicket + '장 · 무료 1회)</button>';
      h += '</section>';
    } else {
      var sc = SCOUT.season;
      h += '<section class="panel">';
      h += '<h2 class="sec-title">시즌 스카우트 <span class="pill">무작위 30시즌</span></h2>';
      h += '<p class="hint">1997 ~ 2025–26 과거 30개 시즌 중에서 <b>매 스카우트마다 무작위(균등)</b>로 한 시즌을 뽑아, 그 시즌의 실제 기록으로 만든 시즌 카드를 지급합니다. ★은 그 시즌 OVR 티어로 최소 ★3 (≥81 ★5 · ≥74 ★4 · 그 외 ★3).</p>';
      h += ratesHTML('시즌 등급 확률 (OVR 티어)', [['★5', sc.starRate[5], '#ffb83d'], ['★4', sc.starRate[4], '#c084fc'], ['★3', sc.starRate[3], '#38bdf8']]);
      h += '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg" data-act="scout" data-mode="season" data-n="1">🎲 무작위 시즌 1회 스카우트 <small>₩ ' + fmtCash(sc.cost1) + '</small></button>'
        + '<button type="button" class="btn btn-gold btn-lg" data-act="scout" data-mode="season" data-n="10">🎲 무작위 시즌 10회 스카우트 <small>₩ ' + fmtCash(sc.cost10) + '</small></button></div>';
      h += '<p class="hint center">연도 선택 없이 누르면 30개 시즌 중 무작위로 뽑힌 한 시즌에서 카드를 뽑습니다 · 10회 10% 할인!</p>';
      h += '</section>';
    }

    h += '<section class="panel notice-panel"><p class="hint">🇰🇷 <b>국가대표</b>는 스카우트가 아니라 <b>「국가대표 소집」</b>으로만 획득합니다 (선수단 상단 · 홈). ⭐ <b>BEST5</b>도 <b>「BEST5 영입」</b> 전용 절차로 영입합니다 (선수단 상단 · 홈). 🏆 <b>영구결번</b>은 <b>「영구결번 헌액」</b>에서 구단 공식 영구결번 레전드를 영구결번 ★5 카드로 헌액합니다.</p>'
      + '<div class="btn-row"><button type="button" class="btn btn-outline btn-sm" data-act="open-national">🇰🇷 국가대표 소집</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="open-best5">⭐ BEST5 영입</button>'
      + '<button type="button" class="btn btn-outline btn-sm btn-ret" data-act="open-retired">🏆 영구결번 헌액</button></div></section>';

    if (ui.scoutResult) h += scoutResultHTML(ui.scoutResult);
    return h;
  }

  function scoutResultHTML(res) {
    var h = '';
    var i;
    var counts = {};
    var news = 0;
    for (i = 0; i < res.items.length; i++) {
      var it = res.items[i];
      counts[it.type] = (counts[it.type] || 0) + 1;
      if (it.isNew) news++;
    }
    var modeName = scoutModeName(res.mode);
    var title = modeName + ' 스카우트 결과 · ' + res.items.length + '장' + (res.mode === 'season' && res.seasonKey ? ' (' + esc(seasonLabel(res.seasonKey)) + ')' : '');
    h += '<section class="panel result-panel" id="scoutResult">';
    h += '<div class="sec-head"><h2>' + title + '</h2><span class="sec-sub">NEW ' + news + '장</span></div>';
    h += '<div class="sum-chips">';
    for (i = 0; i < TYPE_ORDER.length; i++) {
      var tp = TYPE_ORDER[i];
      if (counts[tp]) h += '<span class="sum-chip t-' + tp + '">' + TYPE_SPEC[tp].name + ' ×' + counts[tp] + '</span>';
    }
    h += '</div>';
    h += '<div class="card-grid">';
    for (i = 0; i < res.items.length; i++) {
      var item = res.items[i];
      var c = findCard(item.uid);
      if (!c) continue;
      var calc = cardCalc(c);
      h += cardShellHTML(c, calc, undefined, { tag: item.isNew ? 'NEW' : '중복', tagCls: item.isNew ? 'is-new' : 'is-dup' });
    }
    h += '</div></section>';
    return h;
  }

  /* ---------------------------------------------------------------
     19. 리그 화면
     --------------------------------------------------------------- */
  function standingRowHTML(r) {
    var mine = r.code === save.teamCode;
    var t = teamByCode(r.code);
    var diff = r.diff;
    return '<tr class="' + (mine ? 'my-row' : '') + '">'
      + '<td class="rk">' + r.rank + '</td>'
      + '<td class="tl team-cell"><i class="tdot" style="background:' + esc(t ? t.color : '#888') + '"></i>' + esc(r.short) + '</td>'
      + '<td>' + r.gp + '</td><td><b>' + r.w + '</b></td><td>' + r.l + '</td>'
      + '<td>' + pctStr(r.pct) + '</td>'
      + '<td>' + (r.gp ? r.pfAvg.toFixed(1) : '-') + '</td>'
      + '<td>' + (r.gp ? r.paAvg.toFixed(1) : '-') + '</td>'
      + '<td class="' + (diff > 0 ? 'up' : (diff < 0 ? 'down' : '')) + '">' + (diff > 0 ? '+' : '') + diff + '</td>'
      + '</tr>';
  }

  function recentRowHTML(g) {
    var opp = teamByCode(g.opp);
    return '<div class="recent-row ' + (g.win ? 'w' : 'l') + '">'
      + '<span class="rl-badge">' + (g.win ? '승' : '패') + '</span>'
      + '<span class="rl-opp">' + (g.home ? '홈' : '원정') + ' vs ' + esc(opp ? opp.short : g.opp) + '</span>'
      + '<span class="rl-score">' + g.us + ' : ' + g.them + (g.ot ? ' <small>OT</small>' : '') + '</span>'
      + '<span class="rl-round">' + (g.poLabel ? '🏆 ' + esc(g.poLabel) : 'R' + g.round) + '</span>'
      + '</div>';
  }

  // v1.2.0.6: 포스트시즌 진행 단계 문구
  function poStageLabel(po) {
    var s = poNextSeries(po);
    if (!s) return '종료';
    return s.name + ' 진행 중';
  }

  // v1.2.0.6: 포스트시즌 대진 브래킷 (4강 2경기 + 결승)
  function poSeriesHTML(po, s) {
    var mine = save.teamCode;
    var done = !!s.winner;
    function row(code, wins, isWinner) {
      if (!code) return '<div class="po-team tbd"><span class="po-seed">—</span><span class="po-name">4강 승자</span><span class="po-score">-</span></div>';
      var t = teamByCode(code);
      var si = po.seeds.indexOf(code);
      return '<div class="po-team' + (isWinner ? ' win' : '') + (code === mine ? ' mine' : '') + '">'
        + '<span class="po-seed">' + (si >= 0 ? (si + 1) + '위' : '') + '</span>'
        + '<span class="po-name">' + esc(t ? t.short : code) + '</span>'
        + '<span class="po-score">' + wins + '</span></div>';
    }
    return '<div class="po-series' + (done ? ' done' : '') + '">'
      + row(s.high, s.winsH, done && s.winner === s.high)
      + row(s.low, s.winsL, done && s.winner === s.low)
      + '</div>';
  }
  function poBracketHTML(po) {
    if (!po) return '';
    poPopulateFinal(po);
    var sf = po.rounds[0].series, f = poFinalSeries(po);
    var h = '<section class="panel po-panel"><div class="sec-head"><h2>🏆 포스트시즌 대진</h2><span class="sec-sub">4강 3판 2선 · 결승 5판 3선</span></div>';
    h += '<div class="po-bracket">';
    h += '<div class="po-round"><div class="po-round-name">4강</div>' + poSeriesHTML(po, sf[0]) + poSeriesHTML(po, sf[1]) + '</div>';
    h += '<div class="po-arrow">→</div>';
    h += '<div class="po-round"><div class="po-round-name">결승</div>' + poSeriesHTML(po, f) + '</div>';
    h += '</div>';
    h += '<p class="hint">상위 시드가 4강 1·3차전 · 결승 1·3·5차전 홈 · 포스트시즌 우승 = 시즌 우승(다음 랭크 승격). 내 팀이 없는 시리즈는 자동으로 진행됩니다.</p></section>';
    return h;
  }

  function rankLadderHTML() {
    var cur = curRank();
    var ci = RANKS[cur];
    var next = cur < RANKS.length - 1 ? RANKS[cur + 1] : null;
    var h = '<section class="panel rank-panel">';
    h += '<div class="sec-head"><h2>🪜 리그 랭크 <small>24단계</small></h2><span class="rank-badge">' + esc(ci.name) + '</span></div>';
    h += '<p class="rank-sub">현재 <b>' + esc(ci.name) + '</b> · 다음 랭크 <b>' + (next ? esc(next.name) : '최고 랭크') + '</b> · 최고 랭크 <b>' + esc(RANKS[RANKS.length - 1].name) + '</b></p>';
    h += '<div class="rank-ladder">';
    for (var g = 0; g < RANK_WORDS.length; g++) {
      var isCurGroup = (Math.floor(cur / 3) === g);
      h += '<div class="rl-col' + (isCurGroup ? ' cur-col' : '') + '">';
      h += '<span class="rl-word">' + esc(RANK_WORDS[g]) + '</span><span class="rl-games">' + RANK_GAMES[g] + '경기</span>';
      for (var t = 3; t >= 1; t--) {
        var idx = g * 3 + (3 - t);
        var cls = 'rl-chip' + (idx === cur ? ' cur' : (idx < cur ? ' done' : ''));
        h += '<span class="' + cls + '" data-rank="' + idx + '" title="' + esc(RANKS[idx].name) + ' · ' + RANKS[idx].games + '경기">' + t + '</span>';
      }
      h += '</div>';
    }
    h += '</div><p class="hint">숫자는 리그 번호(3→2→1부) · 노란색 = 현재 랭크 · 체크(✓) = 지나온 랭크. <b>우승하면 다음 랭크로 승격</b>, 우승 외에는 같은 랭크 유지(강등 없음).</p></section>';
    return h;
  }

  function aiDifficultyHTML() {
    var cur = curRank();
    var d = rankDifficultySummary(cur);
    var nx = cur < RANKS.length - 1 ? rankDifficultySummary(cur + 1) : null;
    var h = '<section class="panel diff-panel">';
    h += '<div class="sec-head"><h2>🤖 AI 난이도</h2><span class="sec-sub">' + esc(d.rankInfo.name) + '</span></div>';
    h += '<div class="diff-grid">'
      + '<div class="diff-cell"><small>카드 성급</small><b>★' + d.star + '</b></div>'
      + '<div class="diff-cell"><small>강화</small><b>+' + d.enh + '</b></div>'
      + '<div class="diff-cell"><small>훈련</small><b>LV ' + d.train + '</b></div>'
      + '<div class="diff-cell wide"><small>AI 선발 평균 OVR</small><b>' + fmt1(d.avg) + ' <i>(' + fmtAb(d.min) + '~' + fmtAb(d.max) + ')</i></b></div>'
      + '<div class="diff-cell wide"><small>AI 팀 전력 (선발 평균 + 세트덱 15)</small><b>' + fmt1(d.powerAvg) + ' <i>(' + fmtAb(d.powerMin) + '~' + fmtAb(d.powerMax) + ')</i></b></div>'
      + '</div>';
    if (nx) h += '<p class="hint">다음 랭크 <b>' + esc(nx.rankInfo.name) + '</b> — ★' + nx.star + ' · 강화 +' + nx.enh + ' · 훈련 LV ' + nx.train + ' · AI 선발 평균 OVR ' + fmt1(nx.avg) + ' (' + fmtAb(nx.min) + '~' + fmtAb(nx.max) + ') · ' + nx.rankInfo.games + '경기</p>';
    h += '<p class="hint">AI 선발 평균 OVR = AI 팀 잠재 평균 × ' + AI_POT_MULT + ' × 성급 계수(★1 0.70 → ★5 1.00) + 강화×' + AI_ENH_OVR + ' + 훈련×' + AI_TRAIN_OVR + '. 랭크가 높을수록 성급 · 강화 · 훈련 · OVR이 함께 오릅니다.</p></section>';
    return h;
  }

  function rankHelpHTML() {
    var h = '<div class="help-rank">';
    h += '<p class="help-rank-lead">리그 랭크 <b>24단계</b>(루키 3리그 → 월드챔피언십 1리그)를 한눈에 보는 사다리입니다. <b>우승하면 다음 랭크로 승격</b>, 우승 외에는 같은 랭크 유지(강등 없음). 현재·다음 랭크의 AI 난이도도 함께 확인하세요.</p>';
    h += rankLadderHTML();
    h += aiDifficultyHTML();
    h += '</div>';
    return h;
  }

  // v1.2.2: 리그 화면 서브 탭 — 💠 팀순위 / 📊 기록 / 📅 일정 / 🏟 경기 진행
  var LEAGUE_TABS = [
    { key: 'standings', ico: '💠', name: '팀순위' },
    { key: 'stats', ico: '📊', name: '기록' },
    { key: 'schedule', ico: '📅', name: '일정' },
    { key: 'play', ico: '🏟', name: '경기 진행' }
  ];
  function leagueTabKey() {
    var k = ui.leagueTab;
    for (var i = 0; i < LEAGUE_TABS.length; i++) if (LEAGUE_TABS[i].key === k) return k;
    return 'standings';
  }
  function leagueTabsHTML() {
    var cur = leagueTabKey();
    var h = '<div class="lg-tabs" role="tablist" aria-label="리그 화면 탭">';
    for (var i = 0; i < LEAGUE_TABS.length; i++) {
      var t = LEAGUE_TABS[i];
      h += '<button type="button" role="tab" class="lg-tab' + (t.key === cur ? ' on' : '') + '" data-act="league-tab" data-tab="' + t.key + '" aria-selected="' + (t.key === cur ? 'true' : 'false') + '">'
        + '<span class="lgi" aria-hidden="true">' + t.ico + '</span><span>' + t.name + '</span></button>';
    }
    h += '</div>';
    return h;
  }

  // 💠 팀순위 탭 — 순위표 + 포스트시즌 대진 브래킷
  function leagueStandingsTabHTML(st, myRow) {
    var i;
    var h = '';
    h += '<section class="panel"><div class="sec-head"><h2>리그 순위</h2><span class="sec-sub">승률 → 승수 → 득실차</span></div>';
    h += '<div class="table-wrap"><table class="standings"><thead><tr><th>#</th><th class="tl">팀</th><th>경기</th><th>승</th><th>패</th><th>승률</th><th>득점</th><th>실점</th><th>득실</th></tr></thead><tbody>';
    for (i = 0; i < st.length; i++) h += standingRowHTML(st[i]);
    h += '</tbody></table></div><p class="hint">득점·실점은 경기당 평균입니다. 승률 → 승수 → 득실차 순으로 순위를 정합니다.</p></section>';
    if (save.league.po) h += poBracketHTML(save.league.po);
    if (save.league.done) {
      h += '<div class="btn-row"><button type="button" class="btn btn-ghost btn-lg" data-act="season-detail">🏆 시상 결과 보기</button>'
        + '<button type="button" class="btn btn-primary btn-lg" data-act="new-season">새 시즌 시작 →</button></div>';
    }
    return h;
  }

  // 📊 기록 탭 — 팀 기록 · 내 팀 선수 기록(myStats) · 하이라이트
  function leagueStatsTabHTML(st) {
    var i, h = '';
    // --- 팀 기록: 경기당 평균 득점·실점·득실 (경기당 득실 내림차순)
    var rows = st.slice();
    rows.sort(function (a, b) {
      var ad = a.gp ? (a.pf - a.pa) / a.gp : -999, bd = b.gp ? (b.pf - b.pa) / b.gp : -999;
      if (bd !== ad) return bd - ad;
      if (b.pfAvg !== a.pfAvg) return b.pfAvg - a.pfAvg;
      return a.rank - b.rank;
    });
    h += '<section class="panel"><div class="sec-head"><h2>팀 기록</h2><span class="sec-sub">경기당 평균 · 득실 내림차순</span></div>';
    h += '<div class="table-wrap"><table class="standings stat-table"><thead><tr><th>#</th><th class="tl">팀</th><th>경기</th><th>득점</th><th>실점</th><th>득실</th></tr></thead><tbody>';
    for (i = 0; i < rows.length; i++) {
      var r = rows[i];
      var t = teamByCode(r.code);
      var pdg = r.gp ? (r.pf - r.pa) / r.gp : null;
      h += '<tr class="' + (r.code === save.teamCode ? 'my-row' : '') + '">'
        + '<td class="rk">' + (i + 1) + '</td>'
        + '<td class="tl team-cell"><i class="tdot" style="background:' + esc(t ? t.color : '#888') + '"></i>' + esc(r.short) + '</td>'
        + '<td>' + r.gp + '</td>'
        + '<td>' + (r.gp ? fmt1(r.pfAvg) : '-') + '</td>'
        + '<td>' + (r.gp ? fmt1(r.paAvg) : '-') + '</td>'
        + '<td class="' + (pdg > 0 ? 'up' : (pdg < 0 ? 'down' : '')) + '">' + (pdg === null ? '-' : fmtSign(pdg)) + '</td>'
        + '</tr>';
    }
    h += '</tbody></table></div><p class="hint">득점 = 경기당 평균 득점 · 실점 = 경기당 평균 실점 · 득실 = 경기당 득실차(득점 − 실점).</p></section>';

    // --- 내 팀 선수 기록: 이번 시즌 내 팀 경기 박스스코어 누적 (save.league.myStats)
    var stats = (save.league.myStats instanceof Array) ? save.league.myStats : [];
    var played = stats.slice();
    played.sort(function (a, b) {
      var aa = a.gp ? a.pts / a.gp : 0, bb = b.gp ? b.pts / b.gp : 0;
      if (bb !== aa) return bb - aa;
      return (b.pts || 0) - (a.pts || 0);
    });
    var gpSum = 0;
    for (i = 0; i < played.length; i++) if (played[i].gp > (gpSum || 0)) gpSum = played[i].gp;
    h += '<section class="panel"><div class="sec-head"><h2>내 팀 선수 기록</h2><span class="sec-sub">이번 시즌 누적 · ' + played.length + '명</span></div>';
    if (!played.length) {
      h += '<div class="notice">아직 기록된 내 팀 경기가 없습니다. <b>🏟 경기 진행</b> 탭에서 경기를 치르면 그 경기 박스스코어부터 선수별 기록이 쌓입니다.</div>';
    } else {
      h += '<div class="table-wrap"><table class="standings stat-table"><thead><tr>'
        + '<th rowspan="2" class="tl">선수</th><th rowspan="2">경기</th><th colspan="3">누적</th><th colspan="3">경기당 평균</th></tr>'
        + '<tr><th>득점</th><th>리바</th><th>어시</th><th>득점</th><th>리바</th><th>어시</th></tr></thead><tbody>';
      for (i = 0; i < played.length; i++) {
        var e = played[i], gp = e.gp || 0;
        h += '<tr>'
          + '<td class="tl pname">' + (e.pos ? '<span class="poschip pos-' + e.pos + '">' + e.pos + '</span>' : '') + esc(e.name) + '</td>'
          + '<td>' + gp + '</td>'
          + '<td><b>' + fmtAb(e.pts) + '</b></td><td>' + fmtAb(e.reb) + '</td><td>' + fmtAb(e.ast) + '</td>'
          + '<td><b>' + (gp ? fmt1(e.pts / gp) : '-') + '</b></td><td>' + (gp ? fmt1(e.reb / gp) : '-') + '</td><td>' + (gp ? fmt1(e.ast / gp) : '-') + '</td>'
          + '</tr>';
      }
      h += '</tbody></table></div>';
      h += '<p class="hint">이번 시즌 내 팀 경기 박스스코어 합계(득점 · 리바운드 · 어시스트)와 경기당 평균 · 출전 경기 수입니다. 스틸 · 블록은 박스스코어에 기록되지 않아 표시하지 않습니다. 새 시즌이 시작되면 초기화됩니다.</p>';
    }
    h += '</section>';

    // --- 하이라이트: 팀 한 경기 최다 득점(정규리그 results) · 선수 한 경기 최다 득점(myStats)
    var teamHi = null, res = save.league.results || [];
    for (var rr = 0; rr < res.length; rr++) {
      for (var gg = 0; gg < res[rr].length; gg++) {
        var x = res[rr][gg];
        if (x.h !== save.teamCode && x.a !== save.teamCode) continue;
        var homeG = x.h === save.teamCode;
        var usG = homeG ? x.hs : x.as, themG = homeG ? x.as : x.hs, oppG = homeG ? x.a : x.h;
        if (!teamHi || usG > teamHi.pts) teamHi = { pts: usG, them: themG, opp: oppG, round: rr + 1, home: homeG };
      }
    }
    var hiP = null;
    for (i = 0; i < stats.length; i++) if ((stats[i].hiPts || 0) > (hiP ? hiP.hiPts : 0)) hiP = stats[i];
    if (teamHi || (hiP && hiP.hiPts > 0)) {
      h += '<section class="panel"><div class="sec-head"><h2>🔥 하이라이트</h2><span class="sec-sub">이번 시즌 최다 득점</span></div><div class="hl-list">';
      if (teamHi) {
        h += '<div class="hl-row"><span class="hl-ico">💥</span><span>팀 한 경기 최다 득점 <b>' + teamHi.pts + '점</b> <small>· 라운드 ' + teamHi.round + ' · ' + (teamHi.home ? '홈' : '원정') + ' vs ' + esc(teamShort(teamHi.opp)) + ' (' + teamHi.pts + '-' + teamHi.them + ')</small></span></div>';
      }
      if (hiP && hiP.hiPts > 0) {
        h += '<div class="hl-row"><span class="hl-ico">⭐</span><span>선수 한 경기 최다 득점 <b>' + esc(hiP.name) + ' ' + fmtAb(hiP.hiPts) + '점</b> <small>· ' + esc(hiP.hiPtsGame || '') + '</small></span></div>';
      }
      h += '</div></section>';
    }
    return h;
  }

  // 📅 일정 탭 — 포스트시즌 일정(있을 때) + 정규리그 전체 라운드 일정/결과
  function poSchedGameRowHTML(se, g, mineCode, nx) {
    var gm = se.games[g - 1];
    if (gm) {
      var hw = gm.hs > gm.as;
      var isMineG = (gm.h === mineCode || gm.a === mineCode);
      return '<div class="og-row' + (isMineG ? ' mine' : '') + '">'
        + '<span class="og-team' + (hw ? ' w' : '') + '">' + esc(teamShort(gm.h)) + '</span>'
        + '<span class="og-score"><b class="' + (hw ? 'w' : '') + '">' + gm.hs + '</b> : <b class="' + (!hw ? 'w' : '') + '">' + gm.as + '</b>' + (gm.ot ? ' <small>OT</small>' : '') + '</span>'
        + '<span class="og-team r' + (!hw ? ' w' : '') + '">' + esc(teamShort(gm.a)) + '</span>'
        + '</div>';
    }
    var homeHigh = (g % 2 === 1);
    var hc = homeHigh ? se.high : se.low, ac = homeHigh ? se.low : se.high;
    var isMineN = (hc === mineCode || ac === mineCode);
    var isNext = !!(nx && nx.series === se && nx.gameNo === g);
    return '<div class="og-row sched' + (isMineN ? ' mine' : '') + (isNext ? ' next' : '') + '">'
      + '<span class="og-team">' + esc(teamShort(hc)) + '</span>'
      + '<span class="og-score sched">' + g + '차전' + (isNext ? ' · 다음 경기' : '') + '</span>'
      + '<span class="og-team r">' + esc(teamShort(ac)) + '</span>'
      + '</div>';
  }
  function poScheduleHTML(po, only, mineCode) {
    if (!po) return '';
    poPopulateFinal(po);
    var nx = poPhase() ? poNextFixture() : null;
    var h = '<section class="panel po-panel po-sched"><div class="sec-head"><h2>🏆 포스트시즌 일정</h2><span class="sec-sub">4강 3판 2선 · 결승 5판 3선</span></div>';
    var shown = 0;
    for (var r = 0; r < po.rounds.length; r++) {
      var rnd = po.rounds[r];
      for (var s = 0; s < rnd.series.length; s++) {
        var se = rnd.series[s];
        var hasMine = (se.high === mineCode || se.low === mineCode);
        if (only && !hasMine) continue;
        shown++;
        var hiT = se.high ? teamShort(se.high) : null, loT = se.low ? teamShort(se.low) : null;
        h += '<div class="po-sched-series' + (se.winner ? ' done' : '') + '">';
        h += '<div class="pss-head"><span class="pss-name">' + esc(se.name) + '</span>'
          + '<span class="pss-teams">' + (hiT ? esc(hiT) : '4강 승자') + ' <b>' + se.winsH + '</b> : <b>' + se.winsL + '</b> ' + (loT ? esc(loT) : '4강 승자') + '</span>'
          + (se.winner ? '<span class="pss-win">' + esc(teamShort(se.winner)) + ' 승</span>' : '')
          + '</div>';
        if (!se.high || !se.low) {
          h += '<p class="hint">4강 결과 후 대진이 확정됩니다. (' + se.bestOf + '판 ' + poSeriesNeed(se.bestOf) + '선)</p></div>';
          continue;
        }
        h += '<div class="other-games">';
        var maxG = se.winner ? se.games.length : se.bestOf;
        for (var g = 1; g <= maxG; g++) h += poSchedGameRowHTML(se, g, mineCode, nx);
        h += '</div></div>';
      }
    }
    if (!shown) h += '<p class="hint">내 팀의 포스트시즌 일정이 없습니다.</p>';
    h += '</section>';
    return h;
  }
  function schedGameRowHTML(g, mine) {
    var hw = g.hs > g.as;
    return '<div class="og-row' + (mine ? ' mine' : '') + '">'
      + '<span class="og-team' + (hw ? ' w' : '') + '">' + esc(teamShort(g.h)) + '</span>'
      + '<span class="og-score"><b class="' + (hw ? 'w' : '') + '">' + g.hs + '</b> : <b class="' + (!hw ? 'w' : '') + '">' + g.as + '</b>' + (g.ot ? ' <small>OT</small>' : '') + '</span>'
      + '<span class="og-team r' + (!hw ? ' w' : '') + '">' + esc(teamShort(g.a)) + '</span>'
      + '</div>';
  }
  function schedUpcomingRowHTML(g, mine) {
    return '<div class="og-row sched' + (mine ? ' mine' : '') + '">'
      + '<span class="og-team">' + esc(teamShort(g.h)) + '</span>'
      + '<span class="og-score sched">vs</span>'
      + '<span class="og-team r">' + esc(teamShort(g.a)) + '</span>'
      + '</div>';
  }
  function leagueScheduleTabHTML() {
    var round = save.league.round, total = seasonTotal(), i, j;
    var mineCode = save.teamCode;
    var only = !!ui.leagueMineOnly;
    var res = save.league.results || [];
    var h = '';
    h += '<div class="sched-tools"><div class="chiprow"><button type="button" class="chip' + (only ? ' on' : '') + '" data-act="league-mine-toggle" aria-pressed="' + (only ? 'true' : 'false') + '">🏀 내 팀 경기만</button></div>'
      + '<span class="sched-legend">왼쪽 = 홈 팀</span></div>';

    if (save.league.po) h += poScheduleHTML(save.league.po, only, mineCode);

    if (only) {
      // 내 팀 경기만 — 라운드별 한 줄
      h += '<section class="panel"><div class="sec-head"><h2>정규리그 일정 · 결과</h2><span class="sec-sub">내 팀 경기만 · ' + total + '라운드</span></div><div class="sched-mine-list">';
      for (i = 0; i < total; i++) {
        var gamesM = SCHEDULE[i] || [];
        var myG = null, myIdx = -1;
        for (j = 0; j < gamesM.length; j++) if (gamesM[j].h === mineCode || gamesM[j].a === mineCode) { myG = gamesM[j]; myIdx = j; }
        if (!myG) continue;
        var isNextM = (i === round && !save.league.done);
        var rres = res[i] ? res[i][myIdx] : null;
        var homeM = myG.h === mineCode, oppM = homeM ? myG.a : myG.h;
        var wonM = rres ? (homeM ? rres.hs > rres.as : rres.as > rres.hs) : null;
        h += '<div class="sched-mrow' + (isNextM ? ' next' : '') + (rres ? (wonM ? ' w' : ' l') : '') + '">'
          + '<span class="smr-round">R' + (i + 1) + '</span>'
          + (rres ? '<span class="smr-res">' + (wonM ? '승' : '패') + '</span>' : '<span class="smr-res pend">' + (isNextM ? '다음' : '예정') + '</span>')
          + '<span class="smr-opp">' + (homeM ? '홈' : '원정') + ' vs ' + esc(teamShort(oppM)) + '</span>'
          + (rres ? '<span class="smr-score">' + (homeM ? rres.hs + ' : ' + rres.as : rres.as + ' : ' + rres.hs) + (rres.ot ? ' <small>OT</small>' : '') + '</span>' : '<span class="smr-score dim">—</span>')
          + '</div>';
      }
      h += '</div><p class="hint">R = 라운드 번호 · <b>다음</b> = 다음에 치를 라운드 · 점수는 내 팀 : 상대 순입니다.</p></section>';
      return h;
    }

    h += '<section class="panel"><div class="sec-head"><h2>정규리그 일정 · 결과</h2><span class="sec-sub">' + total + '라운드 · 라운드당 5경기</span></div><div class="sched-rounds">';
    for (i = 0; i < total; i++) {
      var doneR = !!res[i];
      var isNextR = (i === round && !save.league.done);
      var gamesR = doneR ? res[i] : (SCHEDULE[i] || []);
      h += '<div class="sched-round' + (doneR ? ' done' : '') + (isNextR ? ' next' : '') + '">'
        + '<div class="sr-head"><span class="sr-title">라운드 ' + (i + 1) + '</span>'
        + (doneR ? '<span class="sr-state ok">결과</span>' : (isNextR ? '<span class="sr-state now">다음 라운드</span>' : '<span class="sr-state">예정</span>'))
        + '</div><div class="other-games">';
      for (j = 0; j < gamesR.length; j++) {
        var gg = gamesR[j];
        var isMineG = (gg.h === mineCode || gg.a === mineCode);
        h += doneR ? schedGameRowHTML(gg, isMineG) : schedUpcomingRowHTML(gg, isMineG);
      }
      h += '</div></div>';
    }
    h += '</div><p class="hint">위쪽이 1라운드부터 순서대로입니다. <b>다음 라운드</b>는 강조 표시되고, 왼쪽 팀이 홈 팀입니다.</p></section>';
    return h;
  }

  // 🏟 경기 진행 탭 — 다음 경기 패널(정규리그 · 포스트시즌) · 진행 버튼 · 최근 경기
  function leaguePlayTabHTML(st, myRow) {
    var i, h = '';
    if (save.league.done) {
      var ch = teamByCode(save.league.champion);
      var mine = save.league.champion === save.teamCode;
      var pr = save.league.prize || {};
      var playedRank = rankOf(pr.rankBefore !== undefined ? pr.rankBefore : curRank());
      h += '<section class="panel champion-panel' + (mine ? ' mine' : '') + '">'
        + '<div class="champ-trophy">🏆</div>'
        + '<h2 class="champ-title">시즌 ' + save.seasonNo + ' ' + esc(playedRank.name) + ' 우승 — ' + esc(ch ? ch.name : '') + '</h2>'
        + '<p class="champ-sub">' + (mine ? '🎉 우리 팀이 우승했습니다! 감독 ' + esc(save.manager) + '의 지도력!' : '우리 팀 최종 ' + myRow.rank + '위 (' + myRow.w + '승 ' + myRow.l + '패)') + (pr.po ? '<br>🏆 ' + esc(pr.po.label) : '') + (pr.promoted ? '<br>⬆️ 승격! <b>' + esc(curRankInfo().name) + '</b>로 올라갔습니다.' : '') + '</p>'
        + ((save.res.fiveStarTicket || 0) > 0 && pr.fiveStarTicket ? '<button type="button" class="btn btn-gold btn-lg btn-block mt8" data-act="use-five-star">⭐ 5성 선수 선택 →</button>' : '')
        + '<div class="btn-row"><button type="button" class="btn btn-ghost btn-lg" data-act="season-detail">시상 결과 보기</button>'
        + '<button type="button" class="btn btn-primary btn-lg" data-act="new-season">새 시즌 시작 →</button></div>'
        + '</section>';
    } else {
      var nx = nextFixture();
      var px = poPhase() ? poNextFixture() : null;
      if (px) {
        // v1.2.0.6: 포스트시즌 다음 경기
        var pL = lineup();
        var pOpp = teamByCode(px.opp);
        var pOppPow = teamPowerFor(px.opp);
        var pMyPow = r1(pL.power + pL.benchBonus);
        var pDiff = r1(pMyPow - pOppPow);
        var pWp = winProb(pMyPow, pOppPow, px.home);
        h += '<section class="panel next-panel po">'
          + '<div class="sec-head"><h2>🏆 포스트시즌 ' + esc(px.roundName) + ' ' + px.gameNo + '차전 · vs ' + esc(pOpp.name) + ' (시리즈 ' + px.myWins + '-' + px.oppWins + ')</h2><span class="sec-sub">' + (px.home ? '🏠 홈' : '✈️ 원정') + '</span></div>'
          + '<div class="vs-row">'
          + '<div class="vs-side me"><small>' + esc(teamShort(save.teamCode)) + '</small><b>내 팀</b><span>전력 ' + fmtAb(pMyPow) + '</span></div>'
          + '<div class="vs-mid"><span class="vs-vs">VS</span></div>'
          + '<div class="vs-side opp"><small>' + esc(pOpp.short) + '</small><b>' + esc(pOpp.name) + '</b><span>전력 ' + fmtAb(pOppPow) + '</span></div>'
          + '</div>'
          + '<div class="vs-info"><span>시리즈 <b>' + px.myWins + '-' + px.oppWins + '</b></span><span>전력 차 <b class="' + (pDiff >= 0 ? 'up' : 'down') + '">' + fmtSign(pDiff) + '</b></span><span>예상 승률 <b>' + Math.round(pWp * 100) + '%</b></span></div>'
          + '<div class="setdeck-line">🃏 ' + esc(setDeckText(pL)) + ' <small>· 선발 평균 OVR ' + fmt1(pL.ovrAvg) + ' + 세트덱 ' + pL.set.bonus + ' = 전력 ' + fmtAb(pL.power) + '</small></div>'
          + '<button type="button" class="btn btn-ghost btn-sm btn-block" data-act="tab" data-tab="lineup">👥 라인업 편성</button>'
          + '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="play-round" data-mode="game">다음 경기 진행</button></div>'
          + '<p class="hint center">' + esc(px.roundName) + ' ' + px.bestOf + '판 ' + px.need + '선 — ' + px.need + '승 시 ' + (px.roundKey === 'final' ? '포스트시즌 우승!' : '결승 진출') + '</p>'
          + '</section>';
      } else if (nx) {
        var L = lineup();
        var opp = teamByCode(nx.opp);
        var oppPow = teamPowerFor(nx.opp);
        var myPowL = r1(L.power + L.benchBonus);
        var d = r1(myPowL - oppPow);
        var wp = winProb(myPowL, oppPow, nx.home);
        h += '<section class="panel next-panel">'
          + '<div class="sec-head"><h2>라운드 ' + nx.round + ' · 다음 경기</h2><span class="sec-sub">' + (nx.home ? '🏠 홈' : '✈️ 원정') + '</span></div>'
          + '<div class="vs-row">'
          + '<div class="vs-side me"><small>' + esc(teamShort(save.teamCode)) + '</small><b>내 팀</b><span>전력 ' + fmtAb(myPowL) + '</span></div>'
          + '<div class="vs-mid"><span class="vs-vs">VS</span></div>'
          + '<div class="vs-side opp"><small>' + esc(opp.short) + '</small><b>' + esc(opp.name) + '</b><span>전력 ' + fmtAb(oppPow) + '</span></div>'
          + '</div>'
          + '<div class="vs-info"><span>전력 차 <b class="' + (d >= 0 ? 'up' : 'down') + '">' + fmtSign(d) + '</b></span><span>예상 승률 <b>' + Math.round(wp * 100) + '%</b></span></div>'
          + '<div class="setdeck-line">🃏 ' + esc(setDeckText(L)) + ' <small>· 선발 평균 OVR ' + fmt1(L.ovrAvg) + ' + 세트덱 ' + L.set.bonus + ' = 전력 ' + fmtAb(L.power) + '</small></div>'
          + '<button type="button" class="btn btn-ghost btn-sm btn-block" data-act="tab" data-tab="lineup">👥 라인업 편성</button>'
          + '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg" data-act="play-round" data-mode="game">다음 경기 진행</button>'
          + '<button type="button" class="btn btn-outline btn-lg" data-act="play-round" data-mode="round">라운드 진행 (5경기)</button></div>'
          + '</section>';
      } else if (poPhase()) {
        h += '<section class="panel next-panel"><div class="sec-head"><h2>🏆 포스트시즌 진행 중</h2><span class="sec-sub">' + esc(poStageLabel(save.league.po)) + '</span></div>'
          + '<p class="hint">내 팀의 포스트시즌 경기가 끝났거나 대진이 남아 있습니다. 남은 시리즈는 자동으로 진행됩니다.</p>'
          + '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="play-round" data-mode="game">남은 포스트시즌 진행 →</button></div></section>';
      } else {
        h += '<div class="notice">다음 경기가 없습니다. <b>📅 일정</b> 탭에서 전체 일정을 확인하세요.</div>';
      }
    }
    var log = save.league.myLog.slice(-5).reverse();
    if (log.length) {
      h += '<section class="panel"><div class="sec-head"><h2>최근 경기</h2><span class="sec-sub">최근 ' + log.length + '경기</span></div><div class="recent-list">';
      for (i = 0; i < log.length; i++) h += recentRowHTML(log[i]);
      h += '</div></section>';
    }
    return h;
  }

  function leagueHTML() {
    var st = computeStandings();
    var myRow = st[0], i;
    for (i = 0; i < st.length; i++) if (st[i].code === save.teamCode) myRow = st[i];
    var round = save.league.round;
    var total = seasonTotal();
    var poNow = poPhase() ? save.league.po : null;
    var tab = leagueTabKey();
    var h = '';
    h += '<section class="page-head"><div class="page-head-row"><h1>리그 <span class="rank-badge sm">' + esc(curRankInfo().name) + '</span></h1>'
      + '<button type="button" class="btn btn-ghost btn-sm rank-help-btn" data-act="open-rank-info">🏆 리그 랭크 안내</button></div>'
      + '<p class="page-sub">시즌 ' + save.seasonNo + (poNow ? ' 🏆 포스트시즌 · <b>' + esc(poStageLabel(poNow)) + '</b>' : ' 정규리그 · <b>' + round + ' / ' + total + '</b> 라운드') + ' · 내 팀 <b>' + myRow.rank + '위</b> (' + myRow.w + '승 ' + myRow.l + '패)</p></section>';
    h += '<div class="gauge lg-gauge"><span class="gauge-fill" style="width:' + Math.round(Math.min(1, round / total) * 100) + '%"></span></div>';
    h += leagueTabsHTML();
    if (tab === 'stats') h += leagueStatsTabHTML(st, myRow);
    else if (tab === 'schedule') h += leagueScheduleTabHTML();
    else if (tab === 'play') h += leaguePlayTabHTML(st, myRow);
    else h += leagueStandingsTabHTML(st, myRow);
    return h;
  }

  /* ---------------------------------------------------------------
     20. 이벤트 화면
     --------------------------------------------------------------- */
  // v1.2.0: 이벤트 탭 안의 🎫 패스 섹션 (하단 탭은 늘리지 않음)
  function passCardHTML(kind) {
    var st = passState(kind), def = st.def;
    var h = '<div class="pass-card pass-' + kind + (st.active ? ' active' : '') + '">';
    h += '<div class="pc-head"><span class="pc-ico">' + def.ico + '</span><span class="pc-name">' + def.name + '</span><span class="pc-days">' + def.days + '일</span></div>';
    h += '<p class="pc-desc">' + esc(def.desc) + '<br><small>' + esc(def.dailySummary) + '</small></p>';
    if (st.active) {
      h += '<div class="pc-state"><span class="pc-left">⏳ 남은 기간 <b>D-' + st.daysLeft + '</b></span>'
        + '<span class="pc-today' + (st.canClaim ? ' ready' : '') + '">' + (st.doneAll ? '✅ 완주' : (st.canClaim ? '🎁 오늘 보상 가능' : '오늘 수령 완료 ✓')) + '</span></div>';
      h += '<div class="gauge pc-gauge"><span class="gauge-fill full" style="width:' + Math.round(st.claimed / def.days * 100) + '%"></span></div>';
      h += '<p class="hint pc-prog">일일 보상 수령 <b>' + st.claimed + '</b> / ' + def.days + '일'
        + (st.claimed < def.days ? ' · 다음 ' + (st.claimed + 1) + '일차: ' + esc(passRewardText(def.daily[st.claimed])) : ' · 전체 완주!') + '</p>';
      if (st.canClaim) h += '<button type="button" class="btn btn-gold btn-lg btn-block" data-act="pass-claim" data-kind="' + kind + '">🎁 오늘의 보상 받기 (' + (st.claimed + 1) + '일차)</button>';
      else if (st.doneAll) h += '<div class="notice ok">이번 패스의 일일 보상을 모두 받았습니다.</div>';
      else h += '<button type="button" class="btn btn-ghost btn-lg btn-block" disabled>오늘 보상 수령 완료 — 내일 다시</button>';
    } else {
      h += '<div class="pc-state"><span class="pc-left dim">' + (st.expiresAt ? '기간 만료 · 재구매 가능' : '구매 가능') + '</span><span class="pc-today">가격 ₩ ' + fmtCash(def.cost) + '</span></div>';
      h += '<p class="hint pc-prog">구매 즉시: <b>' + esc(def.immediateText) + '</b></p>';
      h += '<button type="button" class="btn btn-primary btn-lg btn-block" data-act="pass-buy" data-kind="' + kind + '">🎫 ' + def.name + ' 구매 <small>₩ ' + fmtCash(def.cost) + '</small></button>';
    }
    h += '</div>';
    return h;
  }
  function passSectionHTML() {
    var h = '<section class="panel pass-panel" id="passSection">';
    h += '<div class="sec-head"><h2>🎫 패스 <span class="pill">주간 · 월간</span></h2><span class="sec-sub">게임 자금으로 구매 · 매일 1회 보상</span></div>';
    h += '<p class="hint">현재 보유 자금 <b>₩ ' + fmtCash(save.res.cash) + '</b> · 실제 날짜 기준(만료 시각 저장)으로 남은 일수(D-N)와 오늘 수령 여부를 표시합니다. 기간이 끝나면 다시 구매할 수 있습니다.</p>';
    h += '<div class="pass-grid">' + passCardHTML('weekly') + passCardHTML('monthly') + '</div>';
    h += '</section>';
    return h;
  }

  function eventHTML() {
    var team = teamByCode(save.teamCode);
    var h = '';
    h += '<section class="page-head"><h1>이벤트</h1><p class="page-sub">새해 이벤트 · 출석체크 · 가이드 미션 · 패스 · 시즌 보상 · 보유 티켓</p></section>';

    // ---- v1.2.1: 별도 화면 진입 배너 (🎆 새해 이벤트 · 📅 출석체크 · 🎫 패스)
    var nyE = newyearState();
    h += '<section class="ny-banner' + (nyE.claimed ? ' claimed' : '') + '"><div class="nyb-sky" aria-hidden="true"><i></i><i></i><i></i></div>'
      + '<span class="nyb-kicker">🎆 2026.12.28 ~ 2027.01.07 · 별도 화면</span>'
      + '<h2 class="nyb-title">2027 새해맞이 이벤트</h2>'
      + '<p class="nyb-desc">' + (nyE.claimed ? '✅ 참여 보상을 받았습니다' : (nyE.active ? '참여하고 <b>포인트 20,270 · ₩2,027만 · 💠 큐브 ×1 · 🎟 스카우트권 ×1</b> 받기!' : '이벤트 기간(2026.12.28 ~ 2027.01.07)이 아니거나 종료되었습니다 — 화면에서 안내를 확인하세요.')) + '</p>'
      + '<button type="button" class="btn btn-gold btn-lg btn-block" data-act="open-newyear">🎆 새해 이벤트 화면 열기 →</button></section>';
    var atE = attendState();
    h += '<section class="panel attend-banner' + (atE.canClaim ? ' has' : '') + '"><div class="sec-head"><h2>📅 출석체크 <span class="pill">' + (atE.doneToday ? '오늘 출석 ✓' : 'Day ' + atE.nextDay) + '</span></h2><span class="sec-sub">연속 ' + atE.streak + '일 · 별도 화면</span></div>'
      + '<p class="hint">' + (atE.canClaim ? '오늘 출석하고 <b>Day ' + atE.nextDay + '</b> 보상(' + esc(passRewardText(ATTEND_REWARDS[atE.nextDay - 1])) + ')을 받으세요!' : '오늘 출석 완료! 내일 다시 — 7일 주기 보상판') + '</p>'
      + '<button type="button" class="btn ' + (atE.canClaim ? 'btn-gold' : 'btn-outline') + ' btn-lg btn-block" data-act="open-attend">📅 출석체크 화면 열기 →</button></section>';
    h += '<section class="panel pass-link-panel"><div class="sec-head"><h2>🎫 패스 <span class="pill">주간 · 월간</span></h2><span class="sec-sub">별도 화면</span></div>'
      + '<p class="hint">게임 자금으로 구매하고 매일 1회 보상 받기 — 현재 보유 자금 <b>₩ ' + fmtCash(save.res.cash) + '</b></p>'
      + '<button type="button" class="btn btn-outline btn-lg btn-block" data-act="open-pass">🎫 패스 화면 열기 →</button></section>';

    // ---- 가이드 미션
    var gProg = guideProgress();
    h += '<section class="panel guide-panel">';
    h += '<div class="sec-head"><h2>🎯 가이드 미션 <span class="pill">' + gProg + ' / 8</span></h2><span class="sec-sub">완료하면 [받기]로 보상 수령</span></div>';
    h += '<div class="gauge gm-gauge"><span class="gauge-fill" style="width:' + Math.round(gProg / 8 * 100) + '%"></span></div>';
    h += '<div class="mission-list">';
    for (var mi = 0; mi < GUIDE_MISSIONS.length; mi++) {
      var mm = GUIDE_MISSIONS[mi];
      var done = missionDone(mi), claimed = missionClaimed(mi);
      h += '<div class="mission-row' + (claimed ? ' claimed' : (done ? ' ready' : '')) + (mi === 7 ? ' final' : '') + '">'
        + '<span class="ms-no">' + (claimed ? '✓' : (mi + 1)) + '</span>'
        + '<span class="ms-ico">' + mm.ico + '</span>'
        + '<span class="ms-main"><b>' + esc(mm.title) + '</b><small>' + esc(mm.rewardText) + '</small></span>'
        + (claimed ? '<span class="ms-state ok">받음</span>'
          : (done ? '<button type="button" class="btn btn-primary btn-sm ms-claim" data-act="mission-claim" data-i="' + mi + '">받기</button>'
            : '<span class="ms-state">' + esc(mm.goal) + '</span>'))
        + '</div>';
    }
    h += '</div></section>';

    // ---- v1.2.1: 주간·월간 패스는 별도 화면(page)으로 이동 — 이벤트 탭에는 진입 배너만

    // ---- 보유 티켓
    h += '<section class="panel ticket-panel"><div class="sec-head"><h2>🎟 보유 티켓 · 선택권</h2></div><div class="ticket-grid">'
      + ticketCellHTML('fiveStarTicket', '⭐', '5성 선수 선택권', '루키 3리그 우승 보상 — 6인 중 1명 → 라이브 ★5', 'use-five-star')
      + ticketCellHTML('scoutTicket', '🎫', '스카우트권', '라이브 스카우트 1회 무료', 'use-scout-ticket')
      + ticketCellHTML('posPick', '🔁', '포지션 선택권', 'G/F/C 선택 → 전체 31시즌 1장', 'use-pos-pick')
      + ticketCellHTML('playerPick', '🔍', '선수 선택 영입권', '26–27 선수 5명 중 1명 → ★4', 'use-player-pick')
      + ticketCellHTML('best5Pack', '🏅', 'BEST5 선택팩', '우리 팀 역대 BEST5 1인', 'use-best5-pack')
      + '</div></section>';

    // 루키 3리그 우승 보상 — 5성 선수 선택권 (v1.1.0)
    var fsTickets = save.res.fiveStarTicket || 0;
    var legacyClaimed = save.event.openingClaimed;
    var legacyPicked = legacyClaimed && save.event.openingPick ? livePlayer(save.event.openingPick) : null;
    h += '<section class="event-hero' + (fsTickets > 0 ? '' : ' done') + '">'
      + '<span class="ev-kicker">🏆 루키 3리그 우승 보상</span>'
      + '<h2 class="ev-title">5성 선수 선택권 — 6인 중 1명</h2>'
      + '<p class="ev-desc">패리스 배스 · 루이스 킹 · 자밀 워니 · 케렘 칸터 · 아셈 마레이 · 케베 알루마<br><b>루키 3리그에서 우승</b>하면 6인 중 1명을 <b>라이브 ★5</b> 카드로 영입하는 티켓을 받습니다.</p>';
    if (fsTickets > 0) {
      h += '<div class="ev-done">⭐ 보유 중: <b>5성 선수 선택권 ×' + fsTickets + '</b></div>'
        + '<button type="button" class="btn btn-gold btn-lg btn-block mt8" data-act="use-five-star">⭐ 5성 선수 선택 →</button>';
    } else if (legacyClaimed && legacyPicked) {
      var pc = null;
      for (var i = save.roster.length - 1; i >= 0; i--) { if (save.roster[i].id === legacyPicked.id && save.roster[i].type === 'live' && save.roster[i].star === 5) { pc = save.roster[i]; break; } }
      h += '<div class="ev-done">✅ 개막 5성 선택으로 획득: <b>' + esc(legacyPicked.name) + '</b> 라이브 ★5' + (pc ? ' (OVR ' + cardCalc(pc).ovr + ')' : '') + '</div>';
      if (pc) h += '<div class="ev-mini">' + cardShellHTML(pc, cardCalc(pc), undefined, {}) + '</div>';
    } else {
      h += '<div class="ev-done dim">아직 5성 선수 선택권이 없습니다 — 루키 3리그 우승에 도전하세요!</div>';
    }
    h += '</section>';

    // 시작 영입 현황
    h += '<section class="panel"><div class="sec-head"><h2>시작 영입 현황</h2><span class="sec-sub">' + esc(team.name) + '</span></div>';
    var rows = [
      ['🤝', '외국인 선수 영입', save.event.foreignPick, '임팩트 ★4'],
      ['🇰🇷', '국내 선수 영입', save.event.domesticPick, '임팩트 ★4']
    ];
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j]; var p = r[2] ? livePlayer(r[2]) : null;
      h += '<div class="stage-done-row' + (p ? ' done' : '') + '"><span class="sdr-ico">' + r[0] + '</span><span class="sdr-main"><b>' + r[1] + '</b><small>' + (p ? esc(p.name) + ' · ' + r[3] : '아직 선택하지 않았습니다') + '</small></span><span class="sdr-state">' + (p ? '완료' : '대기') + '</span></div>';
    }
    h += '<div class="stage-done-row done"><span class="sdr-ico">🪜</span><span class="sdr-main"><b>현재 리그 랭크</b><small>' + esc(curRankInfo().name) + ' · 이번 시즌 ' + seasonTotal() + '라운드</small></span><span class="sdr-state">진행</span></div>';
    h += '</section>';

    // 준비 중
    h += '<section class="section"><div class="sec-head"><h2>다가오는 이벤트</h2></div><div class="soon-grid">';
    h += '<div class="soon-card"><span>🔥</span><b>연승 도전 이벤트</b><small>준비 중</small></div>';
    h += '<div class="soon-card"><span>🌟</span><b>올스타 투표 이벤트</b><small>준비 중</small></div>';
    h += '<div class="soon-card"><span>🗓️</span><b>시즌 한정 시그니처</b><small>준비 중</small></div>';
    h += '</div></section>';
    return h;
  }

  function ticketCellHTML(key, ico, name, desc, act) {
    var n = (save.res[key] || 0);
    return '<div class="ticket-cell' + (n > 0 ? ' has' : '') + '"><span class="tk-ico">' + ico + '</span><span class="tk-main"><b>' + name + ' <i>×' + n + '</i></b><small>' + desc + '</small></span>'
      + '<button type="button" class="btn btn-primary btn-sm" data-act="' + act + '"' + (n > 0 ? '' : ' disabled') + '>사용</button></div>';
  }

  /* ---------------------------------------------------------------
     21. 모달: 재화 / 도움말 / 확인 / 스테이지 / 결과 / 시즌
     --------------------------------------------------------------- */
  function resModalHTML() {
    var r = save.res;
    var h = '';
    h += '<div class="res-block"><h3>기본 재화</h3>'
      + '<div class="res-line"><span>포인트 P</span><b>' + fmtInt(r.pt) + ' P</b><small>훈련 레벨업(1,000 × (현재 LV+1))에 사용</small></div>'
      + '<div class="res-line"><span>자금 ₩</span><b>₩ ' + fmtInt(r.cash) + '</b><small>스카우트(뽑기)에 사용 · 표기 ' + fmtCash(r.cash) + '</small></div></div>';
    h += '<div class="res-block"><h3>훈련 카드 <small>훈련 게이지 경험치</small></h3>';
    for (var s = 1; s <= 5; s++) h += '<div class="res-line sm"><span><i class="starc s' + s + '">★' + s + '</i> 훈련 카드</span><b>' + r.tc[s] + '장</b><small>+' + fmtInt(TRAIN_CARD_EXP[s]) + ' EXP</small></div>';
    h += '</div>';
    h += '<div class="res-block"><h3>강화 카드 <small>강화 성공 확률 보정</small></h3>';
    for (var t = 1; t <= 5; t++) h += '<div class="res-line sm"><span><i class="starc s' + t + '">★' + t + '</i> 강화 카드</span><b>' + r.hc[t] + '장</b><small>+' + ENH_CARD_BONUS[t] + '%p</small></div>';
    h += '</div>';
    h += '<div class="res-block"><h3>희귀 아이템</h3>'
      + '<div class="res-line"><span>🎫 훈련 돌파권</span><b>' + (r.tbreak || 0) + '장</b><small>최대 훈련 레벨 +5</small></div>'
      + '<div class="res-line"><span>💎 한계 돌파 카드</span><b>' + (r.limitCard || 0) + '장</b><small>한계 돌파 경험치 +' + fmtInt(LIMIT_CARD_EXP) + '</small></div>'
      + '<div class="res-line"><span>🔄 훈련 재분배권</span><b>' + (r.reroll || 0) + '장</b><small>훈련 능력치 무작위 재분배</small></div>'
      + '<div class="res-line"><span>🎫 스카우트권</span><b>' + (r.scoutTicket || 0) + '장</b><small>라이브 스카우트 1회 무료</small></div>'
      + '<div class="res-line"><span>🔁 포지션 선택권</span><b>' + (r.posPick || 0) + '장</b><small>G/F/C 선택 → 전체 31시즌에서 1장</small></div>'
      + '<div class="res-line"><span>🔍 선수 선택 영입권</span><b>' + (r.playerPick || 0) + '장</b><small>2026–27 선수 5명 중 1명 → 라이브 ★4</small></div>'
      + '<div class="res-line"><span>🏅 BEST5 선택팩</span><b>' + (r.best5Pack || 0) + '장</b><small>그 팀 역대 BEST5 수상자 1인 → BEST5 ★5</small></div>'
      + '<div class="res-line"><span>⭐ 5성 선수 선택권</span><b>' + (r.fiveStarTicket || 0) + '장</b><small>루키 3리그 우승 보상 — 6인 중 1명 → 라이브 ★5</small></div>'
      + '</div>';
    h += '<div class="res-block"><h3>💠 홀로그램 큐브 · 🃏 조커 카드</h3>'
      + '<div class="res-line"><span>💠 홀로그램 큐브</span><b>' + fmtInt(cubeCount()) + '개</b><small>BEST5 영입 재료 — 주간 패스 7일차 ×1 · 월간 패스 7·14·21·28일차 ×1 · 30일차 ×2 · 상점</small></div>';
    for (var js = 1; js <= 5; js++) h += '<div class="res-line sm"><span><i class="starc s' + js + '">★' + js + '</i> 조커 카드</span><b>' + (r.joker[js] || 0) + '장</b><small>OVR ? · 어떤 카드든 1장 대체 (경기 출전·라인업 불가)</small></div>';
    h += '</div>';
    h += '<div class="res-block"><h3>티켓 사용</h3><div class="ticket-use">'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="use-five-star"' + ((r.fiveStarTicket || 0) > 0 ? '' : ' disabled') + '>⭐ 5성 선수 선택권 사용</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="use-scout-ticket"' + ((r.scoutTicket || 0) > 0 ? '' : ' disabled') + '>🎫 스카우트권 사용</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="use-pos-pick"' + ((r.posPick || 0) > 0 ? '' : ' disabled') + '>🔁 포지션 선택권 사용</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="use-player-pick"' + ((r.playerPick || 0) > 0 ? '' : ' disabled') + '>🔍 선수 선택 영입권 사용</button>'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="use-best5-pack"' + ((r.best5Pack || 0) > 0 ? '' : ' disabled') + '>🏅 BEST5 선택팩 사용</button>'
      + '</div></div>';
    h += '<p class="hint">경기 승리 시 포인트 · 자금 · 훈련/강화 카드 · 가끔 희귀 아이템을 얻습니다. 패배는 절반.</p>';
    return h;
  }

  function helpHTML() {
    var h = '';
    h += '<div class="help">';
    h += '<h3>🎯 목표</h3><p>KBL 10개 구단과 <b>24단계 리그 랭크</b>(루키 3리그 → 월드챔피언십 1리그)를 치러 최고 랭크 정상을 노립니다. 시즌 <b>우승(1위)하면 다음 랭크로 승격</b>, 우승 외에는 같은 랭크 유지(강등 없음)입니다. 내 팀 전력 = <b>선발 5인 평균 OVR(소수 1자리) + 세트덱 점수</b>. 예: 선발 OVR 80+79+58+58+44 → 평균 63.8 + 세트덱 14 = 전력 77.8. 경기마다 팀 컨디션(±6)과 홈 어드밴티지(+2.5점)가 더해집니다.</p>';
    h += '<h3>👥 라인업</h3><p><b>라인업</b> 탭에서 선발 5인 — <b>가드 2 · 포워드 2 · 센터 1</b> — 을 직접 고릅니다. 자리를 누르면 그 포지션의 내 카드 목록(OVR 순)이 열리고, 다른 자리에 있던 선수를 고르면 두 자리가 서로 바뀝니다(스왑). <b>⚡ 자동 편성</b>은 포지션별 최고 OVR로 한 번에 채웁니다. 선발 카드에는 <b>선발</b> 배지가 붙고, 선택은 저장됩니다.<br><small class="dim">선수단에 그 포지션 카드가 하나도 없으면(예: 2026–27 DB는 센터 카드 없음) 그 자리만 아무 포지션이나 넣을 수 있습니다.</small></p>';
    h += '<h3>🔄 벤치 7인</h3><p><b>라인업</b> 탭의 <b>🔄 벤치 7인</b> — <b>포지션 제한 없이</b> 아무 카드나(조커 제외 · 선발 5인과 같은 카드 불가) 넣을 수 있습니다. 벤치 자리를 누르면 선발 5인을 뺀 보유 카드가 OVR 순으로 열리고, 다른 벤치 자리의 선수를 고르면 서로 바뀝니다. <b>⚡ 자동 편성</b>은 선발 5인을 포지션별 최고 OVR로 채운 뒤 남은 최고 OVR 7장으로 벤치를 채웁니다.<br><b>경기 중 교체 출전</b>: 벤치 선수는 경기마다 <b>각 6~12분</b>(선발은 28~34분 · 팀 합계 200분)을 뛰며 박스스코어에 출전 시간과 함께 득점·리바운드·어시가 기록됩니다. 출전 시간 비중만큼 기여하므로 벤치 OVR이 낮으면 기여가 자연스럽게 줄어듭니다. 경기 결과 창에 <b>「🔄 벤치 교체 출전」</b> 요약이 표시됩니다.<br><b>전력</b> = 선발 5인 평균 OVR + 세트덱 그대로이며, 경기 시뮬레이션에만 <b>벤치 보너스</b> = (벤치 평균 OVR - 30) × 0.06 × (벤치 인원 ÷ 7) (최대 약 +3.6)이 소폭 더해집니다. 리그·포스트시즌 경기 모두 같습니다.</p>';
    h += '<h3>📅 출석체크</h3><p><b>홈 · 이벤트 탭</b>의 <b>「출석체크 화면 열기」</b>로 별도 화면에서 하루 1회 출석합니다(기기 로컬 날짜 YYYY-MM-DD 기준 · 매일 00:00 초기화). 7일 주기 보상판: <b>Day1</b> P 2,000 / <b>Day2</b> 훈련 카드 2★ ×2 / <b>Day3</b> P 3,000 / <b>Day4</b> 강화 카드 2★ ×2 / <b>Day5</b> P 5,000 / <b>Day6</b> 훈련 카드 3★ ×1 / <b>Day7</b> 🎟 스카우트권 ×1. 7일을 모두 받으면 다음날 다시 Day1부터 시작하고, 어제 출석하지 않으면 연속 출석이 끊겨 오늘부터 다시 Day1입니다. 연속 출석 일수 · 누적 일수 · 오늘 출석 여부 · 다음 출석까지 남은 시간이 표시됩니다.</p>';
    h += '<h3>🎆 2027 새해맞이 이벤트</h3><p><b>2026-12-28 ~ 2027-01-07</b>(실제 날짜) 기간에 <b>홈 · 이벤트 탭</b>의 배너로 들어가는 별도 화면입니다. 기간 중 <b>1회</b> 참여 보상: <b>포인트 20,270 + 자금 ₩2,027만 + 💠 홀로그램 큐브 ×1 + 🎟 스카우트권 ×1</b>. 기간이 지나면 안내 문구만 표시됩니다. — 2027년에도 KBL 경영과 함께!</p>';
    h += '<h3>📄 서브 화면</h3><p><b>🇰🇷 국가대표 소집 · ⭐ BEST5 영입 · 🏆 영구결번 헌액 · 🎫 패스 · 📅 출석체크 · 🎆 새해 이벤트</b>는 탭과 분리된 <b>전체 화면</b>으로 열립니다. 화면 위 <b>← 뒤로</b> 버튼이나 하단 탭으로 돌아올 수 있습니다.</p>';
    h += '<h3>⚔️ 리그 화면 4개 서브 탭</h3><p><b>리그</b> 탭 맨 위의 서브 탭으로 화면을 나눴습니다(기본 <b>팀순위</b>, 고른 탭은 세션 동안 유지).<br><b>💠 팀순위</b> — 순위표(경기·승·패·승률·득점·실점·득실)와 🏆 포스트시즌 대진 브래킷.<br><b>📊 기록</b> — 팀별 경기당 평균 득점·실점·득실, 내 팀 선수 기록(이번 시즌 내 팀 경기 박스스코어 누적 · 경기당 평균 득점·리바운드·어시스트 · 출전 경기 수), 한 경기 최다 득점 하이라이트(팀·선수). 스틸·블록은 박스스코어에 없어 제외하고, 새 시즌이 시작되면 초기화됩니다.<br><b>📅 일정</b> — 전체 라운드 일정·결과(라운드별 5경기 · 점수 · 승자 · OT), 다음 라운드 강조, <b>「🏀 내 팀 경기만」</b> 토글, 🏆 포스트시즌 일정(시리즈별 결과·예정 경기).<br><b>🏟 경기 진행</b> — 다음 경기 패널(정규리그 · 포스트시즌)과 <b>「다음 경기 진행」</b> · <b>「라운드 진행 (5경기)」</b> 버튼, 최근 경기 결과, 시즌 종료 시 우승 패널·<b>「새 시즌 시작」</b>. 홈의 다음 경기 패널·버튼은 그대로입니다.</p>';
    h += '<h3>🃏 세트덱</h3><p>선발 5장의 <b>프랜차이즈(전신 구단 포함)</b>가 같으면 보너스! 카드 ★별 세트덱 포인트(★1 1 · ★2 2 · ★3 4 · ★4 6 · ★5 8)를, 선발 5인 중 같은 팀 카드가 <b>2장 이상</b>일 때 그 카드들의 포인트 합을 더합니다.<br>예: 2015–16 <b>원주동부</b> 카드와 2026–27 <b>원주 DB</b> 카드는 같은 세트덱(원주 DB)입니다. 카드에는 그 시즌 팀명이 표시됩니다.</p>';
    h += '<h3>🎴 카드 종류 8종</h3><div class="table-wrap"><table class="help-table"><thead><tr><th>종류</th><th>성급</th><th>계수</th><th>최대 훈련</th><th>강화 하락 보호</th><th>승급</th></tr></thead><tbody>'
      + '<tr><td>라이브</td><td>★1~5</td><td>×1.00</td><td>2/4/6/8/10 (+돌파 5)</td><td>전 구간 없음</td><td>가능</td></tr>'
      + '<tr><td>시즌</td><td>★3~5<br><small>OVR 티어</small></td><td>×1.00</td><td>2/4/6/8/10 (+돌파 5)</td><td>+5까지</td><td>가능</td></tr>'
      + '<tr><td>임팩트</td><td>★4 고정</td><td>×1.04</td><td>8 (+돌파 5)</td><td>+7까지</td><td>불가</td></tr>'
      + '<tr><td>시그니처</td><td>★5 고정</td><td>×1.08</td><td>15 (+돌파로 25)</td><td>+5까지</td><td>불가</td></tr>'
      + '<tr><td>BEST5</td><td>★5 고정</td><td>×1.05</td><td>10 (+돌파 5)</td><td>+3까지</td><td>불가</td></tr>'
      + '<tr><td>올스타</td><td>★5 고정</td><td>×1.05</td><td>10 (+돌파 5)</td><td>전 구간 없음</td><td>불가</td></tr>'
      + '<tr><td>🇰🇷 국대</td><td>★5 고정</td><td>×1.05</td><td>10 (+돌파 5)</td><td>+5까지</td><td>불가</td></tr>'
      + '<tr><td>🏆 영구결번</td><td>★5 고정<br><small>영구결번 시즌</small></td><td>×1.10</td><td>10 (+돌파 5)</td><td>+5까지</td><td>불가</td></tr>'
      + '</tbody></table></div>'
      + '<p>카드 기본 능력치 = round(잠재 능력치 × ★계수[0.70/0.78/0.86/0.93/1.00] × 종류 보정). 카드 OVR = 6능력치 가중평균(득점 .30 · 3점 .15 · 패스 .15 · 리바운드 .20 · 수비 .15 · 자유투 .05) + 훈련·강화 상승분.</p>';
    h += '<h3>🎓 훈련</h3><p>훈련 카드(★1 100 / ★2 500 / ★3 2,000 / ★4 10,000 / ★5 50,000 EXP)를 최대 10장까지 넣어 게이지를 채웁니다. 가득 차면 <b>레벨업</b>: 포인트 <b>1,000 × (현재 LV + 1)</b> 소모, 6능력치에 <b>총 +3</b> 무작위 분배(0.5 단위). 실패 없음.<br>필요 경험치: LV0→1 1,000 / 1→2 2,000 / 2→3 3,000 / 3→4 4,500 / 4→5 6,000 / 5→6 8,000 / 6→7 10,000 / 7→8 12,500 / 8→9 15,000 / 9→10 18,000 …<br>최대 레벨에서 <b>훈련 돌파권</b> 1장 → 최대 레벨 +5. 최대 레벨 도달 시 <b>재분배권</b> 1장으로 훈련 능력치를 다시 무작위 분배.</p>';
    h += '<h3>⚒ 강화</h3><p>강화 카드(★1 +2%p / ★2 +4%p / ★3 +7%p / ★4 +10%p / ★5 +15%p)를 최대 10장 넣고 강화합니다. 기본 확률: +0→1 95% / +1→2 90% / +2→3 85% / +3→4 80% / +4→5 70% / +5→6 60% / +6→7 50% / +7→8 40% / +8→9 30% / +9→10 25%.<br>실패하면 다음 확률 +3%p 누적(최대 +10%p). 성공 시 강화 +1, 능력치 총 +2(0.5 단위, 잠재 능력치 가중) 상승. <b>강화 크리티컬</b> 기본 5% + 동일 선수 카드 1장당 +10%p → 성공 시 +2 강화.<br>실패 하락: 보호 구간을 넘으면 1~2단계 하락(보호 구간 아래로는 내려가지 않음). 스킬 레벨은 강화 +3·+5·+7·+9에서 +1.</p>';
    h += '<h3>🔓 한계 돌파</h3><p>최대 강화(+5)에 도달하면 같은 선수 카드 또는 <b>한계 돌파 카드</b>(2,000 EXP)로 경험치를 채워 최대 강화 +1 (최대 +10). 요구 경험치: ★1 200 / ★2 400 / ★3 1,000 / ★4 2,000 / ★5 3,000, 단 9→10 구간은 2배(★5 기준 6,000). 같은 선수 카드 재료는 그 카드의 ★ 경험치 (★1 200 … ★5 3,000).</p>';
    h += '<h3>⬆️ 승급</h3><p>라이브·시즌 카드는 <b>같은 선수 · 같은 시즌 · 같은 종류</b> 카드 2장을 합쳐 ★+1 (최대 ★5). 특수 카드(임팩트·시그니처·BEST5·올스타·국대·영구결번)는 성급 고정으로 승급 불가.</p>';
    h += '<h3>🎯 스카우트</h3><p><b>라이브</b> 1회 ₩800만 / 10회 ₩6,400만 — 종류: 라이브 90% · 임팩트 6% · 올스타 3% · 시그니처 1% (특수는 4~5성 26명 풀). 라이브 등급: ★5 3% · ★4 10% · ★3 22% · ★2 30% · ★1 35%.<br><b>시즌</b> 1회 ₩800만 / 10회 ₩6,400만 — 30개 시즌 중 무작위(균등)로 한 시즌을 뽑아 카드 지급, 등급 ★5 8% · ★4 27% · ★3 65% (OVR 티어).<br><small class="dim">v1.2.0.4·v1.2.0.5: 국대 · BEST5 스카우트는 없어졌습니다 — 🇰🇷 국대는 <b>국가대표 소집</b>, ⭐ BEST5는 <b>BEST5 영입</b>으로만 획득합니다 (선수단 상단 · 홈).</small></p>';
    h += '<h3>🇰🇷 국가대표 소집</h3><p><b>선수단 상단 · 홈</b>의 <b>「🇰🇷 국가대표 소집」</b>에서 국대 후보 ' + DATA.nationalPool.length + '명 중 1명을 고르고 <b>베이스 카드 1장</b>(그 선수의 국대가 아닌 보유 카드) + <b>P 50,000</b> + <b>₩5,000만</b> + <b>4★ 카드 1장(아무거나)</b> + <b>3★ 카드 5장(아무거나)</b>을 넣으면 베이스 카드가 <b>국대 ★5</b>(능력치 ×1.05 · 최대 훈련 10 · 강화 +5 보호 · 승급 불가)로 변신합니다. 강화 · 훈련 레벨 · 스킬은 그대로 유지됩니다. 이미 국대 카드를 가진 선수는 <b>소집 완료</b>. 국대 카드는 소집으로만 획득합니다.</p>';
    h += '<h3>⭐ BEST5 영입</h3><p><b>선수단 상단 · 홈</b>의 <b>「⭐ BEST5 영입」</b>에서 역대 베스트 5 수상자 152장(선수 + 시즌) 중 1명을 고르고 <b>베이스 카드 1장</b>(그 BEST5의 <b>선수 id + 시즌</b>이 일치하는 보유 카드) + <b>💠 홀로그램 큐브 N개</b>(그 선수 시즌 OVR 기준: 74 이하 1 · 75~79 2 · 80~84 3 · 85~89 4 · 90 이상 5개) + <b>P 30,000</b> + <b>₩5,000만</b> + <b>3★ 카드 10장(아무거나)</b>을 넣으면 베이스 카드가 <b>BEST5 ★5</b>(능력치 ×1.05 · 최대 훈련 10 · 강화 +3 보호 · 승급 불가)로 변신합니다.</p>';
    h += '<h3>🏆 영구결번 헌액</h3><p><b>선수단 상단 · 홈 · 스카우트</b>의 <b>「🏆 영구결번 헌액」</b>에서 KBL 10개 구단이 공식 지정한 <b>영구결번 선수 ' + DATA.retiredPool.length + '명</b> 중 1명을 골라 <b>P ' + fmtInt(RETIRED_COST.pt) + ' + ₩' + fmtCash(RETIRED_COST.cash) + ' + 💠 홀로그램 큐브 ' + RETIRED_COST.cube + '개</b>를 내면 <b>영구결번 ★5</b> 카드를 헌액합니다(베이스 카드 불필요 · 선수당 1장).<br>영구결번 카드는 <b>영구결번 시즌</b> · ★5 고정 · <b>능력치 ×1.10</b> · 최대 훈련 10 (+돌파 5) · <b>강화 +5까지 하락 없음</b> · 승급 불가 · <b>세트덱 포인트 8</b>(그 구단 프랜차이즈로 합산)이며, 카드에 <b>#등번호 · 헌액 연도 · 영구결번</b>이 표시됩니다. 영구결번 카드는 강화·한계 돌파의 동일 선수 재료로 쓰이지 않습니다.<br><small class="dim">수록 (' + esc(DATA.retiredPool.map(function (e) { return e.name + '(' + e.teamName + ' #' + e.number + ')'; }).join(' · ')) + ') — 미승계·철회된 번호는 제외.</small></p>';
    h += '<h3>🛒 상점 · 🃏 조커 카드 · 💠 홀로그램 큐브</h3><p><b>상점</b> 탭에서 포인트·자금으로 <b>훈련 돌파권 · 한계 돌파 카드 · 훈련 재분배권 · 홀로그램 큐브(💠)</b>와 <b>훈련/강화 카드 2★·3★·4★</b>, <b>조커 카드 ★1~★5</b>를 수량을 골라 구매합니다(구매 확인 → 즉시 지급).<br><b>💠 홀로그램 큐브</b>는 BEST5 영입 재료 — 주간 패스 7일차 ×1, 월간 패스 7·14·21·28일차 ×1 · 30일차 ×2, 상점에서 획득합니다.<br><b>🃏 조커 카드</b> — OVR <b>?</b> · 능력치 없음. <b>어떤 카드든 1장 대체</b>: 국가대표 소집 4★·3★ 자리 · BEST5 영입 3★ 자리(빈 자리 자동 대체), 훈련·강화 재료 자리(<b>「🃏 조커 사용」</b> 토글). ★ 등급과 무관하게 1장 = 아무 카드 1장. <b>경기 출전 · 라인업 등록 불가</b>.</p>';
    h += '<h3>🎫 주간·월간 패스</h3><p><b>이벤트 탭</b>의 <b>「🎫 패스 화면 열기」</b>로 들어가는 별도 화면에서 게임 <b>자금</b>으로 구매합니다(현금 결제 없음). <b>주간 패스</b> ₩2,000만 · 7일 — 구매 즉시 포인트 5,000 + 훈련 카드 2★ 2장 + 강화 카드 2★ 2장, 매일 포인트 2,000 + 훈련/강화 카드, 7일차 스카우트권 1장 + <b>💠 홀로그램 큐브 1개</b>.<br><b>월간 패스</b> ₩8,000만 · 30일 — 구매 즉시 포인트 15,000 + 훈련 카드 3★ 2장 + 강화 카드 3★ 2장, 매일 포인트 5,000 + 훈련/강화 카드 2★ 2장, 7·14·21·28일차 스카우트권 1장 + <b>💠 큐브 1개</b>, 30일차 완주 보너스(포지션 선택권 1장 + 훈련/강화 카드 4★ 1장 + <b>💠 큐브 2개</b>).<br>일일 보상은 <b>하루에 1회</b>만 받을 수 있고(실제 날짜 기준 · 오늘 수령 기록 YYYY-MM-DD), 남은 일수 D-N과 오늘 수령 여부가 표시됩니다. 기간이 끝나면 다시 구매할 수 있습니다.</p>';
    h += '<h3>🪜 리그 랭크 · 경기수</h3><p>랭크 24단계 — 루키 3~1 · 아마추어 3~1 · 세미프로 3~1 · 익스트림 3~1 · 프로 3~1 · 마스터 3~1 · 그랜드마스터 3~1 · 월드챔피언십 3~1리그. 시작 랭크는 <b>루키 3리그</b>입니다.<br><b>랭크 묶음(단어)별 시즌 경기수</b>: 루키 <b>9</b> / 아마추어 <b>18</b> / 세미프로 <b>27</b> / 익스트림 <b>36</b> / 프로 <b>45</b> / 마스터 <b>54</b> / 그랜드마스터 <b>63</b> / 월드챔피언십 <b>72</b> 경기(라운드) — 팀당 경기수 = 라운드 수(10팀 · 라운드당 5경기), 같은 묶음의 3·2·1부는 같습니다. 상대별 최대한 고르게, 홈/원정 균형을 맞춘 일정을 씁니다.</p>';
    h += '<h3>🏆 포스트시즌</h3><p><b>아마추어 3리그 ~ 월드챔피언십 1리그</b>는 정규리그가 끝나면 상위 4팀이 <b>포스트시즌</b>을 치릅니다. <b>4강</b>: 1위 vs 4위 · 2위 vs 3위 (<b>3판 2선</b>, 상위 시드가 1·3차전 홈) → <b>결승</b>: 4강 승자끼리 (<b>5판 3선</b>, 상위 시드가 1·3·5차전 홈).<br>홈·리그의 <b>「다음 경기 진행」</b>으로 포스트시즌 경기도 한 경기씩 진행하고, 결과 창에 시리즈 전적(예: 4강 2-1)이 표시됩니다. 내 팀이 없는 시리즈(다른 쪽 4강 · 내 팀 탈락 후 남은 대진)는 자동으로 진행됩니다.<br><b>포스트시즌 우승 = 시즌 우승</b> → 다음 랭크 승격 + 우승 보상. 포스트시즌에서 탈락(4강 탈락 · 결승 탈락)하거나 진출하지 못하면 승격은 없고(같은 랭크 유지), 보상은 <b>정규리그 최종 순위</b> 기준(2~4위 / 5위 이하)입니다. <b>루키 3~1리그</b>는 포스트시즌 없이 정규리그 1위가 우승·승격이며, ⭐ 5성 선수 선택권은 <b>루키 3리그 우승</b>에만 지급됩니다.</p>';
    h += '<h3>🤖 AI 난이도</h3><p>랭크가 높을수록 AI의 <b>카드 성급(★1→★5)</b> · <b>강화(+0→+10)</b> · <b>훈련(LV 0→25)</b> · <b>선발 평균 OVR(50대→90대)</b>이 함께 오릅니다. AI 선발 평균 OVR = AI 팀 잠재 평균 × ' + AI_POT_MULT + ' × 성급 계수(★1 0.70 → ★5 1.00, 랭크별로 매끄럽게 상승) + 강화×' + AI_ENH_OVR + ' + 훈련×' + AI_TRAIN_OVR + '. AI 팀 전력 = AI 선발 평균 OVR + 세트덱 15. 매 시즌 그 랭크의 난이도로 리셋됩니다(시즌 누적 성장 없음). 리그 탭 머리의 <b>🏆 리그 랭크 안내</b>(또는 도움말의 <b>🏆 리그 랭크</b> 탭)에서 현재·다음 랭크 난이도를 확인하세요.</p>';
    h += '<h3>⚔️ 리그 · 보상</h3><p>10팀 · 라운드당 5경기 · 팀당 라운드 수만큼 경기. 점수 모델: 81 ± (0.15 × 전력차 + 2.5 홈)/2 ± 노이즈. 승리: P 2,000 · ₩300만 · 훈련카드 1★4·2★2·3★1 · 강화카드 1★4·2★2·3★1 · 12% 희귀 아이템. 패배: 절반(4% 희귀).<br>시즌 종료 보상 — <b>랭크가 높을수록 커집니다</b>: 루키 3리그 우승 ₩5,000만 · P 20,000 · 돌파권 2 · 한계카드 3 · 재분배권 2 · 훈련/강화 카드(2★5·3★1) / 월드챔피언십 1리그 우승 ₩1억 750만 · P 43,000 · 돌파권 4 · 한계카드 6 · 재분배권 4 · 훈련/강화 카드(2★28·3★8·4★3). 2~4위·5위 이하도 랭크에 따라 같은 비율로 커집니다.<br><b>루키 3리그 우승 시 ⭐ 5성 선수 선택권 ×1</b> — 6인(배스·킹·워니·칸터·마레이·알루마) 중 1명을 라이브 ★5로 영입(홈·이벤트 탭에서 사용).</p>';
    h += '</div>';
    return h;
  }

  function patchNotesHTML() {
    var h = '<div class="patch-notes">';
    for (var i = 0; i < PATCH_NOTES.length; i++) {
      var n = PATCH_NOTES[i];
      h += '<article class="patch' + (i === 0 ? ' current' : '') + '">';
      h += '<div class="patch-head"><span class="patch-ver">' + esc(n.version) + '</span><span class="patch-date">' + esc(n.date) + '</span>'
        + (i === 0 ? '<span class="patch-cur">최신 · 현재 버전</span>' : '') + '</div>';
      h += '<h3 class="patch-title">' + esc(n.title) + '</h3><ul class="patch-list">';
      for (var j = 0; j < n.items.length; j++) h += '<li>' + n.items[j] + '</li>';
      h += '</ul></article>';
    }
    h += '<p class="hint center">현재 버전 ' + esc(VERSION) + ' · KBL 경영</p>';
    return h + '</div>';
  }

  function helpSheetHTML(m) {
    var tab = (m && (m.tab === 'notes' || m.tab === 'rank')) ? m.tab : 'guide';
    var h = '<div class="sheet-head"><h2 class="sheet-title">KBL 경영 <span class="sheet-sub">도움말 · 패치노트 ' + esc(VERSION) + '</span></h2>'
      + '<button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body">';
    h += '<div class="segbar help-tabs">'
      + '<button type="button" class="seg' + (tab === 'guide' ? ' on' : '') + '" data-act="help-tab" data-tab="guide">📖 도움말 · 확률표</button>'
      + '<button type="button" class="seg' + (tab === 'notes' ? ' on' : '') + '" data-act="help-tab" data-tab="notes">📜 패치노트</button>'
      + '<button type="button" class="seg' + (tab === 'rank' ? ' on' : '') + '" data-act="help-tab" data-tab="rank">🏆 리그 랭크</button>'
      + '</div>';
    h += tab === 'notes' ? patchNotesHTML() : (tab === 'rank' ? rankHelpHTML() : helpHTML());
    h += '</div>';
    return h;
  }

  function confirmHTML(opts) {
    return '<div class="confirm-body"><h2 class="confirm-title">' + esc(opts.title || '확인') + '</h2><p class="confirm-text">' + (opts.html || esc(opts.text || '')) + '</p></div>'
      + '<div class="confirm-btns"><button type="button" class="btn btn-ghost" data-act="confirm-cancel">' + esc(opts.cancelLabel || '취소') + '</button>'
      + '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-act="confirm-ok">' + esc(opts.okLabel || '확인') + '</button></div>';
  }

  function stageModalHTML(stage) {
    var team = teamByCode(save.teamCode);
    var i;
    if (stage === 'foreign' || stage === 'domestic') {
      var isF = stage === 'foreign', isD = stage === 'domestic';
      var ids = isF ? team.foreign : team.domesticTop3;
      var type = 'impact';
      var star = 4;
      var step = isF ? 'STEP 1 / 3' : 'STEP 2 / 3';
      var title = isF ? '🤝 외국인 선수 영입' : '🇰🇷 국내 선수 영입';
      var sub = isF ? '외국인 1명을 영입하세요 (임팩트 4성)' : '국내 1명을 영입하세요 (임팩트 4성)';
      var h = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">' + step + '</span><h2 class="sheet-title">' + title + '</h2><p class="stage-sub">' + sub + '</p></div></div>';
      h += '<div class="sheet-body"><div class="pick-grid">';
      for (i = 0; i < ids.length; i++) {
        var p = livePlayer(ids[i]);
        if (!p) continue;
        var def = makePreview(p.id, DATA.liveKey, type, star);
        var calc = cardCalc(def);
        var statLine = '26–27 ' + p.pts.toFixed(1) + '점 · ' + p.reb.toFixed(1) + '리바 · ' + p.ast.toFixed(1) + '어시';
        h += '<div class="pick-item">'
          + cardShellHTML(def, calc, 'data-act="stage-pick" data-id="' + p.id + '"', { cls: 'pcard-big' })
          + '<div class="pick-stat">' + esc(statLine) + '</div>'
          + '<button type="button" class="btn btn-primary btn-sm pick-btn" data-act="stage-pick" data-id="' + p.id + '">영입</button>'
          + '</div>';
      }
      h += '</div><p class="hint center">한 번 선택하면 변경할 수 없습니다.</p></div>';
      return { html: h, wide: true };
    }
    if (stage === 'gift') {
      var cards = save.roster.slice();
      var liveN = 0, impN = 0, otherN = 0;
      for (i = 0; i < cards.length; i++) {
        if (cards[i].type === 'live' && cards[i].star === 1) liveN++;
        else if (cards[i].type === 'impact') impN++;
        else otherN++;
      }
      var giftParts = [];
      if (liveN) giftParts.push('라이브 ★1 ' + liveN + '장');
      if (impN) giftParts.push('임팩트 ★4 ' + impN + '장');
      if (otherN) giftParts.push('기타 ' + otherN + '장');
      var h2 = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">STEP 3 / 3</span><h2 class="sheet-title">🎁 선수단 지급 완료</h2><p class="stage-sub">' + esc(team.name) + ' 선수 ' + cards.length + '명이 선수단에 합류했습니다 — ' + giftParts.join(' + ') + '</p></div></div>';
      h2 += '<div class="sheet-body"><div class="card-grid gift-grid">';
      for (i = 0; i < cards.length; i++) h2 += cardForRosterHTML(cards[i], 1);
      h2 += '</div><div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="stage-next">감독실로 →</button></div></div>';
      return { html: h2, wide: true };
    }
    return { html: sheetWrap('이벤트', '<div class="notice">알 수 없는 단계입니다.</div>') };
  }

  // v1.2.1: 박스스코어 표 (출전 시간 · 벤치 행 표시) — 예전 저장의 box(분·벤치 정보 없음)도 표시 가능
  function boxTableHTML(box) {
    var h = '<div class="table-wrap"><table class="box-table box-bench"><thead><tr><th class="tl">선수</th><th>OVR</th><th>출전</th><th>득점</th><th>리바</th><th>어시</th></tr></thead><tbody>';
    for (var i = 0; i < box.length; i++) {
      var b = box[i];
      h += '<tr class="' + (b.bench ? 'bx-bench' : 'bx-start') + '"><td class="tl">' + (b.bench ? '<span class="bx-tag">🔄</span>' : '') + esc(b.name) + ' <small class="pos-mini pos-' + b.pos + '">' + b.pos + '</small></td><td>' + b.ovr + '</td><td>' + (b.mins !== undefined && b.mins !== null ? fmtAb(b.mins) + '분' : '-') + '</td><td><b>' + b.pts + '</b></td><td>' + b.reb + '</td><td>' + b.ast + '</td></tr>';
    }
    return h + '</tbody></table></div>';
  }
  function boxBenchSummaryHTML(box) {
    var parts = [], total = 0;
    for (var i = 0; i < box.length; i++) {
      if (!box[i].bench) continue;
      total += box[i].pts;
      parts.push(box[i].name + ' ' + box[i].pts + '점 ' + box[i].reb + '리바');
    }
    if (!parts.length) return '';
    return '<div class="bench-summary"><b>🔄 벤치 교체 출전</b> <span>' + esc(parts.join(' · ')) + '</span><em>벤치 득점 합계 ' + total + '점</em></div>';
  }

  function roundResultHTML(data) {
    var my = data.my;
    var h = '';
    var i;
    if (my) {
      var myTeam = teamByCode(save.teamCode);
      var opp = teamByCode(my.oppCode);
      h += '<div class="rr-hero ' + (my.win ? 'win' : 'lose') + '">';
      h += '<div class="rr-tags"><span class="rr-badge">' + (my.win ? 'WIN' : 'LOSE') + '</span>' + (my.ot ? '<span class="ot-tag">OT' + (my.ot > 1 ? my.ot : '') + '</span>' : '') + '</div>';
      h += '<div class="rr-score"><span class="rr-team me">' + esc(myTeam.short) + '</span><b class="' + (my.win ? 'w' : '') + '">' + my.us + '</b><span class="rr-col">:</span><b class="' + (!my.win ? 'w' : '') + '">' + my.them + '</b><span class="rr-team opp">' + esc(opp.short) + '</span></div>';
      h += '<p class="rr-sub">' + (my.home ? '🏠 홈' : '✈️ 원정') + ' · 라운드 ' + data.round + ' · 컨디션 ' + my.condText + ' · 내 전력 ' + fmtAb(my.myPower) + ' vs 상대 ' + fmtAb(my.oppPower) + '</p>';
      h += '<p class="rr-sub2">🃏 ' + esc(setDeckText({ set: my.set })) + ' <span class="rr-avg">· 선발 평균 OVR ' + fmt1(my.ovrAvg) + ' + 세트덱 ' + (my.set ? my.set.totalBonus : 0) + ' = 전력 ' + fmtAb(my.myPower) + '</span></p>';
      h += '</div>';

      var bxN = 0;
      for (i = 0; i < my.box.length; i++) if (my.box[i].bench) bxN++;
      h += '<h3 class="tp-sec">우리 팀 박스스코어 <small>선발 5인' + (bxN ? ' + 🔄 벤치 ' + bxN + '인' : '') + '</small></h3>';
      h += boxTableHTML(my.box);
      h += boxBenchSummaryHTML(my.box);

      if (data.reward) {
        var r = data.reward;
        h += '<h3 class="tp-sec">경기 보상</h3><div class="reward-grid">';
        h += '<span class="reward-chip"><i>P</i>+' + fmtInt(r.pt) + '</span>';
        h += '<span class="reward-chip"><i>₩</i>+' + fmtCash(r.cash) + '</span>';
        h += '<span class="reward-chip"><i>🎴</i>훈련 ' + cardPackText(r.tc) + '</span>';
        h += '<span class="reward-chip"><i>⚒</i>강화 ' + cardPackText(r.hc) + '</span>';
        for (i = 0; i < r.rare.length; i++) h += '<span class="reward-chip rare"><i>✨</i>' + RARE_NAME[r.rare[i]] + ' ×1</span>';
        h += '</div>';
      }
    }
    // 다른 경기
    var title = data.mode === 'game' ? '라운드 ' + data.round + ' 다른 경기' : '라운드 ' + data.round + ' 전체 결과';
    h += '<h3 class="tp-sec">' + title + '</h3><div class="other-games">';
    for (i = 0; i < data.games.length; i++) {
      var g = data.games[i];
      if (data.mode === 'game' && g.mine && my) continue;
      var hw = g.hs > g.as;
      h += '<div class="og-row' + (g.mine ? ' mine' : '') + '">'
        + '<span class="og-team' + (hw ? ' w' : '') + '">' + esc(teamShort(g.h)) + '</span>'
        + '<span class="og-score"><b class="' + (hw ? 'w' : '') + '">' + g.hs + '</b> : <b class="' + (!hw ? 'w' : '') + '">' + g.as + '</b>' + (g.ot ? ' <small>OT</small>' : '') + '</span>'
        + '<span class="og-team r' + (!hw ? ' w' : '') + '">' + esc(teamShort(g.a)) + '</span>'
        + '</div>';
    }
    h += '</div>';
    h += '<div class="btn-row">' + (data.finished
      ? '<button type="button" class="btn btn-primary btn-lg btn-block" data-act="modal-close">' + (data.poStart ? '🏆 포스트시즌 시작 — 4강 대진 보기 →' : '정규시즌 종료 — 시상식 보기 →') + '</button>'
      : '<button type="button" class="btn btn-primary btn-lg btn-block" data-act="modal-close">확인</button>') + '</div>';
    return sheetWrap(data.mode === 'game' ? '라운드 ' + data.round + ' 경기 결과' : '라운드 ' + data.round + ' 결과', h);
  }

  function cardPackText(arr) {
    var parts = [];
    for (var s = 1; s <= 5; s++) if (arr[s]) parts.push('★' + s + '×' + arr[s]);
    return parts.join(' ');
  }

  // v1.2.0.6: 포스트시즌 경기 결과 모달 (시리즈 전적 · 자동 진행된 다른 시리즈 포함)
  function poResultHTML(data) {
    var my = data.my, i;
    var myTeam = teamByCode(save.teamCode);
    var opp = teamByCode(my.oppCode);
    var h = '';
    h += '<div class="rr-hero ' + (my.win ? 'win' : 'lose') + '">';
    h += '<div class="rr-tags"><span class="rr-badge">' + (my.win ? 'WIN' : 'LOSE') + '</span>' + (my.ot ? '<span class="ot-tag">OT' + (my.ot > 1 ? my.ot : '') + '</span>' : '') + '<span class="po-tag">' + esc(data.roundName) + ' ' + data.gameNo + '차전</span></div>';
    h += '<div class="rr-score"><span class="rr-team me">' + esc(myTeam.short) + '</span><b class="' + (my.win ? 'w' : '') + '">' + my.us + '</b><span class="rr-col">:</span><b class="' + (!my.win ? 'w' : '') + '">' + my.them + '</b><span class="rr-team opp">' + esc(opp.short) + '</span></div>';
    h += '<p class="rr-sub">' + (my.home ? '🏠 홈' : '✈️ 원정') + ' · 컨디션 ' + my.condText + ' · 내 전력 ' + fmtAb(my.myPower) + ' vs 상대 ' + fmtAb(my.oppPower) + '</p>';
    h += '<p class="rr-sub2">🃏 ' + esc(setDeckText({ set: my.set })) + ' <span class="rr-avg">· 선발 평균 OVR ' + fmt1(my.ovrAvg) + ' + 세트덱 ' + (my.set ? my.set.totalBonus : 0) + ' = 전력 ' + fmtAb(my.myPower) + '</span></p>';
    h += '</div>';
    var sWon = data.seriesWinner === save.teamCode;
    h += '<div class="po-tally' + (data.seriesDone ? (sWon ? ' win' : ' lose') : '') + '">'
      + '<span class="po-tally-name">' + esc(data.roundName) + ' 시리즈 전적</span>'
      + '<b>' + esc(myTeam.short) + ' ' + data.myWins + ' : ' + data.oppWins + ' ' + esc(opp.short) + '</b>'
      + '<small>' + (data.seriesDone ? (sWon ? '🎉 ' + esc(data.roundName) + ' 승리! ' : '❌ ' + esc(data.roundName) + ' 탈락 ') + '(' + data.bestOf + '판 ' + data.need + '선)' : data.bestOf + '판 ' + data.need + '선 · ' + data.need + '승 필요') + '</small></div>';

    var bxN = 0;
    for (i = 0; i < my.box.length; i++) if (my.box[i].bench) bxN++;
    h += '<h3 class="tp-sec">우리 팀 박스스코어 <small>선발 5인' + (bxN ? ' + 🔄 벤치 ' + bxN + '인' : '') + '</small></h3>';
    h += boxTableHTML(my.box);
    h += boxBenchSummaryHTML(my.box);

    if (data.reward) {
      var r = data.reward;
      h += '<h3 class="tp-sec">경기 보상</h3><div class="reward-grid">';
      h += '<span class="reward-chip"><i>P</i>+' + fmtInt(r.pt) + '</span>';
      h += '<span class="reward-chip"><i>₩</i>+' + fmtCash(r.cash) + '</span>';
      h += '<span class="reward-chip"><i>🎴</i>훈련 ' + cardPackText(r.tc) + '</span>';
      h += '<span class="reward-chip"><i>⚒</i>강화 ' + cardPackText(r.hc) + '</span>';
      for (i = 0; i < r.rare.length; i++) h += '<span class="reward-chip rare"><i>✨</i>' + RARE_NAME[r.rare[i]] + ' ×1</span>';
      h += '</div>';
    }

    if (data.auto && data.auto.length) {
      h += '<h3 class="tp-sec">다른 포스트시즌 시리즈 <small>자동 진행</small></h3><div class="po-auto-list">';
      for (i = 0; i < data.auto.length; i++) {
        var a = data.auto[i];
        h += '<div class="po-auto-row"><span class="po-auto-r">' + esc(a.name) + '</span>'
          + '<span class="po-auto-t' + (a.winner === a.high ? ' w' : '') + '">' + esc(teamShort(a.high)) + '</span>'
          + '<b>' + a.winsH + ' : ' + a.winsL + '</b>'
          + '<span class="po-auto-t' + (a.winner === a.low ? ' w' : '') + '">' + esc(teamShort(a.low)) + '</span>'
          + '<span class="po-auto-w">' + esc(teamShort(a.winner)) + ' 승</span></div>';
      }
      h += '</div>';
    }
    if (data.finished) {
      h += '<div class="notice po-fin' + (data.champion === save.teamCode ? ' ok' : '') + '">' + (data.champion === save.teamCode ? '🎉 <b>포스트시즌 우승!</b> ' : '') + esc(data.resultLabel || '') + '</div>';
    }
    h += '<div class="btn-row">' + (data.finished
      ? '<button type="button" class="btn btn-primary btn-lg btn-block" data-act="modal-close">시상식 보기 →</button>'
      : '<button type="button" class="btn btn-primary btn-lg btn-block" data-act="modal-close">확인</button>') + '</div>';
    return sheetWrap('🏆 포스트시즌 ' + esc(data.roundName) + ' ' + data.gameNo + '차전 결과', h);
  }

  function seasonEndHTML() {
    var st = computeStandings();
    var champ = save.league.champion ? teamByCode(save.league.champion) : st[0];
    var mine = save.league.champion === save.teamCode;
    var myRow = st[0];
    for (var i = 0; i < st.length; i++) if (st[i].code === save.teamCode) myRow = st[i];
    var prize = save.league.prize || { rank: myRow.rank, champion: champ.code, cash: 0, pt: 0, tbreak: 0, limitCard: 0, reroll: 0, tc: [0, 0, 0, 0, 0, 0], hc: [0, 0, 0, 0, 0, 0] };
    var playedRank = rankOf(prize.rankBefore !== undefined ? prize.rankBefore : curRank());
    var afterRank = rankOf(prize.rankAfter !== undefined ? prize.rankAfter : curRank());
    var h = '';
    h += '<div class="season-hero' + (mine ? ' mine' : '') + '">'
      + '<div class="season-trophy">🏆</div>'
      + '<h2 class="season-title">시즌 ' + save.seasonNo + ' · ' + esc(playedRank.name) + (prize.po ? ' 포스트시즌 우승' : ' 정규리그 우승') + '</h2>'
      + '<div class="season-champ">' + esc(champ.name) + '</div>'
      + '<p class="season-sub">' + (mine ? '🎉 우리 팀 우승! 감독 ' + esc(save.manager) + '의 지도력!' : '우리 팀 최종 ' + myRow.rank + '위 · ' + myRow.w + '승 ' + myRow.l + '패 (승률 ' + pctStr(myRow.pct) + ')') + '</p>'
      + (prize.po ? '<div class="po-result-box ' + (prize.po.stage === 'champion' ? 'win' : 'lose') + '"><span>🏆 포스트시즌 결과</span><b>' + esc(prize.po.label) + '</b></div>' : '')
      + '</div>';
    // 랭크 승격 / 유지
    if (mine && prize.promoted) h += '<div class="promo-box up">⬆️ <b>승격!</b> ' + esc(playedRank.name) + ' → <b>' + esc(afterRank.name) + '</b> — 다음 시즌은 ' + afterRank.games + '라운드!</div>';
    else if (mine && playedRank.idx === RANKS.length - 1) h += '<div class="promo-box max">🏆 <b>최고 랭크 ' + esc(playedRank.name) + ' 우승!</b> 최고 랭크를 유지하며 재도전합니다.</div>';
    else if (mine) h += '<div class="promo-box hold"><b>' + esc(afterRank.name) + '</b> 유지 — 다음 시즌도 같은 랭크에 도전합니다.</div>';
    else h += '<div class="promo-box hold">' + esc(playedRank.name) + ' 유지 — 우승하면 다음 랭크로 승격합니다.</div>';
    if (prize.fiveStarTicket) h += '<div class="promo-box ticket">⭐ <b>루키 3리그 우승 보상 — 5성 선수 선택권 ×1</b> 획득! 6인 중 1명을 라이브 ★5로 영입하세요.</div>';

    h += '<h3 class="tp-sec">최종 순위</h3><div class="final-list">';
    for (i = 0; i < st.length; i++) {
      var r = st[i];
      h += '<div class="final-row' + (r.code === save.teamCode ? ' mine' : '') + '"><span class="fr-rank">' + r.rank + '</span><span class="fr-name">' + esc(r.name) + '</span><span class="fr-rec">' + r.w + '승 ' + r.l + '패</span><span class="fr-pct">' + pctStr(r.pct) + '</span></div>';
    }
    h += '</div>';
    h += '<h3 class="tp-sec">시즌 보상 <small>' + esc(playedRank.name) + ' 기준</small></h3><div class="reward-grid">'
      + '<span class="reward-chip"><i>₩</i>+' + fmtCash(prize.cash) + '</span>'
      + '<span class="reward-chip"><i>P</i>+' + fmtInt(prize.pt) + '</span>'
      + (prize.tc ? '<span class="reward-chip"><i>🎴</i>훈련 ' + cardPackText(prize.tc) + '</span>' : '')
      + (prize.hc ? '<span class="reward-chip"><i>⚒</i>강화 ' + cardPackText(prize.hc) + '</span>' : '')
      + (prize.tbreak ? '<span class="reward-chip rare"><i>🎫</i>훈련 돌파권 ×' + prize.tbreak + '</span>' : '')
      + (prize.limitCard ? '<span class="reward-chip rare"><i>💎</i>한계 돌파 카드 ×' + prize.limitCard + '</span>' : '')
      + (prize.reroll ? '<span class="reward-chip rare"><i>🔄</i>재분배권 ×' + prize.reroll + '</span>' : '')
      + (prize.fiveStarTicket ? '<span class="reward-chip rare"><i>⭐</i>5성 선수 선택권 ×' + prize.fiveStarTicket + '</span>' : '')
      + '</div>';
    h += '<div class="btn-row">' + (prize.fiveStarTicket ? '<button type="button" class="btn btn-gold btn-lg btn-block" data-act="use-five-star">⭐ 5성 선수 선택 →</button>' : '')
      + '<button type="button" class="btn btn-ghost btn-lg" data-act="modal-close">닫기</button>'
      + '<button type="button" class="btn btn-primary btn-lg" data-act="new-season">새 시즌 시작 →</button></div>';
    return sheetWrap('🏆 시즌 ' + save.seasonNo + ' 시상식', h);
  }

  function pickDoneHTML(uid) {
    var c = findCard(uid);
    if (!c) return sheetWrap('영입 완료', '<div class="notice">카드를 찾을 수 없습니다.</div>');
    var calc = cardCalc(c);
    var h = '<div class="sheet-head"><h2 class="sheet-title">🎉 영입 완료!</h2></div>';
    h += '<div class="sheet-body"><div class="pickdone-card">' + cardShellHTML(c, calc, '', { cls: 'pcard-big', tag: 'NEW', tagCls: 'is-new' }) + '</div>';
    h += '<p class="center hint"><b>' + esc(calc.src.name) + '</b> — ' + calc.spec.name + ' ★' + c.star + ' 카드가 선수단에 합류했습니다.</p>';
    var dup = [];
    for (var i = 0; i < save.roster.length; i++) if (save.roster[i].uid !== c.uid && save.roster[i].id === c.id) dup.push(save.roster[i]);
    if (dup.length) h += '<p class="center hint">같은 선수의 카드가 이미 선수단에 있습니다 → <b>강화 크리티컬 · 한계 돌파 재료</b>로 활용하세요!</p>';
    h += '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="modal-close">감독실로 →</button></div></div>';
    return h;
  }

  function posPickHTML() {
    var h = '<div class="sheet-head"><h2 class="sheet-title">🔁 포지션 선택권</h2><button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body"><p class="hint">포지션을 고르면 <b>전체 31개 시즌(1997 ~ 2026–27)</b>의 해당 포지션 선수 중 1장을 뽑습니다. (시즌 균등 · 성급 ★5 5% / ★4 15% / ★3 30% / ★2 30% / ★1 20%, 과거 시즌은 최소 ★3)</p><div class="pospick-grid">';
    var cnt = { G: 0, F: 0, C: 0 };
    for (var i = 0; i < DATA.seasons.length; i++) for (var j = 0; j < DATA.seasons[i].rows.length; j++) { var p = DATA.seasons[i].rows[j].pos; if (cnt[p] !== undefined) cnt[p]++; }
    var opts = [['G', '가드', '🎯'], ['F', '포워드', '💪'], ['C', '센터', '🗼']];
    for (i = 0; i < opts.length; i++) {
      h += '<button type="button" class="pospick-btn pos-' + opts[i][0] + '" data-act="pos-pick-go" data-pos="' + opts[i][0] + '"><span class="pp-ico">' + opts[i][2] + '</span><b>' + opts[i][1] + '</b><span class="pp-code">' + opts[i][0] + '</span><small>전체 시즌 ' + fmtInt(cnt[opts[i][0]]) + '장 풀</small></button>';
    }
    h += '</div><div class="btn-row"><button type="button" class="btn btn-ghost btn-block" data-act="modal-close">취소</button></div></div>';
    return h;
  }

  function playerPickHTML(m) {
    var h = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">선수 선택 영입권</span><h2 class="sheet-title">🔍 선수 1명을 고르세요</h2><p class="stage-sub">2026–27 라이브 선수 5명 중 1명 — 라이브 ★4로 영입!</p></div></div>';
    h += '<div class="sheet-body"><div class="pick-grid cols3">';
    for (var i = 0; i < m.cands.length; i++) {
      var row = null, id = m.cands[i];
      for (var j = 0; j < DATA.liveRows.length; j++) if (DATA.liveRows[j].id === id) { row = DATA.liveRows[j]; break; }
      if (!row) continue;
      var def = makePreview(id, DATA.liveKey, 'live', 4); var calc = cardCalc(def);
      h += '<div class="pick-item">' + cardShellHTML(def, calc, 'data-act="player-pick-go" data-id="' + id + '"', { cls: 'pcard-big' })
        + '<div class="pick-stat">' + row.pts.toFixed(1) + '점 · ' + row.reb.toFixed(1) + '리바 · ' + row.ast.toFixed(1) + '어시</div>'
        + '<button type="button" class="btn btn-primary btn-sm pick-btn" data-act="player-pick-go" data-id="' + id + '">영입</button></div>';
    }
    h += '</div><p class="hint center">한 명을 고르면 영입권 1장이 사용됩니다.</p></div>';
    return h;
  }

  function best5PickHTML() {
    var team = teamByCode(save.teamCode);
    var cands = best5PackCandidates();
    var h = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">🏅 BEST5 선택팩</span><h2 class="sheet-title">' + esc(team.name) + ' 역대 BEST5</h2><p class="stage-sub">우리 팀(전신 포함) 실제 베스트 5 수상자 ' + cands.length + '장 중 1명 — BEST5 ★5</p></div><button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body">';
    if (!cands.length) {
      h += '<div class="notice">이 팀의 BEST5 수상자 데이터가 없습니다.</div>';
    } else {
      h += '<div class="pick-grid cols3 best5-grid">';
      for (var i = 0; i < cands.length; i++) {
        var e = cands[i];
        var def = makePreview(e.id, e.seasonKey, 'best5', 5); var calc = cardCalc(def);
        h += '<div class="pick-item">' + cardShellHTML(def, calc, 'data-act="best5-pick-go" data-key="' + e.seasonKey + '" data-id="' + e.id + '"', { cls: 'pcard-big' })
          + '<button type="button" class="btn btn-primary btn-sm pick-btn" data-act="best5-pick-go" data-key="' + e.seasonKey + '" data-id="' + e.id + '">이 선수 선택</button></div>';
      }
      h += '</div>';
    }
    h += '<div class="btn-row"><button type="button" class="btn btn-ghost btn-block" data-act="modal-close">닫기</button></div></div>';
    return h;
  }

  // ⭐ 5성 선수 선택권 (v1.1.0 — 루키 3리그 우승 보상): 6인 중 1명 → 라이브 ★5
  function fiveStarPickHTML() {
    var ids = DATA.eventFiveIds;
    var h = '<div class="sheet-head"><div class="stage-head"><span class="stage-step">⭐ 5성 선수 선택권</span><h2 class="sheet-title">5성 선수 1명을 고르세요</h2><p class="stage-sub">6인 중 1명 — 라이브 ★5 카드로 영입!</p></div><button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body"><div class="pick-grid cols3">';
    for (var i = 0; i < ids.length; i++) {
      var p = livePlayer(ids[i]);
      if (!p) continue;
      var def = makePreview(p.id, DATA.liveKey, 'live', 5);
      var calc = cardCalc(def);
      h += '<div class="pick-item">' + cardShellHTML(def, calc, 'data-act="five-star-pick-go" data-id="' + p.id + '"', { cls: 'pcard-big' })
        + '<div class="pick-stat">26–27 ' + p.pts.toFixed(1) + '점 · ' + p.reb.toFixed(1) + '리바 · ' + p.ast.toFixed(1) + '어시</div>'
        + '<button type="button" class="btn btn-primary btn-sm pick-btn" data-act="five-star-pick-go" data-id="' + p.id + '">선택</button></div>';
    }
    h += '</div><p class="hint center">한 명을 고르면 5성 선수 선택권 1장이 사용됩니다.</p></div>';
    return h;
  }

  /* ---------------------------------------------------------------
     22-b. 🇰🇷 국가대표 소집 · ⭐ BEST5 영입 · 연출 · 🛒 상점 (v1.2.0.4·v1.2.0.5)
     --------------------------------------------------------------- */
  function filterChip(act, val, label, cur) {
    return '<button type="button" class="chip' + (cur === val ? ' on' : '') + '" data-act="' + act + '" data-val="' + val + '">' + label + '</button>';
  }
  function matChipHTML(uid, act, kind, on) {
    var c = findCard(uid); if (!c) return '';
    var calc = cardCalc(c);
    return '<button type="button" class="mat-chip t-' + c.type + (on ? ' on' : '') + '" data-act="' + act + '" data-kind="' + kind + '" data-uid="' + c.uid + '">'
      + '<b>' + esc(calc.src.name) + '</b><i>' + esc(typeName(c.type)) + ' ★' + c.star + '</i><span>' + calc.ovr + '</span></button>';
  }
  function reqRowHTML(ok, label, val, sub) {
    return '<div class="req-row ' + (ok ? 'ok' : 'bad') + '"><span class="req-ico">' + (ok ? '✅' : '❌') + '</span>'
      + '<span class="req-lab">' + label + (sub ? ' <small>' + sub + '</small>' : '') + '</span>'
      + '<span class="req-val">' + val + '</span></div>';
  }
  function natMissingText(st) {
    var miss = [];
    if (!st.baseOk) miss.push('베이스 카드 없음');
    if (!st.ptOk) miss.push('포인트 부족');
    if (!st.cashOk) miss.push('자금 부족');
    if (!st.jokerOk) miss.push('재료 카드·조커 부족 (조커 ' + st.jokerNeed + '장 필요 · 보유 ' + st.jokerTotal + '장)');
    return miss.length ? '아직 부족: ' + miss.join(' · ') : '';
  }
  function best5MissingText(st) {
    var miss = [];
    if (!st.baseOk) miss.push('베이스 카드 없음');
    if (!st.cubeOk) miss.push('💠 홀로그램 큐브 부족 (' + st.cubeReq + '개 필요 · 보유 ' + st.cubeHave + '개)');
    if (!st.ptOk) miss.push('포인트 부족');
    if (!st.cashOk) miss.push('자금 부족');
    if (!st.jokerOk) miss.push('3★ 카드·조커 부족 (조커 ' + st.joker3 + '장 필요 · 보유 ' + st.jokerTotal + '장)');
    return miss.length ? '아직 부족: ' + miss.join(' · ') : '';
  }

  function nationalPanelHTML(entry) {
    var st = nationalStatus(entry);
    var pv = makePreview(entry.id, entry.seasonKey, 'national', 5);
    var pcalc = cardCalc(pv);
    var h = '<div class="rc-panel">';
    h += '<div class="rc-top">';
    h += '<div class="rc-card">' + cardShellHTML(pv, pcalc, '', { cls: 'pcard-big', tag: '🇰🇷 국대', tagCls: 'is-ff' }) + '</div>';
    h += '<div class="rc-info">';
    h += '<div class="rc-name">' + esc(entry.name) + ' <span class="rc-flag">🇰🇷</span></div>';
    h += '<div class="rc-meta">' + esc(entry.seasonLabel) + ' 베스트 시즌 · ' + esc(entry.row.pos) + ' · 시즌 OVR ' + entry.row.ovr + ' → 국대 ★5 OVR <b>' + pcalc.ovr + '</b></div>';
    if (entry.note) h += '<p class="rc-note">🏅 ' + esc(entry.note) + '</p>';
    h += '<p class="hint">베이스 카드가 <b>국대 ★5</b>(능력치 ×1.05 · 최대 훈련 10 · 강화 +5 보호 · 승급 불가)로 변신 — 강화 · 훈련 레벨 · 스킬 유지</p>';
    h += '</div></div>';

    h += '<div class="req-list">';
    // 베이스 카드
    h += '<div class="req-row ' + (st.baseOk ? 'ok' : 'bad') + '"><span class="req-ico">' + (st.baseOk ? '✅' : '❌') + '</span>'
      + '<span class="req-lab">베이스 카드 <small>그 선수의 국대가 아닌 보유 카드 1장</small></span><span class="req-val">';
    if (!st.bases.length) {
      h += '<span class="req-none">없음 — 이 선수의 카드를 먼저 보유해야 합니다</span>';
    } else {
      for (var i = 0; i < st.bases.length; i++) {
        var b = st.bases[i], bc = cardCalc(b);
        h += '<button type="button" class="mat-chip t-' + b.type + (b.uid === st.base.uid ? ' on' : '') + '" data-act="nat-base" data-uid="' + b.uid + '"><b>' + esc(bc.src.name) + '</b><i>' + esc(typeName(b.type)) + ' ★' + b.star + '</i><span>' + bc.ovr + '</span></button>';
      }
    }
    h += '</span></div>';
    h += reqRowHTML(st.ptOk, '포인트', fmtInt(NATIONAL_COST.pt) + ' P', '보유 ' + fmtInt(save.res.pt) + ' P');
    h += reqRowHTML(st.cashOk, '자금', '₩ ' + fmtCash(NATIONAL_COST.cash), '보유 ₩ ' + fmtCash(save.res.cash));
    // 4★
    var ok4 = st.mat4.length >= NATIONAL_COST.star4 || (st.jokerOk && st.joker4 > 0);
    var val4 = st.mat4.length >= NATIONAL_COST.star4 ? '선택 1 / 1' : (st.jokerOk && st.joker4 > 0 ? '🃏 조커 1장으로 대체' : '부족 — 아래에서 고르세요');
    h += reqRowHTML(ok4, '4★ 카드', val4, '아무거나 1장 · 재료로 소모');
    // 3★
    var ok3 = st.mat3.length >= NATIONAL_COST.star3 || (st.jokerOk && st.joker3 > 0);
    var val3 = '선택 ' + st.mat3.length + ' / ' + NATIONAL_COST.star3 + (st.joker3 > 0 ? ' · 🃏 조커 ' + st.joker3 + '장 대체' : '');
    h += reqRowHTML(ok3 && st.jokerOk, '3★ 카드', val3, '아무거나 5장 · 재료로 소모');
    // 조커
    var jkCls = st.jokerOk ? 'ok' : 'bad';
    var jkVal = st.jokerNeed === 0 ? '사용 안 함' : ('<b>' + st.jokerNeed + '장 사용 예정</b> · 보유 ' + st.jokerTotal + '장' + (st.jokerOk ? '' : ' — 부족!'));
    h += '<div class="req-row ' + jkCls + '"><span class="req-ico">🃏</span><span class="req-lab">조커 카드 <small>빈 자리 1칸 = 조커 1장 (별 등급 무관)</small></span><span class="req-val">' + jkVal + '</span></div>';
    h += '</div>';

    h += '<div class="btn-row rc-actions">'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="nat-auto">⚡ 자동 선택</button>'
      + '<button type="button" class="btn btn-ghost btn-sm" data-act="nat-reset">선택 초기화</button>'
      + '<button type="button" class="btn btn-gold btn-lg rc-go" data-act="nat-call"' + (st.ready ? '' : ' disabled') + '>🇰🇷 소집</button>'
      + '</div>';
    if (!st.ready) h += '<p class="hint center rc-why">' + esc(natMissingText(st)) + '</p>';

    // 4★ 재료 고르기
    var c4 = matCandidates(4, (st.base ? [st.base.uid] : []).concat(st.mat3));
    h += '<div class="mat-pick"><div class="mp-title">4★ 재료 카드 고르기 <small>1장 · ★4 · 국대 제외 · 비선발·낮은 OVR 순</small></div>';
    if (!c4.length) h += '<div class="notice sm">고를 수 있는 4★ 카드가 없습니다' + (st.joker4 > 0 ? ' — 🃏 조커로 대체합니다.' : '.') + '</div>';
    else {
      h += '<div class="mat-pick-list">';
      for (i = 0; i < c4.length; i++) h += matChipHTML(c4[i].card.uid, 'nat-pick', '4', st.mat4.indexOf(c4[i].card.uid) >= 0);
      h += '</div>';
    }
    h += '</div>';
    // 3★ 재료 고르기
    var c3 = matCandidates(3, (st.base ? [st.base.uid] : []).concat(st.mat4));
    h += '<div class="mat-pick"><div class="mp-title">3★ 재료 카드 고르기 <small>' + st.mat3.length + ' / ' + NATIONAL_COST.star3 + '장 · ★3 · 국대 제외 · 비선발·낮은 OVR 순</small></div>';
    if (!c3.length) h += '<div class="notice sm">고를 수 있는 3★ 카드가 없습니다' + (st.joker3 > 0 ? ' — 🃏 조커로 대체합니다.' : '.') + '</div>';
    else {
      h += '<div class="mat-pick-list">';
      for (i = 0; i < c3.length; i++) h += matChipHTML(c3[i].card.uid, 'nat-pick', '3', st.mat3.indexOf(c3[i].card.uid) >= 0);
      h += '</div>';
    }
    h += '</div>';
    h += '</div>';
    return h;
  }

  // v1.2.1: 국가대표 소집 — 모달/전체 화면 공용 본문 (nationalModalHTML = 헤더 + 본문, nationalPageHTML = 페이지 머리 + 본문)
  function nationalBodyHTML() {
    var pool = DATA.nationalPool || [];
    var filter = ui.natFilter || 'all';
    var rows = [], i;
    for (i = 0; i < pool.length; i++) {
      var e = pool[i];
      var done = ownsNationalCard(e.id);
      rows.push({ e: e, done: done, hasBase: !done && baseCardsOfPlayer(e.id).length > 0 });
    }
    rows.sort(function (a, b) {
      var pa = a.done ? 2 : (a.hasBase ? 0 : 1), pb = b.done ? 2 : (b.hasBase ? 0 : 1);
      if (pa !== pb) return pa - pb;
      return String(a.e.name).localeCompare(String(b.e.name), 'ko');
    });
    var doneN = 0, readyN = 0;
    for (i = 0; i < rows.length; i++) { if (rows[i].done) doneN++; else if (rows[i].hasBase) readyN++; }
    var list = rows.filter(function (r) {
      if (filter === 'ready') return r.hasBase;
      if (filter === 'done') return r.done;
      return true;
    });
    var h = '<div class="sub-body">';
    h += '<div class="rc-sum"><span>🇰🇷 소집 완료 <b>' + doneN + '</b></span><span>베이스 보유 <b>' + readyN + '</b></span><span>보유 P <b>' + fmtInt(save.res.pt) + '</b></span><span>보유 ₩ <b>' + fmtCash(save.res.cash) + '</b></span><span>🃏 조커 <b>' + jokerCount() + '</b></span></div>';
    h += '<div class="chiprow rc-filters">'
      + filterChip('nat-filter', 'all', '전체 ' + rows.length, filter)
      + filterChip('nat-filter', 'ready', '베이스 보유 ' + readyN, filter)
      + filterChip('nat-filter', 'done', '소집 완료 ' + doneN, filter) + '</div>';
    h += '<div class="rc-cand-list">';
    if (!list.length) h += '<div class="empty-box"><p>조건에 맞는 후보가 없습니다.</p></div>';
    for (i = 0; i < list.length; i++) {
      var r = list[i], en = r.e;
      var pv = cardCalc(makePreview(en.id, en.seasonKey, 'national', 5));
      var selected = ui.nationalSel && ui.nationalSel.id === en.id;
      var stateCls = r.done ? 'done' : (r.hasBase ? 'base' : 'none');
      var stateLab = r.done ? '소집 완료' : (r.hasBase ? '베이스 보유' : '베이스 없음');
      h += '<div class="rc-item' + (selected ? ' open' : '') + '">';
      h += '<button type="button" class="rc-cand ' + stateCls + '" data-act="nat-cand" data-id="' + esc(en.id) + '">'
        + '<span class="rc-c-ico">🇰🇷</span>'
        + '<span class="rc-c-main"><b>' + esc(en.name) + '</b><small>' + esc(en.seasonLabel) + ' · ' + esc(en.row.pos) + ' · 국대 ★5 OVR <b>' + pv.ovr + '</b></small></span>'
        + '<span class="rc-c-state ' + stateCls + '">' + stateLab + '</span>'
        + '<span class="rc-c-arrow">' + (selected ? '▲' : '▼') + '</span>'
        + '</button>';
      if (selected) {
        if (r.done) h += '<div class="rc-panel"><div class="notice ok">✅ 이미 국대 카드를 보유한 선수입니다 — 소집 완료. 국대 카드는 소집으로만 획득합니다.</div></div>';
        else h += nationalPanelHTML(en);
      }
      h += '</div>';
    }
    h += '</div>';
    h += '<p class="hint center">국대 카드 = 실제 국가대표 선발 이력이 있는 선수 ' + pool.length + '명 · 각자 베스트 시즌 기록 기준 · 능력치 ×1.05 · 최대 훈련 10 · 강화 +5 보호 · 승급 불가</p>';
    h += '</div>';
    return h;
  }
  function nationalModalHTML(m) {
    var pool = DATA.nationalPool || [];
    return '<div class="sheet-head"><div class="stage-head"><span class="stage-step">🇰🇷 국가대표 소집</span><h2 class="sheet-title">국가대표 소집 <span class="sheet-sub">국대 후보 ' + pool.length + '명</span></h2>'
      + '<p class="stage-sub">베이스 카드 1장 + P 50,000 + ₩5,000만 + 4★ 1장 + 3★ 5장 → 🇰🇷 국대 ★5 (소집으로만 획득)</p></div>'
      + '<button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>' + nationalBodyHTML();
  }
  function nationalPageHTML() {
    var pool = DATA.nationalPool || [];
    return subpageHeadHTML('🇰🇷 국가대표 소집', '국대 후보 ' + pool.length + '명 · 베이스 카드 1장 + P 50,000 + ₩5,000만 + 4★ 1장 + 3★ 5장 → 🇰🇷 국대 ★5')
      + '<div class="subpage-body">' + nationalBodyHTML() + '</div>';
  }

  function best5PanelHTML(entry) {
    var st = best5Status(entry);
    var pv = makePreview(entry.id, entry.seasonKey, 'best5', 5);
    var pcalc = cardCalc(pv);
    var h = '<div class="rc-panel">';
    h += '<div class="rc-top">';
    h += '<div class="rc-card">' + cardShellHTML(pv, pcalc, '', { cls: 'pcard-big', tag: '⭐ BEST5', tagCls: 'is-ff' }) + '</div>';
    h += '<div class="rc-info">';
    h += '<div class="rc-name">' + esc(entry.name) + ' <span class="rc-flag">⭐</span></div>';
    h += '<div class="rc-meta">' + esc(entry.seasonLabel) + ' · ' + esc(entry.row.pos) + ' · 시즌 OVR ' + entry.row.ovr + ' → BEST5 ★5 OVR <b>' + pcalc.ovr + '</b> · 💠 큐브 <b>' + st.cubeReq + '</b>개 필요</div>';
    h += '<p class="hint">베이스 카드가 <b>BEST5 ★5</b>(능력치 ×1.05 · 최대 훈련 10 · 강화 +3 보호 · 승급 불가)로 변신 — 강화 · 훈련 레벨 · 스킬 유지</p>';
    h += '</div></div>';

    h += '<div class="req-list">';
    h += '<div class="req-row ' + (st.baseOk ? 'ok' : 'bad') + '"><span class="req-ico">' + (st.baseOk ? '✅' : '❌') + '</span>'
      + '<span class="req-lab">베이스 카드 <small>같은 선수 · 같은 시즌(' + esc(entry.seasonLabel) + ') 카드 1장</small></span><span class="req-val">';
    if (!st.bases.length) {
      h += '<span class="req-none">없음 — ' + esc(entry.seasonLabel) + ' ' + esc(entry.name) + ' 카드를 먼저 보유해야 합니다</span>';
    } else {
      for (var i = 0; i < st.bases.length; i++) {
        var b = st.bases[i], bc = cardCalc(b);
        h += '<button type="button" class="mat-chip t-' + b.type + (b.uid === st.base.uid ? ' on' : '') + '" data-act="b5-base" data-uid="' + b.uid + '"><b>' + esc(bc.src.name) + '</b><i>' + esc(typeName(b.type)) + ' ★' + b.star + '</i><span>' + bc.ovr + '</span></button>';
      }
    }
    h += '</span></div>';
    h += reqRowHTML(st.cubeOk, '💠 홀로그램 큐브', st.cubeReq + '개', '보유 ' + st.cubeHave + '개 · 선수 OVR 기준 1~5개');
    h += reqRowHTML(st.ptOk, '포인트', fmtInt(BEST5_COST.pt) + ' P', '보유 ' + fmtInt(save.res.pt) + ' P');
    h += reqRowHTML(st.cashOk, '자금', '₩ ' + fmtCash(BEST5_COST.cash), '보유 ₩ ' + fmtCash(save.res.cash));
    var ok3 = st.mat3.length >= BEST5_COST.star3 || (st.jokerOk && st.joker3 > 0);
    var val3 = '선택 ' + st.mat3.length + ' / ' + BEST5_COST.star3 + (st.joker3 > 0 ? ' · 🃏 조커 ' + st.joker3 + '장 대체' : '');
    h += reqRowHTML(ok3 && st.jokerOk, '3★ 카드', val3, '아무거나 10장 · 재료로 소모');
    var jkVal = st.joker3 === 0 ? '사용 안 함' : ('<b>' + st.joker3 + '장 사용 예정</b> · 보유 ' + st.jokerTotal + '장' + (st.jokerOk ? '' : ' — 부족!'));
    h += '<div class="req-row ' + (st.jokerOk ? 'ok' : 'bad') + '"><span class="req-ico">🃏</span><span class="req-lab">조커 카드 <small>빈 자리 1칸 = 조커 1장 (별 등급 무관)</small></span><span class="req-val">' + jkVal + '</span></div>';
    h += '</div>';

    h += '<div class="btn-row rc-actions">'
      + '<button type="button" class="btn btn-outline btn-sm" data-act="b5-auto">⚡ 자동 선택</button>'
      + '<button type="button" class="btn btn-ghost btn-sm" data-act="b5-reset">선택 초기화</button>'
      + '<button type="button" class="btn btn-gold btn-lg rc-go" data-act="b5-recruit"' + (st.ready ? '' : ' disabled') + '>⭐ 영입</button>'
      + '</div>';
    if (!st.ready) h += '<p class="hint center rc-why">' + esc(best5MissingText(st)) + '</p>';

    var c3 = matCandidates(3, (st.base ? [st.base.uid] : []));
    h += '<div class="mat-pick"><div class="mp-title">3★ 재료 카드 고르기 <small>' + st.mat3.length + ' / ' + BEST5_COST.star3 + '장 · ★3 · 국대 제외 · 비선발·낮은 OVR 순</small></div>';
    if (!c3.length) h += '<div class="notice sm">고를 수 있는 3★ 카드가 없습니다' + (st.joker3 > 0 ? ' — 🃏 조커로 대체합니다.' : '.') + '</div>';
    else {
      h += '<div class="mat-pick-list">';
      for (var j = 0; j < c3.length; j++) h += matChipHTML(c3[j].card.uid, 'b5-pick', '3', st.mat3.indexOf(c3[j].card.uid) >= 0);
      h += '</div>';
    }
    h += '</div>';
    h += '</div>';
    return h;
  }

  function best5BodyHTML() {
    var pool = DATA.best5Pool || [];
    var filter = ui.b5Filter || 'owned';
    var rows = [], i;
    var ptOk = save.res.pt >= BEST5_COST.pt, cashOk = save.res.cash >= BEST5_COST.cash, cc = cubeCount();
    for (i = 0; i < pool.length; i++) {
      var e = pool[i];
      var done = ownsBest5Card(e);
      var hasBase = !done && baseCardsOfBest5(e).length > 0;
      var req = best5CubeReqOf(e.row.ovr);
      rows.push({ e: e, done: done, hasBase: hasBase, req: req, ready: hasBase && cc >= req && ptOk && cashOk });
    }
    var doneN = 0, ownedN = 0, readyN = 0;
    for (i = 0; i < rows.length; i++) { if (rows[i].done) doneN++; if (rows[i].hasBase) ownedN++; if (rows[i].ready) readyN++; }
    if (filter === 'owned' && ownedN === 0) filter = 'all';
    var list = rows.filter(function (r) {
      if (filter === 'owned') return r.hasBase;
      if (filter === 'ready') return r.ready;
      if (filter === 'done') return r.done;
      return true;
    });
    list.sort(function (a, b) {
      var pa = a.done ? 3 : (a.ready ? 0 : (a.hasBase ? 1 : 2)), pb = b.done ? 3 : (b.ready ? 0 : (b.hasBase ? 1 : 2));
      if (pa !== pb) return pa - pb;
      var so = seasonOrder(b.e.seasonKey) - seasonOrder(a.e.seasonKey);
      if (so !== 0) return so;
      return String(a.e.name).localeCompare(String(b.e.name), 'ko');
    });
    var h = '<div class="sub-body">';
    h += '<div class="rc-sum"><span>⭐ 영입 완료 <b>' + doneN + '</b></span><span>베이스 보유 <b>' + ownedN + '</b></span><span>영입 가능 <b>' + readyN + '</b></span><span>💠 큐브 <b>' + cc + '</b></span><span>보유 P <b>' + fmtInt(save.res.pt) + '</b></span><span>보유 ₩ <b>' + fmtCash(save.res.cash) + '</b></span><span>🃏 조커 <b>' + jokerCount() + '</b></span></div>';
    h += '<div class="chiprow rc-filters">'
      + filterChip('b5-filter', 'owned', '베이스 보유 ' + ownedN, filter)
      + filterChip('b5-filter', 'ready', '영입 가능 ' + readyN, filter)
      + filterChip('b5-filter', 'all', '전체 ' + rows.length, filter)
      + filterChip('b5-filter', 'done', '영입 완료 ' + doneN, filter) + '</div>';
    h += '<div class="rc-cand-list">';
    if (!list.length) h += '<div class="empty-box"><p>조건에 맞는 BEST5가 없습니다.</p></div>';
    for (i = 0; i < list.length; i++) {
      var r = list[i], en = r.e;
      var selected = ui.best5Sel && ui.best5Sel.key === best5KeyOf(en);
      var stateCls = r.done ? 'done' : (r.ready ? 'ready' : (r.hasBase ? 'base' : 'none'));
      var stateLab = r.done ? '영입 완료' : (r.ready ? '영입 가능' : (r.hasBase ? '재료 부족' : '베이스 없음'));
      h += '<div class="rc-item' + (selected ? ' open' : '') + '">';
      h += '<button type="button" class="rc-cand ' + stateCls + '" data-act="b5-cand" data-key="' + esc(best5KeyOf(en)) + '">'
        + '<span class="rc-c-ico">⭐</span>'
        + '<span class="rc-c-main"><b>' + esc(en.name) + '</b><small>' + esc(en.seasonLabel) + ' · ' + esc(en.row.pos) + ' · OVR ' + en.row.ovr + ' · 💠' + r.req + '</small></span>'
        + '<span class="rc-c-state ' + stateCls + '">' + stateLab + '</span>'
        + '<span class="rc-c-arrow">' + (selected ? '▲' : '▼') + '</span>'
        + '</button>';
      if (selected) {
        if (r.done) h += '<div class="rc-panel"><div class="notice ok">✅ 이미 이 시즌의 BEST5 카드를 보유한 선수입니다 — 영입 완료.</div></div>';
        else h += best5PanelHTML(en);
      }
      h += '</div>';
    }
    h += '</div>';
    h += '<p class="hint center">💠 홀로그램 큐브 = 선수 시즌 OVR 기준 결정적 산정: 74 이하 1개 · 75~79 2개 · 80~84 3개 · 85~89 4개 · 90 이상 5개 · 패스 보상 · 상점에서 획득</p>';
    h += '</div>';
    return h;
  }
  function best5ModalHTML(m) {
    var pool = DATA.best5Pool || [];
    return '<div class="sheet-head"><div class="stage-head"><span class="stage-step">⭐ BEST5 영입</span><h2 class="sheet-title">BEST5 영입 <span class="sheet-sub">역대 베스트 5 수상자 ' + pool.length + '장</span></h2>'
      + '<p class="stage-sub">베이스 카드 1장 + 💠 홀로그램 큐브 N개 + P 30,000 + ₩5,000만 + 3★ 10장 → ⭐ BEST5 ★5</p></div>'
      + '<button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>' + best5BodyHTML();
  }
  function best5PageHTML() {
    var pool = DATA.best5Pool || [];
    return subpageHeadHTML('⭐ BEST5 영입', '역대 베스트 5 수상자 ' + pool.length + '장 · 베이스 카드 1장 + 💠 홀로그램 큐브 N개 + P 30,000 + ₩5,000만 + 3★ 10장 → ⭐ BEST5 ★5')
      + '<div class="subpage-body">' + best5BodyHTML() + '</div>';
  }

  /* ---- v1.3.0: 🏆 영구결번 헌액 ---- */
  function retiredPanelHTML(entry) {
    var st = retiredStatus(entry);
    var pv = makePreview(entry.id, RETIRED_SEASON_KEY, 'retired', 5);
    var pcalc = cardCalc(pv);
    var ryr = entry.retiredYear ? String(entry.retiredYear) + '년' : '';
    var rdt = entry.retiredDate ? ' (' + entry.retiredDate + ')' : '';
    var h = '<div class="rc-panel ret-panel">';
    h += '<div class="rc-top">';
    h += '<div class="rc-card">' + cardShellHTML(pv, pcalc, '', { cls: 'pcard-big', tag: '🏆 영구결번', tagCls: 'is-ff' }) + '</div>';
    h += '<div class="rc-info">';
    h += '<div class="rc-name">' + esc(entry.name) + ' <span class="rc-flag">🏆</span></div>';
    h += '<div class="rc-meta">' + esc(entry.teamName) + ' · <b>#' + esc(String(entry.number)) + '</b> · ' + esc(ryr) + ' 영구결번 · ' + esc(entry.pos) + '<br>'
      + '전성기 ' + esc(entry.peakLabel || '—') + ' · 전성기 OVR ' + entry.row.ovr + ' → <b>영구결번 ★5 OVR ' + pcalc.ovr + '</b></div>';
    if (entry.memo) h += '<p class="rc-note">🏆 ' + esc(entry.memo) + '</p>';
    h += '<p class="hint">영구결번 시즌 · <b>★5 고정</b>(능력치 ×1.10 · 최대 훈련 10 · 강화 +5 보호 · 승급 불가) · 세트덱 포인트 8 · ' + esc(entry.teamName) + ' 프랜차이즈로 합산' + (entry.retiredDate ? ' · 헌액일 ' + esc(entry.retiredDate) : '') + '</p>';
    h += '</div></div>';

    if (st.owned) {
      h += '<div class="notice ok">✅ 이미 영구결번 카드를 보유한 선수입니다 — 헌액 완료. 영구결번 카드는 선수당 1장입니다.</div>';
    } else {
      h += '<div class="req-list">';
      h += reqRowHTML(st.ptOk, '포인트', fmtInt(RETIRED_COST.pt) + ' P', '보유 ' + fmtInt(save.res.pt) + ' P');
      h += reqRowHTML(st.cashOk, '자금', '₩ ' + fmtCash(RETIRED_COST.cash), '보유 ₩ ' + fmtCash(save.res.cash));
      h += reqRowHTML(st.cubeOk, '💠 홀로그램 큐브', RETIRED_COST.cube + '개', '보유 ' + st.cubeHave + '개');
      h += '</div>';
      h += '<div class="btn-row rc-actions">'
        + '<button type="button" class="btn btn-gold btn-lg rc-go" data-act="ret-induct"' + (st.ready ? '' : ' disabled') + '>🏆 영구결번 헌액</button>'
        + '</div>';
      if (!st.ready) h += '<p class="hint center rc-why">' + esc(retiredMissingText(st)) + '</p>';
    }
    h += '</div>';
    return h;
  }

  function retiredBodyHTML() {
    var pool = DATA.retiredPool || [];
    var rows = [], i;
    for (i = 0; i < pool.length; i++) {
      var e = pool[i];
      var st = retiredStatus(e);
      rows.push({ e: e, owned: st.owned, ready: st.ready, st: st });
    }
    rows.sort(function (a, b) {
      var pa = a.owned ? 2 : (a.ready ? 0 : 1), pb = b.owned ? 2 : (b.ready ? 0 : 1);
      if (pa !== pb) return pa - pb;
      var ya = Number(a.e.retiredYear) || 0, yb = Number(b.e.retiredYear) || 0;
      if (yb !== ya) return yb - ya;
      return String(a.e.name).localeCompare(String(b.e.name), 'ko');
    });
    var doneN = 0, readyN = 0;
    for (i = 0; i < rows.length; i++) { if (rows[i].owned) doneN++; else if (rows[i].ready) readyN++; }
    var h = '<div class="sub-body">';
    h += '<div class="rc-sum"><span>🏆 헌액 완료 <b>' + doneN + '</b></span><span>헌액 가능 <b>' + readyN + '</b></span><span>보유 P <b>' + fmtInt(save.res.pt) + '</b></span><span>보유 ₩ <b>' + fmtCash(save.res.cash) + '</b></span><span>💠 큐브 <b>' + cubeCount() + '</b></span></div>';
    h += '<div class="rc-cand-list">';
    if (!rows.length) h += '<div class="empty-box"><p>영구결번 데이터가 없습니다.</p></div>';
    for (i = 0; i < rows.length; i++) {
      var r = rows[i], en = r.e;
      var pv = cardCalc(makePreview(en.id, RETIRED_SEASON_KEY, 'retired', 5));
      var selected = ui.retiredSel && ui.retiredSel === en.id;
      var stateCls = r.owned ? 'done' : (r.ready ? 'ready' : 'none');
      var stateLab = r.owned ? '헌액 완료' : (r.ready ? '헌액 가능' : '자원 부족');
      h += '<div class="rc-item' + (selected ? ' open' : '') + '">';
      h += '<button type="button" class="rc-cand ' + stateCls + '" data-act="ret-cand" data-id="' + esc(en.id) + '">'
        + '<span class="rc-c-ico">🏆</span>'
        + '<span class="rc-c-main"><b>' + esc(en.name) + ' <em class="ret-no-inline">#' + esc(String(en.number)) + '</em></b><small>' + esc(en.teamName) + ' · ' + esc(String(en.retiredYear)) + ' 영구결번 · ' + esc(en.pos) + ' · 전성기 OVR ' + en.row.ovr + ' → ★5 OVR <b>' + pv.ovr + '</b></small></span>'
        + '<span class="rc-c-state ' + stateCls + '">' + stateLab + '</span>'
        + '<span class="rc-c-arrow">' + (selected ? '▲' : '▼') + '</span>'
        + '</button>';
      if (selected) h += retiredPanelHTML(en);
      h += '</div>';
    }
    h += '</div>';
    h += '<p class="hint center">구단 공식 영구결번 ' + pool.length + '명 · 영구결번 시즌 · ★5 고정 · 능력치 ×1.10 · 세트덱 포인트 8 · 헌액 비용 P ' + fmtInt(RETIRED_COST.pt) + ' + ₩' + fmtCash(RETIRED_COST.cash) + ' + 💠 큐브 ' + RETIRED_COST.cube + '개</p>';
    h += '</div>';
    return h;
  }

  function retiredPageHTML() {
    var pool = DATA.retiredPool || [];
    return subpageHeadHTML('🏆 영구결번 헌액', '구단 공식 영구결번 ' + pool.length + '명 · P ' + fmtInt(RETIRED_COST.pt) + ' + ₩' + fmtCash(RETIRED_COST.cash) + ' + 💠 큐브 ' + RETIRED_COST.cube + '개 → 🏆 영구결번 ★5 (능력치 ×1.10 · 영구결번 시즌)')
      + '<div class="subpage-body">' + retiredBodyHTML() + '</div>';
  }

  function fanfareHTML(m) {
    var c = findCard(m.uid);
    if (!c) return '<div class="modal-overlay" id="modalOverlay"><div class="sheet sheet-narrow">' + sheetWrap('연출', '<div class="notice">카드를 찾을 수 없습니다.</div>') + '</div></div>';
    var calc = cardCalc(c), src = calc.src;
    var theme = m.theme === 'best5' ? 'best5' : (m.theme === 'retired' ? 'retired' : 'national');
    var isRet = theme === 'retired';
    var isNat = theme === 'national';
    var title = isRet ? '🏆 영구결번 헌액!' : (isNat ? '🇰🇷 대한민국 대표팀 소집!' : '⭐ BEST5 영입!');
    var sub = isRet ? '영구결번 ★5 카드 탄생' : (isNat ? '국대 ★5 카드 탄생' : 'BEST5 ★5 카드 탄생');
    var em = isRet ? '🏆' : (isNat ? '🇰🇷' : '⭐');
    var hint = isRet ? '능력치 ×1.10 · 강화×훈련×스킬 유지 · 최대 훈련 10 · 강화 +5 보호' : ('능력치 ×1.05 · 강화·훈련·스킬 유지' + (isNat ? ' · 최대 훈련 10 · 강화 +5 보호' : ' · 최대 훈련 10 · 강화 +3 보호'));
    return '<div class="modal-overlay ff-overlay" id="modalOverlay"><div class="fanfare ff-' + theme + '">'
      + '<div class="ff-bg"></div>'
      + '<div class="ff-rays"></div>'
      + '<div class="ff-ring"></div>'
      + '<div class="ff-emblem">' + em + '</div>'
      + '<div class="ff-flash"></div>'
      + '<div class="ff-title">' + title + '</div>'
      + '<div class="ff-sub">' + esc(src.name) + (isRet && src.number !== undefined ? ' #' + esc(String(src.number)) : '') + ' — ' + sub + ' · ' + esc(seasonLabel(c.seasonKey)) + '</div>'
      + '<div class="ff-card">' + cardShellHTML(c, calc, '', { cls: 'pcard-big', tag: isRet ? '🏆 영구결번' : (isNat ? '🇰🇷 국대' : '⭐ BEST5'), tagCls: 'is-ff' }) + '</div>'
      + '<div class="ff-hint">' + hint + '</div>'
      + '<button type="button" class="btn btn-primary btn-lg ff-btn" data-act="modal-close">확인</button>'
      + '</div></div>';
  }

  /* ---- 🛒 상점 (v1.2.0.5) ---- */
  function shopQtyOf(id) { return clamp(Math.floor(Number(ui.shopQty[id]) || 1), 1, 99); }
  function priceText(item, qty) {
    var t = item.price * (qty || 1);
    return item.cur === 'pt' ? 'P ' + fmtInt(t) : '₩ ' + fmtCash(t);
  }
  function shopRowHTML(item) {
    var qty = shopQtyOf(item.id);
    var total = item.price * qty;
    var canAfford = item.cur === 'pt' ? save.res.pt >= total : save.res.cash >= total;
    return '<div class="shop-row">'
      + '<span class="shop-ico">' + item.ico + '</span>'
      + '<span class="shop-main"><b>' + esc(item.name) + '</b><small>' + esc(item.desc) + '</small></span>'
      + '<span class="shop-price">' + priceText(item, 1) + '</span>'
      + '<div class="shop-buy">' + stepperHTML('shop-qty', 'data-item="' + item.id + '"', qty, qty <= 1, qty >= 99)
      + '<button type="button" class="btn btn-primary btn-sm shop-buy-btn' + (canAfford ? '' : ' is-poor') + '" data-act="shop-buy" data-item="' + item.id + '">구매 <small>' + priceText(item, qty) + '</small></button></div>'
      + '</div>';
  }
  function jokerCardHTML(item) {
    var qty = shopQtyOf(item.id), own = save.res.joker[item.star] || 0;
    var total = item.price * qty, canAfford = save.res.cash >= total;
    return '<div class="joker-card sj' + item.star + '">'
      + '<div class="jc-top"><span class="stars s' + item.star + '">' + starsHTML(item.star) + '</span><span class="jc-ovr">OVR <b>?</b></span></div>'
      + '<div class="jc-face">🃏</div><div class="jc-name">조커 카드 ★' + item.star + '</div>'
      + '<div class="jc-own">보유 <b>' + own + '</b>장 · 가격 ₩ ' + fmtCash(item.price) + '</div>'
      + '<div class="jc-buy">' + stepperHTML('shop-qty', 'data-item="' + item.id + '"', qty, qty <= 1, qty >= 99) + '</div>'
      + '<button type="button" class="btn btn-primary btn-sm btn-block shop-buy-btn' + (canAfford ? '' : ' is-poor') + '" data-act="shop-buy" data-item="' + item.id + '">구매 <small>' + priceText(item, qty) + '</small></button>'
      + '</div>';
  }
  function shopHTML() {
    var h = '', i;
    h += '<section class="page-head"><h1>🛒 상점</h1><p class="page-sub">포인트 · 자금으로 강화·훈련 아이템과 조커 카드를 구매합니다 · 보유 P <b>' + fmtInt(save.res.pt) + '</b> · ₩ <b>' + fmtCash(save.res.cash) + '</b> · 💠 <b>' + fmtInt(cubeCount()) + '</b> · 🃏 <b>' + jokerCount() + '</b></p></section>';
    h += '<section class="panel shop-panel"><div class="sec-head"><h2>🎒 강화 · 훈련 아이템</h2><span class="sec-sub">자금 ₩</span></div><div class="shop-list">';
    for (i = 0; i < SHOP_ITEMS.length; i++) if (SHOP_ITEMS[i].cat === 'item') h += shopRowHTML(SHOP_ITEMS[i]);
    h += '</div></section>';
    h += '<section class="panel shop-panel"><div class="sec-head"><h2>🎴 훈련 카드 · ⚒ 강화 카드</h2><span class="sec-sub">포인트 P</span></div><div class="shop-list">';
    for (i = 0; i < SHOP_ITEMS.length; i++) if (SHOP_ITEMS[i].cat === 'card') h += shopRowHTML(SHOP_ITEMS[i]);
    h += '</div></section>';
    h += '<section class="panel shop-panel joker-panel"><div class="sec-head"><h2>🃏 조커 카드 <span class="pill">OVR ? · 능력치 없음</span></h2><span class="sec-sub">자금 ₩ · 보유 ' + jokerCount() + '장</span></div>';
    h += '<p class="hint">조커 카드는 <b>어떤 카드든 1장 대체</b>합니다 — 🇰🇷 국가대표 소집(4★·3★ 자리) · ⭐ BEST5 영입(3★ 자리) · 훈련 카드 · 강화 카드 재료 자리(「🃏 조커 사용」 토글). <b>경기 출전 · 라인업 등록 불가</b>. ★ 등급과 무관하게 1장 = 아무 카드 1장.</p>';
    h += '<div class="joker-grid">';
    for (i = 0; i < SHOP_ITEMS.length; i++) if (SHOP_ITEMS[i].cat === 'joker') h += jokerCardHTML(SHOP_ITEMS[i]);
    h += '</div>';
    h += '<div class="joker-own-line">보유 조커: ★1 <b>' + (save.res.joker[1] || 0) + '</b> · ★2 <b>' + (save.res.joker[2] || 0) + '</b> · ★3 <b>' + (save.res.joker[3] || 0) + '</b> · ★4 <b>' + (save.res.joker[4] || 0) + '</b> · ★5 <b>' + (save.res.joker[5] || 0) + '</b> — 총 <b>' + jokerCount() + '</b>장</div>';
    h += '</section>';
    return h;
  }

  function ticketResultHTML(m) {
    var c = findCard(m.uid);
    if (!c) return sheetWrap('결과', '<div class="notice">카드를 찾을 수 없습니다.</div>');
    var calc = cardCalc(c);
    var h = '<div class="sheet-head"><h2 class="sheet-title">' + esc(m.title || '🎉 획득!') + '</h2><button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    h += '<div class="sheet-body"><div class="pickdone-card">' + cardShellHTML(c, calc, '', { cls: 'pcard-big', tag: m.isNew ? 'NEW' : '중복', tagCls: m.isNew ? 'is-new' : 'is-dup' }) + '</div>';
    h += '<p class="center hint"><b>' + esc(calc.src.name) + '</b> — ' + calc.spec.name + ' ★' + c.star + ' · ' + esc(seasonLabel(c.seasonKey)) + ' · ' + esc(calc.src.team) + '</p>';
    if (m.note) h += '<p class="center hint">' + esc(m.note) + '</p>';
    h += '<div class="btn-row"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="modal-close">확인</button></div></div>';
    return h;
  }

  function modalHTML(m) {
    if (m.kind === 'fanfare') return fanfareHTML(m);
    var inner = '', cls = 'sheet';
    if (m.kind === 'detail') { inner = detailSheetHTML(m); cls += ' sheet-wide'; }
    else if (m.kind === 'national') { inner = nationalModalHTML(m); cls += ' sheet-wide'; }
    else if (m.kind === 'best5Recruit') { inner = best5ModalHTML(m); cls += ' sheet-wide'; }
    else if (m.kind === 'res') { inner = sheetWrap('보유 재화 · 아이템', resModalHTML()); }
    else if (m.kind === 'help') { inner = helpSheetHTML(m); cls += ' sheet-wide'; }
    else if (m.kind === 'lineupPick') { inner = lineupPickHTML(m); cls += ' sheet-wide'; }
    else if (m.kind === 'confirm') { inner = confirmHTML(m.opts || {}); cls += ' sheet-narrow'; }
    else if (m.kind === 'stage') { var st = stageModalHTML(m.stage); inner = st.html; if (st.wide) cls += ' sheet-wide'; }
    else if (m.kind === 'roundResult') { inner = roundResultHTML(m.data); }
    else if (m.kind === 'poResult') { inner = poResultHTML(m.data); }
    else if (m.kind === 'seasonEnd') { inner = seasonEndHTML(); }
    else if (m.kind === 'pickDone') { inner = pickDoneHTML(m.uid); cls += ' sheet-narrow'; }
    else if (m.kind === 'posPick') { inner = posPickHTML(); }
    else if (m.kind === 'playerPick') { inner = playerPickHTML(m); cls += ' sheet-wide'; }
    else if (m.kind === 'best5Pick') { inner = best5PickHTML(); cls += ' sheet-wide'; }
    else if (m.kind === 'fiveStarPick') { inner = fiveStarPickHTML(); cls += ' sheet-wide'; }
    else if (m.kind === 'ticketResult') { inner = ticketResultHTML(m); cls += ' sheet-narrow'; }
    else { inner = sheetWrap('알림', '<div class="notice">표시할 내용이 없습니다.</div>'); }
    return '<div class="modal-overlay" id="modalOverlay"><div class="' + cls + '">' + inner + '</div></div>';
  }

  /* ---------------------------------------------------------------
     22. 카드 상세 모달
     --------------------------------------------------------------- */
  function typeDesc(c) {
    var yr = seasonLabel(c.seasonKey);
    switch (c.type) {
      case 'live': return '2026–27 라이브 카드 · 능력치 ×1.00 · 최대 훈련 2/4/6/8/10 (+돌파 5) · 강화 실패 하락 없음 · 같은 선수 라이브 카드 2장으로 승급';
      case 'season': return yr + ' 시즌 카드 · 능력치 ×1.00 · ★은 시즌 OVR 티어(최소 ★3) · 강화 +5까지 하락 없음 · 같은 선수·같은 시즌 시즌 카드 2장으로 승급';
      case 'impact': return '임팩트 ★4 고정 · 능력치 ×1.04 · 최대 훈련 8 (+돌파 5) · 강화 +7까지 하락 없음 · 승급 불가';
      case 'signature': return '시그니처 ★5 고정 · 능력치 ×1.08 · 최대 훈련 15 (돌파로 25) · 강화 +5까지 하락 없음 · 승급 불가';
      case 'best5': return 'KBL 베스트 5(BEST5) ★5 고정 · 능력치 ×1.05 · 최대 훈련 10 (+돌파 5) · 강화 +3까지 하락 없음 · 승급 불가';
      case 'allstar': return '올스타 ★5 고정 · 능력치 ×1.05 · 최대 훈련 10 (+돌파 5) · 강화 실패 하락 없음 · 승급 불가';
      case 'national': return '국대 ★5 고정 · 실제 국가대표 선발 선수 · 능력치 ×1.05 · 최대 훈련 10 (+돌파 5) · 강화 +5까지 하락 없음 · 승급 불가';
      case 'retired': return '영구결번 ★5 고정 · 구단 공식 영구결번 선수' + (c && cardSrc(c) && cardSrc(c).number !== undefined ? ' (#' + cardSrc(c).number + (cardSrc(c).retiredYear ? ' · ' + cardSrc(c).retiredYear + '년 헌액' : '') + ')' : '') + ' · 영구결번 시즌 · 능력치 ×1.10 · 최대 훈련 10 (+돌파 5) · 강화 +5까지 하락 없음 · 승급 불가';
      default: return '';
    }
  }

  function statListHTML(calc) {
    var s = '<div class="stat-list">';
    for (var i = 0; i < 6; i++) {
      var k = AB_KEYS[i];
      var bv = calc.base[k], fv = calc.final[k], gain = r1(fv - bv);
      var wB = Math.min(100, bv / 1.35), wG = Math.max(0, Math.min(100 - wB, gain / 1.35));
      s += '<div class="stat-row"><span class="stat-name">' + AB_NAME[k] + '</span>'
        + '<div class="stat-bar"><span class="sb-base" style="width:' + wB.toFixed(1) + '%"></span><span class="sb-gain" style="width:' + wG.toFixed(1) + '%"></span></div>'
        + '<span class="stat-val">' + fmtAb(fv) + '</span>'
        + '<span class="stat-gain">' + (gain > 0 ? '+' + fmtAb(gain) : '') + '</span></div>';
    }
    return s + '</div>';
  }

  function detailSheetHTML(m) {
    var c = findCard(m.uid);
    if (!c) return sheetWrap('카드', '<div class="notice">카드를 찾을 수 없습니다.</div>');
    var calc = cardCalc(c);
    var src = calc.src, spec = calc.spec;
    var lp = livePlayer(src.id);
    var liveMatch = !!(lp && lp.name === src.name);
    var photo = src.id && !src.noPhoto ? playerPhotoURL(src.id) : SILHOUETTE;
    var yr = seasonLabel(c.seasonKey);
    var isRet = c.type === 'retired';
    var retNo = isRet && src.number !== undefined && src.number !== null ? String(src.number) : '';
    var fname = franchiseName(src.teamId);
    var tab = m.tab || 'train';
    var head = '<div class="sheet-head"><h2 class="sheet-title">' + esc(src.name) + '<span class="sheet-sub">' + esc(spec.name) + ' · ' + (isRet ? ('#' + esc(retNo || '-') + (src.retiredYear ? ' · ' + esc(String(src.retiredYear)) + '년 헌액' : '')) : esc(yr)) + '</span></h2>'
      + '<button type="button" class="sheet-x" data-act="modal-close" aria-label="닫기">✕</button></div>';
    var b = '';
    b += '<div class="detail-top">';
    b += '<div class="detail-photo type-' + c.type + ' star-' + c.star + '"><img src="' + esc(photo) + '" alt="' + esc(src.name) + '"' + (src.id && !src.noPhoto ? '' : ' class="is-sil"') + ' onerror="KBL.photoFail(this)">'
      + (isRet && retNo ? '<span class="ret-jersey" aria-label="등번호 ' + esc(retNo) + '">#' + esc(retNo) + '</span>' : '')
      + '<span class="tbadge t-' + c.type + '">' + esc(spec.name) + '</span><span class="ybadge">' + esc(retNo ? ('#' + retNo + (src.retiredYear ? ' · ' + src.retiredYear : '')) : yr) + '</span></div>';
    b += '<div class="detail-info">';
    b += '<div class="detail-row1"><span class="stars s' + c.star + '">' + starsHTML(c.star) + '</span><span class="poschip pos-' + src.pos + '">' + src.pos + '</span>'
      + (isRet && retNo ? '<span class="backno ret">#' + esc(retNo) + '</span>' : (liveMatch && lp.back ? '<span class="backno">#' + esc(String(lp.back)) + '</span>' : '')) + '</div>';
    b += '<div class="detail-ovr"><small>OVR</small><b>' + calc.ovr + '</b>' + (calc.ovr !== src.ovr ? '<span class="ovr-pot">' + (isRet ? '전성기 OVR ' : '시즌 OVR ') + src.ovr + '</span>' : '') + '</div>';
    b += '<p class="detail-meta">' + esc(src.team) + ' · ' + (isRet ? ('#' + esc(retNo || '-') + ' 영구결번' + (src.retiredYear ? ' · ' + esc(String(src.retiredYear)) + '년 헌액' : '')) : esc(yr)) + '<br><span class="dim">프랜차이즈 ' + esc(fname) + (isRet && src.peakLabel ? ' · 전성기 ' + esc(src.peakLabel) : '') + '</span></p>';
    var luSlot = starterUidMap()[c.uid];
    var bIdx = benchUidMap()[c.uid];
    b += '<div class="detail-badges">' + (luSlot !== undefined ? '<span class="badge starter">👥 선발 · ' + LINEUP_SLOTS[luSlot].name + '</span>' : (bIdx !== undefined ? '<span class="badge bench">🔄 벤치 ' + (bIdx + 1) + '</span>' : '')) + '<span class="badge">강화 +' + c.enh + ' / +' + calc.maxEnh + '</span><span class="badge">훈련 LV ' + c.trainLv + ' / ' + calc.maxTrain + '</span>'
      + '<span class="badge sd">🃏 세트덱 포인트 ' + setPointOf(c) + '</span><span class="badge">' + (isRet ? '전성기 ' : '잠재 ') + esc(src.pos) + ' OVR ' + src.ovr + '</span></div>';
    b += '</div></div>';
    b += '<p class="type-desc"><b>' + esc(spec.name) + '</b> — ' + esc(typeDesc(c)) + '</p>';
    if (isRet) b += '<div class="ret-memo"><b>🏆 ' + esc(String(src.retiredYear || '')) + '년 영구결번 · #' + esc(retNo || '-') + '</b>' + (src.memo ? '<br>' + esc(src.memo) : '') + '</div>';
    b += statListHTML(calc);
    b += '<div class="skill-row"><span class="skill-chip">🎯 ' + esc(calc.skill.name) + ' <b>Lv.' + calc.skill.lv + '</b></span><span class="hint">강화 +3·+5·+7·+9 달성 시 스킬 레벨 +1</span></div>';
    b += '<div class="dtab-bar">'
      + dtabBtn('train', '🎓 훈련', tab) + dtabBtn('enh', '⚒ 강화', tab) + dtabBtn('limit', '🔓 한계 돌파', tab) + dtabBtn('promo', '⬆️ 승급', tab)
      + '</div>';
    if (tab === 'train') b += trainTabHTML(c, calc);
    else if (tab === 'enh') b += enhTabHTML(c, calc);
    else if (tab === 'limit') b += limitTabHTML(c, calc);
    else b += promoHTML(c, calc);
    return head + '<div class="sheet-body">' + b + '</div>';
  }

  function dtabBtn(key, label, cur) {
    return '<button type="button" class="dtab' + (cur === key ? ' on' : '') + '" data-act="dtab" data-dtab="' + key + '">' + label + '</button>';
  }

  function trainResultHTML(r) {
    return '<div class="result-box win"><div class="rb-line"><b>🎉 훈련 LV ' + r.level + ' 달성!</b> <span class="cost">P -' + fmtInt(r.cost) + '</span></div>'
      + '<div class="rb-sub">능력치: ' + esc(r.allocText) + '</div>'
      + (r.atMax ? '<div class="rb-sub warn">최대 레벨 도달 — 돌파가 필요합니다.</div>' : '') + '</div>';
  }

  function trainTabHTML(c, calc) {
    var atMax = c.trainLv >= calc.maxTrain;
    var req = calc.trainReq, exp = c.trainExp;
    var pct = atMax ? 100 : Math.min(100, Math.round(exp / req * 100));
    var canReroll = c.trainLv >= calc.baseMaxTrain && (save.res.reroll || 0) > 0 && calc.trainSum > 0;
    var h = '<div class="tpanel">';
    h += '<div class="tp-head"><span class="tp-title">훈련 LV <b>' + c.trainLv + '</b><span class="tp-of"> / ' + calc.maxTrain + '</span></span>'
      + '<span class="tp-exp">' + (atMax ? '<em class="warn">최대 레벨 달성 — 돌파 필요</em>' : fmtInt(exp) + ' / ' + fmtInt(req) + ' EXP') + '</span></div>';
    h += '<div class="gauge"><span class="gauge-fill' + (atMax ? ' full' : (pct >= 100 ? ' full' : '')) + '" style="width:' + pct + '%"></span></div>';
    if (atMax) {
      h += '<div class="notice warn">훈련 최대 레벨 달성 — 돌파 필요</div>';
      h += '<div class="btn-row">'
        + '<button type="button" class="btn btn-primary" data-act="train-break" data-uid="' + c.uid + '"' + ((save.res.tbreak || 0) > 0 ? '' : ' disabled') + '>🎫 훈련 돌파 <small>돌파권 ' + (save.res.tbreak || 0) + '장</small></button>'
        + '<button type="button" class="btn btn-ghost" data-act="train-reroll" data-uid="' + c.uid + '"' + (canReroll ? '' : ' disabled') + '>🔄 훈련 재분배 <small>재분배권 ' + (save.res.reroll || 0) + '장</small></button>'
        + '</div>';
      h += '<p class="hint">훈련 돌파권 1장 → 최대 훈련 레벨 +5 (최대 ' + calc.maxTrain + ' → ' + (calc.maxTrain + 5) + ')<br>재분배: 최대 레벨 도달 시 훈련 능력치(총 ' + fmtAb(calc.trainSum) + ')를 다시 무작위 분배</p>';
    } else {
      var full = exp >= req;
      var cost = trainCostOf(c);
      h += '<div class="btn-row">'
        + '<button type="button" class="btn btn-primary btn-lg" data-act="train-levelup" data-uid="' + c.uid + '"' + (full ? '' : ' disabled') + '>레벨업 <small>P ' + fmtInt(cost) + '</small></button>'
        + '<button type="button" class="btn btn-ghost" data-act="train-reroll" data-uid="' + c.uid + '"' + (canReroll ? '' : ' disabled') + '>🔄 재분배 <small>' + (save.res.reroll || 0) + '장</small></button>'
        + '</div>';
      h += '<p class="hint">' + (full
        ? '<b class="ok">게이지 가득!</b> 레벨업하면 포인트 ' + fmtInt(cost) + ' 소모, 능력치 6종에 <b>총 +3</b> 랜덤 분배.'
        : '훈련 카드를 넣어 게이지를 채우세요. 실패 없음 · 레벨업당 포인트 ' + fmtInt(cost) + ' 소모 · 총 +3 능력치 랜덤 분배.') + '</p>';
      if (!full) h += trainPickHTML(c);
    }
    if (ui.lastTrain) h += trainResultHTML(ui.lastTrain);
    h += '</div>';
    return h;
  }

  function jokerToggleHTML(act, on, total, desc) {
    return '<div class="joker-toggle-row' + (on ? ' on' : '') + '">'
      + '<button type="button" class="btn btn-sm joker-toggle' + (on ? ' on' : '') + '" data-act="' + act + '" aria-pressed="' + (on ? 'true' : 'false') + '">🃏 조커 사용 ' + (on ? 'ON' : 'OFF') + '</button>'
      + '<span class="jt-desc">보유 <b>' + total + '</b>장 · ' + desc + '</span></div>';
  }

  function trainPickHTML(c) {
    var jokerTotal = jokerCount();
    var useJk = !!ui.trainJoker && jokerTotal > 0;
    var totalSel = 0, expSel = 0, needJk = 0, ownedTotal = 0, s;
    for (s = 1; s <= 5; s++) {
      var ownN = save.res.tc[s] || 0, selN = ui.trainSel[s] || 0;
      ownedTotal += ownN; totalSel += selN; expSel += selN * TRAIN_CARD_EXP[s];
      needJk += Math.max(0, selN - ownN);
    }
    var h = '';
    if (jokerTotal > 0) h += jokerToggleHTML('train-joker', useJk, jokerTotal, '조커 1장 = 아무 훈련 카드 1장 대체 (별 등급 무관 · ★ 선택한 카드의 경험치)');
    if (ownedTotal <= 0 && !useJk) return h + '<div class="notice">훈련 카드가 없습니다 — 경기 보상 · 상점에서 모으세요. (🃏 조커 카드가 있으면 훈련 카드로 쓸 수 있습니다)</div>';
    h += '<h3 class="tp-sec">훈련 카드 넣기 <small>최대 ' + TRAIN_MAX_PER_LV + '장 · 1회 투입</small></h3>';
    for (s = 1; s <= 5; s++) {
      var own = save.res.tc[s] || 0, sel = ui.trainSel[s] || 0;
      var maxOwn = own + (useJk ? jokerTotal : 0);
      h += '<div class="pick-row"><span class="pick-star s' + s + '">★' + s + '</span>'
        + '<span class="pick-info">보유 <b>' + own + '</b>장' + (useJk ? ' <em class="jk">+🃏' + jokerTotal + '</em>' : '') + ' · +' + fmtInt(TRAIN_CARD_EXP[s]) + ' EXP</span>'
        + stepperHTML('train-step', 'data-star="' + s + '"', sel, sel <= 0, sel >= maxOwn || totalSel >= TRAIN_MAX_PER_LV) + '</div>';
    }
    var jkOk = needJk <= jokerTotal;
    h += '<div class="sel-bar"><span>선택 <b>' + totalSel + '</b>/' + TRAIN_MAX_PER_LV + '장 · +<b>' + fmtInt(expSel) + '</b> EXP'
      + (needJk > 0 ? ' · 🃏 조커 <b class="' + (jkOk ? 'jk' : 'bad') + '">' + needJk + '</b>장 사용' + (jkOk ? '' : ' (부족! 보유 ' + jokerTotal + ')') : '')
      + '</span>'
      + '<button type="button" class="btn btn-primary" data-act="train-insert" data-uid="' + c.uid + '"' + (totalSel > 0 && jkOk ? '' : ' disabled') + '>훈련 카드 넣기</button></div>';
    h += '<p class="hint">게이지를 넘는 초과 경험치는 사라집니다. 🃏 조커는 고른 ★의 훈련 카드 1장을 대체합니다.</p>';
    return h;
  }

  function protectText(c) {
    var spec = TYPE_SPEC[c.type] || TYPE_SPEC.live;
    var p = protectOf(c);
    if (p >= 90) return spec.name + ' 카드는 실패해도 하락이 없습니다';
    return spec.name + ' 카드는 +' + p + '까지 실패해도 하락하지 않습니다 (보호 구간)';
  }

  function cardShortLabel(d) {
    return typeName(d.type) + ' ★' + d.star + ' · ' + seasonLabel(d.seasonKey) + ' · +' + d.enh;
  }

  function enhResultHTML(r) {
    if (r.success) {
      var s = '<div class="result-box win"><div class="rb-line"><b>✅ 강화 성공!</b> +' + r.from + ' → +' + r.to
        + (r.crit ? ' <span class="crit">🔥 강화 크리티컬! +2</span>' : '') + '</div>';
      if (r.allocText) s += '<div class="rb-sub">능력치: ' + esc(r.allocText) + '</div>';
      if (r.skillUp) s += '<div class="rb-sub skillup">🎯 스킬 레벨 상승! ' + esc(r.skillName) + ' Lv.' + r.skillLv + '</div>';
      if (r.needLimit) s += '<div class="rb-sub warn">한계 돌파 가능! [한계 돌파] 탭에서 최대 강화를 +' + (r.maxEnh + 1) + '까지 올릴 수 있습니다.</div>';
      else if (r.reachedMax && r.maxEnh >= ENH_MAX_HARD) s += '<div class="rb-sub ok">최대 강화 +10 달성!</div>';
      return s + '</div>';
    }
    return '<div class="result-box lose"><div class="rb-line"><b>💥 강화 실패…</b> +' + r.from + ' → +' + r.to
      + (r.dropped > 0 ? ' <span class="drop">하락 -' + r.dropped + '</span>' : ' <span class="safe">하락 없음 (보호)</span>') + '</div>'
      + '<div class="rb-sub">다음 시도 확률 보정 +' + ENH_FAIL_BONUS + '%p 누적 (현재 +' + r.failBonusAfter + '%p)</div></div>';
  }

  function enhLogHTML(log) {
    var h = '<div class="enh-log"><div class="el-title">연속 강화 로그 <small>' + log.length + '회</small></div>';
    for (var i = 0; i < log.length; i++) {
      var r = log[i];
      h += '<div class="log-line ' + (r.success ? 'win' : 'lose') + '"><span>' + (i + 1) + '</span>'
        + (r.success ? ('성공' + (r.crit ? ' 🔥크리티컬' : '') + ' +' + r.from + '→+' + r.to) : ('실패 +' + r.from + '→+' + r.to + (r.dropped ? ' (-' + r.dropped + ')' : '')))
        + '</div>';
    }
    return h + '</div>';
  }

  function enhTabHTML(c, calc) {
    var atMax = c.enh >= calc.maxEnh;
    var h = '<div class="tpanel">';
    var pv = enhPreview(c, ui.enhSel);
    var nextLv = atMax ? calc.maxEnh : Math.min(calc.maxEnh, c.enh + 1);
    h += '<div class="enh-head">'
      + '<div class="enh-lv"><small>강화</small><b>+' + c.enh + '</b><span class="arrow">→</span><b class="' + (atMax ? 'dim' : 'up') + '">' + (atMax ? 'MAX' : '+' + nextLv) + '</b></div>'
      + '<div class="enh-prob"><b>' + (atMax ? '—' : pv.rate + '%') + '</b><small>성공 확률</small></div>'
      + '<div class="enh-prob crit"><b>' + (atMax ? '—' : pv.crit + '%') + '</b><small>강화 크리티컬</small></div>'
      + '</div>';
    if (atMax) {
      h += '<div class="notice ' + (calc.maxEnh < ENH_MAX_HARD ? 'warn' : 'ok') + '">' + (calc.maxEnh < ENH_MAX_HARD ? '최대 강화(+' + calc.maxEnh + ') 도달 — 한계 돌파가 필요합니다.' : '최대 강화 +10 달성!') + '</div>';
      if (calc.maxEnh < ENH_MAX_HARD) h += '<button type="button" class="btn btn-outline" data-act="dtab" data-dtab="limit">한계 돌파 화면으로 →</button>';
    } else {
      h += '<div class="rate-break"><span>기본 <b>' + ENH_RATE_BASE[c.enh] + '%</b></span><span>재료 <b>+' + pv.bonus + '%p</b></span><span>실패 보정 <b>+' + pv.failBonus + '%p</b></span><span class="rb-total">= <b>' + pv.rate + '%</b></span></div>';
      h += '<p class="hint">' + esc(protectText(c)) + ' · 최대 강화 +' + calc.maxEnh + ' (한계 돌파 ' + (c.limitLv || 0) + '/5) · 실패 시 확률 +' + ENH_FAIL_BONUS + '%p 누적(최대 +' + ENH_FAIL_CAP + '%p)</p>';
      var ownedTotal = 0, s, jt = pv.jokerTotal, useJk = !!ui.enhSel.joker && jt > 0;
      for (s = 1; s <= 5; s++) ownedTotal += save.res.hc[s] || 0;
      if (jt > 0) h += jokerToggleHTML('enh-joker', useJk, jt, '조커 1장 = 아무 강화 카드 1장 대체 (별 등급 무관 · ★ 선택한 카드의 확률 보정)');
      if (ownedTotal <= 0 && !useJk) h += '<div class="notice">강화 카드가 없습니다 — 경기 보상 · 상점에서 모으세요. (🃏 조커 카드가 있으면 강화 카드로 쓸 수 있습니다)</div>';
      h += '<h3 class="tp-sec">강화 카드 <small>1장당 +2 / +4 / +7 / +10 / +15%p · 최대 ' + ENH_MAX_MATERIALS + '장</small></h3>';
      for (s = 1; s <= 5; s++) {
        var own = save.res.hc[s] || 0, sel = ui.enhSel.cards[s] || 0;
        var maxOwn = own + (useJk ? jt : 0);
        h += '<div class="pick-row"><span class="pick-star s' + s + '">★' + s + '</span>'
          + '<span class="pick-info">보유 <b>' + own + '</b>장' + (useJk ? ' <em class="jk">+🃏' + jt + '</em>' : '') + ' · +' + ENH_CARD_BONUS[s] + '%p</span>'
          + stepperHTML('enh-step', 'data-star="' + s + '"', sel, sel <= 0, sel >= maxOwn || pv.count >= ENH_MAX_MATERIALS) + '</div>';
      }
      var dups = [];
      for (var i = 0; i < save.roster.length; i++) { var x = save.roster[i]; if (x.uid !== c.uid && x.id === c.id && x.type !== 'retired') dups.push(x); }
      if (dups.length) {
        h += '<h3 class="tp-sec">동일 선수 카드 <small>1장당 크리티컬 +' + ENH_CRIT_DUP + '%p · 성공 시 +2 강화</small></h3><div class="dup-list">';
        for (i = 0; i < dups.length; i++) {
          var d = dups[i];
          var on = ui.enhSel.dups.indexOf(d.uid) >= 0;
          h += '<button type="button" class="dupbtn' + (on ? ' on' : '') + '" data-act="enh-dup" data-uid="' + d.uid + '">' + esc(cardShortLabel(d)) + ' <b>' + cardCalc(d).ovr + '</b></button>';
        }
        h += '</div>';
      }
      h += '<div class="sel-bar"><span>재료 <b>' + pv.count + '</b>/' + ENH_MAX_MATERIALS + '장 · 확률 <b>' + pv.rate + '%</b> · 크리티컬 <b>' + pv.crit + '%</b>'
        + (pv.needJoker > 0 ? ' · 🃏 조커 <b class="' + (pv.jokerOk ? 'jk' : 'bad') + '">' + pv.needJoker + '</b>장 사용' + (pv.jokerOk ? '' : ' (부족! 보유 ' + pv.jokerTotal + ')') : '') + '</span></div>';
      h += '<div class="btn-row">'
        + '<button type="button" class="btn btn-primary btn-lg" data-act="enh-apply" data-uid="' + c.uid + '"' + ((pv.count > 0 && pv.jokerOk) ? '' : ' disabled') + '>강화</button>'
        + '<button type="button" class="btn btn-outline btn-lg" data-act="enh-auto" data-uid="' + c.uid + '"' + ((pv.count > 0 && pv.jokerOk) ? '' : ' disabled') + '>연속 강화</button>'
        + '</div>';
    }
    if (ui.lastEnh) h += enhResultHTML(ui.lastEnh);
    if (ui.enhLog && ui.enhLog.length > 1) h += enhLogHTML(ui.enhLog);
    h += '</div>';
    return h;
  }

  function limitTabHTML(c, calc) {
    var lv = c.limitLv || 0;
    var maxed = lv >= LB_MAX;
    var ready = c.enh >= calc.maxEnh && !maxed;
    var h = '<div class="tpanel">';
    h += '<div class="tp-head"><span class="tp-title">한계 돌파 <b>' + lv + '</b><span class="tp-of"> / ' + LB_MAX + '</span></span>'
      + '<span class="tp-exp">최대 강화 +' + calc.maxEnh + (maxed ? ' (MAX)' : ' → +' + (calc.maxEnh + 1)) + '</span></div>';
    if (maxed) {
      h += '<div class="notice ok">최대 강화 +10 달성! 더 이상 한계 돌파가 필요 없습니다.</div>';
    } else if (!ready) {
      h += '<div class="notice">최대 강화(+' + calc.maxEnh + ')에 도달하면 한계 돌파할 수 있습니다. (현재 강화 +' + c.enh + ')</div>';
    } else {
      var req = lbReqOf(c);
      var lc = Math.min(ui.lbSel.lc || 0, save.res.limitCard || 0);
      var dupExp = 0, dupCount = 0, i;
      var dups = [];
      var seen = {};
      for (i = 0; i < ui.lbSel.dups.length; i++) {
        var du = ui.lbSel.dups[i];
        if (seen[du] || du === c.uid) continue; seen[du] = 1;
        var d = findCard(du);
        if (!d || d.id !== c.id) continue;
        dups.push(d); dupCount++; dupExp += STAR_LB_EXP[clamp(d.star, 1, 5) - 1];
      }
      var gain = lc * LIMIT_CARD_EXP + dupExp;
      var total = (c.lbExp || 0) + gain;
      var pct = Math.min(100, Math.round(Math.min(total, req) / req * 100));
      h += '<div class="gauge"><span class="gauge-fill' + (total >= req ? ' full' : '') + '" style="width:' + pct + '%"></span></div>';
      h += '<div class="lb-line"><span>경험치 <b>' + fmtInt(Math.min(total, req)) + '</b> / ' + fmtInt(req) + (lv === 4 ? ' <small>(9→10 구간 2배)</small>' : '') + '</span>'
        + '<span>' + (total >= req ? '<b class="ok">돌파 가능!</b>' : '<b class="dim">' + fmtInt(req - total) + ' 부족</b>') + '</span></div>';
      h += '<p class="hint">한계 돌파 성공 시 최대 강화 +1 (최대 +' + ENH_MAX_HARD + ') · 넘친 경험치는 다음 한계 돌파로 이월</p>';

      h += '<h3 class="tp-sec">한계 돌파 카드 <small>1장당 +' + fmtInt(LIMIT_CARD_EXP) + ' EXP</small></h3>';
      h += '<div class="pick-row"><span class="pick-star lb">💎</span><span class="pick-info">보유 <b>' + (save.res.limitCard || 0) + '</b>장 · +' + fmtInt(LIMIT_CARD_EXP) + ' EXP</span>'
        + stepperHTML('lb-step', '', lc, lc <= 0, lc >= (save.res.limitCard || 0) || total >= req) + '</div>';

      var allDups = [];
      for (i = 0; i < save.roster.length; i++) if (save.roster[i].uid !== c.uid && save.roster[i].id === c.id && save.roster[i].type !== 'retired') allDups.push(save.roster[i]);
      if (allDups.length) {
        h += '<h3 class="tp-sec">같은 선수 카드 <small>카드 ★만큼 경험치 (★1 200 … ★5 3,000)</small></h3><div class="dup-list">';
        for (i = 0; i < allDups.length; i++) {
          var ad = allDups[i];
          var onD = false;
          for (var k = 0; k < dups.length; k++) if (dups[k].uid === ad.uid) onD = true;
          h += '<button type="button" class="dupbtn' + (onD ? ' on' : '') + '" data-act="lb-dup" data-uid="' + ad.uid + '">' + esc(cardShortLabel(ad)) + ' <b>+' + fmtInt(STAR_LB_EXP[clamp(ad.star, 1, 5) - 1]) + '</b></button>';
        }
        h += '</div>';
      }
      h += '<div class="sel-bar"><span>투입 경험치 <b>+' + fmtInt(gain) + '</b> (누적 ' + fmtInt(c.lbExp || 0) + ')</span>'
        + '<button type="button" class="btn btn-primary" data-act="lb-apply" data-uid="' + c.uid + '"' + (total >= req ? '' : ' disabled') + '>한계 돌파</button></div>';
      if (ui.lastPromo) h += '<div class="result-box win">' + esc(ui.lastPromo) + '</div>';
    }
    h += '</div>';
    return h;
  }

  function promoHTML(c, calc) {
    var spec = calc.spec;
    var h = '<div class="tpanel">';
    if (!spec.promote) {
      h += '<div class="notice">특수 카드(<b>' + esc(spec.name) + '</b>)는 성급이 고정(★' + c.star + ')이라 <b>승급할 수 없습니다</b>.<br>승급은 라이브 · 시즌 카드만 가능합니다.</div>';
      return h + '</div>';
    }
    if (c.star >= 5) {
      h += '<div class="notice ok">이미 최고 등급(★5)입니다. 더 이상 승급할 수 없고, <b>승급 소재로 쓸 수 없습니다</b>.</div>';
      return h + '</div>';
    }
    var yr = seasonLabel(c.seasonKey);
    var dups = [];
    for (var i = 0; i < save.roster.length; i++) {
      var x = save.roster[i];
      if (x.uid !== c.uid && x.id === c.id && x.seasonKey === c.seasonKey && x.type === c.type) dups.push(x);
    }
    h += '<div class="promo-head"><span class="stars s' + c.star + '">' + starsHTML(c.star) + '</span><span class="arrow">→</span><span class="stars s' + (c.star + 1) + '">' + starsHTML(c.star + 1) + '</span><span class="promo-tag">★' + c.star + ' → ★' + (c.star + 1) + '</span></div>';
    h += '<p class="hint">같은 선수 · 같은 시즌(<b>' + esc(yr) + '</b>) · 같은 종류(<b>' + esc(spec.name) + '</b>) 카드 1장을 소재로 <b>★' + (c.star + 1) + '</b>로 승급합니다. (최대 ★5)</p>';
    if (!dups.length) {
      h += '<div class="notice">같은 선수의 ' + esc(spec.name) + ' · ' + esc(yr) + ' 카드가 없습니다 — 스카우트에서 같은 선수를 다시 뽑아 보세요.</div>';
    } else {
      h += '<h3 class="tp-sec">승급 소재 선택 <small>' + dups.length + '장 보유</small></h3><div class="promo-list">';
      for (i = 0; i < dups.length; i++) {
        var d = dups[i], dc = cardCalc(d);
        var warn = d.star > c.star;
        h += '<div class="promo-item' + (warn ? ' warn' : '') + '"><div class="pi-info"><b>' + esc(spec.name) + ' ★' + d.star + '</b>'
          + '<span>OVR ' + dc.ovr + ' · 강화 +' + d.enh + ' · 훈련 LV ' + d.trainLv + '</span>'
          + (warn ? '<em>이 카드가 더 높은 등급! 이 카드를 기준으로 승급하는 게 좋아요.</em>' : '') + '</div>'
          + '<button type="button" class="btn btn-outline btn-sm" data-act="promo" data-uid="' + c.uid + '" data-mat="' + d.uid + '">이 카드로 승급</button></div>';
      }
      h += '</div>';
    }
    if (ui.lastPromo) h += '<div class="result-box win">' + esc(ui.lastPromo) + '</div>';
    return h + '</div>';
  }

  /* ---------------------------------------------------------------
     23. 스테이지(시작 선택) 모달 열기 / 처리
     --------------------------------------------------------------- */
  function openStage(stage) {
    ui.modal = { kind: 'stage', stage: stage };
    renderModal();
  }

  function stagePick(stage, id) {
    var p = livePlayer(id);
    if (!p) { toast('선수를 찾을 수 없습니다.', 'warn'); return; }
    var text = p.name + ' 선수를 임팩트 ★4 카드로 영입할까요?';
    var html = '<b>' + esc(p.name) + '</b> (' + esc(p.teamName) + ' · ' + p.pos + ' · 26–27 OVR ' + p.ovr + ')<br>' + esc('임팩트 ★4 영입') + ' — 한 번 선택하면 변경할 수 없습니다.';
    confirmAction({
      title: text, html: html, okLabel: '영입', cancelLabel: '다시 고르기',
      onOk: function () { executeStagePick(stage, id); }
    });
  }

  // v1.1.2.1: 임팩트 ★4로 영입한 주요 선수의 라이브 ★1 카드 중복 지급 제거
  function removeInitialLiveCard(id) {
    id = String(id);
    if (!save || !(save.roster instanceof Array)) return 0;
    var removed = 0, i;
    for (i = save.roster.length - 1; i >= 0; i--) {
      var x = save.roster[i];
      if (x.id !== id || x.type !== 'live' || x.seasonKey !== DATA.liveKey || x.star !== 1) continue;
      if ((x.enh || 0) > 0 || (x.trainLv || 0) > 0 || (x.tbreak || 0) > 0 || (x.limitLv || 0) > 0 || (x.lbExp || 0) > 0) continue;
      if (x.enhAlloc && x.enhAlloc.length) continue;
      save.roster.splice(i, 1);
      removed++;
    }
    if (removed) {
      var stillLive = false;
      for (i = 0; i < save.roster.length; i++) {
        if (save.roster[i].id === id && save.roster[i].type === 'live' && save.roster[i].seasonKey === DATA.liveKey) { stillLive = true; break; }
      }
      if (!stillLive) {
        var dk = dexKey(id, DATA.liveKey, 'live');
        var di = save.dex ? save.dex.indexOf(dk) : -1;
        if (di >= 0) save.dex.splice(di, 1);
      }
    }
    return removed;
  }

  function executeStagePick(stage, id) {
    var p = livePlayer(id);
    if (!p) return;
    if (stage === 'foreign') {
      if (save.event.foreignPick) { toast('이미 영입을 완료했습니다.', 'warn'); openStage('domestic'); return; }
      removeInitialLiveCard(id);
      addCard(id, DATA.liveKey, 'impact', 4);
      save.event.foreignPick = id;
      saveGame(); renderHeader(); render(true);
      toast('🎉 ' + p.name + ' — 임팩트 ★4 영입!', 'ok');
      openStage('domestic');
    } else if (stage === 'domestic') {
      if (save.event.domesticPick) { toast('이미 영입을 완료했습니다.', 'warn'); openStage('gift'); return; }
      removeInitialLiveCard(id);
      addCard(id, DATA.liveKey, 'impact', 4);
      save.event.domesticPick = id;
      saveGame(); renderHeader(); render(true);
      toast('🎉 ' + p.name + ' — 임팩트 ★4 영입!', 'ok');
      openStage('gift');
    }
  }

  // ⭐ 5성 선수 선택권 사용: 6인 중 1명 → 라이브 ★5 카드 선수단 합류
  function executeFiveStarPick(id) {
    var p = livePlayer(id);
    if (!p) { toast('선수를 찾을 수 없습니다.', 'warn'); return null; }
    if (!save || (save.res.fiveStarTicket || 0) <= 0) { toast('5성 선수 선택권이 없습니다.', 'warn'); return null; }
    save.res.fiveStarTicket -= 1;
    var added = addCard(id, DATA.liveKey, 'live', 5);
    saveGame(); renderHeader(); render(true);
    toast('⭐ ' + p.name + ' — 라이브 ★5 영입!', 'ok');
    ui.modal = { kind: 'ticketResult', uid: added.card.uid, title: '⭐ 5성 선수 선택권 결과', isNew: added.isNew, note: '루키 3리그 우승 보상으로 영입한 라이브 ★5 카드입니다.' };
    renderModal();
    return added;
  }

  /* ---------------------------------------------------------------
     24. 이벤트 위임 (클릭 / 입력)
     --------------------------------------------------------------- */
  function openDetail(uid) {
    var c = findCard(uid);
    if (!c) { toast('카드를 찾을 수 없습니다.', 'warn'); return; }
    resetDetailState();
    ui.modal = { kind: 'detail', uid: uid, tab: 'train' };
    renderModal();
  }

  function refreshDetail() {
    saveGame();
    renderHeader();
    renderModal();
  }

  function onClick(e) {
    var t = e.target;
    if (!t) return;
    // 오버레이 클릭 → 닫기 / 취소
    if (t.id === 'modalOverlay') {
      if (!ui.modal) return;
      if (ui.modal.kind === 'confirm') { cancelConfirm(); return; }
      if (modalDismissible(ui.modal)) closeModal();
      return;
    }
    var node = t.closest ? t.closest('[data-act]') : null;
    if (!node) return;
    var act = node.getAttribute('data-act');
    var uid = node.getAttribute('data-uid');
    var i;

    if (act === 'tab') {
      ui.page = null;
      ui.tab = node.getAttribute('data-tab');
      if (ui.tab !== 'roster') ui.rosterLimit = 48;
      render();
      return;
    }
    // v1.2.2: 리그 화면 서브 탭 (팀순위 · 기록 · 일정 · 경기 진행) / 「내 팀 경기만」 토글
    if (act === 'league-tab') {
      var ltab = node.getAttribute('data-tab');
      ui.leagueTab = (ltab === 'stats' || ltab === 'schedule' || ltab === 'play') ? ltab : 'standings';
      render();
      return;
    }
    if (act === 'league-mine-toggle') {
      ui.leagueMineOnly = !ui.leagueMineOnly;
      render(true);
      return;
    }
    if (act === 'page-back') { ui.page = null; render(); return; }
    if (act === 'reload') { if (global.location && global.location.reload) global.location.reload(); return; }
    if (act === 'open-help') { ui.confirmBack = null; ui.helpTab = 'guide'; ui.modal = { kind: 'help', tab: 'guide' }; renderModal(); return; }
    if (act === 'open-patch') { ui.confirmBack = null; ui.helpTab = 'notes'; ui.modal = { kind: 'help', tab: 'notes' }; renderModal(); return; }
    if (act === 'open-rank-info') { ui.confirmBack = null; ui.helpTab = 'rank'; ui.modal = { kind: 'help', tab: 'rank' }; renderModal(); return; }
    if (act === 'help-tab') {
      var htab = node.getAttribute('data-tab');
      ui.helpTab = (htab === 'notes' || htab === 'rank') ? htab : 'guide';
      if (ui.modal && ui.modal.kind === 'help') { ui.modal.tab = ui.helpTab; renderModal(); }
      return;
    }
    if (act === 'open-res') { if (!save) return; ui.modal = { kind: 'res' }; renderModal(); return; }
    if (act === 'modal-close') { closeModal(); return; }

    if (act === 'onboard-team') {
      ui.onboardTeam = node.getAttribute('data-team');
      var inp = byId('onboardName'); if (inp) ui.onboardName = inp.value;
      renderOnboarding();
      return;
    }
    if (act === 'onboard-start') { startOnboarding(); return; }

    if (act === 'confirm-ok') { confirmOk(); return; }
    if (act === 'confirm-cancel') { cancelConfirm(); return; }

    if (act === 'reset-game') {
      confirmAction({
        title: '처음부터 다시 시작할까요?', text: '선수단 · 재화 · 리그 진행이 모두 사라지고 새 감독으로 시작합니다.',
        okLabel: '처음부터 다시', cancelLabel: '취소', danger: true,
        onOk: function () {
          try { global.localStorage.removeItem(SAVE_KEY); } catch (err) { /* ignore */ }
          save = null; ui.modal = null; ui.confirmBack = null; ui.tab = 'home'; ui.page = null;
          ui.onboardName = ''; ui.onboardTeam = null; ui.scoutResult = null; ui.seasonPick = 'random'; ui.scoutMode = 'live';
          ui.nationalSel = { id: null, baseUid: '', mat4: [], mat3: [] }; ui.natFilter = 'all'; ui.best5Sel = { key: null, baseUid: '', mat3: [] }; ui.b5Filter = 'owned'; ui.retiredSel = null; ui.shopQty = {};
          renderModal(); render();
          toast('새 감독으로 다시 시작합니다.', 'ok');
        }
      });
      return;
    }

    if (!save) return;   // 아래부터는 세이브가 있어야 동작

    if (act === 'card') { openDetail(uid); return; }

    // ---- 라인업
    if (act === 'lineup-slot') {
      var slotIdx = parseInt(node.getAttribute('data-slot'), 10);
      if (!(slotIdx >= 0 && slotIdx < 5)) return;
      ui.modal = { kind: 'lineupPick', slot: slotIdx };
      renderModal();
      return;
    }
    // v1.2.1: 벤치 7인 자리 선택
    if (act === 'bench-slot') {
      var bSlot = parseInt(node.getAttribute('data-slot'), 10);
      if (!(bSlot >= 0 && bSlot < BENCH_SLOTS)) return;
      ui.modal = { kind: 'lineupPick', bench: bSlot };
      renderModal();
      return;
    }
    if (act === 'bench-pick') {
      var bSlot2 = parseInt(node.getAttribute('data-slot'), 10);
      var bRes = actBenchPick(bSlot2, uid);
      if (!bRes.ok) { toast(bRes.msg, 'warn'); return; }
      ui.modal = null;
      renderModal();
      render(true);
      if (!bRes.same) toast(bRes.msg, 'ok');
      return;
    }
    if (act === 'lineup-pick') {
      var lSlot = parseInt(node.getAttribute('data-slot'), 10);
      var lRes = actLineupPick(lSlot, uid);
      if (!lRes.ok) { toast(lRes.msg, 'warn'); return; }
      ui.modal = null;
      renderModal();
      render(true);
      if (!lRes.same) toast(lRes.msg, 'ok');
      return;
    }
    if (act === 'lineup-auto') {
      var aRes = actAutoLineup();
      if (!aRes.ok) { toast(aRes.msg, 'warn'); return; }
      render(true);
      toast(aRes.msg, 'ok');
      return;
    }

    if (act === 'filter-pos') { ui.posFilter = node.getAttribute('data-pos'); ui.rosterLimit = 48; render(true); return; }
    if (act === 'filter-type') { ui.typeFilter = node.getAttribute('data-type'); ui.rosterLimit = 48; render(true); return; }
    if (act === 'sort-by') { ui.sortBy = node.getAttribute('data-sort'); ui.rosterLimit = 48; render(true); return; }
    if (act === 'filter-reset') { ui.posFilter = 'ALL'; ui.typeFilter = 'ALL'; ui.sortBy = 'ovr'; ui.rosterLimit = 48; render(true); return; }
    if (act === 'roster-more') { ui.rosterLimit += 48; render(true); return; }

    if (act === 'dtab') {
      if (!ui.modal || ui.modal.kind !== 'detail') return;
      ui.modal.tab = node.getAttribute('data-dtab');
      ui.lastEnh = null; ui.enhLog = [];
      renderModal();
      return;
    }

    // ---- 훈련
    if (act === 'train-joker') {
      ui.trainJoker = !ui.trainJoker;
      if (!ui.trainJoker) ui.trainSel = [0, 0, 0, 0, 0, 0];
      renderModal();
      return;
    }
    if (act === 'enh-joker') {
      ui.enhSel.joker = !ui.enhSel.joker;
      if (!ui.enhSel.joker) ui.enhSel.cards = [0, 0, 0, 0, 0, 0];
      renderModal();
      return;
    }
    if (act === 'train-step') {
      var ts = parseInt(node.getAttribute('data-star'), 10), td = parseInt(node.getAttribute('data-delta'), 10);
      var cur = ui.trainSel[ts] || 0;
      var totalSel = 0; for (i = 1; i <= 5; i++) totalSel += ui.trainSel[i] || 0;
      var own = (save.res.tc[ts] || 0) + (ui.trainJoker ? jokerCount() : 0);
      var next = cur + td;
      if (next < 0) next = 0;
      if (next > own) next = own;
      if (td > 0 && totalSel >= TRAIN_MAX_PER_LV) next = cur;
      ui.trainSel[ts] = next;
      renderModal();
      return;
    }
    if (act === 'train-insert') {
      var r = actTrainInsert(uid, ui.trainSel, ui.trainJoker);
      if (!r.ok) { toast(r.msg, 'warn'); return; }
      ui.trainSel = [0, 0, 0, 0, 0, 0];
      refreshDetail();
      toast('훈련 카드 ' + r.cards + '장 투입' + (r.jokerUsed ? ' (🃏 조커 ' + r.jokerUsed + '장)' : '') + ' · +' + fmtInt(r.expGain) + ' EXP' + (r.full ? ' — 게이지 가득! 레벨업하세요.' : ''), r.full ? 'ok' : '');
      return;
    }
    if (act === 'train-levelup') {
      var r2 = actTrainLevelUp(uid);
      if (!r2.ok) { toast(r2.msg, 'warn'); return; }
      ui.lastTrain = r2;
      refreshDetail();
      toast('🎉 훈련 LV ' + r2.level + ' 달성! ' + r2.allocText, 'ok');
      return;
    }
    if (act === 'train-break') {
      var r3 = actTrainBreak(uid);
      if (!r3.ok) { toast(r3.msg, 'warn'); return; }
      ui.lastTrain = null;
      refreshDetail();
      toast('🎫 훈련 돌파 성공! 최대 훈련 레벨 ' + r3.maxTrain, 'ok');
      return;
    }
    if (act === 'train-reroll') {
      var r4 = actTrainReroll(uid);
      if (!r4.ok) { toast(r4.msg, 'warn'); return; }
      ui.lastTrain = null;
      refreshDetail();
      toast('🔄 훈련 재분배 완료! ' + r4.allocText, 'ok');
      return;
    }

    // ---- 강화
    if (act === 'enh-step') {
      var es = parseInt(node.getAttribute('data-star'), 10), ed = parseInt(node.getAttribute('data-delta'), 10);
      var curE = ui.enhSel.cards[es] || 0;
      var cCard = findCard(uid || (ui.modal ? ui.modal.uid : ''));
      // 카드 컨텍스트가 없으면 모달 uid 사용
      if (!cCard) return;
      var pv = enhPreview(cCard, ui.enhSel);
      var ownE = (save.res.hc[es] || 0) + (ui.enhSel.joker ? jokerCount() : 0);
      var nextE = curE + ed;
      if (nextE < 0) nextE = 0;
      if (nextE > ownE) nextE = ownE;
      if (ed > 0 && pv.count >= ENH_MAX_MATERIALS) nextE = curE;
      ui.enhSel.cards[es] = nextE;
      renderModal();
      return;
    }
    if (act === 'enh-dup') {
      var baseC = ui.modal && ui.modal.kind === 'detail' ? findCard(ui.modal.uid) : null;
      if (!baseC) return;
      var idx = ui.enhSel.dups.indexOf(uid);
      if (idx >= 0) { ui.enhSel.dups.splice(idx, 1); renderModal(); return; }
      var pv2 = enhPreview(baseC, ui.enhSel);
      if (pv2.count >= ENH_MAX_MATERIALS) { toast('강화 재료는 최대 ' + ENH_MAX_MATERIALS + '장까지 넣을 수 있습니다.', 'warn'); return; }
      ui.enhSel.dups.push(uid);
      renderModal();
      return;
    }
    if (act === 'enh-apply') {
      var r5 = actEnhance(uid, ui.enhSel);
      if (!r5.ok) { toast(r5.msg, 'warn'); return; }
      ui.lastEnh = r5;
      ui.enhLog = [];
      // 소비된 재료 선택 정리
      ui.enhSel.cards = [0, 0, 0, 0, 0, 0]; ui.enhSel.dups = [];
      refreshDetail();
      toast(r5.success ? ('✅ 강화 성공! +' + r5.from + ' → +' + r5.to + (r5.crit ? ' (크리티컬!)' : '')) : ('💥 강화 실패… +' + r5.from + ' → +' + r5.to + (r5.dropped ? ' (하락 -' + r5.dropped + ')' : ' (보호)')), r5.success ? 'ok' : 'warn');
      return;
    }
    if (act === 'enh-auto') {
      var r6 = actEnhanceAuto(uid, ui.enhSel);
      if (!r6.logs.length) { toast(r6.stopReason || '강화를 진행하지 못했습니다.', 'warn'); return; }
      ui.enhLog = r6.logs;
      ui.lastEnh = r6.logs[r6.logs.length - 1];
      ui.enhSel.cards = [0, 0, 0, 0, 0, 0]; ui.enhSel.dups = [];
      refreshDetail();
      var succ = 0; for (i = 0; i < r6.logs.length; i++) if (r6.logs[i].success) succ++;
      toast('연속 강화 ' + r6.logs.length + '회 · 성공 ' + succ + '회' + (r6.stopReason ? ' · ' + r6.stopReason : ''), 'ok');
      return;
    }

    // ---- 한계 돌파
    if (act === 'lb-step') {
      var ld = parseInt(node.getAttribute('data-delta'), 10);
      var baseC2 = ui.modal && ui.modal.kind === 'detail' ? findCard(ui.modal.uid) : null;
      if (!baseC2) return;
      var calcL = cardCalc(baseC2);
      var reqL = lbReqOf(baseC2);
      var curL = Math.min(ui.lbSel.lc || 0, save.res.limitCard || 0);
      var nextL = curL + ld;
      if (nextL < 0) nextL = 0;
      if (nextL > (save.res.limitCard || 0)) nextL = save.res.limitCard || 0;
      // 계산: 현재 누적 + 선택 + dup
      var dupExpL = 0, seenL = {};
      for (i = 0; i < ui.lbSel.dups.length; i++) {
        var dl = ui.lbSel.dups[i]; if (seenL[dl] || dl === baseC2.uid) continue; seenL[dl] = 1;
        var dcard = findCard(dl); if (dcard && dcard.id === baseC2.id) dupExpL += STAR_LB_EXP[clamp(dcard.star, 1, 5) - 1];
      }
      if (ld > 0 && (baseC2.lbExp || 0) + curL * LIMIT_CARD_EXP + dupExpL >= reqL) nextL = curL;
      ui.lbSel.lc = nextL;
      renderModal();
      return;
    }
    if (act === 'lb-dup') {
      var baseC3 = ui.modal && ui.modal.kind === 'detail' ? findCard(ui.modal.uid) : null;
      if (!baseC3) return;
      var idx3 = ui.lbSel.dups.indexOf(uid);
      if (idx3 >= 0) ui.lbSel.dups.splice(idx3, 1);
      else ui.lbSel.dups.push(uid);
      renderModal();
      return;
    }
    if (act === 'lb-apply') {
      var r7 = actLimitBreak(uid, ui.lbSel);
      if (!r7.ok) { toast(r7.msg, 'warn'); return; }
      ui.lbSel = { lc: 0, dups: [] };
      ui.lastPromo = '🔓 한계 돌파 성공! 최대 강화 +' + r7.maxEnh + ' 달성' + (r7.leftover > 0 ? ' (이월 경험치 ' + fmtInt(r7.leftover) + ')' : '');
      refreshDetail();
      toast('🔓 한계 돌파 성공! 최대 강화 +' + r7.maxEnh, 'ok');
      return;
    }

    // ---- 승급
    if (act === 'promo') {
      var matUid = node.getAttribute('data-mat');
      var basePromo = findCard(uid), mat = findCard(matUid);
      if (!basePromo || !mat) { toast('카드를 찾을 수 없습니다.', 'warn'); return; }
      if (basePromo.star >= 5) { toast('이미 최고 등급(★5)입니다.', 'warn'); return; }
      var bc = cardCalc(basePromo), mc = cardCalc(mat);
      var warn = mat.star > basePromo.star;
      confirmAction({
        title: '★' + basePromo.star + ' → ★' + (basePromo.star + 1) + ' 승급할까요?',
        html: '기준: <b>' + esc(bc.src.name) + '</b> ' + bc.spec.name + ' ★' + basePromo.star + ' (OVR ' + bc.ovr + ')<br>재료: ' + esc(mc.spec.name) + ' ★' + mat.star + ' · ' + esc(seasonLabel(mat.seasonKey)) + ' (OVR ' + mc.ovr + ', 강화 +' + mat.enh + ', LV ' + mat.trainLv + ')'
          + (warn ? '<br><span class="warn">⚠️ 재료 카드가 더 높은 등급입니다! 손해예요 — 그 카드를 기준으로 승급하세요.</span>' : '') + '<br>재료 카드는 사라집니다.',
        okLabel: '승급', cancelLabel: '취소',
        onOk: function () {
          var r8 = actPromote(uid, matUid);
          if (!r8.ok) { toast(r8.msg, 'warn'); ui.modal = { kind: 'detail', uid: uid, tab: 'promo' }; renderModal(); return; }
          ui.lastPromo = '⬆️ 승급 성공! ★' + r8.from + ' → ★' + r8.to;
          ui.modal = { kind: 'detail', uid: uid, tab: 'promo' };
          refreshDetail();
          toast('⬆️ 승급 성공! ★' + r8.from + ' → ★' + r8.to + ' (' + esc(bc.src.name) + ')', 'ok');
        }
      });
      return;
    }

    // ---- v1.2.0.4: 🇰🇷 국가대표 소집
    if (act === 'open-national') {
      ui.nationalSel = { id: null, baseUid: '', mat4: [], mat3: [] };
      ui.natFilter = 'all';
      ui.modal = null; ui.confirmBack = null;
      ui.page = 'national';
      render();
      return;
    }
    if (act === 'nat-filter') { ui.natFilter = node.getAttribute('data-val') || 'all'; refreshSub(); return; }
    if (act === 'nat-cand') {
      var nid = node.getAttribute('data-id');
      if (ui.nationalSel && ui.nationalSel.id === nid) {
        ui.nationalSel = { id: null, baseUid: '', mat4: [], mat3: [] };
      } else {
        ui.nationalSel = { id: nid, baseUid: '', mat4: [], mat3: [] };
        var nBases = baseCardsOfPlayer(nid);
        if (nBases.length) ui.nationalSel.baseUid = nBases[0].uid;
      }
      refreshSub();
      return;
    }
    if (act === 'nat-base') {
      if (!ui.nationalSel) return;
      ui.nationalSel.baseUid = uid;
      refreshSub();
      return;
    }
    if (act === 'nat-pick') {
      if (!ui.nationalSel) return;
      var nKind = node.getAttribute('data-kind');
      var nArr = nKind === '4' ? ui.nationalSel.mat4 : ui.nationalSel.mat3;
      var nMax = nKind === '4' ? NATIONAL_COST.star4 : NATIONAL_COST.star3;
      var nIdx = nArr.indexOf(uid);
      if (nIdx >= 0) nArr.splice(nIdx, 1);
      else if (nArr.length >= nMax) { toast('최대 ' + nMax + '장까지 고를 수 있습니다.', 'warn'); return; }
      else nArr.push(uid);
      refreshSub();
      return;
    }
    if (act === 'nat-auto') {
      var nEntryA = ui.nationalSel ? findNationalEntry(ui.nationalSel.id) : null;
      if (!nEntryA) return;
      nationalAutoFill(nEntryA);
      refreshSub();
      toast('⚡ 재료 카드를 자동으로 골랐습니다. (빈자리는 🃏 조커로 대체)', 'ok');
      return;
    }
    if (act === 'nat-reset') {
      if (!ui.nationalSel) return;
      var keepNid = ui.nationalSel.id;
      ui.nationalSel = { id: keepNid, baseUid: '', mat4: [], mat3: [] };
      if (keepNid) { var nb2 = baseCardsOfPlayer(keepNid); if (nb2.length) ui.nationalSel.baseUid = nb2[0].uid; }
      refreshSub();
      return;
    }
    if (act === 'nat-call') {
      var nEntryC = ui.nationalSel ? findNationalEntry(ui.nationalSel.id) : null;
      if (!nEntryC) return;
      var nSt = nationalStatus(nEntryC);
      if (!nSt.ready) { toast(natMissingText(nSt) || '재료가 부족합니다.', 'warn'); return; }
      confirmAction({
        title: '🇰🇷 ' + nEntryC.name + ' 국가대표 소집',
        html: '베이스: <b>' + esc(cardShortLabel(nSt.base)) + '</b> → <b>국대 ★5</b><br>'
          + '소모: P ' + fmtInt(NATIONAL_COST.pt) + ' · ₩' + fmtCash(NATIONAL_COST.cash) + ' · 4★ ' + nSt.mat4.length + '장 · 3★ ' + nSt.mat3.length + '장'
          + (nSt.jokerNeed ? ' · 🃏 조커 ' + nSt.jokerNeed + '장' : '') + '<br>'
          + '<small>재료 카드는 소모되며, 베이스 카드의 강화 · 훈련 · 스킬은 유지됩니다.</small>',
        okLabel: '소집', cancelLabel: '취소',
        onOk: function () {
          var nRes = actNationalCall();
          if (!nRes.ok) { toast(nRes.msg, 'warn'); refreshSub(); return; }
          ui.nationalSel = { id: null, baseUid: '', mat4: [], mat3: [] };
          ui.modal = { kind: 'fanfare', theme: 'national', uid: nRes.uid };
          renderHeader(); render(true); renderModal();
        }
      });
      return;
    }

    // ---- v1.2.0.5: ⭐ BEST5 영입
    if (act === 'open-best5') {
      ui.best5Sel = { key: null, baseUid: '', mat3: [] };
      ui.b5Filter = 'owned';
      ui.modal = null; ui.confirmBack = null;
      ui.page = 'best5';
      render();
      return;
    }
    // ---- v1.3.0: 🏆 영구결번 헌액
    if (act === 'open-retired') {
      ui.retiredSel = null;
      ui.modal = null; ui.confirmBack = null;
      ui.page = 'retired';
      render();
      return;
    }
    if (act === 'ret-cand') {
      var retId = node.getAttribute('data-id');
      ui.retiredSel = (ui.retiredSel === retId) ? null : retId;
      refreshSub();
      return;
    }
    if (act === 'ret-induct') {
      var retEntry = ui.retiredSel ? findRetiredEntry(ui.retiredSel) : null;
      if (!retEntry) return;
      var retSt = retiredStatus(retEntry);
      if (!retSt.ready) { toast(retiredMissingText(retSt) || '자원이 부족합니다.', 'warn'); return; }
      confirmAction({
        title: '🏆 ' + retEntry.name + ' 영구결번 헌액 (#' + retEntry.number + ')',
        html: '<b>' + esc(retEntry.name) + '</b> · ' + esc(retEntry.teamName) + ' · #' + esc(String(retEntry.number)) + ' · ' + esc(String(retEntry.retiredYear)) + '년 영구결번<br>'
          + '소모: P ' + fmtInt(RETIRED_COST.pt) + ' · ₩' + fmtCash(RETIRED_COST.cash) + ' · 💠 홀로그램 큐브 ' + RETIRED_COST.cube + '개<br>'
          + '<b>영구결번 ★5</b> 카드(영구결번 시즌 · 능력치 ×1.10 · 세트덱 8)가 선수단에 합류합니다.<br>'
          + '<small>선수당 1장만 헌액할 수 있습니다.</small>',
        okLabel: '헌액', cancelLabel: '취소',
        onOk: function () {
          var retRes = actRetiredInduct();
          if (!retRes.ok) { toast(retRes.msg, 'warn'); refreshSub(); return; }
          ui.retiredSel = null;
          ui.modal = { kind: 'fanfare', theme: 'retired', uid: retRes.uid };
          renderHeader(); render(true); renderModal();
        }
      });
      return;
    }
    // ---- v1.2.1: 🎫 패스 · 📅 출석체크 · 🎆 새해 이벤트 — 별도 화면(page)
    if (act === 'open-pass') { ui.modal = null; ui.confirmBack = null; ui.page = 'pass'; render(); return; }
    if (act === 'open-attend') { ui.modal = null; ui.confirmBack = null; ui.page = 'attend'; render(); return; }
    if (act === 'open-newyear') { ui.modal = null; ui.confirmBack = null; ui.page = 'newyear'; render(); return; }
    if (act === 'attend-claim') {
      var atRes = actAttendClaim();
      if (!atRes.ok) { toast(atRes.msg, 'warn'); return; }
      renderHeader(); render(true);
      toast('📅 출석 완료! Day ' + atRes.day + ' 보상 — ' + atRes.text + (atRes.cycleDone ? ' · 🎉 7일 완주! 내일부터 새 주기' : ' · 연속 ' + atRes.streak + '일'), 'ok');
      return;
    }
    if (act === 'newyear-claim') {
      var nyRes = actNewYearClaim();
      if (!nyRes.ok) { toast(nyRes.msg, 'warn'); return; }
      renderHeader(); render(true);
      toast('🎆 2027 새해맞이 참여 보상 수령! ' + nyRes.text, 'ok');
      return;
    }
    if (act === 'b5-filter') { ui.b5Filter = node.getAttribute('data-val') || 'all'; refreshSub(); return; }
    if (act === 'b5-cand') {
      var bkey = node.getAttribute('data-key');
      if (ui.best5Sel && ui.best5Sel.key === bkey) {
        ui.best5Sel = { key: null, baseUid: '', mat3: [] };
      } else {
        ui.best5Sel = { key: bkey, baseUid: '', mat3: [] };
        var bEntry = findBest5Entry(bkey);
        if (bEntry) { var bBases = baseCardsOfBest5(bEntry); if (bBases.length) ui.best5Sel.baseUid = bBases[0].uid; }
      }
      refreshSub();
      return;
    }
    if (act === 'b5-base') {
      if (!ui.best5Sel) return;
      ui.best5Sel.baseUid = uid;
      refreshSub();
      return;
    }
    if (act === 'b5-pick') {
      if (!ui.best5Sel) return;
      var bArr = ui.best5Sel.mat3;
      var bIdx = bArr.indexOf(uid);
      if (bIdx >= 0) bArr.splice(bIdx, 1);
      else if (bArr.length >= BEST5_COST.star3) { toast('3★ 카드는 최대 ' + BEST5_COST.star3 + '장까지 고를 수 있습니다.', 'warn'); return; }
      else bArr.push(uid);
      refreshSub();
      return;
    }
    if (act === 'b5-auto') {
      var bEntryA = ui.best5Sel ? findBest5Entry(ui.best5Sel.key) : null;
      if (!bEntryA) return;
      best5AutoFill(bEntryA);
      refreshSub();
      toast('⚡ 3★ 재료 카드를 자동으로 골랐습니다. (빈자리는 🃏 조커로 대체)', 'ok');
      return;
    }
    if (act === 'b5-reset') {
      if (!ui.best5Sel) return;
      var keepBk = ui.best5Sel.key;
      ui.best5Sel = { key: keepBk, baseUid: '', mat3: [] };
      var bEntryR = keepBk ? findBest5Entry(keepBk) : null;
      if (bEntryR) { var bb2 = baseCardsOfBest5(bEntryR); if (bb2.length) ui.best5Sel.baseUid = bb2[0].uid; }
      refreshSub();
      return;
    }
    if (act === 'b5-recruit') {
      var bEntryC = ui.best5Sel ? findBest5Entry(ui.best5Sel.key) : null;
      if (!bEntryC) return;
      var bSt = best5Status(bEntryC);
      if (!bSt.ready) { toast(best5MissingText(bSt) || '재료가 부족합니다.', 'warn'); return; }
      confirmAction({
        title: '⭐ ' + bEntryC.name + ' BEST5 영입 (' + bEntryC.seasonLabel + ')',
        html: '베이스: <b>' + esc(cardShortLabel(bSt.base)) + '</b> → <b>BEST5 ★5</b><br>'
          + '소모: 💠 홀로그램 큐브 ' + bSt.cubeReq + '개 · P ' + fmtInt(BEST5_COST.pt) + ' · ₩' + fmtCash(BEST5_COST.cash) + ' · 3★ ' + bSt.mat3.length + '장'
          + (bSt.joker3 ? ' · 🃏 조커 ' + bSt.joker3 + '장' : '') + '<br>'
          + '<small>재료 카드는 소모되며, 베이스 카드의 강화 · 훈련 · 스킬은 유지됩니다.</small>',
        okLabel: '영입', cancelLabel: '취소',
        onOk: function () {
          var bRes = actBest5Recruit();
          if (!bRes.ok) { toast(bRes.msg, 'warn'); refreshSub(); return; }
          ui.best5Sel = { key: null, baseUid: '', mat3: [] };
          ui.modal = { kind: 'fanfare', theme: 'best5', uid: bRes.uid };
          renderHeader(); render(true); renderModal();
        }
      });
      return;
    }

    // ---- v1.2.0.5: 🛒 상점
    if (act === 'shop-qty') {
      var sItId = node.getAttribute('data-item');
      var sDelta = parseInt(node.getAttribute('data-delta'), 10) || 0;
      ui.shopQty[sItId] = clamp(shopQtyOf(sItId) + sDelta, 1, 99);
      render(true);
      return;
    }
    if (act === 'shop-buy') {
      var shopId = node.getAttribute('data-item');
      var sItem = shopItemById(shopId);
      if (!sItem) return;
      var sQty = shopQtyOf(shopId);
      confirmAction({
        title: '🛒 ' + sItem.name + ' ×' + sQty + ' 구매',
        html: '가격: <b>' + priceText(sItem, sQty) + '</b> (' + priceText(sItem, 1) + ' × ' + sQty + ')<br>' + esc(sItem.desc) + '<br><small>구매 확인 후 즉시 지급됩니다.</small>',
        okLabel: '구매', cancelLabel: '취소',
        onOk: function () {
          var sRes = actShopBuy(shopId, sQty);
          if (!sRes.ok) { toast(sRes.msg, 'warn'); return; }
          ui.shopQty[shopId] = 1;
          renderHeader(); render(true); renderModal();
          toast('🛒 ' + sItem.name + ' ×' + sQty + ' 구매 완료! (' + priceText(sItem, sQty) + ')', 'ok');
        }
      });
      return;
    }

    // ---- 스카우트
    if (act === 'scout-mode') {
      ui.scoutMode = node.getAttribute('data-mode');
      ui.scoutResult = null;
      render();
      return;
    }
    if (act === 'season-pick') {
      ui.seasonPick = node.getAttribute('data-key');
      render(true);
      return;
    }
    if (act === 'scout') {
      var mode = node.getAttribute('data-mode');
      var n = parseInt(node.getAttribute('data-n'), 10) || 1;
      var rs = actScout(mode, n);
      if (!rs.ok) { toast(rs.msg, 'warn'); return; }
      ui.scoutResult = rs;
      renderHeader();
      render(true);
      var el = byId('scoutResult'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('🎯 ' + scoutModeName(mode) + ' 스카우트 ' + rs.items.length + '장 완료!', 'ok');
      return;
    }

    // ---- v1.2.0: 주간·월간 패스
    if (act === 'pass-buy') {
      var pKind = node.getAttribute('data-kind');
      var pDef = PASS_DEFS[pKind]; if (!pDef) return;
      var pNow = passState(pKind);
      if (pNow.active) { toast(pDef.name + '이(가) 아직 이용 중입니다.', 'warn'); return; }
      confirmAction({
        title: pDef.name + ' 구매',
        html: '자금 <b>₩ ' + fmtCash(pDef.cost) + '</b> 사용 · 기간 ' + pDef.days + '일<br>구매 즉시: <b>' + esc(pDef.immediateText) + '</b><br>매일 1회: ' + esc(pDef.dailySummary),
        okLabel: '구매하기', cancelLabel: '취소',
        onOk: function () {
          var r = buyPass(pKind);
          if (!r.ok) { toast(r.msg, 'warn'); renderModal(); return; }
          renderModal(); renderHeader(); render(true);
          toast('🎫 ' + pDef.name + ' 구매 완료! 즉시 보상: ' + r.text, 'ok');
        }
      });
      return;
    }
    if (act === 'pass-claim') {
      var cKind = node.getAttribute('data-kind');
      var cr = claimPassDaily(cKind);
      if (!cr.ok) { toast(cr.msg, 'warn'); return; }
      renderHeader(); render(true);
      toast('🎁 ' + PASS_DEFS[cKind].name + ' ' + cr.day + '일차 보상! ' + cr.text, 'ok');
      return;
    }

    // ---- 가이드 미션 · 티켓
    if (act === 'mission-claim') {
      var mIdx = parseInt(node.getAttribute('data-i'), 10);
      var mRes = missionClaim(mIdx);
      if (!mRes.ok) { toast(mRes.msg, 'warn'); return; }
      saveGame(); renderHeader(); render(true); renderModal();
      toast('🎁 가이드 미션 보상 수령! ' + mRes.text, 'ok');
      return;
    }
    if (act === 'use-scout-ticket') {
      var tk = useScoutTicket();
      if (!tk.ok) { toast(tk.msg, 'warn'); return; }
      ui.scoutResult = tk; ui.tab = 'scout'; ui.page = null; ui.scoutMode = 'live';
      ui.modal = null; ui.confirmBack = null; renderModal();
      renderHeader(); render();
      var sEl = byId('scoutResult'); if (sEl && sEl.scrollIntoView) sEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('🎫 스카우트권 사용! 라이브 스카우트 1장 완료', 'ok');
      return;
    }
    if (act === 'use-pos-pick') {
      if ((save.res.posPick || 0) <= 0) { toast('포지션 선택권이 없습니다.', 'warn'); return; }
      ui.modal = { kind: 'posPick' }; renderModal();
      return;
    }
    if (act === 'pos-pick-go') {
      var posR = usePosPick(node.getAttribute('data-pos'));
      if (!posR.ok) { toast(posR.msg, 'warn'); return; }
      ui.modal = { kind: 'ticketResult', uid: posR.uid, title: '🔁 포지션 선택권 결과', isNew: posR.isNew, note: '전체 31개 시즌 풀에서 뽑은 카드입니다.' };
      renderHeader(); render(true); renderModal();
      toast('🔁 포지션 선택권 사용!', 'ok');
      return;
    }
    if (act === 'use-player-pick') {
      if ((save.res.playerPick || 0) <= 0) { toast('선수 선택 영입권이 없습니다.', 'warn'); return; }
      var cands = playerPickCandidates(5).map(function (r) { return r.id; });
      ui.modal = { kind: 'playerPick', cands: cands }; renderModal();
      return;
    }
    if (act === 'player-pick-go') {
      var ppR = usePlayerPick(node.getAttribute('data-id'));
      if (!ppR.ok) { toast(ppR.msg, 'warn'); return; }
      ui.modal = { kind: 'ticketResult', uid: ppR.uid, title: '🔍 선수 선택 영입권 결과', isNew: ppR.isNew, note: '2026–27 라이브 ★4 카드로 영입했습니다.' };
      renderHeader(); render(true); renderModal();
      toast('🔍 선수 선택 영입권 사용!', 'ok');
      return;
    }
    if (act === 'use-best5-pack') {
      if ((save.res.best5Pack || 0) <= 0) { toast('BEST5 선택팩이 없습니다.', 'warn'); return; }
      if (!best5PackCandidates().length) { toast('이 팀의 BEST5 수상자 데이터가 없습니다.', 'warn'); return; }
      ui.modal = { kind: 'best5Pick' }; renderModal();
      return;
    }
    if (act === 'best5-pick-go') {
      var b5R = useBest5Pack(node.getAttribute('data-key'), node.getAttribute('data-id'));
      if (!b5R.ok) { toast(b5R.msg, 'warn'); return; }
      ui.modal = { kind: 'ticketResult', uid: b5R.uid, title: '🏅 BEST5 선택팩 결과', isNew: b5R.isNew, note: '우리 팀 역대 BEST5 수상자 카드입니다.' };
      renderHeader(); render(true); renderModal();
      toast('🏅 BEST5 선택팩 사용! ' + b5R.entry.name + ' (' + b5R.entry.seasonLabel + ')', 'ok');
      return;
    }

    // ---- 리그
    if (act === 'play-round') { doPlayRound(node.getAttribute('data-mode')); return; }
    if (act === 'season-detail') { ui.modal = { kind: 'seasonEnd' }; renderModal(); return; }
    if (act === 'new-season') { doNewSeason(); return; }

    // ---- 이벤트
    if (act === 'use-five-star') {
      if ((save.res.fiveStarTicket || 0) <= 0) { toast('5성 선수 선택권이 없습니다.', 'warn'); return; }
      ui.modal = { kind: 'fiveStarPick' }; renderModal();
      return;
    }
    if (act === 'five-star-pick-go') {
      if ((save.res.fiveStarTicket || 0) <= 0) { toast('5성 선수 선택권이 없습니다.', 'warn'); return; }
      var fsId = node.getAttribute('data-id');
      var fsP = livePlayer(fsId);
      if (!fsP) { toast('선수를 찾을 수 없습니다.', 'warn'); return; }
      confirmAction({
        title: '5성 선수 선택: ' + fsP.name,
        html: '<b>' + esc(fsP.name) + '</b> (' + esc(fsP.teamName) + ' · ' + fsP.pos + ' · 26–27 OVR ' + fsP.ovr + ')<br>라이브 ★5 카드로 영입 — 한 번 선택하면 변경할 수 없습니다.',
        okLabel: '영입하기', cancelLabel: '다시 고르기',
        onOk: function () { executeFiveStarPick(fsId); }
      });
      return;
    }
    if (act === 'stage-pick') { stagePick(ui.modal && ui.modal.stage, node.getAttribute('data-id')); return; }
    if (act === 'stage-next') {
      save.event.giftSeen = true;
      saveGame();
      closeModal();
      ui.page = null;
      ui.tab = 'home';
      render();
      toast('🏀 ' + teamName(save.teamCode) + ' 감독실 입장! 루키 3리그 첫 시즌을 시작하세요.', 'ok');
      return;
    }
  }

  function onInput(e) {
    var t = e.target;
    if (t && t.id === 'onboardName') ui.onboardName = t.value;
  }

  /* ---------------------------------------------------------------
     25. 부트
     --------------------------------------------------------------- */
  var eventsBound = false;
  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    if (global.setInterval) global.setInterval(tickAttendCountdown, 1000);
  }

  function fetchJson(url) {
    return global.fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res || !res.ok) throw new Error(url + ' 불러오기 실패 (' + (res ? res.status : '?') + ')');
      return res.json();
    });
  }

  function hideSplash() {
    var el = byId('splash');
    if (!el) return;
    el.classList.add('is-hidden');
    setTimeout(function () { if (el && el.parentNode) el.parentNode.removeChild(el); }, 800);
  }

  function showFatal(err) {
    hideSplash();
    ui.dataError = err;
    var v = byId('view');
    if (!v) return;
    v.innerHTML = '<div class="fatal"><div class="fatal-ico">🏀</div><h1>데이터를 불러오지 못했습니다</h1>'
      + '<p>' + esc(err && err.message ? err.message : String(err)) + '</p>'
      + '<p class="hint">이 게임은 <code>data/players.json</code>, <code>data/teams.json</code>, <code>data/seasons.json</code>, <code>data/best5.json</code>, <code>data/national.json</code>, <code>data/retired.json</code> 을 불러와야 동작합니다. 저장소(GitHub Pages)나 로컬 서버에서 열어 주세요.</p>'
      + '<button type="button" class="btn btn-primary" data-act="reload">다시 시도</button></div>';
  }

  function startApp() {
    loadSaveFromStorage();
    bindEvents();
    render();
    if (save) {
      if (!save.event.foreignPick) openStage('foreign');
      else if (!save.event.domesticPick) openStage('domestic');
      // v1.1.0: 진행 라운드가 새 랭크 경기수 이상이면(예: v1.0.1 72라운드 저장) 시즌 종료 처리
      // v1.2.0.6: 아마추어 3리그 이상은 정규리그 종료 후 포스트시즌 4강 편성 (이미 끝난 저장이면 그대로)
      else if (!save.league.done && save.league.round >= seasonTotal()) {
        var hadPo = !!save.league.po;
        finishSeasonIfNeeded();
        if (!save.league.done && save.league.po && !hadPo) {
          render();
          toast('🏆 정규리그 종료 — 포스트시즌 4강 대진이 편성되었습니다.', 'ok');
        }
      }
    }
  }

  // v1.2.1: 출석체크 화면의 남은 시간 카운트다운 (요소가 있을 때만 갱신)
  function tickAttendCountdown() {
    if (!ui || ui.page !== 'attend') return;
    var els = document.querySelectorAll ? document.querySelectorAll('.attend-cd') : [];
    if (!els || !els.length) return;
    var txt = attendCountdownText();
    for (var i = 0; i < els.length; i++) els[i].textContent = txt;
  }

  function boot() {
    var v = byId('view');
    if (v) v.innerHTML = '<div class="loading"><div class="loading-ball">🏀</div><p>KBL 경영 준비 중…</p></div>';
    if (typeof global.fetch !== 'function') { showFatal(new Error('fetch 를 지원하지 않는 브라우저입니다.')); return; }
    Promise.all([
      fetchJson('data/players.json'), fetchJson('data/teams.json'),
      fetchJson('data/seasons.json'), fetchJson('data/best5.json'), fetchJson('data/national.json'),
      fetchJson('data/retired.json')
    ]).then(function (arr) {
      initData(arr[0], arr[1], arr[2], arr[3], arr[4], arr[5]);
      startApp();
      hideSplash();
    }).catch(function (err) { showFatal(err); });
  }

  /* ---------------------------------------------------------------
     26. 외부 공개 (사진 폴백 + 검증용 내부 API)
     --------------------------------------------------------------- */
  global.KBL = {
    version: VERSION,
    photoFail: photoFail,
    _internals: {
      DATA: DATA,
      ui: ui,
      getSave: function () { return save; },
      getSchedule: function () { return SCHEDULE; },
      initData: initData,
      startApp: startApp,
      render: render,
      renderModal: renderModal,
      openStage: openStage,
      closeModal: closeModal,
      toast: toast,
      cardCalc: cardCalc,
      cardSrc: cardSrc,
      makePreview: makePreview,
      addCard: addCard,
      findCard: findCard,
      lineup: lineup,
      calcSetDeck: calcSetDeck,
      setDeckText: setDeckText,
      teamPowerFor: teamPowerFor,
      aiBasePower: aiBasePower,
      aiPower: aiPower,
      aiPotAvg: aiPotAvg,
      aiStarterAvgFor: aiStarterAvgFor,
      aiStartingFive: aiStartingFive,
      RANKS: RANKS,
      RANK_WORDS: RANK_WORDS,
      RANK_GAMES: RANK_GAMES,
      rankOf: rankOf,
      curRank: curRank,
      curRankInfo: curRankInfo,
      rankGamesFor: rankGamesFor,
      seasonTotal: seasonTotal,
      aiStarOf: aiStarOf,
      aiStarCoef: aiStarCoef,
      aiEnhOf: aiEnhOf,
      aiTrainOf: aiTrainOf,
      aiDifficulty: aiDifficulty,
      rankDifficultySummary: rankDifficultySummary,
      seasonPrizeFor: seasonPrizeFor,
      executeFiveStarPick: executeFiveStarPick,
      fiveStarPickHTML: fiveStarPickHTML,
      rankLadderHTML: rankLadderHTML,
      aiDifficultyHTML: aiDifficultyHTML,
      leagueAvgPower: leagueAvgPower,
      leaguePowers: leaguePowers,
      winProb: winProb,
      repairLineup: repairLineup,
      normalizeLineupArr: normalizeLineupArr,
      autoLineupArr: autoLineupArr,
      actLineupPick: actLineupPick,
      actAutoLineup: actAutoLineup,
      lineupPickCandidates: lineupPickCandidates,
      slotIsFlex: slotIsFlex,
      // v1.2.1: 벤치 7인 · 서브 화면 · 출석체크 · 새해 이벤트
      BENCH_SLOTS: BENCH_SLOTS,
      normalizeBenchArr: normalizeBenchArr,
      autoBenchArr: autoBenchArr,
      repairBench: repairBench,
      benchUidMap: benchUidMap,
      actBenchPick: actBenchPick,
      benchPickCandidates: benchPickCandidates,
      mySimPower: mySimPower,
      makeBoxScore: makeBoxScore,
      ATTEND_REWARDS: ATTEND_REWARDS,
      attendState: attendState,
      actAttendClaim: actAttendClaim,
      attendCountdownText: attendCountdownText,
      NEWYEAR_EVENT: NEWYEAR_EVENT,
      newyearState: newyearState,
      actNewYearClaim: actNewYearClaim,
      nationalBodyHTML: nationalBodyHTML,
      nationalPageHTML: nationalPageHTML,
      best5BodyHTML: best5BodyHTML,
      best5PageHTML: best5PageHTML,
      passPageHTML: passPageHTML,
      attendPageHTML: attendPageHTML,
      newyearPageHTML: newyearPageHTML,
      refreshSub: refreshSub,
      PATCH_NOTES: PATCH_NOTES,
      VERSION: VERSION,
      computeStandings: computeStandings,
      simulateGame: simulateGame,
      buildSchedule: buildSchedule,
      scheduleFor: scheduleFor,
      // v1.2.0.6: 포스트시즌
      poEligible: poEligible,
      poPhase: poPhase,
      poCreate: poCreate,
      poRepair: poRepair,
      poNextSeries: poNextSeries,
      poNextFixture: poNextFixture,
      poMyAlive: poMyAlive,
      poResultOf: poResultOf,
      poAutoComplete: poAutoComplete,
      poBracketHTML: poBracketHTML,
      doPlayPo: doPlayPo,
      finishPostseason: finishPostseason,
      nextFixture: nextFixture,
      actTrainInsert: actTrainInsert,
      actTrainLevelUp: actTrainLevelUp,
      actTrainBreak: actTrainBreak,
      actTrainReroll: actTrainReroll,
      actEnhance: actEnhance,
      actEnhanceAuto: actEnhanceAuto,
      enhPreview: enhPreview,
      actLimitBreak: actLimitBreak,
      actPromote: actPromote,
      actScout: actScout,
      missionClaim: missionClaim,
      missionDone: missionDone,
      missionClaimed: missionClaimed,
      guideProgress: guideProgress,
      useScoutTicket: useScoutTicket,
      usePosPick: usePosPick,
      usePlayerPick: usePlayerPick,
      useBest5Pack: useBest5Pack,
      drawPositionPick: drawPositionPick,
      best5PackCandidates: best5PackCandidates,
      playerPickCandidates: playerPickCandidates,
      setPointOf: setPointOf,
      drawLive: drawLive,
      drawSeason: drawSeason,
      scoutModeName: scoutModeName,
      actNationalCall: actNationalCall,
      actBest5Recruit: actBest5Recruit,
      // v1.3.0: 영구결번
      actRetiredInduct: actRetiredInduct,
      retiredStatus: retiredStatus,
      retiredMissingText: retiredMissingText,
      findRetiredEntry: findRetiredEntry,
      ownsRetiredCard: ownsRetiredCard,
      retiredBodyHTML: retiredBodyHTML,
      retiredPageHTML: retiredPageHTML,
      RETIRED_COST: RETIRED_COST,
      RETIRED_SEASON_KEY: RETIRED_SEASON_KEY,
      actShopBuy: actShopBuy,
      nationalStatus: nationalStatus,
      best5Status: best5Status,
      nationalAutoFill: nationalAutoFill,
      best5AutoFill: best5AutoFill,
      best5CubeReqOf: best5CubeReqOf,
      jokerCount: jokerCount,
      consumeJokers: consumeJokers,
      cubeCount: cubeCount,
      baseCardsOfPlayer: baseCardsOfPlayer,
      baseCardsOfBest5: baseCardsOfBest5,
      ownsNationalCard: ownsNationalCard,
      ownsBest5Card: ownsBest5Card,
      shopItemById: shopItemById,
      nationalModalHTML: nationalModalHTML,
      best5ModalHTML: best5ModalHTML,
      fanfareHTML: fanfareHTML,
      shopHTML: shopHTML,
      passState: passState,
      passTodayStr: passTodayStr,
      passRewardText: passRewardText,
      buyPass: buyPass,
      claimPassDaily: claimPassDaily,
      doPlayRound: doPlayRound,
      doNewSeason: doNewSeason,
      finishSeasonIfNeeded: finishSeasonIfNeeded,
      tierOf: tierOf,
      openDetail: openDetail,
      newSave: newSave,
      loadSaveFromStorage: loadSaveFromStorage,
      saveGame: saveGame,
      validateSave: validateSave,
      constants: {
        STAR_COEF: STAR_COEF, STAR_MAX_TRAIN: STAR_MAX_TRAIN, STAR_LB_EXP: STAR_LB_EXP, TRAIN_CARD_EXP: TRAIN_CARD_EXP,
        TRAIN_REQ: TRAIN_REQ, ENH_RATE_BASE: ENH_RATE_BASE, ENH_CARD_BONUS: ENH_CARD_BONUS,
        ENH_FAIL_BONUS: ENH_FAIL_BONUS, ENH_FAIL_CAP: ENH_FAIL_CAP, ENH_CRIT_BASE: ENH_CRIT_BASE, ENH_CRIT_DUP: ENH_CRIT_DUP,
        TYPE_SPEC: TYPE_SPEC, SET_POINT: SET_POINT, SCOUT: SCOUT, REWARD: REWARD, LIMIT_CARD_EXP: LIMIT_CARD_EXP,
        PASS_DEFS: PASS_DEFS, PASS_MS_DAY: PASS_MS_DAY, SHOP_ITEMS: SHOP_ITEMS, NATIONAL_COST: NATIONAL_COST, BEST5_COST: BEST5_COST, RETIRED_COST: RETIRED_COST,
        ENH_MAX_HARD: ENH_MAX_HARD, LB_MAX: LB_MAX, TOTAL_ROUNDS: TOTAL_ROUNDS,
        LINEUP_SLOTS: LINEUP_SLOTS, AI_SET_BONUS: AI_SET_BONUS, TEAM_POWER_K: TEAM_POWER_K, HOME_COURT: HOME_COURT, BASE_SCORE: BASE_SCORE,
        AI_POT_MULT: AI_POT_MULT, AI_ENH_OVR: AI_ENH_OVR, AI_TRAIN_OVR: AI_TRAIN_OVR
      }
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})(typeof window !== 'undefined' ? window : this);
