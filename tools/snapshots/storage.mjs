// SQLite survives Durable Object eviction. Chunk large histories below the row-size limit.
export function snapshotCache(storage){
  const sql=storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS cache (key TEXT, part INTEGER, expires INTEGER, data TEXT, PRIMARY KEY(key,part))");
  sql.exec("CREATE INDEX IF NOT EXISTS expiration ON cache(expires)");
  let lastSweep=0;
  return {
    get(key,now){
      if(now-lastSweep>=60000){sql.exec("DELETE FROM cache WHERE expires<=?",now); lastSweep=now;}
      const parts=sql.exec("SELECT data FROM cache WHERE key=? AND expires>? ORDER BY part",key,now).toArray();
      return parts.length?JSON.parse(parts.map(p=>p.data).join("")):null;
    },
    put(key,value,expires){
      const json=JSON.stringify(value);
      storage.transactionSync(()=>{
        sql.exec("DELETE FROM cache WHERE key=?",key);
        for(let start=0;start<json.length;){
          let end=Math.min(start+65536,json.length);
          if(end<json.length && /[\uD800-\uDBFF]/.test(json[end-1])) end--;
          sql.exec("INSERT INTO cache VALUES(?,?,?,?)",key,start,expires,json.slice(start,end));
          start=end;
        }
      });
    }
  };
}
