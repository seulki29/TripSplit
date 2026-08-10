let lastFocused = null;
let escHandler = null;

// 모달은 오버레이 하나를 돌려쓴다. 그래서 '지금 열려 있는 것이 내가 연 그
// 모달인지'를 노드로는 판별할 수 없다 -- 열 때도 닫을 때도 올라가는 세대
// 번호로 판별한다. 비동기 작업이 끝난 뒤 화면을 고쳐 그리려는 쪽에서,
// 그새 다른 모달이 자리를 차지했는지 확인하는 데 쓴다.
let modalGeneration = 0;

function currentModalGeneration() {
  return modalGeneration;
}

function getModalRoot() {
  let overlay = document.getElementById('modal-overlay');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true">
      <div class="modal-header">
        <span class="modal-title"></span>
        <button type="button" class="modal-close" aria-label="닫기">&times;</button>
      </div>
      <div class="modal-body"></div>
    </div>`;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  overlay.querySelector('.modal-close').addEventListener('click', closeModal);
  document.body.appendChild(overlay);
  return overlay;
}

// 이 모달의 세대 번호를 돌려준다. 호출부는 무시해도 되고, 나중에
// currentModalGeneration()과 비교해 아직 자기 모달인지 확인할 수 있다.
function openModal(titleHTML, bodyHTML, { onKeydown } = {}) {
  modalGeneration += 1;
  const overlay = getModalRoot();
  const box = overlay.querySelector('.modal-box');
  overlay.querySelector('.modal-title').textContent = titleHTML;
  box.setAttribute('aria-label', String(titleHTML));
  overlay.querySelector('.modal-body').innerHTML = bodyHTML;
  overlay.classList.add('open');

  if (escHandler) document.removeEventListener('keydown', escHandler);
  lastFocused = document.activeElement;
  escHandler = (e) => {
    if (e.key === 'Escape') { closeModal(); return; }
    if (onKeydown) onKeydown(e);
  };
  document.addEventListener('keydown', escHandler);

  const first = overlay.querySelector('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button');
  if (first) first.focus();

  return modalGeneration;
}

function closeModal() {
  modalGeneration += 1;
  const overlay = document.getElementById('modal-overlay');
  if (overlay) overlay.classList.remove('open');
  if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
  if (lastFocused && typeof lastFocused.focus === 'function') { lastFocused.focus(); lastFocused = null; }
}

function showToast(message, kind = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${kind}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// dotColor is a function (option) => colour|null, so this stays generic -- the
// category mapping lives in categories.js, not here.
function renderChipGroup(container, options, selected, onSelect, { dotColor } = {}) {
  container.innerHTML = '';
  container.className = 'chip-group';
  options.forEach((opt) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (opt === selected ? ' chip-selected' : '');
    const color = dotColor ? dotColor(opt) : null;
    if (color) {
      const dot = document.createElement('span');
      dot.className = 'cat-dot';
      dot.style.background = color;
      chip.appendChild(dot);
    }
    chip.appendChild(document.createTextNode(opt));
    chip.addEventListener('click', () => onSelect(opt));
    container.appendChild(chip);
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/**
 * 계좌번호처럼 '눌러서 복사'하는 값을 클립보드에 넣는다.
 *
 * navigator.clipboard는 보안 컨텍스트(https/localhost)에서만 있고, 모바일
 * 브라우저에서는 권한이 거부되기도 한다. 그 경우를 위해 화면 밖 textarea와
 * execCommand로 물러난다 — 옛 방식이지만 어디서나 동작한다.
 */
async function copyText(text) {
  const value = String(text ?? '');
  if (!value) return false;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch { /* fall through to the textarea path */ }
  }

  const ta = document.createElement('textarea');
  ta.value = value;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, value.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch { ok = false; }
  ta.remove();
  return ok;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export {
  openModal, closeModal, currentModalGeneration,
  showToast, renderChipGroup, escapeHtml, copyText, fileToBase64,
};
