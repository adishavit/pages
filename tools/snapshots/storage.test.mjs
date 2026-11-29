import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {snapshotCache} from "./storage.mjs";
test("route snapshots survive instance eviction and expire at their original deadline",()=>{
  const db=new DatabaseSync(":memory:");
  const storage={sql:{exec(query,...args){
    const stmt=db.prepare(query);
    if(query.startsWith("SELECT")) return {toArray:()=>stmt.all(...args)};
    stmt.run(...args);
  }},transactionSync(write){ db.exec("BEGIN"); try{write();db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;} }};
  const value={rows:["x".repeat(65525)+"🚍".repeat(90000)]};
  snapshotCache(storage).put("route/484",value,200000);
  assert.deepEqual(snapshotCache(storage).get("route/484",190000),value);
  assert.equal(snapshotCache(storage).get("route/484",200000),null);
  db.close();
});
