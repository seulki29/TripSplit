// 위치 칸에 사람들이 실제로 적는 값은 세 가지다: 상호명만("소고기 마을"),
// 주소만("경기도 광주시 곤지암읍 140-2"), 그리고 둘을 붙여 적은 형태 — 지도
// 앱에서 복사하면 "소고기 마을 경기도 광주시 …"로, 주소를 먼저 받아적으면
// "경기도 광주시 140-2 소고기 마을"로 들어온다.
//
// 경로 맵의 노드 라벨은 12자에서 잘리므로 주소가 앞에 오면 "경기도 광주시…"만
// 남아 어디를 갔는지 알 수 없다. 여기서는 문자열 앞뒤에 붙은 '주소 덩어리'를
// 걷어내고 가운데 남은 상호명을 낸다.
//
// 앞뒤 끝에서만 걷어내는 것이 핵심이다. 주소 같은 토큰을 문자열 어디서든
// 골라 지우면 "명동교자" 같은 상호가 중간에서 사라질 수 있다. 주소는 언제나
// 이름의 앞이나 뒤에 통째로 붙지, 이름을 가르고 들어오지 않는다.

// 도 단위는 이름을 통째로 나열한다. '도'로 끝난다는 이유만으로 잘라내면
// '우도'·'가파도' 같은 진짜 목적지가 주소로 오인된다.
const PROVINCES = new Set([
  '경기도', '강원도', '강원특별자치도', '충청북도', '충청남도',
  '전라북도', '전북특별자치도', '전라남도', '경상북도', '경상남도',
  '제주도', '제주특별자치도',
]);

// 광역시·도의 줄임말. 주소를 줄여 적을 때 이 형태로 들어온다.
const SHORT_REGIONS = new Set([
  '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '제주',
  '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남',
  '대한민국', '한국',
]);

const CITY_RE = /^[가-힣]{1,5}(?:특별시|광역시|특별자치시|[시군구])$/;
// 140-2, 152, 12번지, 3층, 501호, 종로2가, 우편번호 06236까지 한 번에 받는다.
const NUMBER_RE = /^\d+(?:[-–~]\d+)*(?:번지|번길|호|층|가|동)?$/;
const FLOOR_RE = /^(?:지하)?[Bb]?\d+(?:층|호|[Ff])$/;

// 동·읍·리와 도로명은 주소의 일부이기도 하지만 상호명의 일부이기도 하다:
// '성수동 카페', '이태원 경리단길'에서 이것만 보고 잘라내면 정작 목적지가
// 사라진다. 그래서 '약한' 표시로 두고, 같은 덩어리 안에 확실한 주소 토큰이
// 함께 있을 때만 주소로 인정한다.
const TOWN_RE = /^[가-힣]{1,6}[읍면동리]$/;
const ROAD_RE = /^[가-힣A-Za-z0-9]{1,10}(?:대로|로|길)\d*(?:번길)?$/;

// 이것 하나만 있어도 "여기서부터 주소"라고 볼 수 있는 토큰.
function isStrongAddressToken(token) {
  if (PROVINCES.has(token) || SHORT_REGIONS.has(token)) return true;
  if (NUMBER_RE.test(token) || FLOOR_RE.test(token)) return true;
  return token.length >= 2 && CITY_RE.test(token);
}

function isAddressToken(token) {
  if (isStrongAddressToken(token)) return true;
  if (token.length < 2) return false;
  return TOWN_RE.test(token) || ROAD_RE.test(token);
}

/**
 * 위치 문자열에서 상호명만 뽑는다.
 *
 * 주소만 적혀 있어 이름이 남지 않으면 원문을 그대로 돌려준다 — 빈 라벨보다는
 * 잘린 주소가 낫다. URL도 손대지 않고 그대로 돌려주므로, 링크를 버릴지 말지는
 * 호출부가 정한다.
 */
function businessName(raw) {
  const text = String(raw ?? '').trim();
  if (!text || /^https?:\/\//i.test(text)) return text;

  const tokens = text.split(/[\s,]+/).filter(Boolean);
  if (tokens.length < 2) return text;

  const isAddr = tokens.map(isAddressToken);
  const isStrong = tokens.map(isStrongAddressToken);

  let start = 0;
  while (start < tokens.length && isAddr[start]) start += 1;
  if (start === tokens.length) return text;
  // 약한 토큰만으로 이뤄진 덩어리는 주소가 아니라 이름의 일부로 본다.
  if (!isStrong.slice(0, start).some(Boolean)) start = 0;

  let end = tokens.length;
  while (end > start && isAddr[end - 1]) end -= 1;
  if (!isStrong.slice(end).some(Boolean)) end = tokens.length;

  return tokens.slice(start, end).join(' ');
}

export { businessName, isAddressToken };
