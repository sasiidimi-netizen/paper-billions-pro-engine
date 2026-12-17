import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const ROOT='/tmp/pbpro', ENGINE=path.join(ROOT,'engine');
const proj=path.join(ROOT,'projects/radiumfilm');
const P=JSON.parse(fs.readFileSync(path.join(proj,'project.json')));
const castSrc=P.cast||'default';const castFile=castSrc.endsWith('.json')?path.join(proj,castSrc):path.join(ROOT,'cast',castSrc+'.json');const cast=JSON.parse(fs.readFileSync(castFile));
const V=JSON.parse(fs.readFileSync(path.join(proj,'out/timeline/voice.json')));
const VIS=JSON.parse(fs.readFileSync(path.join(proj,'out/timeline/visemes.json')));
const spec=JSON.parse(fs.readFileSync(path.join(proj,'shots.json')));
const {buildShots}=await import('/tmp/pbpro/engine/js/timeline.js');
const TL=buildShots(V,spec,P.fps||30); const [W,H]=P.size||[1280,720];
const MIME={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
const data={'/tl.json':TL,'/project.json':P,'/cast.json':cast,'/voice.json':V,'/visemes.json':VIS};
const srv=http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);if(data[u]){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(data[u]));}let p=u.startsWith('/node_modules/')?path.join(ROOT,u):u.startsWith('/img/')?path.join(ROOT,u.slice(4)):path.join(ENGINE,u);if(!fs.existsSync(p)||fs.statSync(p).isDirectory()){r.writeHead(404);return r.end();}r.writeHead(200,{'Content-Type':MIME[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(r);});
await new Promise(res=>srv.listen(0,'127.0.0.1',res));
const puppeteer=(await import('puppeteer')).default;
const b=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--mute-audio'],defaultViewport:{width:W,height:H,deviceScaleFactor:1},protocolTimeout:300000});
const pg=await b.newPage(); pg.on('pageerror',e=>console.error('[err]',e.message));
await pg.goto(`http://127.0.0.1:${srv.address().port}/index.html?w=${W}&h=${H}&nopre=1`,{waitUntil:'load'});
await pg.waitForFunction('window.__ready===true||!!window.__error',{timeout:300000,polling:500});
const out=await pg.evaluate(()=>{
  const shots=window.__shots; const res=[];
  for(const s of shots.filter(x=>['s003','s004','s009'].includes(x.id))){
    for(const f of [s.f0+1, Math.floor((s.f0+s.f1)/2), s.f1-2]){
      const r=window.inspectFrame(f);
      const figs=(r.figures||[]);
      res.push({shot:s.id,f,figs});
    }
  }
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
