// Generate opaque, high-resolution launcher icons without a build dependency.
import { deflateSync, crc32 } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function u32(value) {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(value)
  return bytes
}
function chunk(name, data) {
  const block = Buffer.concat([Buffer.from(name), data])
  return Buffer.concat([u32(data.length), block, u32(crc32(block))])
}

const ink = [17,46,57], cream = [255,246,223], gold = [255,184,49], coral = [255,102,67]
function color(x,y) {
  const rect = (l,t,r,b,k) => Math.hypot(Math.max(l+k-x,0,x-r+k),Math.max(t+k-y,0,y-b+k)) <= k
  const arc = Math.hypot(x-35,y-31)
  if (rect(33.5,49.5,38.5,56.5,2.5) || rect(59.5,49.5,64.5,56.5,2.5)
    || rect(35.5,71.5,62.5,76.5,2.5)
    || (y>=56 && Math.abs(Math.hypot(x-49,y-55)-6)<=2.4)) return ink
  if (rect(27,43,71,67,6)) return cream
  if (rect(22.5,38.5,75.5,78.5,7.5)) return coral
  if (rect(17.5,33.5,80.5,83.5,12.5) || rect(24.5,16.5,29.5,37,2.5) || rect(57.5,27.5,62.5,37,2.5)
    || (x>=34 && y<=32 && (Math.abs(arc-8)<2.5 || Math.abs(arc-17)<2.5))) return ink
  return gold
}
export function icon(size) {
  const raw = Buffer.alloc(size*(3*size+1))
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const offset = y*(1+size*3)+1+x*3
    const pixel = [0,0,0]
    for (const dx of [.25,.75]) for (const dy of [.25,.75]) {
      const c = color((x+dx)*100/size,(y+dy)*100/size)
      for (let i=0; i<3; i++) pixel[i] += c[i]/4
    }
    raw.set(pixel.map(Math.round),offset)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR', Buffer.concat([u32(size),u32(size),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const path = new URL('../public/icons/', import.meta.url)
  mkdirSync(path, {recursive:true})
  for (const size of [180,192,512]) writeFileSync(new URL(size+'.png',path),icon(size))
}
