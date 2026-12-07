const express = require('express');
const crypto = require('crypto');
const { get, query, run } = require('../db/database');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');

const router = express.Router();
const sessions = new Map();
router.sessions = sessions;
module.exports = router;
const { fail, text, lerTotalAulas, notificar, notificarTodos } = require('./comum');

function normalizeEmail(email) { return String(email || '').trim().toLowerCase(); }
function makeToken() { return crypto.randomBytes(32).toString('hex'); }
function publicUser(user) {
  if (!user) return null;
  const { senha, ...safe } = user;
  return safe;
}

router.post('/login', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const senha = String(req.body.senha || '');
  const tipo = String(req.body.tipo || '').toLowerCase();

  if (!email || !senha || !['aluno', 'professor', 'coordenador'].includes(tipo)) {
    return res.status(400).json({ erro: 'Informe o e-mail e o tipo de acesso.' });
  }

  const user = get('SELECT * FROM usuarios WHERE lower(email) = ? AND tipo = ?', [email, tipo]);
  if (!user || !bcrypt.compareSync(senha, user.senha)) {
    return res.status(401).json({
      erro: 'E-mail ou senha inválidos.'
    });
  }

  const token = makeToken();
  sessions.set(token, user.id);
  res.json({ token, usuario: publicUser(user) });
});



function cadastrar(tipo, body) {
  const nome = text(body.nome);
  const matricula = text(body.matricula);
  const email = normalizeEmail(body.email);
  const senha = String(body.senha || '');

  if (!nome || !matricula || !email || !senha) fail(400, 'Preencha nome, matrícula, e-mail e senha.');
  if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Informe um e-mail válido.');
  if (senha.length < 6) fail(400, 'A senha deve ter pelo menos 6 caracteres.');
  if (senha !== String(body.confirmarSenha || '')) fail(400, 'As senhas não conferem.');

  const disciplina = tipo === 'professor' ? text(body.disciplina) : '';
  if (tipo === 'professor' && !disciplina) fail(400, 'Informe a disciplina.');
  const totalAulas = tipo === 'professor' ? lerTotalAulas(body.total_aulas) : null;

  if (get('SELECT id FROM usuarios WHERE lower(email)=?', [email])) fail(409, 'Este e-mail já está cadastrado.');
  if (get('SELECT id FROM usuarios WHERE matricula=?', [matricula])) fail(409, 'Esta matrícula já está cadastrada.');

  const id = run(
    `INSERT INTO usuarios(nome,matricula,email,senha,tipo,telefone,curso,turma,disciplina,total_aulas)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    [nome, matricula, email, bcrypt.hashSync(senha, 10), tipo,
      tipo === 'aluno' ? '' : text(body.telefone),
      tipo === 'aluno' ? text(body.curso) || 'Ensino Médio' : '',
      tipo === 'aluno' ? text(body.turma) : '',
      disciplina, totalAulas]
  );
  notificarTodos('coordenador', 'Nova conta criada', `${nome} (${tipo}) se cadastrou no portal.`);
  notificar(id, 'Conta criada', `Boas-vindas ao Portal Escolar, ${nome}!`);
  return publicUser(get('SELECT * FROM usuarios WHERE id=?', [id]));
}

for (const tipo of ['aluno', 'professor', 'coordenador']) {
  router.post(`/cadastro-${tipo}`, (req, res) => res.status(201).json({ usuario: cadastrar(tipo, req.body) }));
}

router.post('/esqueci-senha', async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const user = get("SELECT * FROM usuarios WHERE lower(email)=? AND tipo='professor'", [email]);
  if (!user) return res.json({ mensagem: 'Se o e-mail docente estiver cadastrado, as instruções de recuperação serão enviadas.' });
  const raw = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  run('DELETE FROM recuperacao_senha WHERE usuario_id=?', [user.id]);
  run('INSERT INTO recuperacao_senha(usuario_id,token_hash,expira_em) VALUES(?,?,?)', [user.id, hash, Date.now() + 30*60*1000]);
  const base = process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`;
  const link = `${base}/?reset=${raw}`;
  const smtpConfigured = process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS;
  if (smtpConfigured) {
    const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: String(process.env.SMTP_SECURE || 'false') === 'true', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
    try { await transporter.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: user.email, subject: 'Recuperação de senha — Portal Escolar', text: `Olá, ${user.nome}. Acesse este link para criar uma nova senha: ${link}. O link expira em 30 minutos.` }); } catch (e) { console.error('Falha ao enviar recuperação:', e); return res.status(500).json({ erro: 'Não foi possível enviar o e-mail de recuperação.' }); }
  } else {
    console.log(`\n[RECUPERAÇÃO - SMTP não configurado] ${user.email}: ${link}\n`);
  }
  res.json({ mensagem: 'Se o e-mail docente estiver cadastrado, as instruções de recuperação serão enviadas.', ...(smtpConfigured ? {} : { modoDemo: true, link }) });
});

router.post('/redefinir-senha', (req, res) => {
  const raw = String(req.body.token || '');
  const senha = String(req.body.senha || '');
  if (!raw || senha.length < 6) return res.status(400).json({ erro: 'Informe um token válido e uma senha com pelo menos 6 caracteres.' });
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const rec = get('SELECT * FROM recuperacao_senha WHERE token_hash=? AND expira_em>?', [hash, Date.now()]);
  if (!rec) return res.status(400).json({ erro: 'Link de recuperação inválido ou expirado.' });
  run('UPDATE usuarios SET senha=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=?', [bcrypt.hashSync(senha, 10), rec.usuario_id]);
  run('DELETE FROM recuperacao_senha WHERE id=?', [rec.id]);
  res.json({ mensagem: 'Senha redefinida com sucesso.' });
});

router.get('/me', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  const id = token && sessions.get(token);
  if (!id) return res.status(401).json({ erro: 'Não autenticado.' });
  res.json({ usuario: publicUser(get('SELECT * FROM usuarios WHERE id = ?', [id])) });
});

router.post('/logout', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (token) sessions.delete(token);
  res.json({ ok: true });
});
