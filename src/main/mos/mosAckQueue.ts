export interface MosQueuedMessage {
  messageID: string;
  messageType: string;
  rawXml: string;
  dedupeKey?: string;
}

interface PendingMessage extends MosQueuedMessage {
  attempts: number;
  timer: NodeJS.Timeout | null;
}

export class MosAckQueue {
  private pending: PendingMessage[] = [];
  private inFlight: PendingMessage | null = null;
  private writable = false;
  private acknowledged = new Set<string>();

  constructor(
    private send: (rawXml: string) => boolean,
    private timeoutMs = 5000,
    private maxAttempts = 3,
    private onFailure: (message: MosQueuedMessage) => void = () => undefined
  ) {}

  setWritable(writable: boolean): void {
    this.writable = writable;
    if (!writable && this.inFlight?.timer) {
      clearTimeout(this.inFlight.timer);
      this.inFlight.timer = null;
    }
    if (writable && this.inFlight && !this.inFlight.timer) {
      this.trySend();
    } else {
      this.pump();
    }
  }

  enqueue(message: MosQueuedMessage): boolean {
    if (this.acknowledged.has(message.messageID)) {
      return false;
    }
    if (
      message.dedupeKey &&
      [this.inFlight, ...this.pending].some(
        (entry) => entry !== null && entry.dedupeKey === message.dedupeKey && entry.rawXml === message.rawXml
      )
    ) {
      return false;
    }
    this.pending.push({ ...message, attempts: 0, timer: null });
    this.pump();
    return true;
  }

  acknowledge(messageID: string): boolean {
    if (!this.inFlight || this.inFlight.messageID !== messageID) {
      return false;
    }
    if (this.inFlight.timer) {
      clearTimeout(this.inFlight.timer);
    }
    this.acknowledged.add(messageID);
    if (this.acknowledged.size > 500) {
      this.acknowledged.delete(this.acknowledged.values().next().value ?? "");
    }
    this.inFlight = null;
    this.pump();
    return true;
  }

  clear(): void {
    if (this.inFlight?.timer) {
      clearTimeout(this.inFlight.timer);
    }
    this.inFlight = null;
    this.pending = [];
  }

  snapshot(): { pending: number; inFlight: string | null } {
    return { pending: this.pending.length, inFlight: this.inFlight?.messageID ?? null };
  }

  private pump(): void {
    if (!this.writable || this.inFlight) {
      return;
    }
    const next = this.pending.shift();
    if (!next) {
      return;
    }
    this.inFlight = next;
    this.trySend();
  }

  private trySend(): void {
    const message = this.inFlight;
    if (!message || !this.writable) {
      return;
    }
    message.attempts += 1;
    if (!this.send(message.rawXml)) {
      this.writable = false;
      return;
    }
    message.timer = setTimeout(() => {
      if (this.inFlight !== message) {
        return;
      }
      if (message.attempts >= this.maxAttempts) {
        this.inFlight = null;
        this.onFailure(message);
        this.pump();
        return;
      }
      this.trySend();
    }, this.timeoutMs);
  }
}
