import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {discoverRepository} from '../src/repository-discovery.mjs';
const git=args=>execFileSync('git',args,{encoding:'utf8',maxBuffer:4*1024*1024,timeout:10000});
const base=git(['rev-parse','HEAD']).trim();
const paths=git(['ls-tree','-r','--name-only','-z',base]).split('\0').filter(Boolean);
const report=discoverRepository({base,paths,read:path=>git(['show',base+':'+path])});
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2),{flag:'wx'});
else console.log(JSON.stringify(report,null,2));
