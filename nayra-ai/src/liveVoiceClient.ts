function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(Math.floor(len / 2));
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

function socketOrigin(): string {
  const cfg = window as unknown as { NAYRA_WS_BASE?: string; NAYRA_API_BASE?: string };
  const base = cfg.NAYRA_WS_BASE || cfg.NAYRA_API_BASE || '';
  if (base) {
    try {
      const parsed = new URL(base, location.href);
      const proto = parsed.protocol === 'https:' || parsed.protocol === 'wss:' ? 'wss:' : 'ws:';
      return `${proto}//${parsed.host}`;
    } catch {
      // fall through to the page origin
    }
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}

async function requestWebSocketTicket(
  token: string | null,
  purpose: 'bridge' | 'live',
): Promise<string> {
  const origin = socketOrigin().replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${origin}/api/bridge/socket-ticket`, {
    method: 'POST',
    headers,
    credentials: 'omit',
    cache: 'no-store',
    body: JSON.stringify({ purpose }),
  });
  const body = await response.json().catch(() => ({})) as { ticket?: unknown; error?: unknown };
  if (!response.ok || typeof body.ticket !== 'string' || !body.ticket) {
    throw new Error(typeof body.error === 'string' ? body.error : `WebSocket authorization failed (${response.status}).`);
  }
  return body.ticket;
}

export interface LiveVoiceCallbacks {
  onReady?: (model: string) => void;
  onStatus?: (status: 'idle' | 'in_progress') => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onDeviceActions?: (actions: Array<{ action: string; target?: string; text?: string }>) => void;
  onSyncMutations?: (mutations: Array<{ collection: string; op: string; id: string; data?: Record<string, unknown> }>) => void;
  onAudioLevel?: (level: number) => void;
  onOutputLevel?: (level: number) => void;
  onPlaybackState?: (state: 'started' | 'ended') => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

export class GeminiLiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private playbackActive = false;
  private callbacks: LiveVoiceCallbacks = {};
  private outputMuted = false;
  private startEpoch = 0;

  get isActive(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  setOutputMuted(muted: boolean) {
    if (this.outputMuted === muted) return;
    this.outputMuted = muted;
    if (muted) {
      this.clearPlaybackQueue();
      this.callbacks.onOutputLevel?.(0);
    }
  }

  async start(token: string | null, callbacks: LiveVoiceCallbacks): Promise<void> {
    this.stop();
    const startEpoch = this.startEpoch;
    this.callbacks = callbacks;

    let ws: WebSocket;
    try {
      const ticket = await requestWebSocketTicket(token, 'live');
      if (this.startEpoch !== startEpoch) return;
      ws = new WebSocket(`${socketOrigin()}/ws/live`, ['aura-v1', `aura-ticket.${ticket}`]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not open the Gemini Live connection.';
      this.callbacks.onError?.(message);
      throw error;
    }
    this.ws = ws;

    let mediaReady = false;
    let pendingReadyModel: string | null = null;
    let errorReported = false;
    const reportError = (message: string) => {
      if (errorReported) return;
      errorReported = true;
      this.callbacks.onError?.(message);
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          model?: string;
          data?: string;
          text?: string;
          status?: 'idle' | 'in_progress';
          actions?: Array<{ action: string; target?: string; text?: string }>;
          mutations?: Array<{ collection: string; op: string; id: string; data?: Record<string, unknown> }>;
          message?: string;
        };
        if (msg.type === 'ready') {
          pendingReadyModel = msg.model || 'gemini-4-live';
          if (mediaReady) {
            this.callbacks.onReady?.(pendingReadyModel);
            pendingReadyModel = null;
          }
        } else if (msg.type === 'audio' && msg.data && mediaReady) {
          this.schedulePcm24k(msg.data);
        } else if (msg.type === 'interrupted') {
          this.clearPlaybackQueue(true);
        } else if (msg.type === 'input_transcript' && msg.text) {
          this.callbacks.onInputTranscript?.(msg.text);
        } else if (msg.type === 'output_transcript' && msg.text) {
          this.callbacks.onOutputTranscript?.(msg.text);
        } else if (msg.type === 'device_actions' && Array.isArray(msg.actions)) {
          this.callbacks.onDeviceActions?.(msg.actions);
        } else if (msg.type === 'sync_mutations' && Array.isArray(msg.mutations)) {
          this.callbacks.onSyncMutations?.(msg.mutations);
        } else if (msg.type === 'status' && msg.status && mediaReady) {
          this.callbacks.onStatus?.(msg.status);
        } else if (msg.type === 'error' && msg.message) {
          reportError(msg.message);
        }
      } catch {
        // Ignore invalid WS payloads; never turn malformed traffic into a success state.
      }
    };

    ws.onerror = () => {
      if (this.ws === ws) reportError('Gemini Live connection failed. Check the backend and try again.');
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.cleanupMedia(true);
        this.ws = null;
        this.callbacks.onClose?.();
      }
    };

    try {
      const inputCtx = new AudioContext({ sampleRate: 16000 });
      this.inputCtx = inputCtx;
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      this.outputCtx = outputCtx;
      this.nextStartTime = outputCtx.currentTime;

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone capture is not available in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (this.ws !== ws) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.micStream = stream;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      this.sourceNode = source;
      this.processor = processor;
      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (ev) => {
        if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        const samples = ev.inputBuffer.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < samples.length; i += 8) {
          const a = Math.abs(samples[i]);
          if (a > peak) peak = a;
        }
        this.callbacks.onAudioLevel?.(Math.min(1, peak * 3.5));
        const base64 = float32ToPcm16Base64(samples);
        ws.send(JSON.stringify({ audio: base64 }));
      };

      await Promise.all([inputCtx.resume(), outputCtx.resume()]);
      if (this.ws !== ws) return;
      mediaReady = true;
      if (pendingReadyModel) {
        this.callbacks.onReady?.(pendingReadyModel);
        pendingReadyModel = null;
      }
    } catch (error) {
      if (this.ws !== ws) return;
      this.ws = null;
      try {
        ws.close();
      } catch {
        // Ignore close failures while rolling back a partially-started session.
      }
      this.cleanupMedia(false);
      reportError(error instanceof Error ? error.message : 'Gemini Live voice setup failed.');
      throw error;
    }
  }

  sendText(text: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ text: text.trim() }));
    }
  }

  private schedulePcm24k(base64: string) {
    if (this.outputMuted || !this.outputCtx || this.outputCtx.state !== 'running') return;
    let source: AudioBufferSourceNode | null = null;
    try {
      const samples = pcm16Base64ToFloat32(base64);
      if (!samples.length) return;

      let sumSquares = 0;
      const stride = Math.max(1, Math.floor(samples.length / 128));
      let sampleCount = 0;
      for (let i = 0; i < samples.length; i += stride) {
        sumSquares += samples[i] * samples[i];
        sampleCount++;
      }
      const outputLevel = sampleCount ? Math.min(1, Math.sqrt(sumSquares / sampleCount) * 3.5) : 0;
      this.callbacks.onOutputLevel?.(outputLevel);

      const buffer = this.outputCtx.createBuffer(1, samples.length, 24000);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);

      source = this.outputCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.outputCtx.destination);
      const startAt = Math.max(this.outputCtx.currentTime, this.nextStartTime);
      this.nextStartTime = startAt + buffer.duration;
      this.activeSources.add(source);
      const scheduledSource = source;
      source.onended = () => {
        this.activeSources.delete(scheduledSource);
        if (this.activeSources.size === 0 && this.playbackActive) {
          this.playbackActive = false;
          this.callbacks.onPlaybackState?.('ended');
        }
      };
      source.start(startAt);
      if (!this.playbackActive) {
        this.playbackActive = true;
        this.callbacks.onPlaybackState?.('started');
      }
    } catch (error) {
      if (source) {
        source.onended = null;
        this.activeSources.delete(source);
        try { source.disconnect(); } catch { /* Ignore failed source cleanup. */ }
      }
      if (this.activeSources.size === 0 && this.playbackActive) {
        this.playbackActive = false;
        this.callbacks.onPlaybackState?.('ended');
        if (this.outputCtx) this.nextStartTime = this.outputCtx.currentTime;
      }
      this.callbacks.onOutputLevel?.(0);
      this.callbacks.onError?.(error instanceof Error ? error.message : 'Gemini Live audio playback failed.');
    }
  }

  private clearPlaybackQueue(notifyPlaybackEnd = true) {
    const wasPlaying = this.playbackActive;
    this.playbackActive = false;
    const sources = Array.from(this.activeSources);
    this.activeSources.clear();
    for (const src of sources) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Ignore stop errors for already-ended audio sources.
      }
    }
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
    if (wasPlaying && notifyPlaybackEnd) this.callbacks.onPlaybackState?.('ended');
  }

  private cleanupMedia(notifyPlaybackEnd = false) {
    this.clearPlaybackQueue(notifyPlaybackEnd);
    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
  }

  stop() {
    this.startEpoch++;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    this.cleanupMedia();
  }
}

export class BridgeSocketClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private openEpoch = 0;
  private onEventCb?: (event: Record<string, unknown>) => void;
  private tokenGetter?: () => Promise<string | null>;

  connect(tokenGetter: () => Promise<string | null>, onEvent: (event: Record<string, unknown>) => void) {
    this.tokenGetter = tokenGetter;
    this.onEventCb = onEvent;
    void this.openSocket();
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.openSocket();
    }, 4000);
  }

  private async openSocket() {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    const epoch = ++this.openEpoch;
    try {
      const token = this.tokenGetter ? await this.tokenGetter() : null;
      const ticket = await requestWebSocketTicket(token, 'bridge');
      if (epoch !== this.openEpoch) return;
      const qs = new URLSearchParams({ platform: 'web', deviceName: 'NAYRA Web Core' });
      const ws = new WebSocket(`${socketOrigin()}/ws/bridge?${qs.toString()}`, ['aura-v1', `aura-ticket.${ticket}`]);
      this.ws = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          this.onEventCb?.(msg);
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.scheduleReconnect();
        }
      };
    } catch (error) {
      if (epoch !== this.openEpoch) return;
      this.onEventCb?.({ type: 'error', message: error instanceof Error ? error.message : 'Bridge authorization failed.' });
      this.scheduleReconnect();
    }
  }

  reconnect() {
    this.openEpoch++;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    void this.openSocket();
  }
}
