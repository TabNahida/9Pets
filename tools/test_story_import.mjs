// Run with node tools/test_story_import.mjs. No local browser, network, or test files needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseStoryInput } from "../docs/js/text-import.js";

const characters = JSON.parse(readFileSync(new URL("../docs/registry/v1/index.json", import.meta.url))).characters;
const parse = (input) => parseStoryInput(input, characters);
assert.deepEqual(parse("\ufeff[123456] 37：试音。\r\n\r\nX: Hello! [654321]\n窗外下雨了。"), [
  { speaker: "37", text: "试音。", heroId: 3066, audio: 123456 },
  { speaker: "X", text: "Hello!", heroId: 3010, audio: 654321 },
  { speaker: "", text: "窗外下雨了。" },
]);
assert.equal(parse("windsong: [123] Good morning.")[0].heroId, 3077);
assert.equal(parse("12:30 天晴")[0].text, "12:30 天晴");
assert.equal(parseStoryInput("One: test", [
  { charId: 1, nameEn: "one" }, { charId: 2, nameZh: "One" },
])[0].heroId, undefined);

const srt = "1\n00:00:00,000 --> 00:00:01,500\n<i>37：试音</i>\n第二行\n\n" +
  "2\n00:00:02,000 --> 00:00:03,000\n风起。";
assert.deepEqual(parse(srt), [
  { speaker: "37", text: "试音\n第二行", heroId: 3066 },
  { speaker: "", text: "风起。" },
]);
assert.deepEqual(parse("WEBVTT\n\nNOTE do not import\n\nchapter-1\n00:01.000 --> 00:03.200 align:start\n<v X>Hi.</v>"), [
  { speaker: "X", text: "Hi.", heroId: 3010 },
]);

const wiki = { rows: [
  { text: ["Hello."], name: ["", "37"], audio: "12345" },
  { text: ["Testing."], head_icon: "306610.png" },
  { type: "bgm", text: "skip" }, { text: [] }, { audio: 0 }, null,
] };
assert.deepEqual(parse(JSON.stringify(wiki)), [
  { speaker: "37", text: "Hello.", audio: 12345, heroId: 3066 },
  { speaker: "37", text: "Testing.", heroId: 3066 },
]);
const pack = { stories: [{ lines: [
  { speaker: "Voice", text: { zh:"中文", en:"English" }, heroId:"3066", skinId:306601, audio:"123" },
] }] };
assert.deepEqual(parse(JSON.stringify(pack)), [
  { speaker:"Voice", text:"中文", heroId:3066, skinId:306601, audio:123 },
]);
for (const input of ["", "{bad", "{}", "[]", "[123]", "WEBVTT\n\nNOTE test",
  "[11] Foo [22]", '{"stories":[{},{}]}', '{"lines":[{"text":"ok","audio":"url"}]}']) {
  assert.throws(() => parse(input), input);
}
console.log("PASS  plain text, IDs, captions, JSON, character lookup, malformed input");
