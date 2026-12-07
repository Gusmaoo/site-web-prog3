// Consulta de alunos por professores e coordenação.
const express = require('express');
const { get, query } = require('../db/database');
const { only, fail, frequencias } = require('./comum');
const router = express.Router();

router.get('/', only('professor', 'coordenador'), (req, res) => {
  res.json(query("SELECT id,nome,matricula,email,curso,turma FROM usuarios WHERE tipo='aluno' ORDER BY nome"));
});

router.get('/:id/resumo', only('professor', 'coordenador'), (req, res) => {
  const aluno = get("SELECT id,nome,matricula,email,curso,turma FROM usuarios WHERE id=? AND tipo='aluno'", [req.params.id]);
  if (!aluno) fail(404, 'Aluno não encontrado.');
  const notas = query('SELECT id,disciplina,etapa,nota FROM notas WHERE aluno_id=? ORDER BY disciplina,etapa', [aluno.id]);
  res.json({ aluno, notas, faltas: frequencias(aluno.id) });
});

module.exports = router;
