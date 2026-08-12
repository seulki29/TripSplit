// 모바일에서 탭을 손가락으로 밀어 넘기기 위한 조각들.
//
// 판정(swipeDirection)과 다음 탭 계산(nextTab)은 순수 함수로 떼어 두었다.
// DOM 없이 시험할 수 있는 부분이 사실상 이 기능의 전부이기 때문이다.

// 이보다 짧으면 탭이 아니라 '누른 것'으로 본다.
const MIN_DISTANCE = 60;
// 가로 이동 대비 세로 이동이 이 비율을 넘으면 세로 스크롤로 본다.
const MAX_SLOPE = 0.5;
// 천천히 끄는 동작은 밀기가 아니라 스크롤을 더듬는 손가락에 가깝다.
const MAX_DURATION = 700;

/**
 * 손가락이 움직인 거리와 시간으로 'left' | 'right' | null을 판정한다.
 * 'left'는 손가락이 왼쪽으로 갔다는 뜻 -- 화면상 다음 탭이 왼쪽에서
 * 들어온다.
 */
function swipeDirection({ dx, dy, dt }) {
  if (dt > MAX_DURATION) return null;
  if (Math.abs(dx) < MIN_DISTANCE) return null;
  if (Math.abs(dy) > Math.abs(dx) * MAX_SLOPE) return null;
  return dx < 0 ? 'left' : 'right';
}

/**
 * 끝에서는 더 가지 않는다. 순환시키면 한 번 밀 때마다 목록의 어느 쪽 끝에
 * 있는지 감각을 잃는다 -- 막히는 편이 위치를 알려준다.
 */
function nextTab(tabs, current, direction) {
  const i = tabs.indexOf(current);
  if (i === -1) return current;
  const j = direction === 'left' ? i + 1 : i - 1;
  if (j < 0 || j >= tabs.length) return current;
  return tabs[j];
}

function scrollsHorizontally(el) {
  if (el.scrollWidth <= el.clientWidth + 1) return false;
  const { overflowX } = getComputedStyle(el);
  return overflowX === 'auto' || overflowX === 'scroll';
}

// 가로로 스크롤되는 영역(탭 바, 주간 타임테이블, 넓은 표) 안에서 시작한
// 밀기는 그 영역을 좌우로 움직이려는 것이다. 탭까지 넘어가면 안 된다.
function startedInScroller(target, root) {
  for (let el = target; el && el !== root; el = el.parentElement) {
    if (el.nodeType === 1 && scrollsHorizontally(el)) return true;
  }
  return false;
}

/**
 * root 안에서의 좌우 밀기를 onSwipe('left'|'right')로 넘긴다.
 *
 * 리스너는 passive다 -- 스크롤을 막지 않고 touchend에서 판정만 한다.
 * 손가락이 둘 이상이면(지도 확대 등) 시작점을 버려 밀기로 세지 않는다.
 * root가 다시 그려질 때마다 함께 사라지는 노드에 걸어야 리스너가 쌓이지
 * 않는다.
 */
function bindTabSwipe(root, onSwipe) {
  let start = null;

  root.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || startedInScroller(e.target, root)) {
      start = null;
      return;
    }
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });

  root.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0];
    const direction = swipeDirection({
      dx: t.clientX - start.x,
      dy: t.clientY - start.y,
      dt: Date.now() - start.at,
    });
    start = null;
    if (direction) onSwipe(direction);
  }, { passive: true });

  root.addEventListener('touchcancel', () => { start = null; }, { passive: true });
}

/**
 * 탭 바는 좁은 화면에서 가로로 넘친다. 밀어서 넘어간 탭이 화면 밖에 있으면
 * 어디로 왔는지 보이지 않으므로, 보이는 데까지만 끌어온다.
 */
function scrollActiveTabIntoView(tabsEl) {
  if (!tabsEl) return;
  const active = tabsEl.querySelector('.tab.active');
  if (!active) return;
  const margin = 16;
  const left = active.offsetLeft;
  const right = left + active.offsetWidth;
  if (left < tabsEl.scrollLeft + margin) {
    tabsEl.scrollLeft = Math.max(0, left - margin);
  } else if (right > tabsEl.scrollLeft + tabsEl.clientWidth - margin) {
    tabsEl.scrollLeft = right - tabsEl.clientWidth + margin;
  }
}

/**
 * 탭 바의 클릭과 좌우 밀기를 한 곳에 묶는다. member/admin 뷰가 같은 구조를
 * 쓰므로 두 곳에 같은 배선을 되풀이하지 않는다.
 *
 * container는 다시 그릴 때마다 새로 만들어지는 노드여야 한다 -- 리스너가
 * 그 노드와 함께 사라져야 렌더마다 쌓이지 않는다.
 */
function bindTabs(container, { tabs, current, onSelect }) {
  container.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => onSelect(tab.dataset.tab));
  });

  bindTabSwipe(container, (direction) => {
    const next = nextTab(tabs, current, direction);
    if (next !== current) onSelect(next);
  });

  scrollActiveTabIntoView(container.querySelector('.tabs'));
}

export {
  swipeDirection, nextTab, bindTabSwipe, scrollActiveTabIntoView, bindTabs,
};
