import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const [figure, count] of Object.entries({'T-1': 5, 'T-2': 10, 'T-3': 4})) {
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
      Array.from({length: count}, (_, i) => i + 1));
    for (const [, x, y] of labels) {
      assert.ok(+x > size / 2 && +x < width - size / 2 && +y >= size && +y < height);
    }
  });
}
