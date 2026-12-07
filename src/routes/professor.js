const express = require('express');
const { get, query, run, transaction } = require('../db/database');
const { only, fail, text, dataValida, hoje, dataBR, notificar, notificarTodos, nomeTurma } = require('./comum');
const router = express.Router();

router.post('/notas', only('professor'), (req,res) => {
  const p = req.user;
  const aluno_id=Number(req.body.aluno_id), disciplina=String(req.body.disciplina||'').trim();
  const etapa=String(req.body.etapa||'').trim(), nota=Number(req.body.nota);
  if (!aluno_id || !disciplina || !etapa || req.body.nota === '' || !Number.isFinite(nota) || nota<0 || nota>10)
    return res.status(400).json({erro:'Preencha os dados corretamente. A nota deve estar entre 0 e 10.'});
  if (disciplina.toLocaleLowerCase('pt-BR') !== String(p.disciplina).trim().toLocaleLowerCase('pt-BR'))
    return res.status(403).json({erro:`Você só pode lançar notas da disciplina ${p.disciplina}.`});
  if (!get(`SELECT id FROM usuarios WHERE id=? AND tipo='aluno'`,[aluno_id]))
    return res.status(404).json({erro:'Aluno não encontrado.'});
  const existente=get('SELECT id FROM notas WHERE aluno_id=? AND disciplina=? AND etapa=?',[aluno_id,disciplina,etapa]);
  const aviso = `${disciplina}, ${etapa}: ${String(nota).replace('.', ',')}.`;
  if (existente) {
    run('UPDATE notas SET nota=? WHERE id=?',[nota,existente.id]);
    notificar(aluno_id, 'Nota publicada', aviso);
    return res.json(get('SELECT id,disciplina,etapa,nota FROM notas WHERE id=?',[existente.id]));
  }
  const id=run('INSERT INTO notas (aluno_id,disciplina,etapa,nota) VALUES (?,?,?,?)',[aluno_id,disciplina,etapa,nota]);
  notificar(aluno_id, 'Nota publicada', aviso);
  res.status(201).json(get('SELECT id,disciplina,etapa,nota FROM notas WHERE id=?',[id]));
});

router.get('/chamada', only('professor'), (req, res) => {
  const data = text(req.query.data);
  if (!dataValida(data)) fail(400, 'Escolha a data da chamada.');
  res.json(query(`SELECT u.id,u.nome,u.turma,COALESCE(c.quantidade,0) AS quantidade,COALESCE(c.observacao,'') AS observacao,COALESCE(c.observacao_geral,'') AS observacao_geral
    FROM usuarios u LEFT JOIN chamadas c ON c.aluno_id=u.id AND c.disciplina=? AND c.data=?
    WHERE u.tipo='aluno' ORDER BY u.nome`, [req.user.disciplina, data]).map(a => ({ ...a, turma: nomeTurma(a.turma) })));
});

