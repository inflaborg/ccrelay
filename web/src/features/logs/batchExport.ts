import { Zip, ZipDeflate, strToU8 } from "fflate";
import { buildLogExportFilesForEntry } from "./log-export";
import type { LogEntry } from "../../types/api";

/** Retain compressed chunks, not all 100 raw conversations and Markdown files. */
export async function exportBatches(
  ids: number[],
  load: (batch: number[]) => Promise<{ logs: LogEntry[] }>,
  signal: AbortSignal,
  progress: (done: number) => void
) {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const missing: number[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    chunks.push(Uint8Array.from(chunk));
  });
  try {
    for (let start = 0; start < ids.length; start += 4) {
      signal.throwIfAborted();
      const batch = ids.slice(start, start + 4);
      const { logs } = await load(batch);
      missing.push(...batch.filter(id => !logs.some(log => log.id === id)));
      for (const log of logs) {
        signal.throwIfAborted();
        for (const file of buildLogExportFilesForEntry(log)) {
          const stream = new ZipDeflate(file.path, { level: 3 });
          zip.add(stream);
          stream.push(strToU8(file.content), true);
        }
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      progress(start + batch.length);
    }
    signal.throwIfAborted();
    zip.end();
    return { blob: new Blob(chunks, { type: "application/zip" }), missing };
  } catch (error) {
    zip.terminate();
    throw error;
  }
}
