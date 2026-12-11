// Usage: node threshold.js <in.png> <out.png> [level=128]
// Flattens onto white, converts to luminance, and applies a hard 1-bit threshold.
const sharp = require('sharp');
const [, , input, output, lvl] = process.argv;
const level = Number(lvl || 128);
(async () => {
  const { data, info } = await sharp(input).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let black = 0;
  for (let i = 0; i < data.length; i++) { data[i] = data[i] < level ? 0 : 255; if (!data[i]) black++; }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 1 } }).png({ palette: true, colours: 2, compressionLevel: 9 }).toFile(output);
  console.log(`${output} ${info.width}x${info.height} level=${level} ink=${(100 * black / data.length).toFixed(1)}%`);
})();
