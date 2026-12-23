import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// In printed component order, record each number's baseline and the key
// strokes of its symbol. Compare with the NCVEC sheets before changing these.
const placements = {
  'T-1': [
    ['resistor', 98, 101, 'H80l3-11 6 22 6-22 6 22 6-22 6 22 3-11'],
    ['transistor', 171, 80, 'cx="183" cy="124" r="34"', 'M176 100v48', 'M204 148l-9-1 3-6Z'],
    ['lamp', 243, 26, 'M233 58v-6c0-21 20-21 20 0v6Z'],
    ['battery', 311, 117, 'M259 96h38m-28 9h18m-28 9h38m-28 9h18'],
    ['ground', 37, 227, 'M24 201l6-13h20l-6 13m-10 0l6-13'],
  ],
  'T-2': [
    ['plug', 55, 106, 'cx="26" cy="99" r="15"', 'M18 92h16m-16 14h16'],
    ['fuse', 65, 24, 'M53 37h23v8H53ZM57 37v8m15-8v8'],
    ['SPST switch', 101, 24, 'cx="90" cy="41"', 'cx="112" cy="41"', 'm8-1 15-7'],
    ['transformer', 159, 59, 'M134 72h5a7', 'M154 68v64m10-64v64', 'M184 72h-5a7'],
    ['diode', 224, 24, 'M217 35l12 6-12 6Z', 'M229 33v16'],
    ['capacitor', 231, 116, 'M258 41v63m-13 0h26m-26 9q13-8 26 0'],
    ['resistor', 287, 85, 'M307 41v24l8 2-16 4 16 4-16 4 16 4-16 4 8 2'],
    ['LED', 287, 122, 'M301 109h12l-6 12Z', 'M315 115l12 8m-11-1 9 6', 'M330 125l-8-1 3-5ZM328 130l-8-1 3-5Z'],
    ['variable resistor', 335, 24, 'M322 41l2-8 4 16 4-16 4 16 4-16 4 16 4-8m11 0v25h-23V53', 'M336 50l-4 8h8Z'],
    ['Zener diode', 351, 91, 'M370 87h12l-6-12Z', 'M376 41v34m-6 3v-3h12v-3'],
  ],
  'T-3': [
    // 1 marks the input. Only the first variable capacitor has a number.
    ['input', 18, 135, 'M42 116c12 10-12 14 0 24m0-12h49'],
    ['first variable capacitor', 98, 96, 'M91 109v38m13-38v38m104-38v38m13-38v38', 'M74 147l43-34m74 34 43-34'],
    ['variable inductor', 118, 214, 'M156 165h-6a10', 'M151 245v52m0-34h36v-58h-29', 'M156 205l8-4v8Z'],
    ['antenna', 266, 27, 'M246 40h40l-20 30ZM266 40v30'],
  ],
};

for (const [figure, symbols] of Object.entries(placements)) {
  test(figure + ' has every numbered label and remains readable offline', () => {
    const svg = readFileSync(new URL('../public/figures/' + figure + '.svg', import.meta.url), 'utf8');
    assert.ok(svg.includes('<title id="title">Figure ' + figure + '</title>'));
    assert.match(svg, /<desc id="desc">[^<]+<\/desc>/);
    assert.match(svg, /aria-labelledby="title desc"/);
    assert.doesNotMatch(svg, /(?:href=|url\(|<image|<script|<foreignObject)/i);
    const [, width, height] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
    const size = Number(svg.match(/<g [^>]*font-size="(\d+)"/)[1]);
    assert.ok(size * 320 / width >= 15, 'label font size at 320px wide');
    const labels = [...svg.matchAll(/<text x="(\d+)" y="(\d+)">(\d+)<\/text>/g)];
    assert.deepEqual(labels.map(match => +match[3]).sort((a, b) => a - b),
      symbols.map((_, i) => i + 1));
    const geometry = [...svg.matchAll(/<(?:path|circle) [^>]+>/g)].map(m => m[0]);
    assert.doesNotMatch(svg, /transform=/, 'placements use untransformed viewBox coordinates');
    for (const [, x, y, number] of labels) {
      assert.ok(+x > size / 2 && +x < width - size / 2 && +y >= size && +y < height);
      const [symbol, expectedX, expectedY, ...strokes] = symbols[number - 1];
      assert.deepEqual([+x, +y], [expectedX, expectedY], `${number} must label the ${symbol}`);
      for (const stroke of strokes) {
        assert.ok(geometry.some(shape => shape.includes(stroke)), `${symbol} missing ${stroke}`);
      }
    }
  });
}
