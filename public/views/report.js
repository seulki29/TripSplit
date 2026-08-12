import { callFunction, peekCall } from '../api.js';
import { getSession } from '../session.js';
import {
  openModal, currentModalGeneration, showToast, escapeHtml, copyText,
} from '../ui.js';
import { formatDate } from '../format.js';
import { categoryTag } from '../categories.js';
import { renderTripPhotosInto } from './tripPhotos.js';
import { renderDonutChart, renderCategoryComparison, renderComparisonDetail } from '../charts.js';
import { buildWaypoints, renderRouteMap } from '../routeMap.js';
import {
  KAKAO_LINK_EXAMPLE, hasPayInfo, paySummary, renderPayMethods,
} from '../payMethods.js';

async function renderReportInto(container, slug) {
  const session = getSession();
  const args = { tripId: session.tripId };

  // 첫 await 앞에서 캐시로 먼저 그린다 -- 리포트는 이 앱에서 가장 무거운
  // 호출이라, 탭을 오갈 때마다 몇 초씩 빈 화면을 보게 되는 곳이 여기다.
  // 캐시가 오래됐으면 그려 둔 채로 뒤에서 다시 불러 덮는다.
  const hitData = peekCall('getReportData', args);
  const hitSchedules = peekCall('listSchedules', args);
  const painted = !!(hitData && hitSchedules);
  if (painted) paintReport(container, hitData.value, hitSchedules.value);
  else container.innerHTML = '<p class="muted">불러오는 중...</p>';
  if (painted && hitData.fresh && hitSchedules.fresh) return;

  let data, scheduleData;
  try {
    // Two calls rather than extending getReportData: that function carries the
    // settlement maths and a thick test suite, and a visualisation is no reason
    // to change its shape. Promise.all keeps it to one round trip of latency.
    // listSchedules fails soft: the route map is a decorative section, and the
    // money (settlement, category analysis, per-payer, final split) is the
    // report's primary output and must not go dark because of it. It also
    // isn't a pure read -- it calls ensureDefaultPlan, which writes plans/default
    // when absent -- so it has a strictly larger failure surface than the read
    // beside it and deserves a softer landing.
    [data, scheduleData] = await Promise.all([
      callFunction('getReportData', args),
      callFunction('listSchedules', args).catch(() => ({ schedules: [] })),
    ]);
  } catch (err) {
    // 캐시로 그려 둔 리포트가 화면에 있으면 그대로 둔다 -- 뒤에서 새로
    // 고치려던 시도가 실패했다고 보고 있던 리포트를 지울 이유가 없다.
    if (painted) return;
    container.innerHTML = `<p class="muted">리포트를 불러오지 못했습니다: ${escapeHtml(err.message)}</p><button type="button" class="btn btn-secondary" id="report-retry">다시 시도</button>`;
    const rb = container.querySelector('#report-retry');
    if (rb) rb.addEventListener('click', () => renderReportInto(container, slug));
    return;
  }

  // 리포트는 표·도넛·경로지도까지 통째로 다시 그린다. 내용이 그대로인데도
  // 다시 그리면 읽고 있는 화면이 한 번 번쩍이므로, 달라진 게 없으면 둔다.
  if (painted && JSON.stringify([data, scheduleData]) === JSON.stringify([hitData.value, hitSchedules.value])) return;
  paintReport(container, data, scheduleData);
}

