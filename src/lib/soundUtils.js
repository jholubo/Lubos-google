/**
 * Audio synthesis utility for subtle, pleasant UI sound effects.
 * Uses Web Audio API: instant, zero network latency, works offline, perfectly balanced.
 */

let sharedAudioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioContextClass();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Plays the signature clean payment notification chime.
 * Uses the custom uploaded `/pagomovil.mp3` file directly,
 * with fallbacks and audio-unlock compatibility for mobile/iOS/Safari.
 */
let cachedAudioElement = null;

export function playPaymentPing() {
  if (typeof window === 'undefined') return;

  try {
    if (!cachedAudioElement) {
      cachedAudioElement = new Audio('/pagomovil.mp3');
      cachedAudioElement.preload = 'auto';
      cachedAudioElement.volume = 1.0;
      try { cachedAudioElement.setAttribute('playsinline', ''); } catch { /* ignore */ }
    }

    cachedAudioElement.currentTime = 0;
    const playPromise = cachedAudioElement.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('Audio play prevented or file error, using synth chime fallback:', err);
        playSynthesizedBell();
      });
      return;
    }
  } catch (err) {
    console.warn('Error playing /pagomovil.mp3:', err);
    playSynthesizedBell();
  }
}

let cachedLanzaAudio = null;

export function playLanzaSound() {
  if (typeof window === 'undefined') return;

  try {
    if (!cachedLanzaAudio) {
      cachedLanzaAudio = new Audio('/lanza.mp3');
      cachedLanzaAudio.preload = 'auto';
      cachedLanzaAudio.volume = 1.0;
      try { cachedLanzaAudio.setAttribute('playsinline', ''); } catch { /* ignore */ }
    }

    cachedLanzaAudio.currentTime = 0;
    const playPromise = cachedLanzaAudio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('Lanza sound play prevented or file error, using synth chime fallback:', err);
        playSynthesizedBell();
      });
      return;
    }
  } catch (err) {
    console.warn('Error playing /lanza.mp3:', err);
    playSynthesizedBell();
  }
}

export const playSuperMario = playLanzaSound;

function playSynthesizedBell() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // Harmonic bell structure:
    // Fundamental note: F#6 (1480 Hz) - warm bell body
    // Harmonic note: A#6 (1865 Hz) - bright harmonic shimmer
    // Sparkle overtone: C#7 (2217 Hz) - crystalline presence
    const tones = [
      { freq: 1479.98, peakGain: 0.25, attack: 0.004, decay: 0.75, type: 'sine' },
      { freq: 1864.66, peakGain: 0.14, attack: 0.005, decay: 0.60, type: 'sine' },
      { freq: 2217.46, peakGain: 0.07, attack: 0.003, decay: 0.45, type: 'sine' },
      { freq: 2960.00, peakGain: 0.03, attack: 0.002, decay: 0.25, type: 'triangle' },
    ];

    tones.forEach((t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = t.type;
      osc.frequency.setValueAtTime(t.freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(t.peakGain, now + t.attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t.decay);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + t.decay + 0.05);
    });
  } catch (err) {
    console.warn('Could not play payment ping sound:', err);
  }
}
