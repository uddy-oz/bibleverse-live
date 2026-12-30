import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { books } from "../src/lib/books.ts";
import { formatReference, parseReference } from "../src/lib/reference.ts";
import { getPassage } from "../src/lib/scripture.ts";

const data = JSON.parse(readFileSync(new URL("../public/kjv-1769.json", import.meta.url)));
const holdout = process.argv.includes("--holdout");
const cases = [];
const add = (group, expected, ...segments) => cases.push({ group, expected, segments });
const digits = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
function words(n) {
  return digits[n] ?? ["", "", "twenty", "thirty", "forty", "fifty"][Math.floor(n / 10)] + (n % 10 ? " " + digits[n % 10] : "");
}
const spoken = book => book.replace(/^[123]/, n => ["", "first", "second", "third"][n]);
for (const [b, book] of books.entries()) {
  const name = spoken(book);
  for (let i = 0; i < (holdout ? 1 : 3); i++) {
    const ch = 1 + ((b * 13 + i * 5 + (holdout ? 19 : 0)) % Math.min(48, data[b].length));
    const count = data[b][ch - 1].length;
    const v = 1 + ((b * 7 + i * 3 + (holdout ? 13 : 0)) % Math.min(40, count - 1));
    const text = holdout ? "Our lesson today comes from " + name + " chapter " + words(ch) + ", starting at verse " + words(v) + ", beloved."
      : ["Turn with me to " + book + " " + ch + ":" + v + " this morning",
        "Can we read " + name + " chapter " + words(ch) + " verse " + words(v) + "?",
        name + " " + ch + " verses " + v + " through " + (v + 1)][i];
    add("clear", book + " " + ch + ":" + v + (i === 2 ? "-" + (v+1) : ""), text);
  }
}
const examples = [
  ["Revelation 5:5","Revolution 5 verse 5"],["Revelation 5:5","relations five is five"],
  ["Matthew 5:1","let's open up to Matthew 5s1"],["John 3:16","what's happened to John 3:16"],
  ["Revelation 5:5","Let's quickly go to Revelations five five."],
  ["Matthew 5:1","Can we all open our Bibles to the book of Matthew chapter five verse one?"],
  ["Romans 8:28","Romans chapter eight beginning from verse twenty eight."],
  ["Psalm 119:105","Psalm one hundred and nineteen verse one hundred and five."],
  ["1 Corinthians 13:4-7","First Corinthians thirteen four to seven."],
  ["2 Corinthians 5:7","second corintheans five verse seven"],
  ["Genesis 1:1","genisis chapter one verses one"],
  ["Ephesians 2:8","ephisians two verse eight"],
  ["Acts 2:4","axe two versus four"],
  ["Psalm 23:1","palms twenty three verse one"],
  ["Revelation 5:5","Revolution chapter five versus five."],
  ["John 3:16","John three sixteen."],
  ["2 Timothy 1:7","second Timothy one v seven"],
  ["Philippians 4:13","filippians four verse thirteen"],
  ["Isaiah 41:10","Isaiah forty-one, verse ten"],
  ["Hebrews 11:1","He brews 11 verse one"],
  ["Luke 4:18","Luke 4.18"],
  ["Galatians 5:22","galations chapter five verse twenty two"],
  ["1 John 4:8","first John chapter four verse eight"],
  ["John 3:16","Jn 3:16"],
  ["Romans 8:28","Rom 8:28"],
  ["Song of Solomon 2:17","Song of Songs two verse seventeen"],
];
if (!holdout) {
  for (const [ref,text] of examples) add("varied",ref,text);
  for (const [ref,...chunks] of [
    ["John 3:16","John","three","sixteen"],
    ["Revelation 5:5","Revelations","chapter five","verse five"],
    ["Matthew 5:6","Matthew 5:1","Sorry, I meant verse six."],
    ["John 3:15","John 3:16","Let's go back to the previous verse."],
    ["John 3:8-12","John 3:2","Now read from verse eight to twelve."],
    ["1 Corinthians 13:4","First","Corinthians thirteen","verse four"],
    ["Psalm 23:1","Psalm twenty three","verse one","Psalm 23:1"],
    ["Romans 8:29","Romans 8:28","next verse"],
    ["James 1:5","James chapter","one verse","five"],
    ["Genesis 2:4","Genesis 2:1 sorry I meant verse four"],
    ["Mark 2:3","Mark two verse one","verse three"],
    ["Luke 2:2","Luke 2:1","read the next verse"],
  ]) add("context",ref,...chunks);
} else {
  for (const [ref,...parts] of [
    ["Acts 4:12","we see in ax four versus twelve"],["Psalm 27:1","salm twenty seven verse one"],
    ["1 Peter 2:9","first Peter","chapter two","verse nine"],["Mark 9:24","Mark 9:23","the next verse"],
    ["Luke 2:8-11","Luke two verse seven","read from verse eight through eleven"],
    ["John 14:6","John fourteen verse","six"],["Romans 5:8","Romans five verse seven","I meant verse eight"],
    ["Revelation 3:20","look at revolutions 3s20"],
  ]) add("challenge",ref,...parts);
}
const negatives = holdout ? [
  "The meeting starts at 3:16", "John 3 tickets were left for you","Mark two copies for folding",
  "The job one person does","There are five hundred members","We need to get to chapter five",
  "Ask Luke two questions later","We have good relations with our neighbours", "I am 15 minutes late",
  "Can you find the book for me","One two three four","Contact Matthew 5 minutes before lunch",
  "Five is five","No one is ready","Our next verse is a song","Turn to page fifteen please",
  "Sorry, I meant six","A new building is ready","the book of James","John 42:3",
] : [
  "Good morning everyone","I'm glad we made it","Can I have your attention","What a beautiful day",
  "Today I want to share a story","There are three things","chapter five verse six","sorry I meant verse six",
  "send live","clear display","please blank the screen","the next verse","John","Mark","there is a revolution",
  "our relations five years ago","the price is five fifty","the time is 5:05","one hundred volunteers",
  "please open your notebook","somebody say amen","Mary has five children","I have two brothers",
  "we are going to have lunch","what happened last week","the choir is coming","welcome to Sunday service",
  "please silence your phones","first things first","one of the elders","listen to this","Are you ready",
  "we have 10 seconds","write the numbers five and six","the first song is new","this job is important",
  "this is a revelation","we counted twelve baskets","let us stand and pray","that is the whole point",
  "look at the screen","We left at nine","it was 3:16 in the morning","a child of five years",
  "do not clear the display","next slide please","they arrived in pairs","let's go back home",
  "please repeat that","our second meeting","how many people are here","we had a long day",
  "the verse is missing","sorry I meant to say","a little bit louder","the man was walking",
  "I am five years old","I am 3 minutes late","a job for two","please mark three pages",
  "we need to act now","this is my new phone","we are one family","I'll call you tomorrow",
  "the doors open at ten","the second reading","five plus five is ten","can you read this for us",
  "on the third day","on your way out","I hope you remember","two people in the front",
  "one of our visitors","he handed me a book","turn to your neighbour","don't be afraid",
  "the price is right","chapter two","we are almost there","the children are playing",
  "clear","next verse","five is five","can you hear me now","we will continue next week",
  "John 999:3","First John 6:2","Matthew 5 verse","John chapter three verse ninety nine",
  "Revelation 5:99","Matthew 5:7-1","I cannot read the numbers","no more questions",
  ...["John","James","Matthew","Luke","Ruth","Mark","Sam","Jean","Daniel","Peter"].flatMap(name => [
    name + " five minutes please", "give " + name + " two tickets", name + " 3 years ago",
    "I called " + name + " 4 times",
  ]),
];
for (const s of negatives) add("negative",null,s);
for (const c of cases) if (c.expected) getPassage(data,parseReference(c.expected));