function paintReport(container, data, scheduleData) {
  const session = getSession();
  const {
    trip, members, expenses, settlement,
    tripDays, currentCategoryPerDay, groupCategoryPerDayAverages, tripsInComparison,
  } = data;
  const nameById = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const confirmedExpenses = expenses.filter((e) => e.confirmed);

  container.innerHTML = `
    <p class="label">Travel Expense Report</p>
    <h1>${escapeHtml(trip.name)}</h1>
    <p class="muted">${escapeHtml(trip.period?.start || '')} — ${escapeHtml(trip.period?.end || '')} · ${escapeHtml(trip.location || '')} · ${escapeHtml(trip.lodging || '')}</p>

    <div class="section"><h2>정산 조건</h2>
      <p class="muted" style="font-size:13px">확정된 지출만 집계합니다. 각 지출은 제외되지 않은 구성원끼리 가중치 비율로 분담하고, 실제 결제액과 비교해 받을 돈/낼 돈을 계산합니다.</p>
      <table style="width:100%;border-collapse:collapse;margin-top:0.6rem">
        <thead><tr style="text-align:left;font-size:11px;color:var(--ink-3)"><th style="padding:0.4rem">구성원</th><th style="text-align:right">가중치</th></tr></thead>
        <tbody>${members.map((m) => `<tr style="border-top:1px solid var(--rule)"><td style="padding:0.4rem">${escapeHtml(m.name)}</td><td style="text-align:right" class="mono">${m.weight}</td></tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="section"><h2>전체 지출 내역</h2>${renderExpenseTable(confirmedExpenses, nameById)}</div>
    <div class="section"><h2>카테고리 분석</h2>
      ${renderDonutChart(settlement.categoryTotals)}
      ${renderComparisonSection(tripDays, currentCategoryPerDay, groupCategoryPerDayAverages, tripsInComparison)}
    </div>
    <div class="section"><h2>결제자별 지출</h2>${renderPayerSummary(settlement.perMember)}</div>
    <div class="section"><h2>정산 요약</h2>
      <p>총 확정 지출 <strong class="mono">${settlement.totalConfirmed.toLocaleString()}원</strong></p>
      <p class="muted" style="font-size:13px">확정 지출을 제외되지 않은 구성원끼리 가중치 비율로 나눠 각자 '내야 할 금액'을 구하고, 실제 결제액과 비교해 차액(받을 돈/낼 돈)을 계산합니다. 아래 최종 정산에서 구성원 카드를 누르면 계산 내역을 볼 수 있습니다.</p>
    </div>
    <div class="section"><h2>최종 정산</h2>${renderSettlement(settlement.perMember, session.role === 'admin')}</div>
    <div class="section"><h2>여행 경로</h2>
      ${renderRouteMap(buildWaypoints(scheduleData.schedules, expenses), { location: trip.location, period: trip.period })}
    </div>
    <div class="section"><h2>여행사진</h2><div id="report-photos"></div></div>`;

  container.querySelectorAll('.report-receipt-row').forEach((row) => {
    row.addEventListener('click', async () => {
      try {
        const { url } = await callFunction('getReceiptUrl', { tripId: session.tripId, expenseId: row.dataset.id });
        openModal('영수증', `<img src="${escapeHtml(url)}" style="width:100%;border-radius:4px" alt="영수증">`);
      } catch (err) { showToast(err.message, 'error'); }
    });
  });

  container.querySelectorAll('.settle-toggle').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const next = btn.dataset.settled !== 'true';
      btn.disabled = true;
      try {
        await callFunction('setMemberSettled', { tripId: session.tripId, memberId: btn.dataset.id, settled: next });
        const card = btn.closest('[data-member-id]');
        card.querySelector('.settle-badge').innerHTML = next ? '<span class="badge badge-locked" style="margin-left:0.4rem">입금완료</span>' : '';
        btn.dataset.settled = String(next);
        btn.textContent = next ? '입금완료 해제' : '입금완료 표시';
        btn.disabled = false;
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'error');
      }
    });
  });

  // Both the numerator and the headcount come from the settlement the server
  // already computed, so the modal's arithmetic cannot drift from the table's.
  const dueHeadcount = settlement.perMember.filter((m) => m.due > 0).length;
  container.querySelectorAll('.cmp-row').forEach((row) => {
    row.addEventListener('click', (ev) => {
      const category = row.dataset.category;
      const cell = ev.target.closest('[data-field]');
      openModal(`${category} 산출 근거`, renderComparisonDetail({
        category,
        categoryTotal: settlement.categoryTotals[category] ?? 0,
        headcount: dueHeadcount,
        tripDays,
        currentPerDay: currentCategoryPerDay[category],
        groupPerDay: groupCategoryPerDayAverages[category],
        tripsInComparison,
        focus: cell ? cell.dataset.field : null,
      }));
    });
  });

  container.querySelectorAll('.settle-card').forEach((card) => {
    card.addEventListener('click', () => {
      const m = settlement.perMember.find((x) => x.id === card.dataset.memberId);
      if (!m) return;
      // 관리자 계좌는 여행 문서에 있다 -- 관리자는 구성원이 아니라서
      // perMember 어디에도 나타나지 않는다.
      const admin = { account: trip.adminAccount, kakaoLink: trip.adminKakaoLink };
      showSettlementDetail(m, { session, admin, card });
    });
  });

  renderTripPhotosInto(container.querySelector('#report-photos'), session.tripId);
}

function mount(root, { slug }) {
  const session = getSession();
  if (!session || session.tripSlug !== slug) { location.href = `/t/${slug}`; return; }
  const backHref = session.role === 'admin' ? `/t/${slug}/admin` : `/t/${slug}`;
  root.innerHTML = `<div class="container" style="padding-top:2rem">
      <p class="label"><a href="/" style="text-decoration:none;color:inherit">← TripSplit</a></p>
      <p class="center"><a href="${backHref}">← 돌아가기</a></p>
      <div id="report-body"></div>
    </div>`;
  renderReportInto(document.getElementById('report-body'), slug);
}

function renderExpenseTable(expenses, nameById) {
  return `
    <div style="overflow-x:auto">
    <table class="expense-table">
      <thead><tr>
        <th class="col-date">날짜</th><th>카테고리</th><th>내용</th>
        <th class="col-payer">결제자</th><th class="col-amount">금액</th>
      </tr></thead>
      <tbody>
        ${expenses.map((e) => `
          <tr${e.photoPath ? ' class="report-receipt-row" style="cursor:pointer" data-id="' + e.id + '"' : ''}>
            <td class="col-date">${escapeHtml(formatDate(e.date))}</td>
            <td>${categoryTag(e.category)}</td>
            <td class="col-desc">${escapeHtml(e.merchant || '')} ${escapeHtml(e.detail || '')}
              ${e.excludedMembers && e.excludedMembers.length ? `<span class="muted" style="font-size:11px">· 제외: ${escapeHtml(e.excludedMembers.map((id) => nameById[id] || '?').join(', '))}</span>` : ''}
              ${e.photoPath ? '<span class="muted" style="font-size:11px">· 📷</span>' : ''}
            </td>
            <td class="col-payer">${escapeHtml(nameById[e.enteredBy] || '?')}</td>
            <td class="col-amount mono">${Number(e.amount).toLocaleString()}원</td>
          </tr>`).join('')}
      </tbody>
    </table>
    </div>`;
}

function renderComparisonSection(tripDays, currentPerDay, groupPerDay, tripsInComparison) {
  if (!tripDays) return '<p class="muted">여행 기간이 설정되지 않아 하루 기준 비교를 계산할 수 없습니다.</p>';
  if (tripsInComparison === 0) return '<p class="muted">비교할 과거 여행이 아직 없습니다.</p>';
  return renderCategoryComparison(currentPerDay, groupPerDay, tripDays, tripsInComparison);
}

function renderPayerSummary(perMember) {
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:1px;background:var(--rule);border:1px solid var(--rule)">
      ${perMember.map((m) => `
        <div style="background:var(--paper);padding:1rem">
          <p class="label">${escapeHtml(m.name)}</p>
          <p class="mono" style="font-family:var(--f-display);font-size:1.3rem;font-weight:700">${m.paid.toLocaleString()}</p>
        </div>`).join('')}
    </div>`;
}

