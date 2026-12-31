// A strict stand-in for https://fsome.com/api/v2, built from the live OpenAPI file: a request the real API would refuse is refused here.
//   node mock.mjs [port]   keys: test-key (ok), limited-key (429 once, then ok), noplan-key (403), anything else 401
//   GET /__log = every request seen, POST /__reset, POST /__add = one new record in every table (for triggers)
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import Ajv from 'ajv/dist/2020.js';
const dir=path.dirname(fileURLToPath(import.meta.url)),spec=JSON.parse(fs.readFileSync(path.join(dir,'openapi.json'))),catalog=JSON.parse(fs.readFileSync(path.join(dir,'filters.json')));
const ajv=new Ajv({strict:false,allErrors:true,validateFormats:false});ajv.addSchema({...spec,$id:'spec'});
const routes=Object.entries(spec.paths).map(([p,ops])=>({p,ops,re:new RegExp('^'+p.replace(/\{id\}/g,'([^/]+)')+'$')}));
const TOTAL=230;let log=[],extra=0,limited=new Set(),feeds={};
const ex=(p,m)=>spec.paths[p][m].responses['200'].content['application/json'].example;
const strip=o=>{const {object,request_id,found,matched_by,...r}=o;return r};
const base=t=>{const e=ex(`/api/v2/${t}/search`,'post');return e.data[0]};
const rec=(t,i)=>{const r=structuredClone(base(t));r.id=+r.id+i;if('email'in r)r.email=`person${i}@example.com`;return r};      // highest id = newest
const problem=(res,s,error,detail,h={})=>{res.writeHead(s,{'content-type':'application/problem+json',...h});res.end(JSON.stringify({type:'about:blank',title:error.replaceAll('_',' '),status:s,detail,error,request_id:'req_test'}))};
export function start(port=0){const srv=http.createServer(async(q,res)=>{let b='';for await(const c of q)b+=c;const u=new URL(q.url,'http://x');const ok=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o))};
 if(q.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'*','access-control-allow-headers':'*'});return res.end()}
 if(u.pathname==='/__log')return ok(log);if(u.pathname==='/__reset'){log=[];extra=0;feeds={};limited.clear();return ok({})}if(u.pathname==='/__add'){extra++;return ok({extra})}
 log.push({method:q.method,path:u.pathname,query:u.search,body:b?JSON.parse(b):null,auth:q.headers.authorization||q.headers['x-api-key']||null,client:q.headers['x-fsome-client']||null,ua:q.headers['user-agent']});
 if(u.pathname==='/api/v2/meta/filters')return ok(catalog);if(u.pathname==='/api/v2/openapi.json')return ok(spec);
 const key=(q.headers.authorization||'').replace(/^Bearer /,'')||q.headers['x-api-key'];
 if(!key)return problem(res,401,'missing_api_key','Provide your API key.');if(key==='noplan-key')return problem(res,403,'plan_required','Your plan does not include this.');
 if(key==='limited-key'&&!limited.has(q.url)){limited.add(q.url);return problem(res,429,'rate_limited','Too many requests. Try again in 1 second.',{'retry-after':'1'})}
 if(key!=='test-key'&&key!=='limited-key')return problem(res,401,'invalid_api_key','This API key is not valid.');
 const r=routes.map(r=>({r,m:u.pathname.match(r.re)})).filter(x=>x.m).sort((a,b)=>(a.r.p.includes('{')?1:0)-(b.r.p.includes('{')?1:0))[0],m=q.method.toLowerCase();
 if(!r||!r.r.ops[m])return problem(res,404,'not_found','No such endpoint.');const op=r.r.p,id=r.m[1];
 if(id&&!/^\d+$/.test(id))return problem(res,400,'invalid_id','The id must be a number.');
 let body={};if(m==='post'){try{body=b?JSON.parse(b):{}}catch{return problem(res,400,'invalid_json','The body is not JSON.')}
  const ptr=`spec#/paths/${op.replaceAll('~','~0').replaceAll('/','~1').replaceAll('{','%7B').replaceAll('}','%7D')}/post/requestBody/content/application~1json/schema`;const v=ajv.getSchema(ptr)||ajv.compile({$ref:ptr});
  if(!v(body))return problem(res,400,'invalid_filters',v.errors.map(e=>`${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`).join('; '))}
 const f=body.filters||{},none=JSON.stringify([f,body.email,body.domain,body.linkedin_url,body.name]).includes('nobody');
 if(op.endsWith('/enrich')){const one=ex(op,'post');const has=op.includes('contacts')?body.email||body.linkedin_url||(body.name&&body.domain):body.domain||body.linkedin_url;if(!has)return problem(res,400,'missing_input','Send an email, a LinkedIn URL, or name and domain.');
  if(none)return body.allow_empty?ok({object:one.object,found:false,request_id:'req_test'}):problem(res,404,'not_found','No match.');return ok({...one,found:true})}
 const t=op.includes('/contacts')&&!op.startsWith('/api/v2/contacts')?'contacts':op.split('/')[3];
 if(op.endsWith('/count'))return ok({object:'count',table:t,total:none?0:TOTAL+extra,request_id:'req_test'});
 if(op.endsWith('/search')||op.endsWith('}/contacts')){const lim=body.limit||25;let all=none?[]:Array.from({length:TOTAL+extra},(_,i)=>rec(t,TOTAL+extra-1-i));
  if(body.after_id)all=all.filter(x=>x.id>body.after_id);if(body.sort==='added_oldest_first')all.reverse();
  if(body.feed){const k=body.feed,s=feeds[k];const top=all[0]?.id??0;if(!s){feeds[k]={batch:all.slice(0,10),top}}else if(top>s.top){feeds[k]={batch:all.filter(x=>x.id>s.top),top}}all=feeds[k].batch}
  const off=body.cursor?+Buffer.from(body.cursor,'base64url').toString().slice(4):0;const data=all.slice(off,off+lim),more=off+lim<all.length;
  return ok({object:'list',table:t,source:t==='contacts'?'human_verified':null,data,count:data.length,limit:lim,has_more:more,next_cursor:more?Buffer.from('off:'+(off+lim)).toString('base64url'):null,total:body.include_total?all.length:null,credits_used:{pool:'contacts',count:data.length},request_id:'req_test'})}
 if(id)return +id===404?problem(res,404,'not_found','No such record.'):ok({...ex(op,'get'),id:+id});
 return ok(ex(op,'get'))});return new Promise(r=>srv.listen(port,'127.0.0.1',()=>r({port:srv.address().port,url:`http://127.0.0.1:${srv.address().port}`,close:()=>srv.close()})))}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const s=await start(+(process.argv[2]||8787));console.log('mock on',s.url)}
