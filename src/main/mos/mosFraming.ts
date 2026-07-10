const MOS_DELIMITER = Buffer.from("</mos>", "utf8");

export class MosFrameAccumulator {
  private buffer = Buffer.alloc(0);

  push(chunk: Buffer): string[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages: string[] = [];
    let endIndex = this.buffer.indexOf(MOS_DELIMITER);

    while (endIndex !== -1) {
      const endOffset = endIndex + MOS_DELIMITER.length;
      messages.push(this.buffer.subarray(0, endOffset).toString("utf8"));
      this.buffer = this.buffer.subarray(endOffset);
      endIndex = this.buffer.indexOf(MOS_DELIMITER);
    }

    return messages;
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }

  get pendingBytes(): number {
    return this.buffer.length;
  }
}
