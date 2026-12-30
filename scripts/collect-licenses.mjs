import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const packages = [
  "react", "react-dom", "scheduler", "lucide-react",
  "@huggingface/transformers", "@huggingface/jinja", "@huggingface/tokenizers", "vite",
];
const notices = ["BibleVerse Live - Third-party licenses and notices"];

for (const name of packages) {
  const directory = new URL(`node_modules/${name}/`, root);
  const { version } = JSON.parse(await readFile(new URL("package.json", directory), "utf8"));
  const license = await readFile(new URL(name === "vite" ? "LICENSE.md" : "LICENSE", directory), "utf8");
  notices.push(`${name}@${version}\n\n${license.trim()}`);
}

for (const file of ["LICENSE", "ThirdPartyNotices.txt"]) {
  const notice = await readFile(new URL(`licenses/onnxruntime-1.31.1-${file}`, root), "utf8");
  notices.push(`ONNX Runtime 1.31.1 - ${file}\n\n${notice.trim()}`);
}

notices.push("Scripture dataset: see /scrollmapper-LICENSE.txt.");
notices.push("Optional model fetched from Hugging Face: onnx-community/whisper-tiny.en, Apache-2.0 (license text above). https://huggingface.co/onnx-community/whisper-tiny.en/tree/794207fec2761281fe63a23a94b7e9f53a4efbc1");
await writeFile(new URL("dist/third-party-notices.txt", root), notices.join("\n\n==================================================\n\n") + "\n");
