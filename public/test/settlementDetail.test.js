import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

// report.js는 api.js -> session.js를 거치며 localStorage와 location을 본다.
// import 전에 창이 있어야 하는 이유다.
const dom = new JSDOM('<!DOCTYPE html><body></body>', { url: 'https://example.com/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.location = dom.window.location;
globalThis.localStorage = dom.window.localStorage;

const { renderSettlementDetail } = await import('../views/report.js');

function member(over = {}) {
  return {
    id: 'm1',
    name: '가온',
    due: 30000,
    paid: 30000,
    net: 0,
    breakdown: [{ category: '식비', merchant: '소고기 마을', share: 30000 }],
    account: null,
    kakaoLink: null,
    settled: false,
    ...over,
  };
}

// 관리자는 구성원이 아니라 여행 문서에 계좌를 둔다.
const ADMIN = { account: '국민 123-45-6789', kakaoLink: 'https://qr.kakaopay.com/Ej8J2Nj3o' };
const NO_ADMIN = { account: null, kakaoLink: null };

const draw = (m, opts) => {
  document.body.innerHTML = renderSettlementDetail(m, { isOwn: false, admin: NO_ADMIN, ...opts });
  return document.body;
};

let body;
beforeEach(() => { body = null; });

describe('renderSettlementDetail — 받을 사람(+)', () => {
  test('자기 입금 정보를 보여준다', () => {
    body = draw(member({ net: 50000, account: '우리 1002-33' }));
    const copy = body.querySelector('.copy-btn');
    assert.equal(copy.dataset.copy, '우리 1002-33');
    assert.match(body.textContent, /받을 계좌/);
  });

  test('남의 카드에는 입력 칸이 없다', () => {
    body = draw(member({ net: 50000, account: '우리 1002-33' }));
    assert.equal(body.querySelector('#sd-edit'), null);
    assert.equal(body.querySelector('#sd-form'), null);
  });

  // "입력이 된 상태라면 수정 버튼" — 등록 전과 후의 문구가 달라야 한다.
  test('내 카드에는 등록/수정 버튼과 접힌 입력 폼이 있다', () => {
    body = draw(member({ net: 50000 }), { isOwn: true });
    assert.equal(body.querySelector('#sd-edit').textContent.trim(), '내 계좌·송금 링크 등록');
    assert.equal(body.querySelector('#sd-form').hidden, true);

    body = draw(member({ net: 50000, account: '우리 1002-33' }), { isOwn: true });
    assert.equal(body.querySelector('#sd-edit').textContent.trim(), '내 입금 정보 수정');
  });

  /*
   * #sd-edit는 .btn이고, 폼을 펼 때 hidden으로 감춘다. 그런데 브라우저 기본
   * 스타일시트의 [hidden]{display:none}은 UA 출처라 .btn{display:inline-flex}에
   * 져서, !important를 단 우리 규칙이 없으면 버튼이 그대로 보인다.
   *
   * 계산된 스타일로 확인하고 싶지만 jsdom은 !important를 무시하고 소스 순서만
   * 보므로 브라우저의 실제 우선순위를 재현하지 못한다. 그래서 규칙 자체의
   * 존재를 확인한다 — 이 기능을 지탱하는 한 줄이다.
   */
  test('style.css가 [hidden]을 !important로 덮어쓴다', () => {
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(css, /\[hidden\]\s*\{[^}]*display:\s*none\s*!important/);
  });

  test('입력 폼은 계좌와 송금 링크를 현재 값으로 채운다', () => {
    body = draw(member({
      net: 50000,
      account: '우리 1002-33',
      kakaoLink: 'https://qr.kakaopay.com/Ej8J2Nj3o',
    }), { isOwn: true });

    assert.equal(body.querySelector('#sd-account').value, '우리 1002-33');
    assert.equal(body.querySelector('#sd-kakao').value, 'https://qr.kakaopay.com/Ej8J2Nj3o');
  });

  // 받을 사람 카드에 관리자 계좌가 뜨면 돈이 어느 쪽으로 가는지 뒤집힌다.
  test('관리자 계좌는 뜨지 않는다', () => {
    body = draw(member({ net: 50000, account: '우리 1002-33' }), { admin: ADMIN });
    assert.doesNotMatch(body.textContent, /관리자에게 보내기/);
    assert.equal(body.querySelectorAll('.copy-btn').length, 1);
    assert.equal(body.querySelector('.copy-btn').dataset.copy, '우리 1002-33');
  });
});

describe('renderSettlementDetail — 낼 사람(-)', () => {
  test('관리자 계좌와 송금 링크를 보여준다', () => {
    body = draw(member({ net: -20000 }), { admin: ADMIN });

    assert.match(body.textContent, /관리자에게 보내기/);
    assert.equal(body.querySelector('.copy-btn').dataset.copy, '국민 123-45-6789');
    assert.equal(
      body.querySelector('.pay-links a').getAttribute('href'),
      'https://qr.kakaopay.com/Ej8J2Nj3o',
    );
  });

  test('관리자가 등록해두지 않았으면 안내 문구', () => {
    body = draw(member({ net: -20000 }), { admin: NO_ADMIN });
    assert.match(body.textContent, /관리자가 아직 계좌나 송금 링크를 등록하지 않았습니다/);
    assert.equal(body.querySelector('.copy-btn'), null);
  });

  // 보여주는 계좌는 관리자 것 하나뿐이다. 다만 자기 카드라면 입력칸은 남는다
  // (아래 '내 정보 등록' 참고) -- 오타를 고칠 길이 있어야 한다.
  test('자기 계좌는 뜨지 않고 관리자 계좌만 뜬다', () => {
    body = draw(member({ net: -20000, account: '우리 1002-33' }), { isOwn: true, admin: ADMIN });
    assert.equal(body.querySelectorAll('.copy-btn').length, 1);
    assert.equal(body.querySelector('.copy-btn').dataset.copy, '국민 123-45-6789');
    assert.doesNotMatch(body.textContent, /우리 1002-33/);
  });

  // 낼 사람에게 '내 계좌' 블록을 띄우면 어디로 보내야 하는지가 묻힌다.
  test('낼 사람에게는 받을 계좌 블록이 뜨지 않는다', () => {
    body = draw(member({ net: -20000, account: '우리 1002-33' }), { admin: ADMIN });
    assert.doesNotMatch(body.textContent, /받을 계좌/);
  });
});

describe('renderSettlementDetail — 공통', () => {
  test('분담 내역과 차액은 늘 나온다', () => {
    body = draw(member({ net: -20000 }));
    assert.match(body.textContent, /소고기 마을/);
    assert.match(body.textContent, /차액 -20,000원/);

    body = draw(member({ net: 20000 }));
    assert.match(body.textContent, /차액 \+20,000원/);
  });

  test('확정 지출이 없으면 빈 표 대신 안내 문구', () => {
    body = draw(member({ breakdown: [] }));
    assert.match(body.textContent, /포함된 확정 지출이 없습니다/);
  });

  // 차액이 0인 사람은 주고받을 것이 없다.
  test('차액 0이면 어느 쪽 송금 블록도 없다', () => {
    body = draw(member({ net: 0, account: '우리 1002-33' }), { admin: ADMIN });
    assert.equal(body.querySelector('.pay-block'), null);
  });
});

/*
 * 입력칸을 net > 0에만 열어주면 교착이 생긴다: computeSettlement는 확정된
 * 지출만 세므로, 관리자가 아무것도 확정하지 않은 동안 전원이 net 0이고 따라서
 * 아무도 계좌를 미리 등록할 수 없다. (-)로 잡힌 사람이 오타를 고칠 길도 없다.
 */
describe('renderSettlementDetail — 내 정보 등록', () => {
  test('차액과 무관하게 자기 카드에는 입력칸이 있다', () => {
    for (const net of [50000, 0, -20000]) {
      body = draw(member({ net }), { isOwn: true, admin: ADMIN });
      assert.ok(body.querySelector('#sd-edit'), `net=${net}일 때 등록 버튼이 없다`);
      assert.ok(body.querySelector('#sd-account'), `net=${net}일 때 계좌 칸이 없다`);
    }
  });

  test('남의 카드에는 차액과 무관하게 입력칸이 없다', () => {
    for (const net of [50000, 0, -20000]) {
      body = draw(member({ net }), { isOwn: false, admin: ADMIN });
      assert.equal(body.querySelector('#sd-edit'), null, `net=${net}일 때 등록 버튼이 샌다`);
    }
  });
});
