const assert = require('assert'), fs = require('fs');
const EP = require('../settings/engine-profiles.js');

// Frank's Flux + FrankFlux workflow, ComfyUI API format.
const workflow = JSON.stringify({
  '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux1-dev.safetensors' } },
  '10': { class_type: 'LoraLoader', inputs: { lora_name: 'FrankFlux.safetensors', strength_model: 0.8, strength_clip: 0.8, model: ['4', 0], clip: ['4', 1] } },
  '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a portrait', clip: ['10', 1] } },
  '7': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry', clip: ['10', 1] } },
  '5': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
  '3': { class_type: 'KSampler', inputs: { seed: 42, steps: 20, cfg: 3.5, positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0], model: ['10', 0] } },
  '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
  '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'FrankFlux', images: ['8', 0] } }
});

// Parse: bare graph, wrapper, and honest rejections.
const { graph, nodes } = EP.parseWorkflow(workflow);
assert.equal(nodes.length, 8);
assert.equal(EP.parseWorkflow(JSON.stringify({ prompt: JSON.parse(workflow) })).nodes.length, 8);
assert.throws(() => EP.parseWorkflow('not json'), /Not valid JSON/);
assert.throws(() => EP.parseWorkflow('{"nodes":[]}'), /Save \(API Format\)/);

// Slot auto-detect: positive/negative traced through the sampler, not order.
const slots = EP.detectSlots(nodes);
const byKey = Object.fromEntries(slots.map(s => [s.key, s]));
assert.equal(byKey.prompt.nodeId, '6');
assert.equal(byKey.negativePrompt.nodeId, '7');
assert.equal(byKey.seed.nodeId, '3');
assert.equal(byKey.width.nodeId, '5');
assert.equal(byKey.height.nodeId, '5');
assert.equal(byKey.loraStrength.nodeId, '10');
assert.equal(byKey.output.classType, 'SaveImage');

// Manifest: filenames derived with layout-map placement paths.
const manifest = EP.deriveManifest(nodes);
assert.deepEqual(manifest.map(m => m.file + '|' + m.path).sort(),
  ['FrankFlux.safetensors|models/loras/', 'flux1-dev.safetensors|models/checkpoints/']);

// Emoji capability tags, future types generic.
assert.equal(EP.capabilityEmoji('image'), '🖼');
assert.equal(EP.capabilityEmoji('music'), '🎵');
assert.equal(EP.capabilityEmoji('cheese'), '🧀');
assert.equal(EP.capabilityEmoji('whatever-next'), '🧀');

// Status is per machine: confirmed here, assumed everywhere else.
const profile = EP.makeProfile({ name: 'Frank Flux', capability: 'image', graph, slots, manifest, visualMapName: 'frank-map.png' });
assert.equal(EP.profileStatus(profile, 'machine-a'), 'assumed');
profile.confirmedOn['machine-a'] = '2027-01-01T00:00:00Z';
assert.equal(EP.profileStatus(profile, 'machine-a'), 'confirmed');
assert.equal(EP.profileStatus(profile, 'machine-b'), 'assumed');
assert.equal(profile.visualMapName, 'frank-map.png');
assert.match(profile.id, /^ACS-PROFILE-/);

// applySlots fills mapped inputs, unmapped stay frozen, original untouched.
const applied = EP.applySlots(profile, { prompt: 'Niska at the cafe', seed: 7, loraStrength: 0.6 });
assert.equal(applied['6'].inputs.text, 'Niska at the cafe');
assert.equal(applied['3'].inputs.seed, 7);
assert.equal(applied['10'].inputs.strength_model, 0.6);
assert.equal(applied['3'].inputs.steps, 20, 'unmapped frozen');
assert.equal(graph['6'].inputs.text, 'a portrait', 'source graph untouched');

// Settings UI: card present, test wired to courier, no secrets rendered.
const settings = fs.readFileSync('settings/settings.js', 'utf8');
assert(settings.includes('Engine Profiles') && settings.includes('epGraph') && settings.includes('epVisual'));
assert(settings.includes('runProfileTest') && settings.includes('markTestResult'));
assert(!/confirmedOn\[[^\]]+\]\s*=/.test(settings), 'UI confirms only via markTestResult on a real result');
assert(!settings.includes('courier.token') || settings.includes('Authorization'), 'token used as header only');

// --- Slice 2: courier test generation -------------------------------------
// Courier config reuses Gallery bridge settings on the shared origin.
const store = { 'anansigallery.generationBridge.v1': JSON.stringify({ courierUrl: 'http://192.168.1.50:8765/', token: 'pairing-secret' }) };
const fakeStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
assert.deepEqual(EP.courierConfig(fakeStorage), { courierUrl: 'http://192.168.1.50:8765', token: 'pairing-secret' });
assert.deepEqual(EP.courierConfig({ getItem: () => null }), { courierUrl: 'http://127.0.0.1:8765', token: '' });

