/**
 * AuraVoz AI — Motor de Verificación Biométrica de Voz (Huella Vocal DSP)
 * Extrae características acústicas del tracto vocal (Pitch F0, Centroide, Rolloff, ZCR y Bandas Formantes)
 * para asegurar que el agente SOLO obedezca a la voz del propietario.
 */

export const BIOMETRIC_VECTOR_SIZE = 14;

/**
 * Estima la frecuencia fundamental (Pitch F0) usando autocorrelación en dominio del tiempo.
 */
export function estimatePitchHz(timeDomainBuffer, sampleRate = 44100) {
  const size = timeDomainBuffer.length;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    rms += timeDomainBuffer[i] * timeDomainBuffer[i];
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return { pitchHz: 0, rms, clarity: 0 };

  const minLag = Math.floor(sampleRate / 380); // Max ~380 Hz
  const maxLag = Math.min(size - 1, Math.floor(sampleRate / 70)); // Min ~70 Hz

  let bestLag = -1;
  let bestCorr = 0;
  let zeroLagEnergy = 0;

  for (let i = 0; i < size - maxLag; i++) {
    zeroLagEnergy += timeDomainBuffer[i] * timeDomainBuffer[i];
  }
  if (zeroLagEnergy === 0) return { pitchHz: 0, rms, clarity: 0 };

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < size - maxLag; i++) {
      corr += timeDomainBuffer[i] * timeDomainBuffer[i + lag];
    }
    const normCorr = corr / zeroLagEnergy;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.25) {
    return { pitchHz: 0, rms, clarity: bestCorr };
  }

  return {
    pitchHz: Math.round(sampleRate / bestLag),
    rms,
    clarity: Number(bestCorr.toFixed(3))
  };
}

/**
 * Extrae un vector normalizado de 14 dimensiones invariante al volumen a partir de PCM + FFT.
 */
export function extractVoiceFeatureVector(timeDomain, freqBinsByte, sampleRate = 44100) {
  const { pitchHz, rms, clarity } = estimatePitchHz(timeDomain, sampleRate);
  if (rms < 0.012) return null; // Silencio: no contaminar huella vocal

  // Tasa de cruces por cero (ZCR)
  let zeroCrossings = 0;
  for (let i = 1; i < timeDomain.length; i++) {
    if ((timeDomain[i - 1] >= 0 && timeDomain[i] < 0) || (timeDomain[i - 1] < 0 && timeDomain[i] >= 0)) {
      zeroCrossings++;
    }
  }
  const zcr = zeroCrossings / timeDomain.length;

  // Bandas formantes (10 sub-bandas entre ~120 Hz y ~4200 Hz donde reside el timbre vocal único)
  const nyquist = sampleRate / 2;
  const binHz = nyquist / freqBinsByte.length;
  const bandEdgesHz = [110, 220, 350, 520, 750, 1050, 1450, 1950, 2600, 3400, 4400];
  const bandEnergies = [];

  let weightedSum = 0;
  let totalMag = 0;

  for (let i = 0; i < freqBinsByte.length; i++) {
    const mag = freqBinsByte[i] / 255;
    const hz = i * binHz;
    if (hz >= 90 && hz <= 5000) {
      weightedSum += hz * mag;
      totalMag += mag;
    }
  }
  const centroidNorm = totalMag > 0 ? Math.min(1, weightedSum / totalMag / 4000) : 0;

  for (let b = 0; b < bandEdgesHz.length - 1; b++) {
    const startBin = Math.max(1, Math.floor(bandEdgesHz[b] / binHz));
    const endBin = Math.min(freqBinsByte.length - 1, Math.ceil(bandEdgesHz[b + 1] / binHz));
    let sum = 0;
    let count = 0;
    for (let k = startBin; k <= endBin; k++) {
      sum += freqBinsByte[k] / 255;
      count++;
    }
    bandEnergies.push(count > 0 ? sum / count : 0);
  }

  // Normalizar perfil espectral de bandas respecto a su propia media (invariante a distancia del mic)
  const meanBand = bandEnergies.reduce((a, b) => a + b, 0) / bandEnergies.length || 1e-6;
  const relBands = bandEnergies.map((e) => Math.min(2.5, e / meanBand) / 2.5);

  const pitchNorm = pitchHz > 0 ? Math.min(1, Math.max(0, (pitchHz - 70) / 310)) : 0.35;

  return {
    pitchHz,
    rms,
    vector: [
      pitchNorm,
      Math.min(1, clarity),
      Math.min(1, zcr * 5),
      centroidNorm,
      ...relBands // 10 bandas => total 14 dimensiones
    ]
  };
}

