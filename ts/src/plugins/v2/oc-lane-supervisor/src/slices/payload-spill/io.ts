/**
 * Payload Spill I/O Protocol — injectable filesystem abstraction and fail-open
 * artifact writer for pragmatic offloading of large tool outputs.
 *
 * @invariants
 * - All disk writes mediated via SpillIO (A1, A5).
 * - writeSpillArtifact returns a typed CheckResult and never throws (A6).
 *
 * @dft
 * - InMemorySpillIO enables zero-disk Tier 1/2/3 tests.
 */

import * as fs from "node:fs";

export interface SpillIO {
  mkdirSync(dir: string, options?: { recursive?: boolean }): void;
  writeFileSync(filePath: string, data: string, encoding?: BufferEncoding): void;
}

export class NodeFsSpillIO implements SpillIO {
  mkdirSync(dir: string, options?: { recursive?: boolean }): void {
    fs.mkdirSync(dir, options);
  }

  writeFileSync(filePath: string, data: string, encoding: BufferEncoding = "utf-8"): void {
    fs.writeFileSync(filePath, data, encoding);
  }
}

export class InMemorySpillIO implements SpillIO {
  readonly directories = new Set<string>();
  readonly files = new Map<string, string>();

  mkdirSync(dir: string, _options?: { recursive?: boolean }): void {
    this.directories.add(dir);
  }

  writeFileSync(filePath: string, data: string, _encoding?: BufferEncoding): void {
    this.files.set(filePath, data);
  }
}

export interface SpillWriteResult {
  readonly ok: boolean;
  readonly error?: string;
}

export function writeSpillArtifact(
  io: SpillIO,
  sessionDir: string,
  filePath: string,
  content: string,
): SpillWriteResult {
  try {
    io.mkdirSync(sessionDir, { recursive: true });
    io.writeFileSync(filePath, content, "utf-8");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
