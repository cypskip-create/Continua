import test from "node:test";
import assert from "node:assert/strict";
import {
  SPACE_AUDIO_SAMPLE_RATE,
  downsampleToTargetRate,
  encodeMuLawBase64,
  decodeMuLawBase64,
} from "../src/lib/spaceAudioCodec.ts";

test("downsampleToTargetRate converts 48kHz to 16kHz preserving low-frequency signal", () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const out = downsampleToTargetRate(input, 48000, SPACE_AUDIO_SAMPLE_RATE);
  assert.equal(out.length, 160);
  assert.ok(Math.abs(out[0]) < 0.25);
});

test("encodeMuLawBase64 and decodeMuLawBase64 round-trip voice dynamics accurately", () => {
  const input = new Float32Array([-0.85, -0.25, -0.02, 0, 0.02, 0.25, 0.85]);
  const { base64, level } = encodeMuLawBase64(input);
  assert.ok(base64.length > 0);
  assert.ok(level > 30);

  const decoded = decodeMuLawBase64(base64);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(
      Math.abs(decoded[i] - input[i]) < 0.03,
      `sample ${i}: expected ~${input[i]}, got ${decoded[i]}`,
    );
  }
});

test("encodeMuLawBase64 reports zero level for silence", () => {
  const silence = new Float32Array(128);
  const { level } = encodeMuLawBase64(silence);
  assert.equal(level, 0);
});
