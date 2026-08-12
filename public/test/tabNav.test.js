import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><body></body>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.getComputedStyle = dom.window.getComputedStyle;

const {
  swipeDirection, nextTab, bindTabSwipe, scrollActiveTabIntoView, bindTabs,
} = await import('../tabNav.js');

// jsdom에는 TouchEvent가 없다. 핸들러가 실제로 읽는 것은 touches /
// changedTouches / target뿐이므로, 평범한 Event에 그 세 가지만 얹어 준다.
function touch(type, points) {
  const ev = new dom.window.Event(type, { bubbles: true });
  ev.touches = points;
  ev.changedTouches = points;
  return ev;
}

function swipe(el, { from, to }) {
  el.dispatchEvent(touch('touchstart', [{ clientX: from[0], clientY: from[1] }]));
  el.dispatchEvent(touch('touchend', [{ clientX: to[0], clientY: to[1] }]));
}

// jsdom은 레이아웃을 계산하지 않아 scrollWidth/clientWidth가 늘 0이다.
// 가로 스크롤이 생긴 상태를 흉내 내려면 직접 심어야 한다.
function makeScrollable(el, { scrollWidth, clientWidth }) {
  Object.defineProperty(el, 'scrollWidth', { value: scrollWidth, configurable: true });
  Object.defineProperty(el, 'clientWidth', { value: clientWidth, configurable: true });
  el.style.overflowX = 'auto';
}

describe('swipeDirection', () => {
  test('왼쪽으로 충분히 밀면 left', () => {
    assert.equal(swipeDirection({ dx: -90, dy: 5, dt: 200 }), 'left');
  });

  test('오른쪽으로 충분히 밀면 right', () => {
    assert.equal(swipeDirection({ dx: 90, dy: -5, dt: 200 }), 'right');
  });

  test('짧게 움직인 것은 밀기가 아니다', () => {
    assert.equal(swipeDirection({ dx: -20, dy: 0, dt: 100 }), null);
  });

  test('세로로 더 많이 움직였으면 스크롤로 본다', () => {
    assert.equal(swipeDirection({ dx: -100, dy: 80, dt: 200 }), null);
  });

  test('천천히 끈 동작은 밀기로 세지 않는다', () => {
    assert.equal(swipeDirection({ dx: -200, dy: 0, dt: 1500 }), null);
  });

  test('가로가 세로의 두 배를 넘으면 밀기로 인정한다', () => {
    assert.equal(swipeDirection({ dx: -100, dy: 40, dt: 200 }), 'left');
    assert.equal(swipeDirection({ dx: -100, dy: 60, dt: 200 }), null);
  });
});

describe('nextTab', () => {
  const tabs = ['a', 'b', 'c'];

  test('left는 다음 탭, right는 이전 탭', () => {
    assert.equal(nextTab(tabs, 'b', 'left'), 'c');
    assert.equal(nextTab(tabs, 'b', 'right'), 'a');
  });

  test('양 끝에서는 넘어가지 않는다', () => {
    assert.equal(nextTab(tabs, 'c', 'left'), 'c');
    assert.equal(nextTab(tabs, 'a', 'right'), 'a');
  });

  test('목록에 없는 탭이면 그대로 둔다', () => {
    assert.equal(nextTab(tabs, 'z', 'left'), 'z');
  });
});

