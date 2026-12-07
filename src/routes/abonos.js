// Abono de faltas (aluno) e área da coordenação.
const express = require('express');
const { get, query, run } = require('../db/database');
const { only, fail, text, dataValida, hoje, notificar, notificarTodos, frequencias, nomeTurma } = require('./comum');
const router = express.Router();

const CAMPOS = `a.id,a.disciplina,a.data_falta,COALESCE(a.data_falta_fim,a.data_falta) AS data_falta_fim,
  a.quantidade,a.motivo,a.status,a.resposta,a.criado_em,a.avaliado_em,(a.foto IS NOT NULL) AS tem_foto`;

function lerFoto(valor) {
  const bruto = text(valor);
  if (!bruto) return { foto: null, tipo: null };
  const m = bruto.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail(400, 'Envie a foto em JPG, PNG ou WEBP.');
  const foto = Buffer.from(m[2], 'base64');
  if (foto.length > 5 * 1024 * 1024) fail(413, 'A foto é muito grande (máximo 5 MB).');
  return { foto, tipo: m[1] };
}

router.get('/abonos', only('aluno'), (req, res) => {
  res.json(query(`SELECT ${CAMPOS} FROM abonos a WHERE a.aluno_id=? ORDER BY a.id DESC`, [req.user.id]));
});

router.post('/abonos', only('aluno'), (req, res) => {
  const disciplina = text(req.body.disciplina);
  const inicio = text(req.body.data_falta);
  const fim = text(req.body.data_falta_fim) || inicio;
  const quantidade = Number(req.body.quantidade ?? 1);
  const motivo = text(req.body.motivo);

  if (!disciplina) fail(400, 'Escolha a disciplina.');
  if (!dataValida(inicio)) fail(400, 'Informe a data da falta.');
  if (!dataValida(fim)) fail(400, 'Informe o último dia da falta.');
  if (fim < inicio) fail(400, 'O último dia não pode ser antes do primeiro.');
  if (fim > hoje()) fail(400, 'A data da falta não pode ser no futuro.');
  if ((Date.parse(fim) - Date.parse(inicio)) / 86400000 >= 60) fail(400, 'O período máximo de um pedido é de 60 dias.');
  if (!Number.isInteger(quantidade) || quantidade < 1) fail(400, 'Informe quantas faltas deseja abonar.');
  if (!motivo) fail(400, 'Descreva o motivo da falta.');

  const freq = get('SELECT faltas FROM faltas WHERE aluno_id=? AND disciplina=?', [req.user.id, disciplina]);
  if (!freq) fail(400, 'Não há frequência lançada nesta disciplina.');
  const { usadas } = get(`SELECT COALESCE(SUM(quantidade),0) AS usadas FROM abonos
    WHERE aluno_id=? AND disciplina=? AND status IN ('pendente','aprovado')`, [req.user.id, disciplina]);
  const disponiveis = Math.max(0, freq.faltas - usadas);
  if (quantidade > disponiveis) {
    fail(400, disponiveis === 0
      ? 'Todas as faltas desta disciplina já foram abonadas ou estão em análise.'
      : `Você pode solicitar no máximo ${disponiveis} falta(s) nesta disciplina.`);
  }

  const { foto, tipo } = lerFoto(req.body.foto_base64);
  const id = run(`INSERT INTO abonos (aluno_id,disciplina,data_falta,data_falta_fim,quantidade,motivo,foto,foto_tipo)
    VALUES (?,?,?,?,?,?,?,?)`, [req.user.id, disciplina, inicio, fim === inicio ? null : fim, quantidade, motivo.slice(0, 500), foto, tipo]);
  notificarTodos('coordenador', 'Novo pedido de abono', `${req.user.nome} pediu abono em ${disciplina}.`);
  res.status(201).json({ id });
});

// Uma chamada = data + disciplina + turma.
function agruparChamadas(linhas) {
  const grupos = new Map();
  for (const { data, disciplina, turma, professor, observacao_geral, ...aluno } of linhas) {
    const t = nomeTurma(turma);
    const chave = [data, disciplina, t].join('|');
    if (!grupos.has(chave)) grupos.set(chave, { chave, data, disciplina, turma: t, professor, observacao_geral, alunos: [] });
    grupos.get(chave).alunos.push(aluno);
  }
  return [...grupos.values()];
}