/**
 * Promedia múltiples muestras acústicas tomadas durante el enrolamiento o frase hablada.
 */
export function averageVoiceVectors(samples = []) {
  const valid = samples.filter((s) => s && Array.isArray(s.vector) && s.vector.length === BIOMETRIC_VECTOR_SIZE);
  if (!valid.length) return null;

  const avg = new Array(BIOMETRIC_VECTOR_SIZE).fill(0);
  let pitchSum = 0;
  let pitchCount = 0;

  for (const s of valid) {
    for (let i = 0; i < BIOMETRIC_VECTOR_SIZE; i++) {
      avg[i] += s.vector[i];
    }
    if (s.pitchHz > 0) {
      pitchSum += s.pitchHz;
      pitchCount++;
    }
  }

  for (let i = 0; i < BIOMETRIC_VECTOR_SIZE; i++) {
    avg[i] = Number((avg[i] / valid.length).toFixed(5));
  }

  return {
    vector: avg,
    meanPitchHz: pitchCount > 0 ? Math.round(pitchSum / pitchCount) : 145,
    sampleCount: valid.length
  };
}

/**
 * Compara la huella vocal grabada del propietario contra una muestra entrante en vivo.
 */
export function verifySpeakerBiometrics(enrolledProfile, liveProfile, threshold = 0.82) {
  if (!enrolledProfile || !Array.isArray(enrolledProfile.vector)) {
    return {
      verified: true,
      enrolled: false,
      similarity: 1,
      reason: 'Sin huella registrada aún (modo abierto de configuración inicial)'
    };
  }

  if (!liveProfile || !Array.isArray(liveProfile.vector)) {
    return {
      verified: false,
      enrolled: true,
      similarity: 0,
      reason: 'Muestra acústica insuficiente'
    };
  }

  const a = enrolledProfile.vector;
  const b = liveProfile.vector;
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const cosine = normA > 0 && normB > 0 ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;

  // Penalización adicional si el tono fundamental F0 difiere drásticamente (> 65 Hz de diferencia)
  let pitchPenalty = 0;
  if (enrolledProfile.meanPitchHz && liveProfile.meanPitchHz) {
    const diffHz = Math.abs(enrolledProfile.meanPitchHz - liveProfile.meanPitchHz);
    if (diffHz > 55) {
      pitchPenalty = Math.min(0.28, (diffHz - 55) / 220);
    }
  }

  const finalScore = Number(Math.max(0, Math.min(1, cosine - pitchPenalty)).toFixed(3));
  const verified = finalScore >= threshold;

  return {
    verified,
    enrolled: true,
    similarity: finalScore,
    pitchHz: liveProfile.meanPitchHz,
    reason: verified
      ? `Voz del propietario verificada (${Math.round(finalScore * 100)}%)`
      : `Voz externa rechazada (${Math.round(finalScore * 100)}% < ${Math.round(threshold * 100)}%)`
  };
}

/**
 * Genera una muestra sintética de "voz intrusa" distinta a la del propietario para pruebas de seguridad.
 */
export function createIntruderTestSample(enrolledProfile) {
  if (!enrolledProfile || !Array.isArray(enrolledProfile.vector)) {
    return {
      meanPitchHz: 265,
      vector: [0.88, 0.4, 0.75, 0.85, 0.1, 0.2, 0.9, 0.85, 0.15, 0.9, 0.8, 0.1, 0.95, 0.88]
    };
  }
  const inverted = enrolledProfile.vector.map((v, i) => (i % 2 === 0 ? Math.max(0.05, 1 - v) : Math.min(0.95, (v + 0.55) % 1)));
  const shiftedPitch = enrolledProfile.meanPitchHz > 180 ? 95 : 265;
  return {
    meanPitchHz: shiftedPitch,
    vector: inverted
  };
}
