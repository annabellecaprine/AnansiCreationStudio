// One-bot Cloudflare fetch test. Reads one Public Release with a publish URL
// from Forge IndexedDB, calls /api/janitor-metrics, displays result.
// Writes nothing.
(() => {
  const mount = document.getElementById('dashboard-metrics-fetch-test');
  if (!mount) return;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  mount.innerHTML = `<div class="card"><h3>☁️ Cloudflare fetch test — one bot</h3>
    <p class="muted">Pulls public counters for one Public Release through this domain. Nothing is saved.</p>
    <button type="button" id="metrics-fetch-test-btn">Test one bot fetch</button>
    <p id="metrics-fetch-test-result" class="muted">Not run yet.</p></div>`;
  const result = mount.querySelector('#metrics-fetch-test-result');
  const uuidFromUrl = value => {
    const match = String(value || '').match(/\/characters\/([^/?#]+)/i);
    const raw = match ? match[1] : String(value || '');
    const uuid = raw.split('_')[0].trim().toLowerCase();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(uuid) ? uuid : null;
  };
  async function oneBot() {
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'anansi-forge')) throw new Error('Forge database not found on this origin.');
    const db = await new Promise((resolve,reject)=>{const r=indexedDB.open('anansi-forge');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    try {
      const records = await new Promise((resolve,reject)=>{const q=db.transaction('tracker_records','readonly').objectStore('tracker_records').getAll();q.onsuccess=()=>resolve(q.result||[]);q.onerror=()=>reject(q.error);});
      return records.find(r => r.assetType==='release' && r.status!=='Archived' && r.visibility==='Public' && uuidFromUrl(r.janitorUrl)) ||
             records.find(r => r.assetType==='release' && r.status!=='Archived' && uuidFromUrl(r.janitorUrl));
    } finally { db.close(); }
  }
  mount.querySelector('#metrics-fetch-test-btn').addEventListener('click', async event => {
    event.target.disabled = true;
    result.textContent = 'Fetching one bot…';
    try {
      const bot = await oneBot();
      if (!bot) throw new Error('No Release with a JanitorAI publish URL found.');
      const uuid = uuidFromUrl(bot.janitorUrl);
      const response = await fetch(`/api/janitor-metrics?uuid=${encodeURIComponent(uuid)}`, { headers:{accept:'application/json'} });
      const data = await response.json().catch(() => null);
      if (!data) throw new Error(`Metrics endpoint returned HTTP ${response.status} non-JSON — Cloudflare Function/Worker is not running.`);
      if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
      result.innerHTML = `✓ <strong>${esc(bot.name)}</strong>${data.name && data.name!==bot.name ? ` (${esc(data.name)})` : ''}<br>
        Total Chats: <strong>${Number(data.totalChats).toLocaleString()}</strong> ·
        Unique Chats: <strong>${Number(data.uniqueChats).toLocaleString()}</strong> ·
        Favorites: manual<br>
        <span class="muted">${esc(data.capturedAt)} · ${esc(data.transport)} · nothing saved</span>`;
    } catch (error) {
      result.textContent = `⚠ ${error.message} Nothing was saved.`;
    } finally { event.target.disabled = false; }
  });
})();
