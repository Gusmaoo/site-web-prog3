-- =====================================================================
-- Portal Escolar Acadêmico — schema SQLite (banco usado pelo servidor)
--
-- Executado automaticamente por src/db/database.js a cada inicialização.
-- Equivalente ao schema-mysql.sql: mantenha os dois com as mesmas tabelas.
-- Alterações em bancos já existentes (ALTER TABLE) ficam em migrar(),
-- dentro de database.js.
-- =====================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  matricula TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  senha TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'aluno' CHECK (tipo IN ('aluno','professor','coordenador','admin')),
  telefone TEXT DEFAULT '',
  curso TEXT DEFAULT 'Ensino Médio',
  turma TEXT DEFAULT '',
  disciplina TEXT DEFAULT '',
  total_aulas INTEGER,
  foto TEXT,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  disciplina TEXT NOT NULL,
  etapa TEXT NOT NULL,
  nota REAL NOT NULL CHECK (nota >= 0 AND nota <= 10),
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  UNIQUE (aluno_id, disciplina, etapa)
);

CREATE TABLE IF NOT EXISTS faltas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  disciplina TEXT NOT NULL,
  total_aulas INTEGER NOT NULL CHECK (total_aulas > 0),
  faltas INTEGER NOT NULL DEFAULT 0 CHECK (faltas >= 0 AND faltas <= total_aulas),
  FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  UNIQUE (aluno_id, disciplina)
);

CREATE TABLE IF NOT EXISTS disponibilidades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  professor_id INTEGER NOT NULL,
  data TEXT NOT NULL,
  hora_inicio TEXT NOT NULL,
  hora_fim TEXT NOT NULL,
  local TEXT NOT NULL DEFAULT 'Sala de Atendimento',
  status TEXT NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel','indisponivel')),
  FOREIGN KEY (professor_id) REFERENCES usuarios(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS agendamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  disponibilidade_id INTEGER NOT NULL,
  assunto TEXT NOT NULL,
  observacao TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'agendado' CHECK (status IN ('agendado','cancelado','realizado')),
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  FOREIGN KEY (disponibilidade_id) REFERENCES disponibilidades(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notas_aluno ON notas(aluno_id);
CREATE INDEX IF NOT EXISTS idx_faltas_aluno ON faltas(aluno_id);
CREATE INDEX IF NOT EXISTS idx_disp_data ON disponibilidades(data);
CREATE INDEX IF NOT EXISTS idx_ag_aluno ON agendamentos(aluno_id);

CREATE TABLE IF NOT EXISTS recuperacao_senha (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expira_em INTEGER NOT NULL,
  criado_em INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);

-- Registro de todos os e-mails cadastrados no sistema.
-- Preenchido automaticamente pelos triggers abaixo sempre que um usuário é criado ou altera o e-mail.
CREATE TABLE IF NOT EXISTS emails_cadastrados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  usuario_id INTEGER,
  nome TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'aluno',
  cadastrado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_emails_tipo ON emails_cadastrados(tipo);

CREATE TRIGGER IF NOT EXISTS trg_usuarios_email_insert
AFTER INSERT ON usuarios
BEGIN
  INSERT OR IGNORE INTO emails_cadastrados(email, usuario_id, nome, tipo)
  VALUES (lower(NEW.email), NEW.id, NEW.nome, NEW.tipo);
END;

CREATE TRIGGER IF NOT EXISTS trg_usuarios_email_update
AFTER UPDATE OF email, nome, tipo ON usuarios
BEGIN
  INSERT OR IGNORE INTO emails_cadastrados(email, usuario_id, nome, tipo)
  VALUES (lower(NEW.email), NEW.id, NEW.nome, NEW.tipo);
  UPDATE emails_cadastrados SET nome = NEW.nome, tipo = NEW.tipo
  WHERE lower(email) = lower(NEW.email);
END;

-- Pedidos de abono de falta enviados pelo aluno e avaliados pela coordenação.
CREATE TABLE IF NOT EXISTS abonos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  aluno_id INTEGER NOT NULL,
  disciplina TEXT NOT NULL,
  data_falta TEXT NOT NULL,
  data_falta_fim TEXT,
  quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade >= 1),
  motivo TEXT NOT NULL,
  foto BLOB,
  foto_tipo TEXT,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','aprovado','recusado')),
  resposta TEXT,
  coordenador_id INTEGER,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  avaliado_em TEXT,
  FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  FOREIGN KEY (coordenador_id) REFERENCES usuarios(id) ON DELETE SET NULL
);

-- Faltas lançadas na chamada, por dia. O total acumulado continua em faltas.
CREATE TABLE IF NOT EXISTS chamadas (
  aluno_id INTEGER NOT NULL,
  professor_id INTEGER,
  disciplina TEXT NOT NULL,
  data TEXT NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade >= 0),
  observacao TEXT,
  observacao_geral TEXT,
  PRIMARY KEY (aluno_id, disciplina, data),
  FOREIGN KEY (aluno_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  FOREIGN KEY (professor_id) REFERENCES usuarios(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS notificacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  titulo TEXT NOT NULL,
  mensagem TEXT NOT NULL,
  lida INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notif_usuario ON notificacoes(usuario_id);
