// Engine Profiles slices 1-2: ComfyUI workflow -> executable recipe profile,
// plus courier test generation. Pure logic (parse / slot-map / manifest /
// status / test client) is environment-free and unit-tested in Node with a
// fake fetch; the Settings card UI mounts in the browser only.
//
// Courier contract expected for slice 2 (Gallery courier :8765, owner pairing
// token auth, same as /v1/jobs). No shipped courier implements this yet —
// /v1/jobs validates the fixed gallery-krea-v1 workflow and cannot accept an
// arbitrary profile graph, so the client treats 404 as "courier update
// needed" and the profile stays assumed working. Never a fake pass.
//   POST /v1/profile-tests {contractVersion, profileId, profileName,
//     capability, graph, outputNodeId, manifest, test:{prompt,seed}}
//     -> 202 {id, state:'queued'|'running'}
//   GET  /v1/profile-tests/:id
//     -> 200 {id, state:'queued'|'running'|'succeeded'|'failed'|'cancelled'
//        |'timed-out', error:{code,message}|null,
//        result:{contentUrl,imageDataUrl,fileName,mimeType,durationMs,
//        comfyPromptId}|null}
// Success requires result evidence (image/file), not just a state word.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AnansiEngineProfiles = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const REGISTRY_KEY = 'anansi-engine-profiles';
  // Standard emoji tag per recipe capability. Unknown/future types stay generic.
  const CAPABILITY_EMOJI = { image: '🖼', music: '🎵', training: '🧪', upscale: '🔍', embed: '🧩', video: '🎬', document: '📄', print: '🖨', cheese: '🧀' };
  const capabilityEmoji = c => CAPABILITY_EMOJI[String(c || '').toLowerCase()] || '🧀';
  // Static ComfyUI layout map: where each file type lives. Update when Comfy
  // versioning changes it. Frank is assumed to know almost nothing about Comfy.
  const LAYOUT_MAP = {
    checkpoint: 'models/checkpoints/', lora: 'models/loras/', embed: 'models/embeddings/',
    vae: 'models/vae/', clip: 'models/clip/', unet: 'models/unet/', controlnet: 'models/controlnet/',
    upscale: 'models/upscale_models/', customNode: 'custom_nodes/', input: 'input/', output: 'output/'
  };
  const FILE_INPUT_KIND = [
    [/ckpt_name|checkpoint/i, 'checkpoint'], [/lora_name/i, 'lora'],
    [/vae_name/i, 'vae'], [/clip_name/i, 'clip'], [/unet_name/i, 'unet'],
    [/control_net_name/i, 'controlnet'], [/model_name/i, 'upscale'], [/image$/i, 'input']
  ];
  const isLink = v => Array.isArray(v) && v.length === 2 && typeof v[1] === 'number';

  function parseWorkflow(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('Not valid JSON: ' + e.message); }
    // Accept a bare API graph, or a wrapper carrying it under prompt/workflow.
    const graph = data && typeof data === 'object' && !Object.values(data).some(n => n && n.class_type)
      ? (data.prompt || data.workflow || data) : data;
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) throw new Error('Workflow must be a ComfyUI API graph object.');
    const nodes = Object.entries(graph).filter(([, n]) => n && typeof n === 'object' && typeof n.class_type === 'string');
    if (!nodes.length) throw new Error('No ComfyUI nodes found — export with "Save (API Format)", not the visual workflow.');
    return { graph, nodes: nodes.map(([id, n]) => ({ id: String(id), classType: n.class_type, inputs: n.inputs || {}, title: (n._meta && n._meta.title) || '' })) };
  }

  // Slot auto-detect by node class. Each slot: {key,label,nodeId,input,classType,auto}
  function detectSlots(nodes) {
    const slots = [], byClass = re => nodes.filter(n => re.test(n.classType));
    const textNodes = byClass(/CLIPTextEncode/i).filter(n => typeof n.inputs.text === 'string');
    // Positive = text node feeding a sampler's positive input when traceable, else first.
    let positive = null, negative = null;
    for (const s of byClass(/KSampler/i)) {
      const find = link => isLink(link) ? textNodes.find(n => n.id === String(link[0])) : null;
      positive = positive || find(s.inputs.positive);
      negative = negative || find(s.inputs.negative);
    }
    positive = positive || textNodes[0] || null;
    negative = negative || textNodes.find(n => n !== positive) || null;
    if (positive) slots.push({ key: 'prompt', label: 'Positive prompt', nodeId: positive.id, input: 'text', classType: positive.classType, auto: true });
    if (negative) slots.push({ key: 'negativePrompt', label: 'Negative prompt', nodeId: negative.id, input: 'text', classType: negative.classType, auto: true });
    const sampler = byClass(/KSampler/i)[0];
    if (sampler && 'seed' in sampler.inputs) slots.push({ key: 'seed', label: 'Seed', nodeId: sampler.id, input: 'seed', classType: sampler.classType, auto: true });
    const latent = byClass(/EmptyLatentImage|Empty.*Latent/i)[0];
    if (latent) {
      if ('width' in latent.inputs) slots.push({ key: 'width', label: 'Width', nodeId: latent.id, input: 'width', classType: latent.classType, auto: true });
      if ('height' in latent.inputs) slots.push({ key: 'height', label: 'Height', nodeId: latent.id, input: 'height', classType: latent.classType, auto: true });
    }
    byClass(/LoraLoader/i).forEach((n, i) => {
      if ('strength_model' in n.inputs) slots.push({ key: 'loraStrength' + (i ? i + 1 : ''), label: 'LoRA strength' + (i ? ' ' + (i + 1) : ''), nodeId: n.id, input: 'strength_model', classType: n.classType, auto: true });
    });
    const out = byClass(/SaveImage|SaveAudio|SaveVideo|PreviewImage/i)[0];
    if (out) slots.push({ key: 'output', label: 'Output', nodeId: out.id, input: null, classType: out.classType, auto: true });
    return slots;
  }

  // Requirements manifest derived from filename inputs in the graph.
  function deriveManifest(nodes) {
    const seen = new Map();
    for (const n of nodes) for (const [input, value] of Object.entries(n.inputs)) {
      if (typeof value !== 'string' || !/\.(safetensors|ckpt|pt|pth|bin|gguf|png|jpg|jpeg|webp)$/i.test(value)) continue;
      const kind = (FILE_INPUT_KIND.find(([re]) => re.test(input)) || [null, 'checkpoint'])[1];
      const file = value.split(/[\\/]/).pop();
      if (!seen.has(file)) seen.set(file, { file, kind, path: LAYOUT_MAP[kind] || '', nodeId: n.id, classType: n.classType });
    }
    return [...seen.values()];
  }

  function machineId(storage) {
    let id = storage.getItem('anansi-machine-id');
    if (!id) { id = 'machine-' + Math.random().toString(36).slice(2, 10); storage.setItem('anansi-machine-id', id); }
    return id;
  }
  // Confirmed working is per machine; everywhere else a profile is assumed.
  const profileStatus = (profile, machine) =>
    profile && profile.confirmedOn && profile.confirmedOn[machine] ? 'confirmed' : 'assumed';
  const statusLabel = s => s === 'confirmed' ? '✓ Confirmed working' : '○ Assumed working';

  function makeProfile({ name, capability, version, graph, slots, manifest, visualMapName }) {
    return {
      id: 'ACS-PROFILE-' + Math.random().toString(36).slice(2, 10).toUpperCase(),
      name: String(name || 'Untitled profile'), capability: String(capability || 'image').toLowerCase(),
      version: Number(version) || 1, graph, slots: slots || [], manifest: manifest || [],
      visualMapName: visualMapName || null, confirmedOn: {}, createdAt: new Date().toISOString()
    };
  }
  // Apply slot values onto a copy of the graph; unmapped values stay frozen.
  function applySlots(profile, values) {
    const graph = JSON.parse(JSON.stringify(profile.graph));
    for (const slot of profile.slots || []) {
      if (!slot.input || !(slot.key in (values || {}))) continue;
      if (graph[slot.nodeId] && graph[slot.nodeId].inputs) graph[slot.nodeId].inputs[slot.input] = values[slot.key];
    }
    return graph;
  }

  // --- Slice 2: courier test generation -----------------------------------
  const TEST_PROMPT = 'a red apple on a wooden table, studio light, simple test image';
  const GALLERY_BRIDGE_KEY = 'anansigallery.generationBridge.v1';
  // Reuse Gallery's bridge config (shared origin): courier URL + pairing
  // token are configured once, in Gallery, and read here. Token is used for
  // the Authorization header only and never rendered.
  function courierConfig(storage) {
    let raw = null;
    try { raw = JSON.parse(storage.getItem(GALLERY_BRIDGE_KEY) || 'null'); } catch (e) { raw = null; }
    const c = raw && typeof raw === 'object' ? raw : {};
    const url = typeof c.courierUrl === 'string' && c.courierUrl.trim()
      ? c.courierUrl.trim().replace(/\/+$/, '') : 'http://127.0.0.1:8765';
    return { courierUrl: url, token: typeof c.token === 'string' ? c.token : '' };
  }
  // Test graph: mapped prompt/seed filled, size capped small when both size
  // slots exist, everything else frozen at exported values.
  function buildTestRequest(profile, opts) {
    const o = opts || {}, seed = typeof o.seed === 'number' ? o.seed : 123456789;
    const values = { prompt: o.prompt || TEST_PROMPT, seed };
    const slotKeys = new Set((profile.slots || []).map(s => s.key));
    if (slotKeys.has('width') && slotKeys.has('height')) {
      const cur = {};
      for (const s of profile.slots) if (s.key === 'width' || s.key === 'height')
        cur[s.key] = profile.graph[s.nodeId] && profile.graph[s.nodeId].inputs[s.input];
      const w = Number(cur.width) || 512, h = Number(cur.height) || 512, scale = Math.min(1, 512 / Math.max(w, h));
      values.width = Math.max(64, Math.round(w * scale / 8) * 8);
      values.height = Math.max(64, Math.round(h * scale / 8) * 8);
    }
    const output = (profile.slots || []).find(s => s.key === 'output');
    return {
      contractVersion: '0.1', profileId: profile.id, profileName: profile.name,
      capability: profile.capability, graph: applySlots(profile, values),
      outputNodeId: output ? output.nodeId : null, manifest: profile.manifest || [],
      test: { prompt: values.prompt, seed }
    };
  }
  const testError = (code, message) => ({ ok: false, state: 'failed', error: { code, message } });
  // Run one test generation through the courier and poll for the result.
  // Resolves {ok:true,result} only with result evidence; every other path
  // (old courier 404, auth, failure state, timeout, no evidence) is a plain
  // failure and the profile stays assumed working.
  async function runProfileTest(profile, opts) {
    const o = opts || {}, cfg = o.config || { courierUrl: 'http://127.0.0.1:8765', token: '' };
    const fetchImpl = o.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetchImpl) return testError('no-fetch', 'Fetch is unavailable in this browser.');
    const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const now = o.now || (() => Date.now());
    const timeoutMs = o.timeoutMs || 180000, pollMs = o.pollMs || 2000;
    const headers = { 'Content-Type': 'application/json', 'X-Anansi-Contract': '0.1' };
    if (cfg.token) headers.Authorization = 'Bearer ' + cfg.token;
    const call = async (path, init) => {
      let res;
      try { res = await fetchImpl(cfg.courierUrl + path, init); }
      catch (e) { throw Object.assign(new Error('Courier unreachable at ' + cfg.courierUrl + ' — is it running? (' + e.message + ')'), { code: 'courier-offline' }); }
      const text = await res.text();
      let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { /* plain */ }
      return { status: res.status, body };
    };
    let submitted;
    try {
      submitted = await call('/v1/profile-tests', { method: 'POST', headers, body: JSON.stringify(buildTestRequest(profile, o)) });
    } catch (e) { return testError(e.code || 'courier-offline', e.message); }
    if (submitted.status === 404)
      return testError('courier-update-needed', 'Courier at ' + cfg.courierUrl + ' does not support profile tests yet — it needs the Gallery courier update. Profile stays assumed working.');
    if (submitted.status === 401)
      return testError('unauthorized', 'Courier rejected the pairing token — check the Gallery bridge token. Profile stays assumed working.');
    if (submitted.status >= 400 || !submitted.body || !submitted.body.id)
      return testError((submitted.body && submitted.body.error && submitted.body.error.code) || 'submit-failed',
        (submitted.body && submitted.body.error && submitted.body.error.message) || ('Courier returned HTTP ' + submitted.status + ' on submit.'));
    const id = submitted.body.id, deadline = now() + timeoutMs;
    let state = submitted.body.state || 'queued';
    while (true) {
      if (state === 'succeeded' || state === 'failed' || state === 'cancelled' || state === 'timed-out') break;
      if (now() >= deadline)
        return { ok: false, state: 'timed-out', error: { code: 'timed-out', message: 'Test timed out after ' + Math.round(timeoutMs / 1000) + 's waiting on the courier. Profile stays assumed working.' } };
      await sleep(pollMs);
      let polled;
      try { polled = await call('/v1/profile-tests/' + encodeURIComponent(id), { headers }); }
      catch (e) { return testError(e.code || 'courier-offline', e.message); }
      if (polled.status >= 400 || !polled.body)
        return testError('poll-failed', 'Courier returned HTTP ' + polled.status + ' while polling the test.');
      state = polled.body.state || state;
      submitted.body = polled.body;
      if (o.onState) o.onState(state);
    }
    const body = submitted.body;
    if (state !== 'succeeded')
      return { ok: false, state, error: { code: (body.error && body.error.code) || state, message: (body.error && body.error.message) || ('Test generation ' + state + '.') } };
    const result = body.result || {};
    const evidence = result.imageDataUrl || result.contentUrl || result.fileName;
    if (!evidence) return testError('no-evidence', 'Courier reported success but returned no image/file — not counting that as confirmed.');
    if (result.contentUrl && !/^https?:\/\//.test(result.contentUrl))
      result.contentUrl = cfg.courierUrl + (result.contentUrl.startsWith('/') ? '' : '/') + result.contentUrl;
    return { ok: true, state, result };
  }
  // Record a test outcome on a copy of the profile. Only a real ok result
  // confirms this machine; failures leave confirmedOn untouched.
  function markTestResult(profile, machine, outcome, atIso) {
    const next = JSON.parse(JSON.stringify(profile));
    next.confirmedOn = next.confirmedOn || {};
    const at = atIso || new Date().toISOString();
    if (outcome && outcome.ok) {
      next.confirmedOn[machine] = at;
      const r = outcome.result || {};
      next.lastTest = { at, state: 'succeeded', machine, fileName: r.fileName || null,
        durationMs: typeof r.durationMs === 'number' ? r.durationMs : null,
        note: 'Test image returned by courier' + (r.fileName ? ': ' + r.fileName : '') + '.' };
      // Persist a thumbnail only when it is small enough for localStorage.
      if (typeof r.imageDataUrl === 'string' && r.imageDataUrl.length < 150000) next.lastTest.thumbnail = r.imageDataUrl;
    } else {
      next.lastTest = { at, state: (outcome && outcome.state) || 'failed', machine,
        note: (outcome && outcome.error && outcome.error.message) || 'Test failed.' };
    }
    return next;
  }

  return { REGISTRY_KEY, CAPABILITY_EMOJI, capabilityEmoji, LAYOUT_MAP, parseWorkflow, detectSlots, deriveManifest, machineId, profileStatus, statusLabel, makeProfile, applySlots, TEST_PROMPT, GALLERY_BRIDGE_KEY, courierConfig, buildTestRequest, runProfileTest, markTestResult };
});
