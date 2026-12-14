// DairyTrack STEP-008: synthetic packet-mode development fixture (§26.5).
// Run with explicit DB_PATH. Never seed or reset the real database.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runIntegrityChecks } from '../src/db/integrity.js';
import { existsSync, lstatSync } from 'node:fs';
import { config } from '../src/config/index.js';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { withTransaction } from '../src/db/transaction.js';

const start = '2026-11-01';
const stamp = date => `${date}T02:30:00.000Z`;
const catalogue = {
  GM: ['Green Magic (GM)', 500], D: ['Delite', 500],
  F165: ['Full Cream Milk (FCM)', 165], F500: ['Full Cream Milk (FCM)', 500],
  F1000: ['Full Cream Milk (FCM)', 1000],
};
// Each entry: stable fixture label, name, packet counts.
const groups = [
  ['North Street', 'lineman1', 'Deliveryman One', [
    ['C01','Murugan',{GM:2}], ['C02','Lakshmi',{D:1}],
    ['C03','Selvi',{GM:2,F165:5}], ['C04','Anand',{GM:1}],
    ['C05','Priya',{GM:4}], ['C06','Karthik',{GM:2}],
    ['C07','Devi',{GM:1}], ['C08','Raja',{D:2}],
  ]],
  ['Market Road', 'lineman2', 'Deliveryman Two', [
    ['D01','Gopal',{F500:2}], ['D02','Meena',{GM:3}],
    ['D03','Banu',{GM:1}], ['D04','Suresh',{F1000:2}], ['D05','Kavitha',{GM:2}],
  ]],
  ['Temple Lane', 'lineman3', 'Deliveryman Three', [
    ['E01','Vimal',{GM:2}], ['E02','Radha',{F500:1}],
    ['E03','Hari',{GM:2}], ['E04','Sundari',{GM:3}],
  ]],
];
const novemberAbsences = {
  3:{C07:{GM:1}}, 5:{C02:{D:1}}, 6:{C02:{D:1}}, 7:{C02:{D:1}},
  9:{D02:{GM:1},D04:{F1000:2}}, 12:{C05:{GM:1}}, 13:{C05:{GM:2}},
  20:{C07:{GM:2}}, 28:{C05:{GM:4}},
};
const decemberAbsences = {C02:{D:1},C03:{F165:5},C05:{GM:1},C08:{D:2}};
const sumMl = mix => Object.entries(mix).reduce((sum,[key,count]) => sum + catalogue[key][1]*count,0);
const tables = ['users','territories','territory_assignments','customers','customer_territory_history','customer_active_periods','customer_quantity_history','customer_quantity_packets','daily_rounds','daily_round_customers','daily_round_customer_packets','daily_customer_entries','daily_absence_packets','daily_extra_sale_items','daily_return_items','sessions'];