function renderSettlementDetail(m, { isOwn, admin }) {
  const rows = (m.breakdown || []).map((b) => `
    <tr style="border-top:1px solid var(--rule)">
      <td style="padding:0.4rem">${categoryTag(b.category)}</td>
      <td>${escapeHtml(b.merchant || '')}</td>
      <td style="text-align:right" class="mono">${b.share.toLocaleString()}원</td>
    </tr>`).join('');

  // 정산은 관리자를 거쳐 돈다. (+)인 사람은 관리자에게서 받으므로 자기 계좌를
  // 보여주고(자기 카드면 고칠 수 있게), (-)인 사람은 관리자에게 보내므로
  // 관리자 계좌를 보여준다. 어느 쪽이든 카드 주인과 관계된 계좌 하나뿐이다 --
  // 남의 계좌를 늘어놓으면 어디로 보내야 하는지가 묻힌다.
  const receiveBlock = m.net > 0 ? `
    <div class="pay-block">
      <p class="label">받을 계좌 — 관리자가 여기로 보냅니다</p>
      ${renderPayMethods(m, isOwn
    ? '아직 등록한 계좌나 송금 링크가 없습니다. 아래에서 등록하세요.'
    : '등록된 계좌나 송금 링크가 없습니다.')}
    </div>` : '';

  const sendBlock = m.net < 0 ? `
    <div class="pay-block">
      <p class="label">관리자에게 보내기</p>
      ${renderPayMethods(admin, '관리자가 아직 계좌나 송금 링크를 등록하지 않았습니다.')}
    </div>` : '';

  // 입력칸은 net과 무관하게 자기 카드에만 붙인다. (+)일 때만 열어주면 확정된
  // 지출이 하나도 없는 동안 전원이 net 0이라 아무도 계좌를 미리 등록할 수 없고,
  // (-)로 잡힌 사람은 오타를 고칠 수도 없다. 보여주는 계좌는 여전히 카드
  // 주인의 것 하나뿐이므로 남의 계좌가 새지 않는다.
  const editor = isOwn ? `
    <button type="button" class="btn btn-secondary btn-block" id="sd-edit" style="margin-top:0.8rem">${hasPayInfo(m) ? '내 입금 정보 수정' : '내 계좌·송금 링크 등록'}</button>
    <div id="sd-form" hidden style="margin-top:0.8rem">
      <div class="field"><label class="label">계좌</label>
        <input class="input" id="sd-account" value="${escapeHtml(m.account || '')}" placeholder="예: 우리 1002-123-456789"></div>
      <div class="field"><label class="label">카카오페이 송금 링크 (선택)</label>
        <input class="input" id="sd-kakao" value="${escapeHtml(m.kakaoLink || '')}" placeholder="예: ${KAKAO_LINK_EXAMPLE}"></div>
      <button type="button" class="btn btn-primary btn-block" id="sd-save">저장</button>
      <p class="muted" id="sd-error" style="margin-top:0.5rem;font-size:13px"></p>
    </div>` : '';

  return `
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">
      <thead><tr style="text-align:left;font-size:11px;color:var(--ink-3)"><th style="padding:0.4rem">카테고리</th><th>상호</th><th style="text-align:right">내 분담액</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3" class="muted" style="padding:0.6rem">포함된 확정 지출이 없습니다.</td></tr>'}</tbody>
    </table></div>
    <p style="margin-top:0.8rem">내야 할 금액 <strong class="mono">${m.due.toLocaleString()}원</strong> · 실제 결제 <span class="mono">${m.paid.toLocaleString()}원</span></p>
    <p class="mono" style="font-weight:700;color:var(--${m.net >= 0 ? 'receive' : 'pay'})">차액 ${m.net >= 0 ? '+' : ''}${m.net.toLocaleString()}원</p>
    ${receiveBlock}${sendBlock}${editor}`;
}

