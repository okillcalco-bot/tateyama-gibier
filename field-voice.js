// 台帳 → 現場の音声報告。サーバーによるスタッフキー照合を前提に、概要だけを表示する。
(() => {
  'use strict';
  const panel = document.getElementById('panel-fieldVoice');
  if (!panel) return;
  const list = document.getElementById('fv-list');
  const status = document.getElementById('fv-status');
  const refresh = document.getElementById('fv-refresh');
  const filter = document.getElementById('fv-held');
  const purposes = {hunting: '狩猟', control: '有害駆除', dispatch: '止めさし', sport: '標的射撃', survey: '生物調査'};
  const states = {recorded: '受信済み', held: '要確認', corrected: '訂正受信'};
  const fields = ['event_id', 'revision', 'date', 'purpose', 'individual_id', 'observation_count', 'state'];
  const limit = 50;
  let request = null;
  let reports = [];

  function valid(rows) {
    if (!Array.isArray(rows) || rows.length > limit) return false;
    const seen = new Set();
    for (const r of rows) {
      if (!r || typeof r !== 'object' || Object.keys(r).length !== fields.length ||
          !fields.every(k => Object.prototype.hasOwnProperty.call(r, k))) return false;
      if (typeof r.event_id !== 'string' || !/^evt_[0-9a-f]{32}$/.test(r.event_id) ||
          seen.has(r.event_id) || !Number.isSafeInteger(r.revision) || r.revision < 1 ||
          typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
          !Number.isFinite(Date.parse(r.date)) || new Date(r.date).toISOString().slice(0, 10) !== r.date ||
          !Object.keys(purposes).includes(r.purpose) || !Object.keys(states).includes(r.state) ||
          !Number.isSafeInteger(r.observation_count) || r.observation_count < 0 ||
          (r.individual_id !== null && (typeof r.individual_id !== 'string' ||
            !/^TGC-\d{2}-[A-Zァ-ヶ]{1,4}\d{3,5}$/.test(r.individual_id)))) return false;
      seen.add(r.event_id);
    }
    return true;
  }

  function clear() {
    if (request) request.abort();
    request = null;
    reports = [];
    list.replaceChildren();
    status.textContent = '';
    filter.disabled = true;
    refresh.disabled = false;
  }

  function active() {
    return panel.classList.contains('active') && !document.hidden;
  }

  function render() {
    if (!active() || !isLoggedIn() || !isAdminRole()) return clear();
    list.replaceChildren();
    const pending = reports.filter(r => r.state === 'held');
    status.textContent = reports.length
      ? '受信 ' + reports.length + '件　うち要確認 ' + pending.length + '件'
      : 'まだ報告を受信していません。';
    if (filter.checked && !pending.length && reports.length) status.textContent = '表示中の報告に要確認はありません。';
    for (const r of (filter.checked ? pending : reports)) {
      const item = document.createElement('li');
      item.style.cssText = 'border-top:1px solid var(--border);margin-top:10px;padding-top:10px;overflow-wrap:anywhere';
      const title = document.createElement('div');
      title.style.cssText = 'display:flex;gap:8px;align-items:baseline;flex-wrap:wrap';
      const state = document.createElement('strong');
      state.textContent = states[r.state];
      state.style.color = r.state === 'held' ? 'var(--red)' : 'var(--green)';
      const label = document.createElement('b');
      label.textContent = r.date + '　' + purposes[r.purpose];
      title.append(label, state);
      const detail = document.createElement('p');
      detail.textContent = '生物記録 ' + r.observation_count + '件' +
        (r.individual_id ? '　参照個体 ' + r.individual_id : '');
      const id = document.createElement('p');
      id.className = 'card-label';
      id.textContent = '報告 ' + r.event_id.slice(4, 16) + '　版 ' + r.revision;
      item.append(title, detail, id);
      list.append(item);
    }
  }

  async function read() {
    clear();
    if (!active()) return;
    if (!isLoggedIn() || !isAdminRole()) {
      status.textContent = '管理者でログインしてください。';
      return;
    }
    const key = staffKeyGet();
    if (!key) {
      status.textContent = 'この端末にはスタッフキーがありません。業務画面で設定してから再読込してください。';
      return;
    }
    const job = new AbortController();
    request = job;
    refresh.disabled = true;
    status.textContent = '報告を確認しています…';
    const timeout = setTimeout(() => job.abort(), 15000);
    try {
      const response = await fetch(SB_URL + '/rest/v1/rpc/staff_field_voice_list', {
        method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
        referrerPolicy: 'no-referrer', signal: job.signal,
        headers: {apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json'},
        body: JSON.stringify({p_staff_key: key, p_limit: limit})
      });
      if (!response.ok) throw new Error();
      const rows = await response.json();
      if (request !== job || !active()) return;
      if (staffKeyGet() !== key || !isLoggedIn() || !isAdminRole() || !valid(rows)) throw new Error();
      reports = rows;
      filter.disabled = false;
      render();
    } catch {
      // エラー応答に含まれうる入力値・DB内部情報をそのまま表示しない。
      if (request === job && active()) {
        status.textContent = '受信状況を確認できません。通信・スタッフキー・連携設定を確認して再読込してください。';
      }
    } finally {
      clearTimeout(timeout);
      if (request === job) {
        request = null;
        refresh.disabled = false;
      }
    }
  }

  refresh.addEventListener('click', read);
  filter.addEventListener('change', render);
  new MutationObserver(read).observe(panel, {attributes: true, attributeFilter: ['class']});
  document.addEventListener('visibilitychange', read);
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', e => { if (e.persisted) read(); });
  window.addEventListener('storage', e => { if (!e.key || e.key === 'tg_staff_key') read(); });
  read();
})();