// Read only the two reviewed, pinned revisions. No checkout or external download.
async function historical(revision) {
  const url = async (file, imports) => {
    let source = execFileSync("git",["show",revision+":src/lib/"+file+".ts"],{encoding:"utf8"});
    for(const [name,path] of Object.entries(imports)) source=source.replace("./"+name+".ts",path);
    return "data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(source)).toString("base64");
  };
  const reference=await url("reference",{books:await url("books",{})});
  const {spokenReference}=await import(reference);
  const session=revision==="51deed0" ? (await import(await url("speech",{reference}))).speechSession : cb => texts=>cb(texts[0]);
  return () => {
    let result;
    const accept=session(text=>{
      const address=spokenReference(text);
      if(address) try {result=getPassage(data,address).reference;} catch { /* invalid */ }
    });
    return (text,now)=>{accept([text],now);return result};
  };
}

async function evaluate(label, factory) {
  const groups={}, times=[];
  const memory=process.memoryUsage().rss;
  const start=process.cpuUsage();
  for(const {group,expected,segments} of cases) {
    const stats=groups[group]??={correct:0,total:0,wrong:0};
    const feed=factory();
    let output;
    for(const [i,text] of segments.entries()){
      const before=performance.now();
      output=feed(text,900*i);
      times.push(performance.now()-before);
    }
    stats.total++;
    if((output??null)===expected)stats.correct++;
    else {
      if(output)stats.wrong++;
      if(label==="new") console.log({segments,expected,output});
    }
  }
  const usage=process.cpuUsage(start);
  times.sort((a,b)=>a-b);
  console.log(label,groups,{p50:times[Math.floor(times.length*.5)],p95:times[Math.floor(times.length*.95)],
    cpuMs:(usage.user+usage.system)/1000, rssDeltaMiB:(process.memoryUsage().rss-memory)/1048576});
}
for(const revision of ["9b3f75e","51deed0"]) await evaluate(revision,await historical(revision));
if (!process.argv.includes("--baseline")) {
  const { createDetector }=await import("../src/lib/speech.ts");
  await evaluate("new",()=>{
    const detect=createDetector(data);
    let result;
    return (text,now)=>{
      const match=detect([{transcript:text}],now);
      if(match?.type==="match") result=formatReference(match.address);
      return result;
    };
  });
}