/**
 * 정산 상세 모달을 띄우고 손잡이를 붙인다.
 *
 * 저장에 성공하면 닫는 대신 같은 모달을 다시 그린다 — 방금 등록한 계좌가
 * 복사 버튼으로 바뀌어 그 자리에서 보이는 편이, 창이 사라졌다가 다시 눌러
 * 확인하는 것보다 낫다.
 */
function showSettlementDetail(m, { session, admin, card }) {
  const isOwn = session.memberId === m.id;

  // 모달은 오버레이 하나를 돌려쓴다. 저장을 기다리는 사이에 창을 닫았거나 다른
  // 카드·영수증·카테고리 모달이 그 자리를 차지했다면, 거기에 이 사람의 상세를
  // 덮어써서는 안 된다. 세대 번호는 열 때도 닫을 때도 올라가므로 그 사이
  // 무슨 일이 있었든 한 번의 비교로 걸러진다.
  const myGeneration = openModal(`${m.name} 정산 상세`, '');
  const body = document.querySelector('#modal-overlay .modal-body');
  const isStale = () => myGeneration !== currentModalGeneration();

  function paint() {
    body.innerHTML = renderSettlementDetail(m, { isOwn, admin });

    body.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await copyText(btn.dataset.copy);
        showToast(
          ok ? '계좌번호를 복사했습니다' : '복사하지 못했습니다. 길게 눌러 직접 복사해주세요',
          ok ? 'success' : 'error',
        );
      });
    });

    const editBtn = body.querySelector('#sd-edit');
    if (!editBtn) return;
    const form = body.querySelector('#sd-form');
    editBtn.addEventListener('click', () => {
      form.hidden = false;
      editBtn.hidden = true;
      body.querySelector('#sd-account').focus();
    });

    const saveBtn = body.querySelector('#sd-save');
    ['sd-account', 'sd-kakao'].forEach((id) => {
      body.querySelector(`#${id}`).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveBtn.click();
      });
    });

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true; saveBtn.textContent = '저장 중...';
      const typed = {
        account: body.querySelector('#sd-account').value,
        kakaoLink: body.querySelector('#sd-kakao').value,
      };
      try {
        // 서버가 정규화한 값을 되받아 쓴다. 스킴을 붙이는 규칙이 화면에
        // 한 벌 더 생기면 둘이 어긋나는 날이 온다.
        const saved = await callFunction('setMyAccount', { tripId: session.tripId, ...typed });
        // 함수는 프론트와 따로(수동으로) 배포된다. 아직 옛 백엔드가 떠 있으면
        // 응답이 {ok:true}뿐이라, 그대로 쓰면 방금 저장한 계좌가 화면에서
        // 사라진 것처럼 보인다 — 그 경우에는 입력한 값으로 그린다.
        ['account', 'kakaoLink'].forEach((key) => {
          m[key] = saved[key] !== undefined ? saved[key] : (typed[key].trim() || null);
        });

        // 카드는 모달과 무관하게 늘 갱신한다 — 저장은 실제로 됐으니까.
        const line = card.querySelector('.settle-account');
        if (line) {
          line.textContent = paySummary(m);
          line.style.display = hasPayInfo(m) ? '' : 'none';
        }
        showToast('입금 정보가 저장되었습니다', 'success');
        if (!isStale()) paint();
      } catch (err) {
        if (isStale()) { showToast(err.message, 'error'); return; }
        saveBtn.disabled = false; saveBtn.textContent = '저장';
        body.querySelector('#sd-error').textContent = err.message;
      }
    });
  }

  paint();
  // openModal은 비어 있는 몸통을 받았으므로 스스로 초점을 줄 곳을 찾지 못한다.
  // aria-modal 대화상자를 열어놓고 초점을 뒤에 남겨두면 키보드·스크린리더
  // 사용자가 갇힌다.
  const first = body.querySelector('button, a, input');
  if (first) first.focus();
}

