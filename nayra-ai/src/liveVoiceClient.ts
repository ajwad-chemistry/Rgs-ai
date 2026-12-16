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
      const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${parsed.host}`;
    } catch {
      // fall through to the page origin
    }
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}

export interface LiveVoiceCallbacks {
  onReady?: (model: string) => void;
  onStatus?: (status: 'idle' | 'in_progress') => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onDeviceActions?: (actions: Array<{ action: string; target?: string; text?: string }>) => void;
  onSyncMutations?: (mutations: Array<{ collection: string; op: string; id: string; data?: Record<string, unknown> }>) => void;
  onAudioLevel?: (level: number) => void;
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
  private callbacks: LiveVoiceCallbacks = {};

  get isActive(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  async start(token: string | null, callbacks: LiveVoiceCallbacks): Promise<void> {
    this.stop();
    this.callbacks = callbacks;

    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const ws = new WebSocket(`${socketOrigin()}/ws/live${qs}`);
    this.ws = ws;

    const inputCtx = new AudioContext({ sampleRate: 16000 });
    const outputCtx = new AudioContext({ sampleRate: 24000 });
    this.inputCtx = inputCtx;
    this.outputCtx = outputCtx;
    this.nextStartTime = outputCtx.currentTime;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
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

    ws.onmessage = (event) => {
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
          this.callbacks.onReady?.(msg.model || 'gemini-4-live');
        } else if (msg.type === 'audio' && msg.data) {
          this.schedulePcm24k(msg.data);
        } else if (msg.type === 'interrupted') {
          this.clearPlaybackQueue();
        } else if (msg.type === 'input_transcript' && msg.text) {
          this.callbacks.onInputTranscript?.(msg.text);
        } else if (msg.type === 'output_transcript' && msg.text) {
          this.callbacks.onOutputTranscript?.(msg.text);
        } else if (msg.type === 'device_actions' && Array.isArray(msg.actions)) {
          this.callbacks.onDeviceActions?.(msg.actions);
        } else if (msg.type === 'sync_mutations' && Array.isArray(msg.mutations)) {
          this.callbacks.onSyncMutations?.(msg.mutations);
        } else if (msg.type === 'status' && msg.status) {
          this.callbacks.onStatus?.(msg.status);
        } else if (msg.type === 'error' && msg.message) {
          this.callbacks.onError?.(msg.message);
        }
      } catch {
        // ignore invalid WS payload
      }
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.cleanupMedia();
        this.ws = null;
        this.callbacks.onClose?.();
      }
    };
  }

  sendText(text: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ text: text.trim() }));
    }
  }

  private schedulePcm24k(base64: string) {
    if (!this.outputCtx) return;
    const samples = pcm16Base64ToFloat32(base64);
    if (!samples.length) return;
    const buffer = this.outputCtx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);
    const startAt = Math.max(this.outputCtx.currentTime, this.nextStartTime);
    src.start(startAt);
    this.nextStartTime = startAt + buffer.duration;
    this.activeSources.add(src);
    src.onended = () => this.activeSources.delete(src);
  }

  private clearPlaybackQueue() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore stop errors
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  private cleanupMedia() {
    this.clearPlaybackQueue();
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
  private onEventCb?: (event: Record<string, unknown>) => void;
  private tokenGetter?: () => Promise<string | null>;

  connect(tokenGetter: () => Promise<string | null>, onEvent: (event: Record<string, unknown>) => void) {
    this.tokenGetter = tokenGetter;
    this.onEventCb = onEvent;
    this.openSocket();
  }

  private async openSocket() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const token = this.tokenGetter ? await this.tokenGetter() : null;
    const qs = new URLSearchParams({ platform: 'web', deviceName: 'NAYRA Web Core' });
    if (token) qs.set('token', token);
    const ws = new WebSocket(`${socketOrigin()}/ws/bridge?${qs.toString()}`);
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
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 4000);
      }
    };
  }

  reconnect() {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    this.openSocket();
  }
}
