// Cleans a small project saved by Premiere into src/lib/prproj.template.json (the shapes prproj.ts copies). Only needed for a new Premiere format:
//   import a buildLayeredXml sample with PSTEREO.mp4, PSILENT.mp4, PIMG.png and PWAV.wav (10 s, sequence TPLSEQ), import a two-line PSRT.srt, save, then
//   node scripts/prproj-template.mjs saved.prproj
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const drop = ['ModificationState', 'ContentAndMetadataState', 'ConformedAudioPath', 'PeakFilePath', 'project.settings.lastknowngoodprojectpath', 'project.settings.lastknownparentdirectorypathaboveprojectpath'];
let x = gunzipSync(readFileSync(process.argv[2])).toString('utf8');
for (const t of drop) x = x.replace(new RegExp(`^\\t*<${t.replaceAll('.', '\\.')}[ >][^]*?</${t.replaceAll('.', '\\.')}>\\n`, 'gm'), '');
x = x.replace(/<(ActualMediaFilePath|FilePath|MZ\.Project\.WorkspaceName)>[^<]*</g, '<$1><');
if (/\/Users\/|\/private\/|\/var\/folders/.test(x)) throw new Error('A path from this Mac is still inside.');
writeFileSync(new URL('../src/lib/prproj.template.json', import.meta.url), JSON.stringify({ xml: x }));
console.log(x.length, 'characters');
