const { requireSession } = require('../lib/sessions');
const { requireTripEditable } = require('../lib/tripStatus');
const { normalizeLink } = require('../lib/payLinks');

async function getTripSetup(db, data) {
  await requireSession(db, data.sessionToken, ['admin', 'member'], data.tripId);
  const snap = await db.collection('trips').doc(data.tripId).get();
  if (!snap.exists) throw new Error('TRIP_NOT_FOUND');
  const { adminPinHash, memberPinHash, ...rest } = snap.data();
  return rest;
}

async function updateTripSetup(db, data) {
  await requireSession(db, data.sessionToken, ['admin'], data.tripId);
  await requireTripEditable(db, data.tripId);

  const ref = db.collection('trips').doc(data.tripId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('TRIP_NOT_FOUND');

  // A missing patch is treated as an empty patch: the save succeeds and
  // changes no fields (it still counts as the first save for the status flip).
  const patch = data.patch || {};

  const update = {};
  if ('period' in patch) update.period = patch.period;
  if ('location' in patch) update.location = patch.location;
  if ('lodging' in patch) update.lodging = patch.lodging;
  // 정산은 관리자를 거쳐 돈다: (-)인 사람은 관리자에게 보내고 (+)인 사람은
  // 관리자에게서 받는다. 그래서 받는 쪽 계좌가 여행마다 하나 필요한데,
  // 관리자는 구성원 문서가 없으므로 여행 문서에 둔다.
  if ('adminAccount' in patch) {
    const account = typeof patch.adminAccount === 'string' ? patch.adminAccount.trim() : '';
    update.adminAccount = account || null;
  }
  if ('adminKakaoLink' in patch) update.adminKakaoLink = normalizeLink(patch.adminKakaoLink);

  if (snap.data().status === 'setup') update.status = 'active';

  // Firestore rejects an empty update map ("At least one field must be
  // updated."), so a no-op patch on an already-active trip short-circuits.
  if (Object.keys(update).length === 0) return { ok: true };

  await ref.update(update);
  return { ok: true };
}

async function setTripStatus(db, data) {
  await requireSession(db, data.sessionToken, ['admin'], data.tripId);
  const { tripId, status } = data;
  if (status !== 'active' && status !== 'completed') throw new Error('INVALID_STATUS');
  const ref = db.collection('trips').doc(tripId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('TRIP_NOT_FOUND');
  await ref.update({ status });
  return { ok: true };
}

module.exports = { getTripSetup, updateTripSetup, setTripStatus };
