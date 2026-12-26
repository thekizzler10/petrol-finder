// Adds a version to every file link in the published copy, so browsers never mix old and new files.
// Usage: node scripts/stamp.mjs <site folder> <version>
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const [dir, version] = process.argv.slice(2);
if (!dir || !/^[\w-]+$/.test(version ?? '')) throw new Error('Usage: node scripts/stamp.mjs <site folder> <version>');
const edit = async (file, change) => {
  const at = path.join(dir, file), before = await readFile(at, 'utf8'), after = change(before);
  if (after === before) throw new Error(`Nothing to stamp in ${file}`);
  await writeFile(at, after);
};
await edit('index.html', s => s.replace(/(href="style\.css|src="app\.js)"/g, `$1?v=${version}"`).replace('name="version" content="dev"', `name="version" content="${version}"`));
for (const file of (await readdir(dir)).filter(f => f.endsWith('.js') && !['sample.js', 'brands.js'].includes(f))) {
  await edit(file, s => s.replace(/(from |import\()'(\.\/\w+\.js)'/g, `$1'$2?v=${version}'`));
}
await writeFile(path.join(dir, 'version.txt'), version);
