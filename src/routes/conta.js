// Configurações da conta e notificações do usuário logado.
const express = require('express');
const bcrypt = require('bcryptjs');
const { get, query, run } = require('../db/database');
const auth = require('./auth');
const { only, fail, text, lerTotalAulas } = require('./comum');
const router = express.Router();

// Só altera os campos enviados.
router.post('/conta', only(), (req, res) => {
  const u = req.user;
  const body = req.body;
  const novo = {};

  if (body.nome !== undefined) {
    novo.nome = text(body.nome);
    if (!novo.nome) fail(400, 'Informe o nome.');
  }
  if (body.telefone !== undefined) novo.telefone = text(body.telefone);
  if (body.foto !== undefined) {
    novo.foto = String(body.foto);
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(novo.foto)) fail(400, 'Foto inválida.');
    if (novo.foto.length > 500000) fail(413, 'A foto é muito grande.');
  }
  if (body.senha !== undefined) {
    if (!bcrypt.compareSync(String(body.senhaAtual || ''), u.senha)) fail(400, 'A senha atual está incorreta.');
    if (String(body.senha).length < 6) fail(400, 'A senha deve ter pelo menos 6 caracteres.');
    if (body.senha !== body.confirmarSenha) fail(400, 'As senhas não conferem.');
    novo.senha = bcrypt.hashSync(String(body.senha), 10);
  }
  if (body.total_aulas !== undefined) {
    if (u.tipo !== 'professor') fail(403, 'Apenas professores informam o total de aulas.');
    novo.total_aulas = lerTotalAulas(body.total_aulas);
    const { maior } = get('SELECT MAX(faltas) AS maior FROM faltas WHERE disciplina=?', [u.disciplina]);
    if (novo.total_aulas < maior) fail(400, `Há aluno com ${maior} faltas; o total não pode ser menor.`);
  }

  const campos = Object.keys(novo); // nomes fixos definidos acima, nunca vindos do cliente
  if (campos.length) {
    run(`UPDATE usuarios SET ${campos.map(c => `${c}=?`).join(',')}, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`, [...Object.values(novo), u.id]);
  }
  if (novo.total_aulas) run('UPDATE faltas SET total_aulas=? WHERE disciplina=?', [novo.total_aulas, u.disciplina]);
  if (novo.senha) {
    for (const [token, id] of auth.sessions) if (id === u.id && token !== req.token) auth.sessions.delete(token);
  }
  const { senha, ...usuario } = get('SELECT * FROM usuarios WHERE id=?', [u.id]);
  res.json({ usuario });
});

router.get('/notificacoes', only(), (req, res) => {
  res.json(query('SELECT id,titulo,mensagem,lida,criado_em FROM notificacoes WHERE usuario_id=? ORDER BY id DESC LIMIT 50', [req.user.id]));
});

// "ate" evita marcar como lida uma notificação que a página ainda não recebeu.
router.post('/notificacoes/lidas', only(), (req, res) => {
  run('UPDATE notificacoes SET lida=1 WHERE usuario_id=? AND id<=?', [req.user.id, Number(req.body.ate) || 0]);
  res.json({ ok: true });
});

module.exports = router;
