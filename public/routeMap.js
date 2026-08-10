import { escapeHtml } from './ui.js';
import { categoryMark } from './categories.js';
import { formatDate } from './format.js';
import { businessName } from './placeName.js';

// The route map is a retrospective diagram, not a navigational one: node
// positions encode visit order only. The app stores no coordinates.

// Plan 11 lets a user paste a map URL into a schedule's place field. Those
// make useless node labels, so they are dropped rather than rendered.
const URL_RE = /^https?:\/\//i;

// Expenses carry a date but no time, so they sort to the end of their day.
// Schedule entries with no time land here too, and stay ahead of expenses
// because they are pushed first and Array#sort is stable.
const END_OF_DAY = 1440;

function buildWaypoints(schedules, expenses) {
  const items = [];

  for (const s of schedules) {
    if (!s.date) continue;
    const raw = String(s.placeName ?? '').trim();
    if (!raw || URL_RE.test(raw)) continue;
    // 위치 칸에는 주소가 통째로 들어오는 일이 흔하다. 라벨은 12자에서
    // 잘리므로 주소를 걷어내지 않으면 노드가 전부 "경기도 광주시…"가 된다.
    const label = businessName(raw);
    items.push({
      label, category: s.category, date: s.date,
      sortMin: typeof s.startMin === 'number' ? s.startMin : END_OF_DAY,
    });
  }

  for (const e of expenses) {
    if (e.isWaypoint !== true || !e.date) continue;
    const label = businessName(String(e.merchant ?? '').trim());
    if (!label) continue;
    items.push({ label, category: e.category, date: e.date, sortMin: END_OF_DAY });
  }

  items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.sortMin - b.sortMin;
  });

  // Collapse a run of stops at the same place on the same day into one node.
  // The date is part of the comparison on purpose: returning to the airport on
  // the last day must show as a second node, or the journey looks one-way.
  const out = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (prev && prev.label === item.label && prev.date === item.date) continue;
    out.push({ label: item.label, category: item.category, date: item.date });
  }
  return out;
}

// Layout is a boustrophedon: rows alternate direction, so consecutive nodes
// are always adjacent. Because a row change keeps the same column slot, the
// connector between rows runs vertically, curving out to clear the row's
// label and date chip (see renderLink).
const PER_ROW = 4;
const CELL_W = 80;
const ROW_H = 88;

// The four columns span 320 units; the rest is margin for the row-change
// connector, which bulges sideways past the outer columns (see ROW_BULGE).
// X_OFF shifts the columns right so that margin is symmetric.
const CANVAS_W = 336;
const X_OFF = 8;

// Distance from the canvas top to the first row's anchor. It is NOT ROW_H/2:
// the tallest thing above an anchor is the date chip, whose baseline sits at
// cy-40.6, and SVG text grows upward from its baseline (~7 units of ascender at
// font-size 9), so the glyphs reach cy-47.6.
const TOP_PAD = 52;

// Marker geometry. The pin is a map teardrop whose TIP sits on the anchor
// point, with the balloon rising above it -- so the route line, which runs
// through the anchors, reads as one continuous path with pins stuck into it
// rather than as separate segments strung between markers.
//
// The ratios are what make it read as a map pin rather than a balloon on a
// stick: the tip sits 1.8 balloon-radii below the balloon centre, and the hole
// is 0.45 of the radius. A taller pin (this was 2.55 radii) looks lean and
// needle-like, and a smaller hole loses the punched-out look entirely.
const PIN_R = 12;
const PIN_H = PIN_R * 1.8;
const PIN_HOLE = PIN_R * 0.45;

// Control-point offset for the row-change connector. A single cubic bulges
// 0.75*k from the chord, so k = 59 gives 44.25 -- half of ROW_H, which is
// exactly a semicircle. It reaches x=335.25 on the right and 0.75 on the left,
// which is why CANVAS_W is 336 rather than the 320 the columns need.
const ROW_BULGE = 59;

// Rows per row count is fixed rather than responsive: the SVG is drawn in a
// viewBox and stretched with width:100%, so cells shrink on a phone and grow
// on a desktop without this function ever knowing the viewport.
function serpentineLayout(waypoints) {
  const nodes = waypoints.map((waypoint, index) => {
    const row = Math.floor(index / PER_ROW);
    const col = index % PER_ROW;
    const slot = row % 2 === 0 ? col : PER_ROW - 1 - col;
    return {
      waypoint,
      index,
      row,
      col,
      cx: X_OFF + CELL_W / 2 + slot * CELL_W,
      cy: TOP_PAD + row * ROW_H,
    };
  });

  const rows = Math.ceil(waypoints.length / PER_ROW);
  // Height runs from the last row's anchor down past its second label line
  // (cy+26, plus descender and a little air), not a whole extra row -- a
  // one-row map should not carry 88 units of dead space beneath it.
  return { nodes, width: CANVAS_W, height: (rows - 1) * ROW_H + TOP_PAD + 32 };
}

// Cells are 80 units wide, so labels wrap tighter than they did at 3 per row.
const LABEL_LINE = 6;
const LABEL_MAX = 12;

