import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Usage } from "@earendil-works/pi-ai";
import { streamCodexStory } from "../src/agent/codex-story.ts";

const server = `#!/usr/bin/env node
const send = value => console.log(JSON.stringify(value));
require("node:readline").createInterface({input:process.stdin}).on("line", line => {
 const {id,method,params} = JSON.parse(line);
 if(method==="initialize") send({id,result:{}});
 if(method==="thread/start"){
  if(!params.ephemeral || params.sandbox!=="read-only" || params.approvalPolicy!=="never") process.exit(1);
  send({id,result:{thread:{id:"t"}}});
 }
 if(method==="turn/start"){
  const input=params.input[0].text;
  const item={id:"note",type:"agentMessage",phase:"commentary",text:"working"};
  send({method:"item/started",params:{item}});
  send({method:"item/agentMessage/delta",params:{itemId:item.id,delta:item.text}});
  send({method:"item/completed",params:{item}});
  send({method:"item/agentMessage/delta",params:{itemId:"m",delta:"first"}});
  if(input==="abort") return;
  if(input==="fail") return process.exit(1);
  send({method:"item/completed",params:{item:{type:"agentMessage",id:"m",text:input}}});
  send({method:"thread/tokenUsage/updated",params:{tokenUsage:{total:{cachedInputTokens:2,inputTokens:5,outputTokens:4,totalTokens:9}}}});
  send({method:"turn/completed",params:{turn:{status:"completed"}}});
 }
});`;

for (const input of ["first scene", "replaced", "abort", "fail"]) {
	test(`Codex story stream: ${input}`, async (t) => {
		const cwd = mkdtempSync(join(tmpdir(), "lh-test-"));
		t.after(() => rmSync(cwd, { force: true, recursive: true }));
		const binary = join(cwd, "codex");
		writeFileSync(binary, server, { mode: 0o700 });
		const parts: string[] = [];
		const controller = new AbortController();
		const usage = {} as Usage;
		const run = streamCodexStory({
			binary,
			cwd,
			instructions: "test",
			input,
			effort: "low",
			usage,
			signal: controller.signal,
			onText(delta) {
				parts.push(delta);
				if (input === "abort") controller.abort();
			},
		});
		if (input === "first scene") {
			await run;
			assert.deepEqual(parts, ["first", " scene"]);
			assert.equal(usage.input, 3);
			assert.equal(usage.totalTokens, 9);
		} else {
			await assert.rejects(run);
			assert.deepEqual(parts, ["first"]);
		}
	});
}
