/**
 * The conversions (docs/12 §1) with ffmpeg, ffprobe and cwebp.
 * @see docs/12_assets.md §1
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, args: readonly string[]): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status}): ${(r.stderr || '').split('\n').slice(-6).join(' ').trim()}`);
  return `${r.stdout}\n${r.stderr}`;
}

/** Whether a command is installed. */
export function hasCommand(cmd: string): boolean {
  const r = spawnSync(cmd, ['-version'], { encoding: 'utf8' });
  return !r.error;
}

/** Width, height and duration of a media file. */
export function probe(file: string): { width?: number; height?: number; seconds?: number } {
  const out = run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file]);
  const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)) as { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
  const v = (j.streams ?? []).find((s) => s.width !== undefined);
  const d = j.format?.duration !== undefined ? Number(j.format.duration) : NaN;
  return {
    ...(v?.width !== undefined ? { width: v.width, height: v.height! } : {}),
    ...(Number.isFinite(d) && d > 0 ? { seconds: Math.round(d * 10) / 10 } : {}),
  };
}

function withTemp<T>(f: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'etoile-assets-'));
  try {
    return f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** An image to WebP with its long side at most `long` px (never enlarged). */
export function toWebp(src: string, out: string, long: number, quality: number): void {
  withTemp((dir) => {
    const png = join(dir, 'frame.png');
    const scale = `scale='if(gte(iw,ih),min(${long},iw),-1)':'if(gte(iw,ih),-1,min(${long},ih))':flags=lanczos`;
    run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-frames:v', '1', '-vf', scale, png]);
    run('cwebp', ['-quiet', '-q', String(quality), '-m', '6', png, '-o', out]);
  });
}

/** Audio to MP3 at a loudness (two-pass loudnorm, EBU R128). */
export function toMp3(src: string, out: string, lufs: number, truePeak: number, kbps: number): void {
  const base = `loudnorm=I=${lufs}:TP=${truePeak}:LRA=11`;
  const pass1 = run('ffmpeg', ['-hide_banner', '-nostats', '-i', src, '-af', `${base}:print_format=json`, '-f', 'null', '-']);
  const json = pass1.slice(pass1.lastIndexOf('{'), pass1.lastIndexOf('}') + 1);
  const m = JSON.parse(json) as Record<string, string>;
  const finite = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'].every((k) => Number.isFinite(Number(m[k])));
  const filter = finite
    ? `${base}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
    : base;
  run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vn', '-af', filter, '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, out]);
}

/** A video or GIF to H.264 MP4 (no audio, width at most `width`) and its first frame as WebP. */
export function toMp4(src: string, out: string, poster: string, width: number): void {
  const vf = `scale='min(${width},iw)':-2:flags=lanczos,format=yuv420p`;
  run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-an', '-vf', vf, '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-movflags', '+faststart', out]);
  toWebp(out, poster, width, 85);
}