// SVG has no automatic text wrapping, so long place names are split by hand
// into at most two lines. The untruncated LABEL goes in a <title> for desktop
// hover -- note that is the address-stripped name, not whatever was typed into
// the place field; the raw string stays visible in the schedule tab, which is
// also where touch users can reach it, since they never see the hover text.
function labelLines(label) {
  if (label.length <= LABEL_LINE) return [label];
  if (label.length <= LABEL_MAX) return [label.slice(0, LABEL_LINE), label.slice(LABEL_LINE)];
  return [label.slice(0, LABEL_LINE), `${label.slice(LABEL_LINE, LABEL_MAX - 1)}…`];
}

/**
 * The whole route as ONE continuous path through every anchor point, drawn
 * before the markers so the pins sit on top of it.
 *
 * Why one path and not a segment per pair: segments that start and stop at each
 * marker's edge read as "a line between this pin and that one". A single
 * unbroken stroke running underneath reads as one road with pins stuck into it,
 * which is what a route map should look like.
 *
 * Within a row the run is straight. A row change keeps the same column slot, so
 * both ends share cx and a straight drop would spear the next row's balloon --
 * the curve bulges away from the canvas centre to pass outside it.
 */
function renderRoutePath(nodes) {
  if (nodes.length < 2) return '';

  const d = [`M${nodes[0].cx} ${nodes[0].cy}`];
  for (let i = 1; i < nodes.length; i += 1) {
    const a = nodes[i - 1];
    const b = nodes[i];
    if (a.cy === b.cy) {
      d.push(`L${b.cx} ${b.cy}`);
    } else {
      const bx = a.cx + (a.cx > CANVAS_W / 2 ? ROW_BULGE : -ROW_BULGE);
      d.push(`C${bx} ${a.cy}, ${bx} ${b.cy}, ${b.cx} ${b.cy}`);
    }
  }
  return `<path class="rm-link" d="${d.join(' ')}" fill="none"></path>`;
}

// A map pin: tip at the anchor, balloon centred PIN_H above it.
//
// Each side starts at the balloon's WIDEST point and leaves straight down. The
// circle's tangent is vertical there, so the join is seamless and the balloon's
// full width carries into the body before it tapers -- that is what gives the
// pin its belly. Running the sides to a tangent point partway up the balloon
// instead (the obvious construction) pinches the body in and reads as lean.
// The control points sit a third and two thirds of the way down, the second
// pulled halfway in toward the axis.
function pinPath(cx, cy) {
  const by = cy - PIN_H;
  const third = cy - PIN_H / 3;
  const twoThirds = cy - (PIN_H * 2) / 3;
  return [
    `M${cx} ${cy}`,
    `C${cx - PIN_R / 2} ${third}, ${cx - PIN_R} ${twoThirds}, ${cx - PIN_R} ${by}`,
    `A${PIN_R} ${PIN_R} 0 0 1 ${cx + PIN_R} ${by}`,
    `C${cx + PIN_R} ${twoThirds}, ${cx + PIN_R / 2} ${third}, ${cx} ${cy}`,
    'Z',
  ].join(' ');
}

// The pin is filled with its category colour and a hole is punched through the
// balloon, rather than being outlined in that colour. The colour gets far more
// area this way while the pin stays visually light, and nothing has to sit
// legibly on top of it -- the visit number that used to live there is gone,
// since the route line already shows what connects to what.
//
// The hole's fill (--paper) comes from CSS on .rm-hole, never a `fill="..."`
// attribute: `var()` is not a valid paint value in SVG's presentation attribute
// grammar, so an attribute would be dropped and fall back to black.
//
// Labels sit below the anchor and the date chip above the balloon, so neither
// collides with the route line running through the anchor.
function renderNode(node, showDate) {
  const { waypoint: w, cx, cy } = node;
  const lines = labelLines(w.label);
  const label = lines.map((line, i) => (
    `<tspan x="${cx}" dy="${i === 0 ? 0 : 11}">${escapeHtml(line)}</tspan>`
  )).join('');

  return `<g>
    <title>${escapeHtml(w.label)}</title>
    ${showDate ? `<text class="rm-date" x="${cx}" y="${cy - PIN_H - PIN_R - 7}">${escapeHtml(formatDate(w.date))}</text>` : ''}
    <path class="rm-node" d="${pinPath(cx, cy)}" fill="${categoryMark(w.category)}"></path>
    <circle class="rm-hole" cx="${cx}" cy="${cy - PIN_H}" r="${PIN_HOLE}"></circle>
    <text class="rm-label" y="${cy + 15}">${label}</text>
  </g>`;
}

function renderRouteMap(waypoints, { location, period } = {}) {
  if (waypoints.length === 0) {
    // 경비 목록의 경유지 토글은 없앴다. 남은 방법은 일정의 위치뿐이므로
    // 안내도 그것만 가리켜야 한다.
    return `<p class="muted">아직 경로에 표시할 장소가 없습니다.<br>
      일정에 위치를 적어보세요.</p>`;
  }

  const { nodes, width, height } = serpentineLayout(waypoints);

  const links = renderRoutePath(nodes);
  const marks = nodes.map((n, i) => (
    renderNode(n, i === 0 || nodes[i - 1].waypoint.date !== n.waypoint.date)
  )).join('');

  const parts = [];
  if (period?.start && period?.end) parts.push(`${formatDate(period.start)} – ${formatDate(period.end)}`);
  parts.push(`${waypoints.length}곳`);
  if (location) parts.push(location);

  return `<p class="muted rm-caption">${escapeHtml(parts.join(' · '))}</p>
    <svg class="rm-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="여행 경로">
      ${links}${marks}
    </svg>`;
}

export { buildWaypoints, serpentineLayout, renderRouteMap };
