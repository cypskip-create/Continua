export const SPACE_AUDIO_SAMPLE_RATE = 16000;

const MU = 255;
const LOG_MU_PLUS_1 = Math.log(1 + MU);

// Precompute 256-entry decode lookup table for O(1) audio frame decoding.
const DECODE_LUT = new Float32Array(256);
for (let byte = 0; byte < 256; byte++) {
  const sign = byte & 0x80 ? -1 : 1;
  const norm = (byte & 0x7f) / 127;
  DECODE_LUT[byte] = sign * ((Math.pow(1 + MU, norm) - 1) / MU);
}

/**
 * Boxcar-averaged downsampler from microphone native sample rate (44.1k/48kHz)
 * to 16kHz wideband voice. Averaging samples in each bucket acts as a gentle
 * anti-aliasing low-pass filter so speech stays clear without harsh hiss.
 */
export function downsampleToTargetRate(
  input: Float32Array,
  inputRate: number,
  targetRate: number = SPACE_AUDIO_SAMPLE_RATE,
): Float32Array {
  if (!input.length || inputRate <= 0 || targetRate <= 0) {
    return new Float32Array(0);
  }
  if (inputRate === targetRate) {
    return input;
  }
  const ratio = inputRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  if (ratio > 1) {
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
      }
      output[i] = sum / (end - start);
    }
  } else {
    for (let i = 0; i < outputLength; i++) {
      const srcIdx = Math.min(input.length - 1, Math.floor(i * ratio));
      output[i] = input[srcIdx];
    }
  }
  return output;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes mono float samples [-1, 1] into compact 8-bit logarithmic µ-law
 * base64 along with a normalized 0..100 RMS speaking level.
 */
export function encodeMuLawBase64(samples: Float32Array): { base64: string; level: number } {
  const bytes = new Uint8Array(samples.length);
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    sumSq += clamped * clamped;
    const sign = clamped < 0 ? 0x80 : 0;
    const mag = Math.abs(clamped);
    const compressed = Math.log(1 + MU * mag) / LOG_MU_PLUS_1;
    const quant = Math.min(127, Math.round(compressed * 127));
    bytes[i] = sign | quant;
  }
  const rms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
  const level = Math.min(100, Math.round(rms * 320));
  return { base64: bytesToBase64(bytes), level };
}

/**
 * Decodes an 8-bit µ-law base64 payload back into mono Float32Array samples
 * suitable for Web Audio `AudioBuffer.copyToChannel`.
 */
export function decodeMuLawBase64(base64: string): Float32Array<ArrayBuffer> {
  if (!base64) return new Float32Array(new ArrayBuffer(0));
  const bytes = base64ToBytes(base64);
  const samples = new Float32Array(new ArrayBuffer(bytes.length * 4));
  for (let i = 0; i < bytes.length; i++) {
    samples[i] = DECODE_LUT[bytes[i]];
  }
  return samples;
}
