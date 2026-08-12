import { getSession, clearSession } from './session.js';
import { errorMessageFor } from './errorMessages.js';

const REGION = 'asia-northeast3';
const PROD_PROJECT_ID = 'sfayw-10d11';

function functionsBaseUrl() {
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (isLocal) return `http://127.0.0.1:5001/demo-sfayw/${REGION}`;
  return `https://${REGION}-${PROD_PROJECT_ID}.cloudfunctions.net`;
}

// ── 읽기 캐시 ────────────────────────────────────────────────────────────
// 탭을 옮길 때마다 화면을 버리고 콜러블을 다시 부르면, 서울 리전까지의
// 왕복(+콜드 스타트)만큼 '불러오는 중...'이 떠 있다. 결과를 담아 두면 화면을
// 먼저 그리고 필요할 때만 뒤에서 다시 부를 수 있다.
//
// 캐시를 버리는 시점은 callFunction 한 곳에서만 정한다: 서버 상태를 바꾸는
// 호출이 성공하면 통째로 비운다. 데이터가 작아서 부분 무효화를 따질 이유가
// 없고, 나중에 콜러블이 늘어도 아래 목록에 없으면 '바꾸는 호출'로 취급되어
// 안전한 쪽으로 어긋난다 -- 오래된 데이터를 보여주느니 한 번 더 부른다.
const CACHED_READS = new Set([
  'listExpenses', 'listMembers', 'listMembersForLogin',
  'getTripSetup', 'listSchedules', 'getReportData',
]);

// 서버 상태를 바꾸지 않지만 담아 두지도 않는 호출. 결과가 부를 때마다
// 달라지거나(만료되는 서명 URL) 탭 데이터가 아니다 -- 캐시에 넣을 것은
// 아니지만, 이것 때문에 캐시를 버릴 이유도 없다.
const UNCACHED_READS = new Set([
  'getReceiptUrl', 'listTripPhotos', 'listPublicTrips', 'listTrips', 'logout',
]);

// 이 시간 안에 받아온 값은 '최신'으로 보고 다시 부르지 않는다. 넘으면
// 화면은 캐시로 먼저 그리되 뒤에서 다시 불러 덮는다. 여행 중에는 여럿이
// 동시에 경비를 넣으므로 길게 잡지 않는다.
const FRESH_MS = 20000;

const readCache = new Map();

// 인자는 호출부가 넘긴 그대로 쓴다(세션 토큰이 붙기 전). 같은 화면은 늘
// 같은 모양의 객체를 넘기므로 키가 흔들리지 않는다.
function cacheKey(name, data) {
  return `${name}:${JSON.stringify(data)}`;
}

/**
 * 캐시에 있으면 { value, fresh }를, 없으면 null을 돌려준다.
 *
 * 탭 렌더러는 await 전에 이걸 먼저 부른다 -- 동기적으로 그려야 '불러오는
 * 중...'이 한 프레임도 보이지 않는다. fresh가 false면 그려 둔 뒤 다시 불러야
 * 한다.
 */
function peekCall(name, data = {}) {
  const hit = readCache.get(cacheKey(name, data));
  if (!hit) return null;
  return { value: hit.value, fresh: Date.now() - hit.at < FRESH_MS };
}

function clearCallCache() {
  readCache.clear();
}

async function callFunction(name, data = {}) {
  const session = getSession();
  const payload = { ...data };
  if (session?.token && !('sessionToken' in payload)) {
    payload.sessionToken = session.token;
  }

  let res;
  let body;
  try {
    res = await fetch(`${functionsBaseUrl()}/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: payload }),
    });
    body = await res.json();
  } catch {
    const err = new Error('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
    err.status = 'INTERNAL';
    throw err;
  }

  if (!res.ok || body.error) {
    const status = (body.error?.status || '').toUpperCase();
    // The backend's HttpsError carries the domain-specific code in `message`
    // (e.g. "INVALID_PIN"), while `status` is the generic gRPC-style code
    // (e.g. "INVALID_ARGUMENT") used only for the branching below.
    const code = body.error?.message || '';

    if (status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED') {
      clearSession();
      location.reload();
    }

    const err = new Error(errorMessageFor(code));
    err.status = status;
    throw err;
  }

  if (CACHED_READS.has(name)) {
    readCache.set(cacheKey(name, data), { value: body.result, at: Date.now() });
  } else if (!UNCACHED_READS.has(name)) {
    readCache.clear();
  }

  return body.result;
}

async function logout() {
  try {
    await callFunction('logout', {});
  } catch {
    // session was already invalid/expired server-side — clearing locally is enough
  }
  clearSession();
  location.reload();
}

export { callFunction, logout, peekCall, clearCallCache };
