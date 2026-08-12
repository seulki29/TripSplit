// member.js를 통째로 띄워 놓고 탭 전환을 확인한다. 콜러블은 fetch 층에서
// 가로채므로(api.test.js와 같은 방식) 모듈을 가짜로 바꿔치기하지 않는다.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><body><div id="app"></div></body>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.FileReader = dom.window.FileReader;
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.location = { hostname: 'localhost', href: '', reload: () => {} };

const RESULTS = {
  listExpenses: [
    { id: 'e1', category: '식비', amount: 12000, date: '2026-08-01', enteredBy: 'm1', confirmed: false },
  ],
  listMembersForLogin: [{ id: 'm1', name: '민수' }],
  listMembers: [{ id: 'm1', name: '민수', weight: 1 }],
};

let calls = [];
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  calls.push(name);
  if (!(name in RESULTS)) throw new Error(`unexpected callable: ${name}`);
  return { ok: true, status: 200, json: async () => ({ result: RESULTS[name] }) };
};

const { setSession } = await import('../session.js');
const { clearCallCache } = await import('../api.js');
const { mount } = await import('../views/member.js');

function touch(type, points) {
  const ev = new dom.window.Event(type, { bubbles: true });
  ev.touches = points;
  ev.changedTouches = points;
  return ev;
}

// 손가락을 왼쪽으로 밀면 다음 탭, 오른쪽으로 밀면 이전 탭.
function swipeOn(el, direction) {
  const [from, to] = direction === 'left' ? [300, 180] : [180, 300];
  el.dispatchEvent(touch('touchstart', [{ clientX: from, clientY: 200 }]));
  el.dispatchEvent(touch('touchend', [{ clientX: to, clientY: 204 }]));
}

function swipe(direction) {
  swipeOn(document.querySelector('#member-tab-body'), direction);
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const activeTab = () => document.querySelector('.tab.active').dataset.tab;
const bodyText = () => document.querySelector('#member-tab-body').textContent;

describe('member 탭 전환', () => {
  before(async () => {
    setSession({
      token: 'tok', expiresAt: Date.now() + 100000, role: 'member',
      tripId: 't1', tripSlug: 'sfa-2026', memberId: 'm1',
    });
    clearCallCache();
    mount(document.getElementById('app'), { slug: 'sfa-2026' });
    await settle();
  });

  test('처음에는 경비목록이 열리고 서버에서 불러온다', () => {
    assert.equal(activeTab(), 'expenses');
    assert.match(bodyText(), /12,000원/);
    assert.deepEqual([...calls].sort(), ['listExpenses', 'listMembersForLogin']);
  });

  test('왼쪽으로 밀면 구성원 탭으로 넘어간다', async () => {
    calls = [];
    swipe('left');
    await settle();

    assert.equal(activeTab(), 'members');
    assert.match(bodyText(), /민수/);
    assert.deepEqual(calls, ['listMembers']);
  });

  test('오른쪽으로 밀면 돌아온다 — 캐시가 있어 부르지 않고 곧바로 그린다', () => {
    calls = [];
    swipe('right');

    // await 없이 바로 확인한다: 캐시로 그리는 일은 동기적으로 끝나야
    // '불러오는 중...'이 한 프레임도 보이지 않는다.
    assert.equal(activeTab(), 'expenses');
    assert.match(bodyText(), /12,000원/);
    assert.doesNotMatch(bodyText(), /불러오는 중/);
    assert.deepEqual(calls, []);
  });

  test('맨 왼쪽 탭에서 더 오른쪽으로 밀어도 그대로다', async () => {
    calls = [];
    swipe('right');
    await settle();

    assert.equal(activeTab(), 'expenses');
    assert.deepEqual(calls, []);
  });

  test('탭을 눌러도 같은 방식으로 넘어간다', async () => {
    calls = [];
    document.querySelector('.tab[data-tab="members"]').click();
    await settle();

    assert.equal(activeTab(), 'members');
    assert.match(bodyText(), /민수/);
  });

  // 목록이 짧으면 그 아래는 빈 자리다. 손가락이 닿는 곳은 탭 내용이 아니라
  // 컨테이너이므로, 리스너가 컨테이너에 걸려 있어야 거기서 민 것도 잡힌다.
  // (그 빈 자리가 컨테이너 안에 들어오게 하는 것은 .tab-view의 min-height다.)
  test('내용 아래 빈 자리에서 밀어도 탭이 넘어간다', async () => {
    document.querySelector('.tab[data-tab="expenses"]').click();
    await settle();

    const container = document.querySelector('.container');
    assert.ok(container.classList.contains('tab-view'));

    swipeOn(container, 'left');
    await settle();

    assert.equal(activeTab(), 'members');
  });

  test('경비를 넣는 등 서버를 바꾸면 캐시가 풀려 다시 불러온다', async () => {
    const { callFunction } = await import('../api.js');
    RESULTS.addExpense = { id: 'e2' };
    await callFunction('addExpense', { tripId: 't1', amount: 5000 });

    calls = [];
    document.querySelector('.tab[data-tab="expenses"]').click();
    await settle();

    assert.deepEqual([...calls].sort(), ['listExpenses', 'listMembersForLogin']);
  });
});
