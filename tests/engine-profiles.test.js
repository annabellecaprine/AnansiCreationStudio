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

// Settings UI: card present, test honest-unavailable, no fake pass, no secrets.
const settings = fs.readFileSync('settings/settings.js', 'utf8');
assert(settings.includes('Engine Profiles') && settings.includes('epGraph') && settings.includes('epVisual'));
assert(settings.includes('Test unavailable') && settings.includes('assumed working'));
assert(!settings.includes('confirmedOn['), 'UI never marks confirmed without a real test');
console.log('engine profiles ok');
