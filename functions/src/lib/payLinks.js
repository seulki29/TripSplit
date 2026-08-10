const LINK_RE = /^https?:\/\/[^\s]+$/i;

/**
 * 송금 링크는 사용자가 카카오페이 앱에서 복사해 온 주소를 그대로 받는다
 * (예: https://qr.kakaopay.com/Ej8J2Nj3o).
 *
 * 호스트나 경로 모양은 검사하지 않는다. 어떤 형태의 링크가 유효한지는 서비스
 * 쪽 사정으로 바뀌고(없어지는 것도 있다), 여기서 형식을 못 박으면 멀쩡한
 * 링크가 거부되면서 고치려면 배포가 필요해진다.
 *
 * 다만 이 값은 리포트에서 href로 나가므로 javascript: 같은 스킴이 저장되면
 * 그대로 클릭 가능한 스크립트가 된다 — http(s)만 통과시키는 이유다.
 * 주소창에서 복사하면 스킴이 빠지는 일이 흔해서, 스킴이 아예 없는 값에는
 * https://를 붙여준다. 스킴이 있는데 http(s)가 아니면 거절한다.
 */
function normalizeLink(value) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  if (!LINK_RE.test(url)) throw new Error('INVALID_LINK');
  return url;
}

module.exports = { normalizeLink };
