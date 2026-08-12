import { callFunction, peekCall, logout } from '../api.js';
import { getSession } from '../session.js';
import { openModal, closeModal, showToast, renderChipGroup, escapeHtml, fileToBase64 } from '../ui.js';
import { renderReportInto } from './report.js';
import { renderScheduleInto } from './schedule.js';
import { formatDate } from '../format.js';
import { CATEGORIES, categoryTag, categoryMark } from '../categories.js';
import { mountExpenseSplit } from './expenseSplit.js';
import { hasPayInfo, paySummary } from '../payMethods.js';
import { bindTabs } from '../tabNav.js';

// 화면에 놓인 순서. 손가락으로 밀 때 어느 쪽이 '다음'인지가 이 순서다.
const TABS = ['expenses', 'members', 'schedule', 'report'];

let currentTab = 'expenses';
let renderToken = 0;
// 마지막으로 옮겨 간 방향('next' | 'prev'). 첫 렌더에서는 없다 -- 처음
// 들어온 화면이 어디선가 밀려 들어올 이유가 없다.
let lastDirection = null;

function mount(root, { slug }) {
  const session = getSession();
  if (!session || session.tripSlug !== slug) {
    location.href = `/t/${slug}`;
    return;
  }
  render(root, slug);
}

function render(root, slug) {
  const myToken = ++renderToken;
  root.innerHTML = `
    <div class="container tab-view" style="padding-top:2rem">
      <p class="label"><a href="/" style="text-decoration:none;color:inherit">← TripSplit</a></p>
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h2>내 여행</h2>
        <button type="button" class="btn btn-secondary" id="member-logout">로그아웃</button>
      </div>
      <div class="tabs">
        <button type="button" class="tab ${currentTab === 'expenses' ? 'active' : ''}" data-tab="expenses">경비목록</button>
        <button type="button" class="tab ${currentTab === 'members' ? 'active' : ''}" data-tab="members">구성원</button>
        <button type="button" class="tab ${currentTab === 'schedule' ? 'active' : ''}" data-tab="schedule">일정</button>
        <button type="button" class="tab ${currentTab === 'report' ? 'active' : ''}" data-tab="report">리포트</button>
      </div>
      <div id="member-tab-body"></div>
    </div>`;

  document.getElementById('member-logout').addEventListener('click', logout);

  bindTabs(root.querySelector('.container'), {
    tabs: TABS,
    current: currentTab,
    onSelect: (next) => selectTab(root, slug, next),
  });

  const body = root.querySelector('#member-tab-body');
  if (lastDirection) body.className = `tab-body-${lastDirection}`;
  // 캐시가 있는 탭은 아래 렌더러가 첫 await 전에 이 자리를 덮는다 -- 그런
  // 경우 이 문구는 한 프레임도 화면에 나오지 않는다.
  body.innerHTML = '<p class="muted">불러오는 중...</p>';
  if (currentTab === 'members') renderMembersTab(body, slug, myToken);
  else if (currentTab === 'schedule') renderScheduleInto(body, slug);
  else if (currentTab === 'report') renderReportInto(body, slug);
  else renderExpensesTab(body, slug, myToken);
}

function selectTab(root, slug, next) {
  if (next === currentTab) return;
  lastDirection = TABS.indexOf(next) > TABS.indexOf(currentTab) ? 'next' : 'prev';
  currentTab = next;
  render(root, slug);
}

async function renderExpensesTab(body, slug, myToken) {
  body.innerHTML = `
    <div style="margin-bottom:1rem"><button type="button" class="btn btn-primary" id="member-add-expense" disabled>경비 입력</button></div>
    <div id="member-expenses-list"></div>`;
  await loadExpenses(body, slug, myToken);
}

