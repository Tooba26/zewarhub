import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_VIDEO_SECONDS, type AiSignal, type MediaRejectReason } from '@zewarhub/contracts';
import { toolSignals } from './ai-signals.js';
import { posterFrom, type Rendition } from './image-processing.js';

const TOOL_TIMEOUT_MS = 180_000;

/** ffmpeg could not be run at all. Not the file's fault, so the job is retried. */
export class MediaToolError extends Error {
  constructor(cause: unknown) {
    super('Media tool unavailable', { cause });
    this.name = 'MediaToolError';
  }
}

type RunResult = { ok: true; stdout: string } | { ok: false; stderr: string };

/** Arguments are always an array, never a shell string, so a file can never inject a command. */
function run(command: string, args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: TOOL_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ ok: true, stdout });
        } else if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error.killed) {
          // Missing binary or killed by the timeout: retry later rather than blame the file.
          reject(new MediaToolError(error));
        } else {
          resolve({ ok: false, stderr });
        }
      },
    );
  });
}

interface Probe {
  streams?: {
    codec_type?: string;
    width?: number;
    height?: number;
    tags?: Record<string, string>;
  }[];
  format?: { duration?: string; tags?: Record<string, string> };
}

export type ProcessedVideo =
  | {
      ok: true;
      width: number;
      height: number;
      durationMs: number;
      renditions: Rendition[];
      signals: AiSignal[];
    }
  | { ok: false; reason: MediaRejectReason };

export interface VideoTools {
  ffmpeg: string;
  ffprobe: string;
}

/**
 * Converts a video to H.264 MP4 of at most 720p, with sound if it has any, and makes a poster
 * frame. Metadata and chapters are dropped. Tags are read first, for AI signals.
 */
export async function processVideo(bytes: Uint8Array, tools: VideoTools): Promise<ProcessedVideo> {
  const dir = await mkdtemp(join(tmpdir(), 'zewar-video-'));
  try {
    const input = join(dir, 'input');
    const output = join(dir, 'output.mp4');
    const poster = join(dir, 'poster.png');
    await writeFile(input, bytes);

    const probed = await run(tools.ffprobe, [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      input,
    ]);
    if (!probed.ok) return { ok: false, reason: 'UNREADABLE' };
    let probe: Probe;
    try {
      probe = JSON.parse(probed.stdout) as Probe;
    } catch {
      return { ok: false, reason: 'UNREADABLE' };
    }
    const video = probe.streams?.find((s) => s.codec_type === 'video');
    const seconds = Number(probe.format?.duration ?? 'NaN');
    if (!video || !Number.isFinite(seconds) || seconds <= 0) {
      return { ok: false, reason: 'UNREADABLE' };
    }
    if (seconds > MAX_VIDEO_SECONDS + 0.5) return { ok: false, reason: 'TOO_LONG' };

    const tagText = [probe.format?.tags, ...(probe.streams ?? []).map((s) => s.tags)]
      .flatMap((tags) => Object.values(tags ?? {}))
      .join('\n');

    const converted = await run(tools.ffmpeg, [
      '-nostdin',
      '-y',
      '-v',
      'error',
      '-i',
      input,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '26',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-movflags',
      '+faststart',
      output,
    ]);
    if (!converted.ok) return { ok: false, reason: 'UNREADABLE' };

    const at = Math.min(1, seconds / 2).toFixed(2);
    const framed = await run(tools.ffmpeg, [
      '-nostdin',
      '-y',
      '-v',
      'error',
      '-ss',
      at,
      '-i',
      output,
      '-frames:v',
      '1',
      poster,
    ]);
    if (!framed.ok) return { ok: false, reason: 'UNREADABLE' };

    const mp4 = await readFile(output);
    const outProbe = await run(tools.ffprobe, [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_streams',
      output,
    ]);
    const outVideo = outProbe.ok
      ? (JSON.parse(outProbe.stdout) as Probe).streams?.find((s) => s.codec_type === 'video')
      : undefined;
    const width = outVideo?.width ?? video.width ?? 0;
    const height = outVideo?.height ?? video.height ?? 0;
    return {
      ok: true,
      width,
      height,
      durationMs: Math.round(seconds * 1000),
      renditions: [
        { name: 'video', bytes: mp4, contentType: 'video/mp4', width, height },
        await posterFrom(await readFile(poster)),
      ],
      signals: toolSignals(tagText),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
