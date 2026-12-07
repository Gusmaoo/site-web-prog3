const express = require('express');
const { query } = require('../db/database');
const { only } = require('./comum');
const router = express.Router();

router.get('/', only('aluno'), (req, res) => {
  res.json(query('SELECT id,disciplina,etapa,nota FROM notas WHERE aluno_id=? ORDER BY disciplina,etapa', [req.user.id]));
});

module.exports = router;
