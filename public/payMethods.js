import { escapeHtml } from './ui.js';

// 돈을 보내는 수단은 두 가지다: 계좌번호와 카카오페이 송금 링크.
// 리포트의 정산 상세와 구성원 목록, 여행정보의 관리자 계좌가 같은 표현을
// 쓰도록 그리는 일을 여기 모아둔다.

// 카카오페이 앱의 '송금 링크 공유'가 내주는 주소 형태. 안내 문구에만 쓰고
// 검증에는 쓰지 않는다 — 형식을 못 박으면 바뀔 때 배포해야 고칠 수 있다.
const KAKAO_LINK_EXAMPLE = 'https://qr.kakaopay.com/Ej8J2Nj3o';

function hasPayInfo(person) {
  return !!(person.account || person.kakaoLink);
}

// 목록 줄에 붙이는 한 줄 요약.
function paySummary(person) {
  const bits = [];
  if (person.account) bits.push(`계좌 ${person.account}`);
  if (person.kakaoLink) bits.push('카카오페이 송금');
  return bits.join(' · ');
}

/**
 * 송금 수단 블록.
 *
 * 계좌는 링크가 아니라 '눌러서 복사'하는 버튼이다 — 은행 앱은 계좌번호를
 * 붙여넣게 되어 있지 링크로 받지 않는다. 송금 링크는 사용자가 카카오페이
 * 앱에서 복사해 온 주소를 그대로 연다: 어떤 형태의 링크가 유효한지는 서비스
 * 쪽 사정으로 바뀌므로 여기서 호스트나 경로를 가정하지 않는다. 저장 단계에서
 * http(s)인지만 확인한다.
 *
 * 복사 버튼에는 .copy-btn과 data-copy만 달아두고, 실제 복사는 호출부가
 * 붙인다 — 이 함수는 문자열만 낸다.
 */
function renderPayMethods(person, emptyText) {
  const parts = [];
  if (person.account) {
    parts.push(`
      <button type="button" class="pay-account copy-btn" data-copy="${escapeHtml(person.account)}">
        <span class="mono">${escapeHtml(person.account)}</span><span class="pay-copy">복사</span>
      </button>`);
  }
  if (person.kakaoLink) {
    parts.push(`<div class="pay-links"><a class="btn btn-secondary" href="${escapeHtml(person.kakaoLink)}" target="_blank" rel="noopener noreferrer">카카오페이로 송금하기 ↗</a></div>`);
  }

  if (parts.length === 0) return `<p class="muted" style="font-size:13px">${escapeHtml(emptyText)}</p>`;
  return parts.join('');
}

export {
  KAKAO_LINK_EXAMPLE, hasPayInfo, paySummary, renderPayMethods,
};
