import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export function database(filename=':memory:'){
 const db=new DatabaseSync(filename);
 db.exec(readFileSync(new URL('../drizzle/0000_initial.sql',import.meta.url),'utf8'));
 class Statement {
  constructor(sql,args=[]){this.sql=sql;this.args=args;}
  bind(...args){return new Statement(this.sql,args);}
  async first(){return db.prepare(this.sql).get(...this.args)||null;}
  async all(){return {results:db.prepare(this.sql).all(...this.args)};}
  async run(){const r=db.prepare(this.sql).run(...this.args);return {meta:{changes:Number(r.changes)}};}
 }
 return {prepare:s=>new Statement(s),async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>{const q=db.prepare(s.sql);if(/^\s*SELECT/i.test(s.sql))return {results:q.all(...s.args)};const r=q.run(...s.args);return {meta:{changes:Number(r.changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}},close:()=>db.close()};
}
