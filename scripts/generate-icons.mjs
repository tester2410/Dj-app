import { mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import sharp from "sharp"

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#8C4A30"/>
  <circle cx="256" cy="256" r="176" fill="#F4EFE6"/>
  <path d="M168 308 A88 88 0 0 0 344 308 Z" fill="#8C4A30"/>
  <circle cx="256" cy="196" r="18" fill="#8C4A30"/>
</svg>`

const outputs = [
  ["public/icon-512.png", 512],
  ["public/icon-192.png", 192],
  ["public/apple-touch-icon.png", 180],
  ["public/favicon.png", 32],
  ["src/app/icon.png", 32],
  ["src/app/apple-icon.png", 180],
]

const source = Buffer.from(svg)
for (const [file, size] of outputs) {
  await mkdir(dirname(file), { recursive: true })
  await sharp(source).resize(size, size).png().toFile(file)
}
