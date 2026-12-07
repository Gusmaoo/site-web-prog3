require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { getDb, query } = require('./src/db/database');
const seed = require('./src/db/seed');
const auth = require('./src/routes/auth');
const { only, frequencias, percentual } = require('./src/routes/comum');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(cors());
// Limite maior por causa da foto do comprovante de abono (enviada em base64).
app.use(express.json({limit:'8mb'}));
app.use(express.static(path.join(__dirname,'public')));

app.get('/api/health',(req,res)=>res.json({ok:true,projeto:'Portal Escolar Acadêmico'}));
app.use('/api/auth',auth);
app.use('/api/notas',require('./src/routes/notas'));
app.use('/api/faltas',require('./src/routes/faltas'));
app.use('/api/agendamento',require('./src/routes/agendamento'));
app.use('/api/alunos',require('./src/routes/alunos'));
app.use('/api/professor',require('./src/routes/professor'));
app.use('/api/emails',require('./src/routes/emails'));
app.use('/api',require('./src/routes/conta'));
app.use('/api',require('./src/routes/abonos'));

app.get('/api/dashboard',only(),(req,res)=>{
  const {id,tipo}=req.user;
  const total=(sql,params)=>query(sql,params)[0].total;
  if(tipo==='coordenador') return res.json({tipo,
    alunos:total("SELECT COUNT(*) AS total FROM usuarios WHERE tipo='aluno'"),
    professores:total("SELECT COUNT(*) AS total FROM usuarios WHERE tipo='professor'"),
    aulas:total("SELECT COUNT(*) AS total FROM agendamentos WHERE status='agendado'"),
    abonosPendentes:total("SELECT COUNT(*) AS total FROM abonos WHERE status='pendente'")});
  if(tipo==='professor') return res.json({tipo,
    alunos:total("SELECT COUNT(*) AS total FROM usuarios WHERE tipo='aluno'"),
    atendimentos:total(`SELECT COUNT(*) AS total FROM agendamentos a JOIN disponibilidades d ON d.id=a.disponibilidade_id
      WHERE d.professor_id=? AND a.status='agendado'`,[id]),
    horarios:total('SELECT COUNT(*) AS total FROM disponibilidades WHERE professor_id=?',[id])});
  const freq=frequencias(id);
  const aulas=freq.reduce((s,f)=>s+f.total_aulas,0), faltas=freq.reduce((s,f)=>s+f.faltas-f.abonadas,0);
  const media=query('SELECT ROUND(AVG(nota),1) AS media FROM notas WHERE aluno_id=?',[id])[0].media??'-';
  const agendamentos=total("SELECT COUNT(*) AS total FROM agendamentos WHERE aluno_id=? AND status='agendado'",[id]);
  res.json({tipo:'aluno',media,frequencia:percentual(aulas,faltas),faltas,agendamentos});
});

app.use((req,res)=>res.status(404).json({erro:'Rota não encontrada.'}));
app.use((err,req,res,next)=>{
  if(err.type==='entity.too.large') return res.status(413).json({erro:'Arquivo muito grande. Envie uma foto menor.'});
  if(err.status) return res.status(err.status).json({erro:err.message});
  console.error(err);
  res.status(500).json({erro:'Erro interno do servidor.'});
});

getDb().then(seed).then(()=>app.listen(PORT,()=>console.log(`\nPortal Escolar Acadêmico: http://localhost:${PORT}\nAluno: aluno@escola.com\nProfessor: professor@escola.com\nCoordenação: coordenador@escola.com\n`)))
.catch(err=>{console.error(err);process.exit(1);});
