import { authFetch, getApiAuthToken } from './apiClient';
import { buildApiUrl } from './config';

export type SSEConnectionStatus = 'connected' | 'connecting' | 'reconnecting' | 'offline';

export interface SSEClientCallbacks {
  onStatusChange: (status: SSEConnectionStatus) => void;
  onEvent: (eventType: string, data: unknown) => void;
}

/**
 * React Native compatible incremental Server-Sent Events client built on XMLHttpRequest
 * with heartbeat watchdog and jittered exponential backoff reconnection.
 */
export class MobileSSEClient {
  private callbacks: SSEClientCallbacks;
  private xhr: XMLHttpRequest | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelayMs = 1500;
  private disposed = false;
  private parsedIndex = 0;
  private lineBuffer = '';
  private currentEvent = 'message';
  private dataLines: string[] = [];

  constructor(callbacks: SSEClientCallbacks) {
    this.callbacks = callbacks;
  }

  public start(): void {
    this.disposed = false;
    void this.connect();
  }

  public reconnectNow(): void {
    if (this.disposed) return;
    this.clearTimers();
    this.closeCurrentRequest();
    this.reconnectDelayMs = 1500;
    void this.connect();
  }

  public stop(): void {
    this.disposed = true;
    this.clearTimers();
    this.closeCurrentRequest();
    this.callbacks.onStatusChange('offline');
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private resetWatchdog(): void {
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    // Server sends keepalive every 15s; reconnect cleanly if silent for 38s
    this.watchdogTimer = setTimeout(() => {
      if (this.disposed) return;
      this.scheduleReconnect();
    }, 38000);
  }

  private closeCurrentRequest(): void {
    if (this.xhr) {
      try {
        this.xhr.onprogress = null;
        this.xhr.onreadystatechange = null;
        this.xhr.onerror = null;
        this.xhr.onloadend = null;
        this.xhr.abort();
      } catch {
        // Ignore abort cleanup error
      }
      this.xhr = null;
    }
  }

  private scheduleReconnect(): void {
    this.closeCurrentRequest();
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.disposed || this.reconnectTimer) return;

    this.callbacks.onStatusChange('reconnecting');
    const jitter = Math.floor(Math.random() * 500);
    const delay = this.reconnectDelayMs + jitter;
    this.reconnectDelayMs = Math.min(15000, this.reconnectDelayMs * 2);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.disposed) {
        void this.connect();
      }
    }, delay);
  }

  private async resolveStreamUrl(): Promise<string> {
    if (getApiAuthToken()) {
      try {
        const res = await authFetch('/api/auth/sse-ticket', { method: 'GET' }, 8000);
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { ticket?: string } | null;
          if (data?.ticket) {
            return buildApiUrl(`/api/game/events?ticket=${encodeURIComponent(data.ticket)}`);
          }
        }
      } catch {
        // Fall through to unauthenticated public game stream on transient error
      }
    }
    return buildApiUrl('/api/game/events');
  }

  private resetParser(): void {
    this.parsedIndex = 0;
    this.lineBuffer = '';
    this.currentEvent = 'message';
    this.dataLines = [];
  }

  private processIncrementalText(fullText: string): void {
    if (!fullText || fullText.length <= this.parsedIndex) return;
    const chunk = fullText.slice(this.parsedIndex);
    this.parsedIndex = fullText.length;

    const normalized = (this.lineBuffer + chunk).replace(/\r\n/g, '\n');
    const lines = normalized.split('\n');
    this.lineBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      if (rawLine === '') {
        if (this.dataLines.length > 0) {
          const rawPayload = this.dataLines.join('\n');
          const eventName = this.currentEvent || 'message';
          this.currentEvent = 'message';
          this.dataLines = [];
          try {
            const parsed = JSON.parse(rawPayload);
            this.callbacks.onEvent(eventName, parsed);
          } catch {
            this.callbacks.onEvent(eventName, rawPayload);
          }
        } else {
          this.currentEvent = 'message';
        }
        continue;
      }

      if (rawLine.startsWith(':')) {
        // Heartbeat keepalive comment
        continue;
      }
      if (rawLine.startsWith('event:')) {
        this.currentEvent = rawLine.slice(6).trim() || 'message';
      } else if (rawLine.startsWith('data:')) {
        this.dataLines.push(rawLine.slice(5).trimStart());
      }
    }
  }

  private async connect(): Promise<void> {
    if (this.disposed) return;
    this.closeCurrentRequest();
    this.resetParser();
    this.callbacks.onStatusChange('connecting');

    const streamUrl = await this.resolveStreamUrl();
    if (this.disposed) return;

    const xhr = new XMLHttpRequest();
    this.xhr = xhr;

    xhr.open('GET', streamUrl, true);
    xhr.setRequestHeader('Accept', 'text/event-stream');
    xhr.setRequestHeader('Cache-Control', 'no-cache');

    xhr.onreadystatechange = () => {
      if (this.disposed || this.xhr !== xhr) return;
      if (xhr.readyState === 2 || xhr.readyState === 3) {
        if (xhr.status >= 200 && xhr.status < 300) {
          this.callbacks.onStatusChange('connected');
          this.reconnectDelayMs = 1500;
          this.resetWatchdog();
        } else if (xhr.status >= 400) {
          this.scheduleReconnect();
        }
      }
    };

    xhr.onprogress = () => {
      if (this.disposed || this.xhr !== xhr) return;
      this.resetWatchdog();
      this.processIncrementalText(xhr.responseText || '');
    };

    xhr.onerror = () => {
      if (this.disposed || this.xhr !== xhr) return;
      this.scheduleReconnect();
    };

    xhr.onloadend = () => {
      if (this.disposed || this.xhr !== xhr) return;
      this.scheduleReconnect();
    };

    this.resetWatchdog();
    try {
      xhr.send();
    } catch {
      this.scheduleReconnect();
    }
  }
}