describe('bindTabSwipe', () => {
  let root;
  let seen;

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"><p id="inner">내용</p></div>';
    root = document.getElementById('root');
    seen = [];
    bindTabSwipe(root, (dir) => seen.push(dir));
  });

  test('좌우로 밀면 방향을 넘긴다', () => {
    swipe(document.getElementById('inner'), { from: [300, 100], to: [180, 108] });
    assert.deepEqual(seen, ['left']);
  });

  test('세로 스크롤은 탭을 넘기지 않는다', () => {
    swipe(root, { from: [200, 400], to: [210, 120] });
    assert.deepEqual(seen, []);
  });

  test('손가락이 둘이면(확대 등) 밀기로 세지 않는다', () => {
    root.dispatchEvent(touch('touchstart', [{ clientX: 300, clientY: 100 }, { clientX: 320, clientY: 140 }]));
    root.dispatchEvent(touch('touchend', [{ clientX: 180, clientY: 100 }]));
    assert.deepEqual(seen, []);
  });

  test('가로로 스크롤되는 영역에서 시작한 밀기는 그 영역의 것이다', () => {
    const table = document.createElement('div');
    makeScrollable(table, { scrollWidth: 800, clientWidth: 320 });
    const cell = document.createElement('span');
    table.appendChild(cell);
    root.appendChild(table);

    swipe(cell, { from: [300, 100], to: [180, 100] });
    assert.deepEqual(seen, []);
  });

  test('넘치지 않는 영역이면 가로 스크롤로 보지 않는다', () => {
    const box = document.createElement('div');
    makeScrollable(box, { scrollWidth: 320, clientWidth: 320 });
    root.appendChild(box);

    swipe(box, { from: [300, 100], to: [180, 100] });
    assert.deepEqual(seen, ['left']);
  });

  test('touchcancel 뒤에 온 touchend는 무시한다', () => {
    root.dispatchEvent(touch('touchstart', [{ clientX: 300, clientY: 100 }]));
    root.dispatchEvent(touch('touchcancel', []));
    root.dispatchEvent(touch('touchend', [{ clientX: 180, clientY: 100 }]));
    assert.deepEqual(seen, []);
  });
});

describe('bindTabs', () => {
  let container;
  let picked;

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="c">
        <div class="tabs">
          <button class="tab active" data-tab="a">A</button>
          <button class="tab" data-tab="b">B</button>
        </div>
        <div id="body"></div>
      </div>`;
    container = document.getElementById('c');
    picked = [];
    bindTabs(container, { tabs: ['a', 'b'], current: 'a', onSelect: (t) => picked.push(t) });
  });

  test('탭을 누르면 그 탭이 선택된다', () => {
    container.querySelector('[data-tab="b"]').click();
    assert.deepEqual(picked, ['b']);
  });

  test('밀면 옆 탭이 선택된다', () => {
    swipe(document.getElementById('body'), { from: [300, 200], to: [180, 205] });
    assert.deepEqual(picked, ['b']);
  });

  test('끝에서 더 밀어도 같은 탭을 다시 고르지는 않는다', () => {
    swipe(document.getElementById('body'), { from: [180, 200], to: [300, 205] });
    assert.deepEqual(picked, []);
  });
});

describe('scrollActiveTabIntoView', () => {
  test('화면 오른쪽 밖에 있는 활성 탭을 보이는 데까지 끌어온다', () => {
    document.body.innerHTML = '<div class="tabs"><button class="tab active">E</button></div>';
    const tabs = document.querySelector('.tabs');
    const active = tabs.querySelector('.tab');
    Object.defineProperty(tabs, 'clientWidth', { value: 320, configurable: true });
    Object.defineProperty(active, 'offsetLeft', { value: 400, configurable: true });
    Object.defineProperty(active, 'offsetWidth', { value: 80, configurable: true });
    tabs.scrollLeft = 0;

    scrollActiveTabIntoView(tabs);
    assert.equal(tabs.scrollLeft, 400 + 80 - 320 + 16);
  });

  test('이미 보이는 탭은 건드리지 않는다', () => {
    document.body.innerHTML = '<div class="tabs"><button class="tab active">A</button></div>';
    const tabs = document.querySelector('.tabs');
    const active = tabs.querySelector('.tab');
    Object.defineProperty(tabs, 'clientWidth', { value: 320, configurable: true });
    Object.defineProperty(active, 'offsetLeft', { value: 40, configurable: true });
    Object.defineProperty(active, 'offsetWidth', { value: 80, configurable: true });
    tabs.scrollLeft = 0;

    scrollActiveTabIntoView(tabs);
    assert.equal(tabs.scrollLeft, 0);
  });

  test('활성 탭이 없거나 탭 바가 없으면 아무 일도 하지 않는다', () => {
    document.body.innerHTML = '<div class="tabs"><button class="tab">A</button></div>';
    assert.doesNotThrow(() => scrollActiveTabIntoView(document.querySelector('.tabs')));
    assert.doesNotThrow(() => scrollActiveTabIntoView(null));
  });
});