// Chamadas feitas: o professor vê as suas, a coordenação vê todas.
router.get('/chamadas', only('professor', 'coordenador'), (req, res) => {
  const dono = req.user.tipo === 'professor' ? req.user.id : null;
  res.json(agruparChamadas(query(`SELECT c.data,c.disciplina,u.turma,p.nome AS professor,c.observacao_geral,
      u.id,u.nome,c.quantidade,c.observacao
    FROM chamadas c JOIN usuarios u ON u.id=c.aluno_id LEFT JOIN usuarios p ON p.id=c.professor_id
    WHERE (? IS NULL OR c.professor_id=?) ORDER BY c.data DESC,c.disciplina,u.nome`, [dono, dono])));
});

router.get('/coordenacao/aulas', only('coordenador'), (req, res) => {
  const rows = query(`SELECT d.id,d.data,d.hora_inicio,d.hora_fim,d.local,p.nome AS professor,p.disciplina,
      a.assunto,u.nome AS aluno,u.matricula
    FROM disponibilidades d JOIN usuarios p ON p.id=d.professor_id
    LEFT JOIN agendamentos a ON a.disponibilidade_id=d.id AND a.status='agendado'
    LEFT JOIN usuarios u ON u.id=a.aluno_id
    ORDER BY d.data DESC,d.hora_inicio DESC`);
  res.json(rows.map(r => ({ ...r, situacao: r.aluno ? 'Reservada' : 'Disponível' })));
});

router.get('/coordenacao/abonos', only('coordenador'), (req, res) => {
  const status = ['pendente', 'aprovado', 'recusado'].includes(req.query.status) ? req.query.status : null;
  res.json(query(`SELECT ${CAMPOS},u.nome AS aluno,u.matricula,u.turma FROM abonos a JOIN usuarios u ON u.id=a.aluno_id
    WHERE (? IS NULL OR a.status=?) ORDER BY (a.status='pendente') DESC,a.id DESC`, [status, status]));
});

router.get('/coordenacao/abonos/:id', only('coordenador'), (req, res) => {
  const abono = get(`SELECT ${CAMPOS},a.aluno_id,a.foto,a.foto_tipo,u.nome AS aluno,u.matricula,u.turma
    FROM abonos a JOIN usuarios u ON u.id=a.aluno_id WHERE a.id=?`, [req.params.id]);
  if (!abono) fail(404, 'Solicitação não encontrada.');
  const { foto, foto_tipo, ...resto } = abono;
  res.json({
    ...resto,
    // O que o professor registrou nos dias pedidos.
    chamadas: query(`SELECT data,quantidade,observacao,observacao_geral FROM chamadas
      WHERE aluno_id=? AND disciplina=? AND data BETWEEN ? AND ? ORDER BY data`,
      [abono.aluno_id, abono.disciplina, abono.data_falta, abono.data_falta_fim]),
    frequencia: frequencias(abono.aluno_id).find(f => f.disciplina === abono.disciplina) || null,
    foto: foto ? `data:${foto_tipo};base64,${Buffer.from(foto).toString('base64')}` : null
  });
});

router.post('/coordenacao/abonos/:id/avaliar', only('coordenador'), (req, res) => {
  const status = text(req.body.status);
  const resposta = text(req.body.resposta).slice(0, 500) || null;
  if (!['aprovado', 'recusado'].includes(status)) fail(400, 'Escolha aprovar ou recusar.');
  if (status === 'recusado' && !resposta) fail(400, 'Informe o motivo da recusa para o aluno.');

  const abono = get('SELECT id,aluno_id,disciplina,quantidade,status FROM abonos WHERE id=?', [req.params.id]);
  if (!abono) fail(404, 'Solicitação não encontrada.');
  if (abono.status !== 'pendente') fail(409, 'Esta solicitação já foi avaliada.');
  if (status === 'aprovado') {
    const freq = get('SELECT faltas FROM faltas WHERE aluno_id=? AND disciplina=?', [abono.aluno_id, abono.disciplina]);
    const { aprovadas } = get(`SELECT COALESCE(SUM(quantidade),0) AS aprovadas FROM abonos
      WHERE aluno_id=? AND disciplina=? AND status='aprovado'`, [abono.aluno_id, abono.disciplina]);
    if (!freq || aprovadas + abono.quantidade > freq.faltas) fail(409, 'O abono ultrapassa as faltas lançadas para o aluno nesta disciplina.');
  }
  run('UPDATE abonos SET status=?,resposta=?,coordenador_id=?,avaliado_em=CURRENT_TIMESTAMP WHERE id=?', [status, resposta, req.user.id, abono.id]);
  notificar(abono.aluno_id, `Abono ${status}`, `Seu pedido de abono em ${abono.disciplina} foi ${status}.${resposta ? ` ${resposta}` : ''}`);
  res.json({ ok: true });
});

module.exports = router;