// Salvar de novo a mesma data corrige a chamada: só a diferença entra no acumulado.
router.post('/chamada', only('professor'), (req, res) => {
  const { disciplina, total_aulas: total, id: professorId } = req.user;
  const data = text(req.body.data);
  const registros = req.body.registros;
  const geral = text(req.body.observacao_geral).slice(0, 300) || null;

  if (!total) fail(400, 'Informe o total de aulas em Minha conta.');
  if (!dataValida(data) || data > hoje()) fail(400, 'Escolha uma data válida (não futura).');
  if (!Array.isArray(registros) || !registros.length) fail(400, 'Nenhum aluno na chamada.');

  transaction(() => {
    for (const r of registros) {
      const alunoId = Number(r.aluno_id);
      const quantidade = Number(r.quantidade);
      const observacao = text(r.observacao).slice(0, 300) || null;
      if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade > 10) fail(400, 'Quantidade de faltas inválida.');
      if (!get("SELECT id FROM usuarios WHERE id=? AND tipo='aluno'", [alunoId])) fail(404, 'Aluno não encontrado.');

      const chave = [alunoId, disciplina, data];
      const antes = get('SELECT quantidade FROM chamadas WHERE aluno_id=? AND disciplina=? AND data=?', chave)?.quantidade || 0;
      const freq = get('SELECT faltas FROM faltas WHERE aluno_id=? AND disciplina=?', [alunoId, disciplina]);
      const faltas = Math.max(0, (freq?.faltas || 0) + quantidade - antes);
      if (faltas > total) fail(400, 'As faltas passariam do total de aulas. Ajuste o total em Minha conta.');

      // Presentes também são gravados, para a chamada aparecer no histórico.
      run(`INSERT INTO chamadas (aluno_id,professor_id,disciplina,data,quantidade,observacao,observacao_geral) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT (aluno_id,disciplina,data)
          DO UPDATE SET quantidade=excluded.quantidade,observacao=excluded.observacao,observacao_geral=excluded.observacao_geral,professor_id=excluded.professor_id`,
        [alunoId, professorId, disciplina, data, quantidade, observacao, geral]);
      run(`INSERT INTO faltas (aluno_id,disciplina,total_aulas,faltas) VALUES (?,?,?,?)
        ON CONFLICT (aluno_id,disciplina) DO UPDATE SET total_aulas=excluded.total_aulas,faltas=excluded.faltas`,
        [alunoId, disciplina, total, faltas]);
      if (quantidade !== antes) notificar(alunoId, 'Frequência atualizada', `${disciplina}, ${dataBR(data)}: ${quantidade} falta(s).`);
    }
  });
  res.json({ ok: true });
});

router.post('/disponibilidades', only('professor'), (req,res) => {
  const p=req.user;
  const {data,hora_inicio,hora_fim,local='Sala de Atendimento'}=req.body;
  if (!data || !hora_inicio || !hora_fim) return res.status(400).json({erro:'Informe data e horário.'});
  if (!dataValida(data) || data < hoje()) fail(400, 'A data do atendimento não pode estar no passado.');
  if (hora_inicio >= hora_fim) return res.status(400).json({erro:'O horário final deve ser maior que o inicial.'});
  const id=run(`INSERT INTO disponibilidades (professor_id,data,hora_inicio,hora_fim,local)
    VALUES (?,?,?,?,?)`,[p.id,data,hora_inicio,hora_fim,local]);
  const aviso = `${p.nome} (${p.disciplina}): ${dataBR(data)}, ${hora_inicio} às ${hora_fim}, ${local}.`;
  notificarTodos('aluno', 'Nova aula extra disponível', aviso);
  notificarTodos('coordenador', 'Nova aula extra criada', aviso);
  res.status(201).json(get(`SELECT d.*,u.nome AS professor FROM disponibilidades d
    JOIN usuarios u ON u.id=d.professor_id WHERE d.id=?`,[id]));
});

router.get('/meus-horarios', only('professor'), (req,res) => {
  const p=req.user;
  res.json(query(`SELECT d.id,d.data,d.hora_inicio,d.hora_fim,d.local,
    CASE WHEN EXISTS(SELECT 1 FROM agendamentos a WHERE a.disponibilidade_id=d.id AND a.status='agendado')
    THEN 'reservado' ELSE 'disponivel' END AS situacao
    FROM disponibilidades d WHERE d.professor_id=? ORDER BY d.data,d.hora_inicio`,[p.id]));
});

router.get('/agendamentos', only('professor'), (req,res) => {
  const p=req.user;
  res.json(query(`SELECT a.id,a.assunto,a.observacao,a.status,
    d.data,d.hora_inicio,d.hora_fim,d.local,u.nome AS aluno,u.matricula
    FROM agendamentos a
    JOIN disponibilidades d ON d.id=a.disponibilidade_id
    JOIN usuarios u ON u.id=a.aluno_id
    WHERE d.professor_id=? ORDER BY d.data,d.hora_inicio`,[p.id]));
});

module.exports=router;
