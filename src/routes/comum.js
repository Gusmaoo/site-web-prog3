// Autenticação, validações e regras compartilhadas pelas rotas.
const { get, query, run } = require('../db/database');
const auth = require('./auth');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const ROTULOS = { aluno: 'alunos', professor: 'professores', coordenador: 'a coordenação' };

// Uso: router.get('/x', only('professor', 'coordenador'), handler)
const only = (...tipos) => (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  const id = token && auth.sessions.get(token);
  const user = id ? get('SELECT * FROM usuarios WHERE id=?', [id]) : null;
  if (!user) fail(401, 'Não autenticado.');
  if (tipos.length && !tipos.includes(user.tipo)) fail(403, `Acesso permitido apenas para ${tipos.map(t => ROTULOS[t]).join(' e ')}.`);
  req.user = user;
  req.token = token;
  next();
};

const text = value => (typeof value === 'string' ? value.trim() : '');

const dataValida = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

function hoje() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const dataBR = iso => iso.split('-').reverse().join('/');

function lerTotalAulas(valor) {
  const total = Number(valor);
  if (!Number.isInteger(total) || total < 1 || total > 2000) fail(400, 'Informe a quantidade de aulas totais no ano.');
  return total;
}

function notificar(usuarioId, titulo, mensagem) {
  run('INSERT INTO notificacoes (usuario_id,titulo,mensagem) VALUES (?,?,?)', [usuarioId, titulo, mensagem]);
}

function notificarTodos(tipo, titulo, mensagem) {
  run('INSERT INTO notificacoes (usuario_id,titulo,mensagem) SELECT id,?,? FROM usuarios WHERE tipo=?', [titulo, mensagem, tipo]);
}

// "3º b", "3 B" e "3B" são a mesma turma.
const nomeTurma = turma => String(turma || '').toUpperCase().replace(/[\sº°ª.-]/g, '') || 'SEM TURMA';

const percentual = (total, faltas) => (total ? Math.max(0, Math.round(((total - faltas) / total) * 100)) : 100);

// Frequência por disciplina, descontando as faltas com abono aprovado pela coordenação.
function frequencias(alunoId) {
  return query(`SELECT f.id,f.disciplina,f.total_aulas,f.faltas,
      COALESCE((SELECT SUM(a.quantidade) FROM abonos a
        WHERE a.aluno_id=f.aluno_id AND a.disciplina=f.disciplina AND a.status='aprovado'),0) AS abonadas
    FROM faltas f WHERE f.aluno_id=? ORDER BY f.disciplina`, [alunoId]).map(f => {
    const abonadas = Math.min(f.abonadas, f.faltas);
    const historico = query(`SELECT data,quantidade,observacao,observacao_geral FROM chamadas WHERE aluno_id=? AND disciplina=?
      AND (quantidade>0 OR observacao IS NOT NULL OR observacao_geral IS NOT NULL) ORDER BY data DESC`, [alunoId, f.disciplina]);
    return { ...f, abonadas, historico, percentual: percentual(f.total_aulas, f.faltas - abonadas) };
  });
}

module.exports = { fail, only, text, dataValida, hoje, dataBR, lerTotalAulas, notificar, notificarTodos, frequencias, percentual, nomeTurma };
