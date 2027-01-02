// Engine Profiles slice 1: ComfyUI workflow -> executable recipe profile.
// Pure logic (parse / slot-map / manifest / status) is environment-free and
// unit-tested in Node; the Settings card UI mounts in the browser only.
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

  return { REGISTRY_KEY, CAPABILITY_EMOJI, capabilityEmoji, LAYOUT_MAP, parseWorkflow, detectSlots, deriveManifest, machineId, profileStatus, statusLabel, makeProfile, applySlots };
});
