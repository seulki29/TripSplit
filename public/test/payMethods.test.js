import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// payMethods.js -> ui.js(escapeHtml)를 거치는데 ui.js는 불러오는 즉시 DOM을
// 건드리므로, import 전에 window가 있어야 한다. ui.test.js와 같은 준비다.
const dom = new JSDOM('<!DOCTYPE html><body></body>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { hasPayInfo, paySummary, renderPayMethods } = await import('../payMethods.js');

const html = (person, empty = '없습니다') => {
  document.body.innerHTML = renderPayMethods(person, empty);
  return document.body;
};

describe('hasPayInfo', () => {
  test('둘 중 하나라도 있으면 참', () => {
    assert.equal(hasPayInfo({}), false);
    assert.equal(hasPayInfo({ account: null, kakaoLink: null }), false);
    assert.equal(hasPayInfo({ account: '우리 1002' }), true);
    assert.equal(hasPayInfo({ kakaoLink: 'https://qr.kakaopay.com/Ej8J2Nj3o' }), true);
  });
});

describe('paySummary', () => {
  test('등록된 수단만 · 로 잇는다', () => {
    assert.equal(paySummary({ account: '우리 1002-33' }), '계좌 우리 1002-33');
    assert.equal(
      paySummary({ account: '우리 1002-33', kakaoLink: 'https://qr.kakaopay.com/Ej8J2Nj3o' }),
      '계좌 우리 1002-33 · 카카오페이 송금',
    );
    assert.equal(paySummary({}), '');
  });
});

describe('renderPayMethods', () => {
  test('계좌는 복사용 버튼으로, 복사할 값을 data-copy에 담는다', () => {
    const btn = html({ account: '우리 1002-123-456789' }).querySelector('.copy-btn');
    assert.equal(btn.tagName, 'BUTTON');
    assert.equal(btn.dataset.copy, '우리 1002-123-456789');
    assert.match(btn.textContent, /우리 1002-123-456789/);
  });

  test('송금 링크는 새 탭으로 여는 바깥 링크다', () => {
    const a = html({ kakaoLink: 'https://qr.kakaopay.com/Ej8J2Nj3o' }).querySelector('.pay-links a');

    assert.equal(a.getAttribute('href'), 'https://qr.kakaopay.com/Ej8J2Nj3o');
    // noopener 없이 target=_blank를 쓰면 열린 쪽이 이 탭을 조종할 수 있다.
    assert.equal(a.getAttribute('target'), '_blank');
    assert.equal(a.getAttribute('rel'), 'noopener noreferrer');
  });

  test('등록된 수단만 그린다', () => {
    const linkOnly = html({ kakaoLink: 'https://qr.kakaopay.com/Ej8J2Nj3o' });
    assert.equal(linkOnly.querySelector('.copy-btn'), null);
    assert.equal(linkOnly.querySelectorAll('.pay-links a').length, 1);

    const accountOnly = html({ account: '우리 1002-33' });
    assert.equal(accountOnly.querySelector('.pay-links'), null);
    assert.equal(accountOnly.querySelectorAll('.copy-btn').length, 1);
  });

  test('아무것도 없으면 안내 문구를 낸다', () => {
    const none = html({}, '등록된 계좌나 송금 링크가 없습니다.');
    assert.equal(none.querySelector('.copy-btn'), null);
    assert.equal(none.querySelector('.pay-links'), null);
    assert.match(none.textContent, /등록된 계좌나 송금 링크가 없습니다\./);
  });

  test('계좌 문자열을 이스케이프한다', () => {
    const evil = html({ account: '<img src=x onerror=alert(1)>' });
    assert.equal(evil.querySelector('img'), null);
    assert.equal(evil.querySelector('.copy-btn').dataset.copy, '<img src=x onerror=alert(1)>');
  });
});
