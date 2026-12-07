import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const root = process.argv[2]; let n=0, bytes=0; const t=Date.now();
function walk(d){ for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p=path.join(d,e.name); if(e.isDirectory()) walk(p); else if(e.isFile()){ const b=fs.readFileSync(p); crypto.createHash('sha256').update(b).digest(); n++; bytes+=b.length; } } }
walk(root); console.log({files:n, MB:(bytes/1e6).toFixed(1), ms:Date.now()-t});
