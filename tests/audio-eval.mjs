import { chromium } from "playwright-core";
import { preview } from "vite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { stripTypeScriptTypes } from "node:module";

// Only generated speech enters Chrome's fake microphone. No system input is recorded.
const local = process.argv.includes("--local");
const production = process.argv.includes("--production");
const spaced = process.argv.includes("--spaced");
const cases = [
  ["John chapter three verse sixteen","John 3:16"],
  ["Revelation five verse five","Revelation 5:5"],
  ["Open your Bibles to Matthew chapter five verse one","Matthew 5:1"],
  ["Romans chapter eight verse twenty eight","Romans 8:28"],
  ["First Corinthians thirteen four to seven","1 Corinthians 13:4-7"],
  ["Please turn to Psalm twenty three verse one","Psalm 23:1"],
  ["We will meet again on Sunday",null],
  ["Give John five minutes please",null],
  ["Genesis chapter one verse one","Genesis 1:1"],
  ["Second Timothy one verse seven","2 Timothy 1:7"],
  ["Revelation chapter three verse twenty","Revelation 3:20"],
  ["Hebrews eleven verse one","Hebrews 11:1"],
  ["Luke chapter two verse eight","Luke 2:8"],
  ["John three sixteen","John 3:16"],
  ["We have three more announcements",null],
  ["I am five minutes late",null],
];
const dir=mkdtempSync(join(tmpdir(),"bvl-audio-"));
const file=join(dir,"stream.wav");
const rate=16000;
function synthesize() {
  execFileSync("powershell.exe",["-NoProfile","-Command", [
    "Add-Type -AssemblyName System.Speech",
    "$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer",
    "$fmt=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,16,1)",
    "$rows=ConvertFrom-Json $env:BVL_ROWS",
    "for($i=0;$i -lt $rows.Count;$i++){",
    "$voice.SelectVoice(@('Microsoft David Desktop','Microsoft Zira Desktop')[$i % 2])",
    "$voice.Rate=@(0,1,-1,2)[$i % 4]",
    "$voice.SetOutputToWaveFile((Join-Path $env:BVL_AUDIO ($i.ToString()+'.wav')),$fmt)",
    "$voice.Speak($rows[$i])",
    "$voice.SetOutputToNull()",
    "}",
    "$voice.Dispose()",
  ].join("\n")],{env:{...process.env,BVL_AUDIO:dir,BVL_ROWS:JSON.stringify(cases.map(([text])=>text))}});
  const buffers=[Buffer.alloc(rate*4)];
  let seed=42, samples=rate*2;
  for(const [i,row] of cases.entries()){
    const wav=readFileSync(join(dir,i+".wav"));
    const start=wav.indexOf("data")+8;
    const pcm=wav.subarray(start,start+wav.readUInt32LE(start-4));
    let end=pcm.length;
    while(end>0 && Math.abs(pcm.readInt16LE(end-2))<90)end-=2;
    row.push(samples/rate,(samples+end/2)/rate);
    const block=Buffer.concat([pcm,Buffer.alloc(rate*(spaced ? 18 : 4))]);
    if(i>=8) for(let k=0;k<block.length;k+=2){
      seed=(1664525*seed+1013904223)>>>0;
      block.writeInt16LE(Math.min(32767,Math.max(-32768,block.readInt16LE(k)+Math.round((seed/4294967296-.5)*320))),k);
    }
    buffers.push(block);
    samples+=block.length/2;
  }
  const head=Buffer.alloc(44);
  head.write("RIFF");head.writeUInt32LE(samples*2+36,4);head.write("WAVEfmt ",8);head.writeUInt32LE(16,16);
  head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(rate,24);head.writeUInt32LE(rate*2,28);
  head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);head.write("data",36);head.writeUInt32LE(samples*2,40);
  writeFileSync(file,Buffer.concat([head,...buffers]));
  return samples/rate;
}
async function baselineParser() {
  const read = name => execFileSync("git", ["show","9b3f75e:src/lib/"+name+".ts"], {encoding:"utf8"});
  const url = source => "data:text/javascript;base64," + Buffer.from(stripTypeScriptTypes(source)).toString("base64");
  const { spokenReference } = await import(url(read("reference").replace("./books.ts",url(read("books")))));
  const { getPassage } = await import("../src/lib/scripture.ts");
  const data = JSON.parse(readFileSync(new URL("../public/kjv-1769.json", import.meta.url)));
  return text => {
    const ref = spokenReference(text);
    if (ref) try { return getPassage(data,ref).reference; } catch { /* invalid */ }
  };
}
let server,browser;
try {
  const duration=synthesize();
  server=await preview({preview:{host:"127.0.0.1",port:4195}});
  browser=await chromium.launch({executablePath:process.env.BVL_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe",
    args:["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream","--use-file-for-fake-audio-capture="+file+"%noloop"]});
  const p=await browser.newPage();
  await p.addInitScript(()=>{
    const Native=window.SpeechRecognition??window.webkitSpeechRecognition;
    if(!Native)return;
    window.SpeechRecognition=class extends Native {
      constructor(){
        super();
        this.addEventListener("result",e=>{
          for(const row of Array.from(e.results).slice(e.resultIndex))if(row.isFinal)
            console.log("final",JSON.stringify(Array.from(row,r=>[r.transcript,r.confidence])));
        });
      }
    };
  });
  const finals=[];
  p.on("console",msg=>{
    if(msg.text().startsWith("final ")) {
      const rows=JSON.parse(msg.text().slice(6));
      finals.push(rows[0][0]);
      console.log("final",rows[0][0]);
    }
  });
  p.on("pageerror",e=>console.log("page error",e.message));
  p.on("requestfailed",r=>console.log("load failure",r.url().split("?")[0].slice(0,140)));
  await p.goto(production ? "https://bibleverse-live.vercel.app/" : "http://127.0.0.1:"+server.httpServer.address().port);
  console.log("bundle",await p.locator("script[type=module]").first().getAttribute("src"));
  await p.locator("#scripture-search").waitFor();
  if(local)await p.getByLabel("Speech engine",{exact:true}).selectOption("device");
  await p.evaluate(()=>{
    window.events=[];
    const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async options=>{
      const stream=await original(options);
      window.started=performance.now();
      return stream;
    };
    const observe=()=>{
      const current=[".searchStatus [role=status]",".transcript",".station .passageReference"].map(q=>document.querySelector(q)?.textContent??"");
      const input=document.querySelector("#scripture-search").value;
      if(current[2].replace(/\s*KJV$/,"")===input.split("-")[0])current[2]=input;
      if(JSON.stringify(current)!==JSON.stringify(window.previous)){
        window.previous=current;
        window.events.push([performance.now(),...current]);
      }
    };
    new MutationObserver(observe).observe(document.body,{subtree:true,childList:true,characterData:true});
    window.clicked=performance.now();
  });
  const session=await browser.newBrowserCDPSession();
  const cpu=async()=> (await session.send("SystemInfo.getProcessInfo")).processInfo.reduce((s,p)=>s+p.cpuTime,0);
  await p.getByRole("button",{name:"Start Listening"}).click();
  if(local) await p.waitForFunction(()=>window.started||document.querySelector(".microphone").getAttribute("aria-pressed")==="false",null,{timeout:120000});
  const begin=Date.now(),startCpu=await cpu();
  let peak=0,peakWorkingSet=0;
  const sample=setInterval(async()=>{
    const ids=(await session.send("SystemInfo.getProcessInfo")).processInfo.map(p=>Number(p.id));
    try {
      const bytes=execFileSync("powershell.exe",["-NoProfile","-Command",
        "(Get-Process -Id "+ids.join(",")+" -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum"],{encoding:"utf8"});
      peakWorkingSet=Math.max(peakWorkingSet,Number(bytes.trim())/1048576);
    }catch { /* process terminated */ }
  },15000);
  sample.unref();
  while(Date.now()-begin<(duration+(local ? 14 : 3))*1000){
    await wait(2000);
    const state=await p.evaluate(()=>({status:window.previous?.[0],active:document.querySelector(".microphone").getAttribute("aria-pressed"),heap:performance.memory?.usedJSHeapSize,level:document.querySelector("meter")?.value}));
    if(state.level>0.1)console.log("input",state.level.toFixed(2));
    peak=Math.max(peak,state.heap??0);
    if(state.active==="false")break;
  }
  const elapsed=(Date.now()-begin)/1000;
  clearInterval(sample);
  console.log({elapsed,oneCorePercent:100*((await cpu())-startCpu)/elapsed,peakJsHeapMiB:peak/1048576,peakWorkingSet});
  const {events,started}=await p.evaluate(()=>({events:window.events,started:window.started??window.clicked}));
  const changes=[];
  const baseline=await baselineParser();
  const expected=cases.map(row=>row[1]).filter(Boolean);
  let prev="";
  let lastHeard="";
  for(const [at,status,heard,preview] of events){
    if(local && heard && heard!==lastHeard) finals.push(heard.replace(/^Heard: /,""));
    lastHeard=heard;
    const ref=preview.replace(/\s*KJV$/,"");
    if(ref && ref!==prev)changes.push([(at-started)/1000,ref]);
    prev=ref;
    if(local || !heard || changes.at(-1)?.[0]===(at-started)/1000) console.log(((at-started)/1000).toFixed(2),status,heard,ref);
  }
  const wrong=[];
  let recovered=0;
  for(const transcript of finals) {
    const result=baseline(transcript);
    if(!result)continue;
    const i=expected.indexOf(result);
    if(i<0)wrong.push(result);
    else {expected.splice(i,1);recovered++;}
  }
  console.log("Old reference parser on the same top transcripts (unordered, capped by expected counts)",{recovered,wrong});
  const delays=[];let falsePositives=0, onTime=0;
  const remaining=[...changes];
  for(const [,ref,start,end] of cases){
    if(!ref)continue;
    const index=remaining.findIndex(([at,value])=>value===ref && at>=start && at<=end+20);
    if(index>=0)delays.push(remaining.splice(index,1)[0][0]-end);
  }
  for(const [i,[,ref,start,end]] of cases.entries()){
    const until=cases[i+1]?.[2]??elapsed;
    const found=changes.filter(([time])=>time>=start&&time<until);
    if(!ref&&remaining.some(([t])=>t>=start&&t<until))falsePositives++;
    if(ref&&found.at(-1)?.[1]===ref)onTime++;
    console.log(i,ref,found);
  }
  delays.sort((a,b)=>a-b);
  console.log({correct:delays.length,onTime,positive:cases.filter(row=>row[1]).length,falsePositives,remaining,
    p50:delays[Math.floor(delays.length*.5)],p95:delays[Math.floor(delays.length*.95)]});
} finally {
  await browser?.close();
  await server?.close?.();
  rmSync(dir,{recursive:true,force:true});
}