// scope=null is used only by tests of the historical v2 schema.
export function seedDemo(db, scope=null, fixtureGroups=groups, includeOwner=true, usernamePrefix='') {
  // The script uses no hard-coded database IDs: resolve catalogue and inserted IDs.
  const presets = Object.fromEntries(Object.entries(catalogue).map(([key,[name,size]]) => {
    const row = db.prepare('SELECT id, product_name, pack_size_ml FROM return_product_presets WHERE product_name = ? COLLATE NOCASE AND pack_size_ml = ? AND active = 1 AND retired_at IS NULL'+(scope?' AND workspace_id=?':'')).get(name,size,...(scope?[scope.workspaceId]:[]));
    if (!row) throw new Error(`Missing active catalogue preset: ${name} ${size}`);
    return [key,row];
  }));
  const insert = (table,row) => {
    if (scope) {
      row={workspace_id:scope.workspaceId,...row};
      if (['territories','territory_assignments','daily_rounds'].includes(table)) row.booth_id=scope.boothId;
      if (table==='users') row.booth_id=row.role==='owner'?null:scope.boothId;
    }
    const keys = Object.keys(row);
    return Number(db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...Object.values(row)).lastInsertRowid);
  };
  const lines = (table,parent,mix) => {
    for (const [key,quantity_count] of Object.entries(mix)) {
      const p = presets[key];
      insert(table,{...parent,product_preset_id:p.id,product_name_snapshot:p.product_name,unit_volume_ml:p.pack_size_ml,quantity_count});
    }
  };
  const account = (username,display_name,role) => insert('users',{
    username:usernamePrefix+username,display_name,role,password_hash:'DISABLED_UNTIL_STEP_011',must_change_password:1,created_at:stamp(start),updated_at:stamp(start),
  });
  if(includeOwner) account('owner','Owner','owner');
  for (const [name,username,display,customers] of fixtureGroups) {
    const user = account(username,display,'lineman');
    const territory = insert('territories',{name,created_at:stamp(start),updated_at:stamp(start)});
    insert('territory_assignments',{territory_id:territory,lineman_user_id:user,effective_from:start,created_at:stamp(start)});
    const roster = customers.map(([label,name,mix]) => {
      const id = insert('customers',{name,territory_id:territory,active_from:start,created_at:stamp(start),updated_at:stamp(start)});
      insert('customer_territory_history',{customer_id:id,territory_id:territory,effective_from:start,created_at:stamp(start)});
      insert('customer_active_periods',{customer_id:id,active_from:start,created_at:stamp(start)});
      function history(mix,from,to=null) {
        const h = insert('customer_quantity_history',{customer_id:id,quantity_ml:sumMl(mix),composition_mode:'packets',effective_from:from,effective_to:to,created_at:stamp(from)});
        lines('customer_quantity_packets',{quantity_history_id:h},mix);
        return {h,mix};
      }
      const first = history(mix,start,label==='C07'?'2026-11-14':null);
      const later = label==='C07'?history({GM:2},'2026-11-15'):null;
      return {label,id,first,later};
    });
    function round(date, absences, extra={}, actualOverride=null) {
      const entries = roster.map(c=>({...c, ...(c.later && date>='2026-11-15'?c.later:c.first)}));
      const pool = {};
      for (const c of entries) {
        for (const [key,count] of Object.entries(absences[c.label]||{})) {
          if (!Number.isInteger(count)||count<1||count>(c.mix[key]||0)) throw new Error('Invalid absence fixture');
          pool[key]=(pool[key]||0)+count;
        }
      }
      const expectedMix={...pool};
      for (const [key,count] of Object.entries(extra)) {
        if (count>(expectedMix[key]||0)) throw new Error('Invalid extra-sale fixture');
        expectedMix[key]-=count;
        if (!expectedMix[key]) delete expectedMix[key];
      }
      const actual=actualOverride??expectedMix;
      const expected=sumMl(expectedMix), returned=sumMl(actual), difference=returned-expected;
      const r=insert('daily_rounds',{
        territory_id:territory,delivery_date:date,lineman_user_id:user,status:'submitted',quantity_mode:'packets',
        allocated_ml:entries.reduce((s,c)=>s+sumMl(c.mix),0),total_undelivered_ml:sumMl(pool),extra_sales_ml:sumMl(extra),
        expected_return_ml:expected,return_entered:1,actual_return_ml:returned,difference_ml:difference,
        reconciliation_status:difference===0?'matched':'mismatch',created_by_user_id:user,created_at:stamp(date),updated_at:stamp(date),submitted_by_user_id:user,submitted_at:stamp(date),
      });
      for (const c of entries) {
        const parent={daily_round_id:r,customer_id:c.id};
        const regular=sumMl(c.mix);
        insert('daily_round_customers',{...parent,quantity_history_id:c.h,regular_quantity_ml_snapshot:regular});
        lines('daily_round_customer_packets',parent,c.mix);
        const absence=absences[c.label];
        if (!absence) continue;
        const ml=sumMl(absence);
        insert('daily_customer_entries',{...parent,regular_quantity_ml_snapshot:regular,undelivered_ml:ml,absence_type:ml===regular?'full':'partial',created_at:stamp(date),updated_at:stamp(date)});
        for (const [key,quantity_count] of Object.entries(absence)) insert('daily_absence_packets',{...parent,product_preset_id:presets[key].id,quantity_count});
      }
      lines('daily_extra_sale_items',{daily_round_id:r},extra);
      let line_no=0;
      for (const [key,quantity_count] of Object.entries(actual)) {
        const p=presets[key];
        insert('daily_return_items',{daily_round_id:r,line_no:++line_no,product_preset_id:p.id,product_name_snapshot:p.product_name,unit_volume_ml:p.pack_size_ml,quantity_count,line_total_ml:p.pack_size_ml*quantity_count});
      }
    }
    for (let day=1;day<=30;day++) round(`2026-11-${String(day).padStart(2,'0')}`,novemberAbsences[day]||{});
    if (username==='lineman1' && fixtureGroups===groups) round('2026-12-06',decemberAbsences,{D:1,GM:1},{D:2,F165:4});
    if (username==='lineman1' && fixtureGroups!==groups) round('2026-12-06',{});
    if (username==='lineman2') round('2026-12-06',{});
  }
  if(db.pragma('foreign_key_check').length || db.pragma('integrity_check',{simple:true})!=='ok') throw new Error('Seed integrity failure');
}