// Test request: prompt/seed slots filled, size capped, output + manifest carried.
const req = EP.buildTestRequest(profile, { seed: 99 });
assert.equal(req.graph['6'].inputs.text, EP.TEST_PROMPT);
assert.equal(req.graph['3'].inputs.seed, 99);
assert.equal(req.graph['5'].inputs.width, 512);
assert.equal(req.graph['3'].inputs.steps, 20, 'unmapped frozen in test graph');
assert.equal(req.outputNodeId, '9');
assert.equal(req.manifest.length, 2);

const resp = (status, body) => ({ status, text: async () => JSON.stringify(body) });
(async () => {
  // Success: submit -> poll running -> succeeded with image evidence.
  const calls = [];
  let polls = 0;
  const okFetch = async (url, init) => {
    calls.push({ url, init });
    if (init && init.method === 'POST') return resp(202, { id: 'test-1', state: 'queued' });
    polls++;
    return polls < 2 ? resp(200, { id: 'test-1', state: 'running' })
      : resp(200, { id: 'test-1', state: 'succeeded', result: { fileName: 'FrankFlux_00001.png', imageDataUrl: 'data:image/png;base64,AAAA', durationMs: 4200 } });
  };
  const ok = await EP.runProfileTest(profile, { config: EP.courierConfig(fakeStorage), fetchImpl: okFetch, sleep: async () => {}, seed: 5 });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].url, 'http://192.168.1.50:8765/v1/profile-tests');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer pairing-secret');
  assert.equal(JSON.parse(calls[0].init.body).graph['3'].inputs.seed, 5);
  const confirmed = EP.markTestResult(profile, 'machine-c', ok, '2027-01-01T20:40:00Z');
  assert.equal(EP.profileStatus(confirmed, 'machine-c'), 'confirmed');
  assert.equal(EP.profileStatus(confirmed, 'machine-a'), 'confirmed', 'prior machine confirmation preserved');
  assert.equal(confirmed.lastTest.thumbnail, 'data:image/png;base64,AAAA');

  // Old courier (shipped today): 404 -> courier-update-needed, stays assumed.
  const old = await EP.runProfileTest(profile, { fetchImpl: async () => resp(404, { error: { code: 'unknown', message: 'Unknown courier route.' } }), sleep: async () => {} });
  assert.equal(old.ok, false); assert.equal(old.error.code, 'courier-update-needed');
  const stillAssumed = EP.markTestResult(EP.makeProfile({ name: 'NSFW', capability: 'image', graph, slots, manifest }), 'machine-c', old);
  assert.equal(EP.profileStatus(stillAssumed, 'machine-c'), 'assumed');
  assert.match(stillAssumed.lastTest.note, /does not support profile tests yet/);

  // Failure state + no-evidence success + timeout + offline: all plain failures.
  const failed = await EP.runProfileTest(profile, { sleep: async () => {}, fetchImpl: async (u, i) =>
    i && i.method === 'POST' ? resp(202, { id: 't2', state: 'running' })
      : resp(200, { id: 't2', state: 'failed', error: { code: 'engine-error', message: 'Checkpoint not found: flux1-dev.safetensors' } }) });
  assert.equal(failed.ok, false); assert.match(failed.error.message, /Checkpoint not found/);
  const noEvidence = await EP.runProfileTest(profile, { sleep: async () => {}, fetchImpl: async (u, i) =>
    i && i.method === 'POST' ? resp(202, { id: 't3', state: 'succeeded', result: {} }) : resp(200, {}) });
  assert.equal(noEvidence.ok, false); assert.equal(noEvidence.error.code, 'no-evidence');
  let clock = 0;
  const timedOut = await EP.runProfileTest(profile, { timeoutMs: 3000, pollMs: 2000, now: () => clock, sleep: async ms => { clock += ms; },
    fetchImpl: async (u, i) => i && i.method === 'POST' ? resp(202, { id: 't4', state: 'running' }) : resp(200, { id: 't4', state: 'running' }) });
  assert.equal(timedOut.state, 'timed-out');
  const offline = await EP.runProfileTest(profile, { fetchImpl: async () => { throw new Error('fetch failed'); } });
  assert.equal(offline.error.code, 'courier-offline');
  const unauth = await EP.runProfileTest(profile, { fetchImpl: async () => resp(401, {}) });
  assert.equal(unauth.error.code, 'unauthorized');
  console.log('engine profiles ok');
})().catch(e => { console.error(e); process.exit(1); });
