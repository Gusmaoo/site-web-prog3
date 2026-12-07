// =====================================================================
// Ponto único de acesso ao banco de dados do Portal Escolar.
//
// src/db/
//   database.js        -> conexão, migrações e funções query/get/run (este arquivo)
//   schema-sqlite.sql  -> tabelas do banco usado pelo servidor (SQLite)
//   schema-mysql.sql   -> as mesmas tabelas para MySQL
//   seed.js            -> dados de demonstração   (npm run seed)
//   reset.js           -> apaga o banco local     (npm run reset)
//
// Todas as rotas devem acessar o banco somente por este módulo.
// =====================================================================
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const ROOT_DIR = path.join(__dirname, '../..');
const DB_FILE = path.resolve(ROOT_DIR, process.env.DB_FILE || 'data/escola.sqlite');
const SCHEMA_FILE = path.join(__dirname, 'schema-sqlite.sql');

let db;

async function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const SQL = await initSqlJs({ locateFile: file => path.join(path.dirname(require.resolve('sql.js')), file) });
  db = fs.existsSync(DB_FILE) ? new SQL.Database(fs.readFileSync(DB_FILE)) : new SQL.Database();
  db.run(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  migrar();
  save();
  return db;
}

// Atualiza bancos criados por versões anteriores do sistema.
// Toda nova alteração de estrutura em banco existente deve entrar aqui.
function migrar() {
  const colunasUsuarios = query('PRAGMA table_info(usuarios)');
  if (!colunasUsuarios.some(c => c.name === 'disciplina')) {
    db.run("ALTER TABLE usuarios ADD COLUMN disciplina TEXT DEFAULT ''");
  }
  if (!colunasUsuarios.some(c => c.name === 'total_aulas')) db.run('ALTER TABLE usuarios ADD COLUMN total_aulas INTEGER');
  if (!colunasUsuarios.some(c => c.name === 'foto')) db.run('ALTER TABLE usuarios ADD COLUMN foto TEXT');
  migrarTiposDeUsuario();
  if (!query('PRAGMA table_info(chamadas)').some(c => c.name === 'observacao_geral')) db.run('ALTER TABLE chamadas ADD COLUMN observacao_geral TEXT');
  // E-mails de usuários criados antes da tabela emails_cadastrados.
  db.run(`INSERT OR IGNORE INTO emails_cadastrados(email, usuario_id, nome, tipo, cadastrado_em)
    SELECT lower(email), id, nome, tipo, criado_em FROM usuarios`);
}

// Bancos anteriores ao perfil "coordenador" têm um CHECK que o SQLite não altera:
// a tabela é recriada com os mesmos dados.
function migrarTiposDeUsuario() {
  const { sql } = get("SELECT sql FROM sqlite_master WHERE type='table' AND name='usuarios'");
  if (sql.includes("'coordenador'")) return;
  const novoSql = sql.replace("'professor',", "'professor','coordenador',").replace(/CREATE TABLE\s+"?usuarios"?/, 'CREATE TABLE usuarios_novo');
  db.run('PRAGMA foreign_keys = OFF');
  db.run(`BEGIN; ${novoSql}; INSERT INTO usuarios_novo SELECT * FROM usuarios;
    DROP TABLE usuarios; ALTER TABLE usuarios_novo RENAME TO usuarios; COMMIT;`);
  db.run(fs.readFileSync(SCHEMA_FILE, 'utf8')); // recria os triggers apagados junto com a tabela
}

// db.export() encerra a transação em andamento, então nada é gravado dentro dela.
let emTransacao = false;
function transaction(fn) {
  db.run('BEGIN');
  emTransacao = true;
  try {
    fn();
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  } finally {
    emTransacao = false;
  }
  save();
}

function save() {
  if (!db || emTransacao) return;
  fs.writeFileSync(DB_FILE, Buffer.from(db.export()));
}

function query(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  return query(sql, params)[0] || null;
}

function run(sql, params = []) {
  db.run(sql, params);
  const id = get('SELECT last_insert_rowid() AS id').id;
  save();
  return id;
}

function resetDb() {
  if (db) { db.close(); db = null; }
  if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
}

module.exports = { getDb, query, get, run, transaction, save, resetDb, DB_FILE };
