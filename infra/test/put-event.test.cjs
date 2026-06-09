// Verifies the put-event metadata-merge branch without touching DynamoDB.
// Strategy: patch DynamoDBDocumentClient.from to a fake whose send() captures the command,
// THEN require the handler. PutCommand/UpdateCommand are the real classes (they store the
// request on `.input`), so we can assert exactly what the handler would send to Dynamo.
const libddb = require("@aws-sdk/lib-dynamodb");

const sent = [];
libddb.DynamoDBDocumentClient.from = () => ({
  async send(cmd) {
    sent.push(cmd);
    return {};
  },
});

const { handler } = require("../lambda/put-event.js");
const invoke = (obj) => handler({ body: JSON.stringify(obj) });

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) { fail++; if (extra !== undefined) console.log("   ", JSON.stringify(extra)); } else pass++;
};

(async () => {
  // 1) Metadata form -> UpdateCommand that MERGES people + emailDraft, keyed to (userId, ts).
  sent.length = 0;
  const r1 = await invoke({ userId: "buaya", ts: 1733740000000, people: ["Megan", "Kuan"], emailDraft: "Hi all," });
  const cmd1 = sent[0];
  const inp1 = cmd1 && cmd1.input;
  ok("metadata -> UpdateCommand", cmd1 && cmd1.constructor && cmd1.constructor.name === "UpdateCommand");
  ok("update keyed to (userId, ts)", !!inp1 && inp1.Key.userId === "buaya" && inp1.Key.ts === 1733740000000, inp1 && inp1.Key);
  ok("sets #people and #emailDraft", !!inp1 &&
    /#people = :people/.test(inp1.UpdateExpression) && /#emailDraft = :emailDraft/.test(inp1.UpdateExpression), inp1 && inp1.UpdateExpression);
  ok("people values mapped to strings", !!inp1 && JSON.stringify(inp1.ExpressionAttributeValues[":people"]) === JSON.stringify(["Megan", "Kuan"]));
  ok("emailDraft value preserved", !!inp1 && inp1.ExpressionAttributeValues[":emailDraft"] === "Hi all,");
  ok("type/shared only via if_not_exists (no clobber)", !!inp1 &&
    /#type = if_not_exists\(#type, :type\)/.test(inp1.UpdateExpression) &&
    /#shared = if_not_exists\(#shared, :shared\)/.test(inp1.UpdateExpression), inp1 && inp1.UpdateExpression);
  ok("update does NOT set text (analysis safe)", !!inp1 && !/[:#]text/.test(inp1.UpdateExpression));

  // 2) people only (no emailDraft) -> still an Update, only #people set.
  sent.length = 0;
  await invoke({ userId: "megan", ts: 5, people: ["Bob"] });
  const inp2 = sent[0] && sent[0].input;
  ok("people-only -> Update sets #people, not #emailDraft", !!inp2 &&
    /#people = :people/.test(inp2.UpdateExpression) && !/#emailDraft/.test(inp2.UpdateExpression), inp2 && inp2.UpdateExpression);

  // 3) Transcript form (no people/emailDraft) -> original PutCommand, unchanged shape.
  sent.length = 0;
  const r3 = await invoke({ userId: "buaya", ts: 99, type: "transcript", text: "hello" });
  const cmd3 = sent[0];
  const item3 = cmd3 && cmd3.input && cmd3.input.Item;
  ok("transcript -> PutCommand", cmd3 && cmd3.constructor.name === "PutCommand");
  ok("transcript item shape unchanged", !!item3 &&
    item3.userId === "buaya" && item3.ts === 99 && item3.type === "transcript" &&
    item3.text === "hello" && item3.shared === true, item3);
  ok("transcript Put has no people/emailDraft", !!item3 && item3.people === undefined && item3.emailDraft === undefined);

  // 4) Missing userId -> 400, nothing sent.
  sent.length = 0;
  const r4 = await handler({ body: JSON.stringify({ text: "x" }) });
  ok("missing userId -> 400", r4.statusCode === 400);
  ok("missing userId sends nothing", sent.length === 0);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