async function loadExpenses(body, slug, myToken) {
  const session = getSession();
  const expenseArgs = { tripId: session.tripId };
  const memberArgs = { slug };

  // 첫 await 앞에서 캐시로 먼저 그린다. 탭을 오갈 때 목록이 곧바로 보이고,
  // 캐시가 오래됐으면 아래에서 다시 불러 덮는다.
  const hitExpenses = peekCall('listExpenses', expenseArgs);
  const hitMembers = peekCall('listMembersForLogin', memberArgs);
  const painted = !!(hitExpenses && hitMembers);
  if (painted) paintExpenses(body, slug, myToken, hitExpenses.value, hitMembers.value);
  if (painted && hitExpenses.fresh && hitMembers.fresh) return;

  let expenses, members;
  try {
    [expenses, members] = await Promise.all([
      callFunction('listExpenses', expenseArgs),
      callFunction('listMembersForLogin', memberArgs),
    ]);
  } catch (err) {
    if (myToken !== renderToken) return;
    // 캐시로 그려 둔 목록이 이미 화면에 있으면 그대로 둔다 -- 뒤에서 최신으로
    // 고치려던 시도가 실패했다고 보고 있던 것을 지울 이유가 없다.
    if (painted) return;
    body.querySelector('#member-expenses-list').innerHTML = `<p class="muted">불러오지 못했습니다: ${escapeHtml(err.message)}</p><button type="button" class="btn btn-secondary" id="me-retry">다시 시도</button>`;
    body.querySelector('#me-retry').addEventListener('click', () => loadExpenses(body, slug, myToken));
    return;
  }
  if (myToken !== renderToken) return;
  paintExpenses(body, slug, myToken, expenses, members);
}