export function seedTenantDemo(db) {
  const now=stamp(start);
  const ws=db.prepare('INSERT INTO workspaces(name,created_at,updated_at) VALUES(?,?,?)');
  const booth=db.prepare('INSERT INTO booths(workspace_id,name,created_at,updated_at) VALUES(?,?,?,?)');
  const preset=db.prepare('INSERT INTO return_product_presets(workspace_id,product_name,pack_size_ml,sort_order,created_at) VALUES(?,?,?,?,?)');
  const extraGroups=[['North Street','lineman1','Deliveryman One',[['X01','Demo Customer',{GM:1}]]]];
  for(const business of ['A','B']) {
    const workspaceId=Number(ws.run(`Demo Workspace ${business}`,now,now).lastInsertRowid);
    Object.values(catalogue).forEach(([name,size],i)=>preset.run(workspaceId,name,size,(i+1)*10,now));
    for(const number of [1,2]) {
      const boothId=Number(booth.run(workspaceId,`Booth ${number}`,now,now).lastInsertRowid);
      const main=business==='A' && number===1;
      seedDemo(db,{workspaceId,boothId},main?groups:extraGroups,number===1,main?'':`${business.toLowerCase()}${number}-`);
    }
  }
  const report=runIntegrityChecks(db);
  if(!report.ok) throw new Error('Tenant seed integrity: '+report.checks.filter(c=>!c.passed).map(c=>c.id).join(','));
}

function report(db) {
  console.table(Object.fromEntries(['users','territories','customers','return_product_presets','daily_rounds'].map(t=>[t,db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n])));
  console.table(db.prepare(`SELECT t.name,r.allocated_ml,r.total_undelivered_ml,r.extra_sales_ml,r.expected_return_ml,r.actual_return_ml,r.difference_ml FROM daily_rounds r JOIN territories t ON t.id=r.territory_id WHERE delivery_date='2026-12-06' AND r.booth_id=(SELECT MIN(id) FROM booths) ORDER BY t.id`).all());
  console.table(db.prepare(`SELECT COUNT(CASE WHEN e.absence_type='full' THEN 1 END) AS full_days, SUM(CASE WHEN e.absence_type='full' THEN e.undelivered_ml ELSE 0 END) AS full_ml, SUM(CASE WHEN e.absence_type='partial' THEN e.undelivered_ml ELSE 0 END) AS partial_ml, COUNT(DISTINCT e.customer_id) AS customers FROM daily_customer_entries e JOIN daily_rounds r ON r.id=e.daily_round_id WHERE r.delivery_date BETWEEN '2026-11-01' AND '2026-11-30' AND r.status='submitted' AND r.booth_id=(SELECT MIN(id) FROM booths)`).all());
}

function main() {
  // Deliberately stricter than the blueprint: no --force-demo or destructive reset.
  if (process.env.NODE_ENV==='production' || !process.env.DB_PATH || !/(?:^|[-_.])(?:dev|demo)(?:[-_.]|$)/i.test(path.basename(config.dbPath))) throw new Error('Seed refused: set DB_PATH to an explicit dev/demo filename, never production.');
  if (existsSync(config.dbPath) && lstatSync(config.dbPath).isSymbolicLink()) throw new Error('Seed refused: symbolic-link database path.');
  const db=openDatabase();
  try {
    // Refuse before migration when existing application data is present.
    const present = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
    if([...tables,'workspaces','booths'].some(t=>present.includes(t)&&db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get())) throw new Error('Seed refused: database already contains application data. Nothing erased. Choose a fresh dev database for another fixture.');
    runMigrations(db,{allowTenantMigration:true});
    withTransaction(db,()=>{
      if([...tables,'workspaces','booths','return_product_presets'].some(t=>db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get())) throw new Error('Seed refused: database no longer empty.');
      seedTenantDemo(db);
    });
    console.log('Development fixture created. Passwords disabled until STEP-011.');
    report(db);
  } finally {db.close();}
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { main(); } catch(error) { console.error(error.message); process.exitCode=1; }
}
