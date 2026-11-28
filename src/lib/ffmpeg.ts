import { spawn } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";

export function ffmpegBin() {
  if (!ffmpegStatic) throw new Error("The audio tools are missing on this machine.");
  return ffmpegStatic;
}

export function runFfmpeg(args: string[], timeoutMs = 60_000) {
  const bin = ffmpegBin();
  return new Promise<void>((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Reading that audio took too long."));
    }, timeoutMs);
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().slice(-400) || "Could not read that audio."));
    });
  });
}

export async function probeDuration(filePath: string) {
  const bin = ffmpegBin();
  const stderr = await new Promise<string>((resolve, reject) => {
    const child = spawn(bin, ["-hide_banner", "-i", filePath, "-f", "null", "-"], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let text = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Reading that audio took too long."));
    }, 25_000);
    child.stderr.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      if (text.length > 20_000) text = text.slice(-20_000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(text);
      else reject(new Error("That file isn't audio we can read."));
    });
  });
  if (!/Audio:/.test(stderr)) throw new Error("That file isn't audio we can read.");
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (!match) throw new Error("That file isn't audio we can read.");
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}