function paintExpenses(body, slug, myToken, expenses, members) {
  const session = getSession();
  const nameById = Object.fromEntries(members.map((m) => [m.id, m.name]));

  body.querySelector('#member-expenses-list').innerHTML = expenses.map((e) => {
    const isMine = e.enteredBy === session.memberId;
    const canEdit = isMine && !e.confirmed;
    return `
      <div class="card${e.photoPath ? ' expense-card-receipt' : ''}" data-id="${e.id}" style="margin-bottom:0.6rem;${e.confirmed ? 'opacity:0.7;' : ''}${e.photoPath ? 'cursor:pointer' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem">
          <div style="min-width:0">
            ${categoryTag(e.category)}
            <strong style="margin-left:0.5rem">${Number(e.amount).toLocaleString()}원</strong>
            <span class="muted" style="font-size:12px;margin-left:0.5rem">${escapeHtml(formatDate(e.date))} · ${escapeHtml(nameById[e.enteredBy] || '?')}</span>
            ${e.confirmed ? '<span class="badge badge-locked" style="margin-left:0.5rem">🔒 확정됨</span>' : ''}
            ${e.photoPath ? '<span class="muted" style="font-size:11px;margin-left:0.4rem">📷</span>' : ''}
          </div>
          ${canEdit ? `
          <div class="card-actions">
            <button type="button" class="btn btn-secondary member-edit" data-id="${e.id}">수정</button>
            <button type="button" class="btn btn-secondary member-delete" data-id="${e.id}">삭제</button>
          </div>` : ''}
        </div>
        <p class="muted" style="font-size:13px;margin-top:0.4rem">${escapeHtml(e.merchant || '')} ${escapeHtml(e.detail || '')}</p>
        ${e.excludedMembers && e.excludedMembers.length ? `<p class="muted" style="font-size:12px">제외: ${escapeHtml(e.excludedMembers.map((id) => nameById[id] || '?').join(', '))}</p>` : ''}
      </div>`;
  }).join('');

  body.querySelectorAll('.member-delete').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      btn.disabled = true;
      try {
        await callFunction('deleteExpense', { tripId: session.tripId, expenseId: btn.dataset.id });
        await loadExpenses(body, slug, myToken);
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'error');
      }
    });
  });

  body.querySelectorAll('.member-edit').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const exp = expenses.find((x) => x.id === btn.dataset.id);
      openMemberExpenseEditModal(body, slug, exp, members);
    });
  });

  body.querySelectorAll('.expense-card-receipt').forEach((card) => {
    card.addEventListener('click', async () => {
      try {
        const { url } = await callFunction('getReceiptUrl', { tripId: session.tripId, expenseId: card.dataset.id });
        openModal('영수증', `<img src="${escapeHtml(url)}" style="width:100%;border-radius:4px" alt="영수증 사진">`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // The add button is created once by renderExpensesTab and survives every
  // repaint, so assignment -- not addEventListener -- is what keeps one handler
  // on it instead of one per reload.
  const addBtn = body.querySelector('#member-add-expense');
  addBtn.disabled = false;
  addBtn.onclick = () => openExpenseModal(body, slug, members);
}

async function renderMembersTab(body, slug, myToken) {
  const session = getSession();
  const args = { tripId: session.tripId };

  // 첫 await 앞에서 캐시로 먼저 그린다. 오래됐으면 아래에서 다시 불러 덮는다.
  const hit = peekCall('listMembers', args);
  if (hit) paintMembers(body, hit.value);
  if (hit?.fresh) return;

  let members;
  try {
    members = await callFunction('listMembers', args);
  } catch (err) {
    if (myToken !== renderToken) return;
    // 캐시로 그려 둔 목록이 있으면 그대로 둔다.
    if (hit) return;
    body.innerHTML = `<p class="muted">불러오지 못했습니다: ${escapeHtml(err.message)}</p><button type="button" class="btn btn-secondary" id="tab-retry">다시 시도</button>`;
    body.querySelector('#tab-retry').addEventListener('click', () => renderMembersTab(body, slug, myToken));
    return;
  }
  if (myToken !== renderToken) return;
  paintMembers(body, members);
}

function paintMembers(body, members) {
  body.innerHTML = members.map((m) => `
    <div class="card" style="margin-bottom:0.6rem">
      <strong>${escapeHtml(m.name)}</strong>
      <span class="muted" style="font-size:12px;margin-left:0.5rem">가중치 ${m.weight}${hasPayInfo(m) ? ' · ' + escapeHtml(paySummary(m)) : ''}</span>
    </div>`).join('');
}

function openExpenseModal(body, slug, members) {
  let category = CATEGORIES[1];
  let photoPath = null;
  let classifyPromise = null;
  let skipped = false;
  let split = null;

  openModal('경비 입력', `
    <div class="field"><label class="label">사진</label><input type="file" accept="image/*" id="me-photo"></div>
    <div id="me-photo-preview"></div>
    <div class="field"><label class="label">카테고리</label><div id="me-category"></div></div>
    <div class="field"><label class="label">날짜</label><input type="date" class="input" id="me-date"></div>
    <div class="field"><label class="label">금액</label><input type="number" class="input" id="me-amount"></div>
    <div class="field"><label class="label">상호명</label><input class="input" id="me-merchant"></div>
    <div class="field"><label class="label">세부사항</label><input class="input" id="me-detail"></div>
    <div id="me-split"></div>
    <button type="button" class="btn btn-primary btn-block" id="me-submit">입력 완료</button>
    <p class="muted" id="me-error" style="margin-top:0.5rem;font-size:13px"></p>
  `);

  function rerenderCategoryChips() {
    renderChipGroup(document.getElementById('me-category'), CATEGORIES, category, (c) => {
      category = c;
      rerenderCategoryChips();
    }, { dotColor: categoryMark });
  }
  rerenderCategoryChips();

  split = mountExpenseSplit(document.getElementById('me-split'), { members });

  ['me-amount', 'me-merchant', 'me-detail'].forEach((id) => {
    document.getElementById(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('me-submit').click();
    });
  });

  document.getElementById('me-photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    skipped = false;
    const mimeType = file.type;
    const b64 = await fileToBase64(file);
    document.getElementById('me-photo-preview').innerHTML =
      `<img src="data:${mimeType};base64,${b64}" style="width:100%;border-radius:4px;margin:0.5rem 0">`
      + `<div id="me-classify-status" class="muted" style="font-size:13px;display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap">🔍 문자 추출 중…<button type="button" class="btn btn-secondary" id="me-classify-skip">건너뛰고 직접 입력</button></div>`;

    document.getElementById('me-classify-skip').addEventListener('click', () => {
      skipped = true;
      const s = document.getElementById('me-classify-status');
      if (s) s.remove();
    });

    const session = getSession();
    classifyPromise = callFunction('classifyReceipt', { tripId: session.tripId, photoBase64: b64, mimeType })
      .then((classification) => {
        photoPath = classification.photoPath || null;
        const s = document.getElementById('me-classify-status');
        if (s) s.remove();
        if (!skipped) {
          if (classification.classified === false) {
            showToast('자동 인식 실패 — 직접 입력해주세요', 'error');
          } else {
            if (classification.category) { category = classification.category; rerenderCategoryChips(); }
            if (classification.date) document.getElementById('me-date').value = classification.date;
            if (classification.amount) document.getElementById('me-amount').value = classification.amount;
            if (classification.merchant) document.getElementById('me-merchant').value = classification.merchant;
            if (classification.detail) document.getElementById('me-detail').value = classification.detail;
          }
        }
        return photoPath;
      })
      .catch(() => {
        const s = document.getElementById('me-classify-status');
        if (s) s.remove();
        showToast('사진 업로드 실패 — 사진 없이 저장됩니다', 'error');
        return null;
      });
  });

  document.getElementById('me-submit').addEventListener('click', async () => {
    const session = getSession();
    const btn = document.getElementById('me-submit');
    btn.disabled = true; btn.textContent = '저장 중...';
    try {
      if (classifyPromise) {
        btn.textContent = '사진 저장 중...';
        await classifyPromise;
        btn.textContent = '저장 중...';
      }
      await callFunction('addExpense', {
        tripId: session.tripId,
        category,
        date: document.getElementById('me-date').value,
        amount: Number(document.getElementById('me-amount').value),
        merchant: document.getElementById('me-merchant').value,
        detail: document.getElementById('me-detail').value,
        photoPath,
        excludedMembers: split.getExcludedMembers(),
      });
      closeModal();
      await loadExpenses(body, slug, renderToken);
    } catch (err) {
      btn.disabled = false; btn.textContent = '입력 완료';
      document.getElementById('me-error').textContent = err.message;
    }
  });
}

function openMemberExpenseEditModal(body, slug, exp, members) {
  let category = exp.category;
  const session = getSession();

  openModal('경비 수정', `
    <div class="field"><label class="label">카테고리</label><div id="mee-category"></div></div>
    <div class="field"><label class="label">날짜</label><input type="date" class="input" id="mee-date" value="${escapeHtml(exp.date || '')}"></div>
    <div class="field"><label class="label">금액</label><input type="number" class="input" id="mee-amount" value="${Number(exp.amount) || ''}"></div>
    <div class="field"><label class="label">상호명</label><input class="input" id="mee-merchant" value="${escapeHtml(exp.merchant || '')}"></div>
    <div class="field"><label class="label">세부사항</label><input class="input" id="mee-detail" value="${escapeHtml(exp.detail || '')}"></div>
    <div id="mee-split"></div>
    <button type="button" class="btn btn-primary btn-block" id="mee-submit">저장</button>
    <p class="muted" id="mee-error" style="margin-top:0.5rem;font-size:13px"></p>
  `);

  function rerenderChips() {
    renderChipGroup(document.getElementById('mee-category'), CATEGORIES, category, (c) => {
      category = c;
      rerenderChips();
    }, { dotColor: categoryMark });
  }
  rerenderChips();

  const split = mountExpenseSplit(document.getElementById('mee-split'), {
    members,
    excludedMembers: exp.excludedMembers || [],
  });

  ['mee-amount', 'mee-merchant', 'mee-detail'].forEach((id) => {
    document.getElementById(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('mee-submit').click();
    });
  });

  document.getElementById('mee-submit').addEventListener('click', async () => {
    const btn = document.getElementById('mee-submit');
    btn.disabled = true; btn.textContent = '저장 중...';
    try {
      await callFunction('updateExpense', {
        tripId: session.tripId,
        expenseId: exp.id,
        patch: {
          category,
          date: document.getElementById('mee-date').value,
          amount: Number(document.getElementById('mee-amount').value),
          merchant: document.getElementById('mee-merchant').value,
          detail: document.getElementById('mee-detail').value,
          excludedMembers: split.getExcludedMembers(),
        },
      });
      closeModal();
      await loadExpenses(body, slug, renderToken);
    } catch (err) {
      btn.disabled = false; btn.textContent = '저장';
      document.getElementById('mee-error').textContent = err.message;
    }
  });
}

export { mount };