function renderSettlement(perMember, isAdmin) {
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:1px;background:var(--rule);border:1px solid var(--rule)">
      ${perMember.map((m) => `
        <div class="card settle-card" style="background:var(--paper);padding:1rem;cursor:pointer" data-member-id="${m.id}">
          <p style="font-family:var(--f-kr);font-weight:500">${escapeHtml(m.name)}
            <span class="settle-badge">${m.settled ? '<span class="badge badge-locked" style="margin-left:0.4rem">입금완료</span>' : ''}</span></p>
          <p class="muted" style="font-size:12px">내야 할 금액 ${m.due.toLocaleString()}원 · 실제 지출 ${m.paid.toLocaleString()}원</p>
          <p class="mono" style="font-family:var(--f-display);font-weight:700;color:var(--${m.net >= 0 ? 'receive' : 'pay'})">${m.net >= 0 ? '+' : ''}${m.net.toLocaleString()}원</p>
          <p class="muted settle-account" style="font-size:12px${hasPayInfo(m) ? '' : ';display:none'}">${escapeHtml(paySummary(m))}</p>
          ${isAdmin ? `<button type="button" class="btn btn-secondary settle-toggle" data-id="${m.id}" data-settled="${m.settled}" style="margin-top:0.4rem">${m.settled ? '입금완료 해제' : '입금완료 표시'}</button>` : ''}
        </div>`).join('')}
    </div>`;
}

export { mount, renderReportInto, renderSettlementDetail };
