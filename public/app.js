const $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
let token=localStorage.getItem('portal_token'), user=null;
let role='aluno', page='dashboard', avisos=[], ultimoAviso=0, timer;

// Todo valor interpolado em h`` é escapado; apenas outro h`` entra como HTML.
class Html{constructor(s){this.s=s}toString(){return this.s}}
const esc=v=>v instanceof Html?v.s:Array.isArray(v)?v.map(esc).join(''):String(v??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const h=(partes,...valores)=>new Html(partes.reduce((s,p,i)=>s+esc(valores[i-1])+p));

const titles={
 aluno:{dashboard:'Visão geral',notas:'Minhas notas',frequencia:'Minha frequência',abono:'Abono de faltas',estudos:'Plano de estudos',agendamento:'Aula extra'},
 professor:{dashboard:'Painel docente',alunos:'Alunos',chamada:'Chamada',historico:'Chamadas feitas',lancamentos:'Lançar notas',horarios:'Horários de atendimento',agendamentos:'Aulas extras agendadas'},
 coordenador:{dashboard:'Coordenação',aulas:'Aulas dos professores',historico:'Chamadas feitas',alunos:'Notas e presenças',abonos:'Abono de faltas'}
};
Object.values(titles).forEach(t=>Object.assign(t,{notificacoes:'Notificações',conta:'Minha conta'}));
const comuns=[['notificacoes','🔔','Notificações'],['conta','⚙','Minha conta']];
const menus={
 aluno:[['dashboard','▦','Visão geral'],['notas','✓','Notas'],['frequencia','◷','Frequência'],['abono','✚','Abono de faltas'],['estudos','📚','Plano de estudos'],['agendamento','◫','Aulas extras'],...comuns],
 professor:[['dashboard','▦','Visão geral'],['alunos','👥','Alunos'],['chamada','☑','Chamada'],['historico','🗓','Chamadas feitas'],['lancamentos','✎','Notas'],['horarios','◷','Disponibilidades'],['agendamentos','◫','Aulas extras'],...comuns],
 coordenador:[['dashboard','▦','Visão geral'],['aulas','◫','Aulas'],['historico','🗓','Chamadas feitas'],['alunos','👥','Notas e presenças'],['abonos','✚','Abonos'],...comuns]
};
const AREAS={aluno:'Área discente',professor:'Área docente',coordenador:'Coordenação'};
const ROLES={
 aluno:['🎓','Acesso do aluno','discente','Cadastrar novo aluno','registerModal'],
 professor:['👨‍🏫','Acesso do professor','docente','Cadastrar novo professor','registerProfessorModal'],
 coordenador:['🗂️','Acesso da coordenação','da coordenação','Cadastrar novo coordenador','registerCoordinatorModal']
};

function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(t.timer);t.timer=setTimeout(()=>t.classList.remove('show'),3500)}
async function api(url,opts={}){
 opts.headers={'Content-Type':'application/json',Authorization:`Bearer ${token}`};
 const r=await fetch('/api'+url,opts);const d=await r.json().catch(()=>({}));
 if(!r.ok){if(r.status===401&&user)sair();throw Error(d.erro||'Não foi possível concluir a operação.')}
 return d;
}
const post=(url,body)=>api(url,{method:'POST',body:JSON.stringify(body)});
// Bloqueia o botão durante o envio (evita duplicar) e mostra o erro do servidor.
function enviar(form,fn){form.onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{await fn(Object.fromEntries(new FormData(form)),form,b)}catch(x){toast(x.message)}if(b)b.disabled=false}}

const hojeISO=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const dataBR=v=>v?v.split('-').reverse().join('/'):'';
const periodo=(a,b)=>b&&b!==a?`${dataBR(a)} a ${dataBR(b)}`:dataBR(a);
const nota=v=>v===undefined||v===null?'—':String(Number(Number(v).toFixed(2))).replace('.',',');
const normalizar=t=>String(t||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
const STATUS={pendente:['Em análise','warn'],aprovado:['Aprovado',''],recusado:['Recusado','bad']};
const selo=s=>h`<span class="badge ${STATUS[s][1]}">${STATUS[s][0]}</span>`;
const vazio=msg=>h`<div class="card empty">${msg}</div>`;
const intro=(titulo,texto)=>h`<div class="card intro"><h3>${titulo}</h3><p>${texto}</p></div>`;
const metrica=(rotulo,valor)=>h`<div class="card metric"><small>${rotulo}</small><strong>${valor}</strong></div>`;
const chips=(itens,ativo)=>h`<div class="chips">${itens.map(([v,l])=>h`<button type="button" class="secondary ${v===ativo?'active':''}" data-chip="${v}">${l}</button>`)}</div>`;
const tabela=(colunas,linhas,semDados)=>h`<div class="table-wrap"><table class="table"><thead><tr>${colunas.map(c=>h`<th>${c}</th>`)}</tr></thead><tbody>${linhas.length?linhas:h`<tr><td colspan="${colunas.length}" class="empty">${semDados}</td></tr>`}</tbody></table></div>`;

// Reduz a foto no navegador antes de enviar.
async function reduzirFoto(arquivo,lado){
 const img=await createImageBitmap(arquivo);const f=Math.min(1,lado/Math.max(img.width,img.height));
 const cv=document.createElement('canvas');cv.width=Math.round(img.width*f);cv.height=Math.round(img.height*f);
 cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);return cv.toDataURL('image/jpeg',0.7);
}

// Boletim por disciplina, com a nota de cada bimestre.
function boletim(notas){
 const g={};notas.forEach(n=>(g[n.disciplina]??=[]).push(n));
 const linha=(rotulo,v)=>h`<p class="line"><span>${rotulo}</span><b class="${v!==undefined&&v<6?'bad':''}">${nota(v)}</b></p>`;
 return Object.entries(g).map(([disc,ns])=>{
  const media=ns.reduce((s,n)=>s+Number(n.nota),0)/ns.length;
  const bimestres=[1,2,3,4].map(b=>linha(`Bimestre ${b}`,ns.find(n=>n.etapa===`${b}º Bimestre`)?.nota));
  const outras=ns.filter(n=>!/^[1-4]º Bimestre$/.test(n.etapa)).map(n=>linha(n.etapa,n.nota));
  return h`<div class="card"><div class="row"><h4>${disc}</h4><span class="muted">Média: <b class="${media<6?'bad':''}">${nota(media)}</b></span></div>${bimestres}${outras}</div>`;
 });
}
function cartaoFrequencia(f){
 const alerta=f.percentual<75;
 return h`<div class="card"><div class="row"><h4>${f.disciplina}</h4><span class="badge ${alerta?'warn':''}">${alerta?'Atenção':'Regular'}</span></div>
 <p>Aulas: ${f.total_aulas} · Faltas: ${f.faltas}${f.abonadas?` · Abonadas: ${f.abonadas}`:''}</p><strong>${f.percentual}% de presença</strong>
 <ul class="history">${f.historico.map(x=>h`<li>${dataBR(x.data)}: ${x.quantidade} falta(s)${x.observacao?` · ${x.observacao}`:''}${x.observacao_geral?h` · <b>${x.observacao_geral}</b>`:''}</li>`)}</ul></div>`;
}

function salvarUsuario(u){user=u;$('#avatar').innerHTML=u.foto?h`<img src="${u.foto}" alt="">`:h`${u.nome[0].toUpperCase()}`;$('#userName').textContent=u.nome}
function setupNav(){role=user.tipo;$('#nav').innerHTML=h`${menus[role].map(m=>h`<button class="nav" data-page="${m[0]}" title="${m[2]}">${m[1]} <span>${m[2]}</span></button>`)}`;$$('.nav').forEach(b=>b.onclick=()=>load(b.dataset.page))}
async function showApp(){
 try{salvarUsuario((await api('/auth/me')).usuario)}catch{return sair()}
 $('#auth').classList.add('hidden');$('#app').classList.remove('hidden');setupNav();$('#sideRole').textContent=AREAS[role];
 page='dashboard';await load('dashboard');await buscarAvisos();clearInterval(timer);timer=setInterval(buscarAvisos,15000);
}
function sair(){
 clearInterval(timer);localStorage.removeItem('portal_token');localStorage.removeItem('portal_user');
 token=null;user=null;avisos=[];ultimoAviso=0;role=$('#tipo').value;
 $('#content').innerHTML='';$('#auth').classList.remove('hidden');$('#app').classList.add('hidden');
}

// shortcut: consulta a cada 15s com a página aberta; para avisar com o site fechado, usar Web Push.
async function buscarAvisos(){
 try{
  const lista=await api('/notificacoes');if(!user)return;
  avisos=lista;contarAvisos();
  const novas=lista.filter(n=>!n.lida&&n.id>ultimoAviso);if(!novas.length)return;
  ultimoAviso=novas[0].id;
  toast(`${novas[0].titulo}: ${novas[0].mensagem}${novas.length>1?` (+${novas.length-1} em Notificações)`:''}`);
 }catch{} // sem conexão: tenta de novo no próximo ciclo
}
function contarAvisos(){const n=avisos.filter(a=>!a.lida).length;const el=$('.nav[data-page=notificacoes] span');if(el)el.textContent=n?`Notificações (${n})`:'Notificações'}

const telas=()=>({
 notificacoes,conta,
 ...{
  aluno:{dashboard:alunoDashboard,notas,frequencia,abono,estudos,agendamento},
  professor:{dashboard:profDashboard,alunos,chamada,historico,lancamentos,horarios,agendamentos:profAgendamentos},
  coordenador:{dashboard:coordDashboard,aulas,historico,alunos,abonos:coordAbonos}
 }[role]
});
async function load(destino){
 // Marca como lidas ao sair da tela, para o destaque continuar visível enquanto se lê.
 if(page==='notificacoes'&&destino!==page&&avisos.length){const ate=avisos[0].id;avisos=avisos.map(n=>n.id<=ate?{...n,lida:1}:n);contarAvisos();post('/notificacoes/lidas',{ate}).catch(()=>{})}
 page=destino;
 $$('.nav').forEach(b=>b.classList.toggle('active',b.dataset.page===page));$('#pageTitle').textContent=titles[role][page];
 // Cada tela desenha num elemento próprio: resposta atrasada não sobrescreve a tela atual.
 const c=document.createElement('div');c.innerHTML='<div class="empty">Carregando...</div>';$('#content').replaceChildren(c);
 try{await telas()[page](c)}catch(e){toast(e.message);c.innerHTML=vazio(e.message)}
}

async function alunoDashboard(c){
 const d=await api('/dashboard');
 c.innerHTML=h`<div class="hero"><div><small>ACOMPANHAMENTO ACADÊMICO</small><h3>Olá, ${user.nome.split(' ')[0]}!</h3><p>Consulte seus resultados e organize seus estudos.</p></div><div class="hero-number">${d.media}</div></div>
 <div class="grid">${metrica('Média geral',d.media)}${metrica('Frequência',d.frequencia+'%')}${metrica('Faltas',d.faltas)}${metrica('Aulas extras',d.agendamentos)}</div>
 <div class="notice"><b>Área discente</b><span>Notas e frequência são somente para consulta. O lançamento e a alteração dos dados ficam restritos aos professores.</span></div>
 <div class="card"><h3>Precisa recuperar pontos?</h3><p>Acesse <b>Plano de estudos</b> para identificar as disciplinas que mais precisam de atenção com base nas suas notas atuais.</p></div>`;
}
async function notas(c){
 const rows=await api('/notas');
 c.innerHTML=h`${intro('Boletim acadêmico','As notas abaixo são lançadas exclusivamente pelos professores.')}<div class="grid two-cols">${rows.length?boletim(rows):vazio('Nenhuma nota lançada.')}</div>`;
}
async function frequencia(c){
 const rows=await api('/faltas');
 c.innerHTML=h`${intro('Frequência escolar','Consulte faltas e percentual de presença. Faltas abonadas pela coordenação não contam.')}<div class="grid two-cols">${rows.length?rows.map(cartaoFrequencia):vazio('Nenhuma frequência lançada.')}</div>`;
}
async function abono(c){
 const [freq,pedidos]=await Promise.all([api('/faltas'),api('/abonos')]);
 const comFaltas=freq.filter(f=>f.faltas-f.abonadas>0), hoje=hojeISO();
 c.innerHTML=h`${intro('Abono de faltas','Envie o atestado ou outro comprovante para a coordenação analisar.')}
 <div class="card form-card"><h3>Nova solicitação</h3>${comFaltas.length?h`<form id="abonoForm"><label>Disciplina<select name="disciplina" required>${comFaltas.map(f=>h`<option value="${f.disciplina}">${f.disciplina} (${f.faltas-f.abonadas} falta(s))</option>`)}</select></label>
 <div class="two"><label>Primeiro dia da falta<input name="data_falta" type="date" max="${hoje}" required></label><label>Último dia (opcional)<input name="data_falta_fim" type="date" max="${hoje}"></label></div>
 <label>Quantidade de faltas<input name="quantidade" type="number" min="1" value="1" required></label><label>Motivo<textarea name="motivo" rows="3" maxlength="500" required placeholder="Ex.: consulta médica, atestado de 2 dias"></textarea></label>
 <label>Comprovante (foto)<input id="comprovante" type="file" accept="image/jpeg,image/png,image/webp"></label><button class="primary">Solicitar abono</button></form>`:h`<p class="muted">Você não tem faltas para abonar.</p>`}</div>
 <div class="section-title"><h3>Minhas solicitações</h3></div><div class="stack">${pedidos.length?pedidos.map(p=>h`<div class="card"><div class="row"><b>${p.disciplina}</b>${selo(p.status)}</div><p>${periodo(p.data_falta,p.data_falta_fim)} · ${p.quantidade} falta(s)</p><p>Motivo: ${p.motivo}</p><p class="muted">${p.tem_foto?'📎 Comprovante anexado':'Sem comprovante'}</p>${p.resposta?h`<p><b>Coordenação:</b> ${p.resposta}</p>`:''}</div>`):vazio('Nenhuma solicitação enviada.')}</div>`;
 const form=c.querySelector('#abonoForm');if(!form)return;
 // Sugere 1 falta por dia útil do período (o aluno pode ajustar).
 form.data_falta.onchange=form.data_falta_fim.onchange=()=>{
  const a=form.data_falta.value,b=form.data_falta_fim.value||a;if(!a||b<a)return;
  let n=0,dias=0;for(let d=new Date(a);d<=new Date(b)&&dias<60;d.setUTCDate(d.getUTCDate()+1),dias++)if(d.getUTCDay()%6)n++;
  form.quantidade.value=Math.max(1,n);
 };
 enviar(form,async campos=>{
  const arquivo=form.querySelector('#comprovante').files[0];
  if(!arquivo&&!confirm('Pedidos sem foto do atestado ou comprovante têm menos chance de aprovação. Enviar assim mesmo?'))return;
  await post('/abonos',{...campos,foto_base64:arquivo?await reduzirFoto(arquivo,1280):null});
  toast('Solicitação enviada. A coordenação vai analisar.');load('abono');
 });
}
async function estudos(c){
 const rows=await api('/notas');const by={};
 rows.forEach(r=>(by[r.disciplina]??=[]).push(Number(r.nota)));
 const data=Object.entries(by).map(([disc,ns])=>{const sum=ns.reduce((a,b)=>a+b,0);return {disc,sum,avg:sum/ns.length}}).sort((a,b)=>a.avg-b.avg);
 const items=data.map((x,i)=>h`<div class="study-item"><div class="rank">${i+1}</div><div class="study-main"><div><b>${x.disc}</b><span class="badge ${x.avg<6?'warn':''}">${i<3?'Alta':'Acompanhar'}</span></div><small>Média atual: ${x.avg.toFixed(1)} · Para atingir 24 pontos no ano, faltam aproximadamente <b>${Math.max(0,24-x.sum).toFixed(1)} pontos</b> nas etapas restantes.</small><div class="progress"><i style="width:${Math.min(100,x.avg*10)}%"></i></div></div><button class="secondary" data-study="${x.disc}">Estudar</button></div>`);
 c.innerHTML=h`<div class="hero compact"><h3>Plano de estudos</h3><p>Organizado automaticamente pelas menores médias. A meta usada é 6,0 de média anual (24 pontos em 4 etapas).</p></div><div class="card"><h3>Disciplinas que precisam de mais atenção</h3><div class="study-list">${items.length?items:vazio('Ainda não há notas suficientes para montar o plano.')}</div></div>`;
 c.querySelectorAll('[data-study]').forEach(b=>b.onclick=()=>toast(`Plano de estudo aberto para ${b.dataset.study}. Comece revisando os conteúdos e exercícios dessa disciplina.`));
}
async function agendamento(c){
 const [prof,slots,meus]=await Promise.all([api('/agendamento/professores'),api('/agendamento/disponibilidades'),api('/agendamento/meus')]);
 c.innerHTML=h`${intro('Agendar aula extra','Escolha um professor cadastrado e um horário disponível para tirar dúvidas ou reforçar uma matéria.')}
 <div class="section-title"><h3>Professores cadastrados</h3></div><div class="prof-grid">${prof.length?prof.map(p=>h`<div class="prof-card"><div class="prof-avatar">${p.nome[0]}</div><div><b>${p.nome}</b><small>${p.email}</small></div></div>`):vazio('Nenhum professor cadastrado.')}</div>
 <div class="section-title"><h3>Horários disponíveis</h3></div><div class="slot-grid">${slots.length?slots.map(s=>h`<div class="slot"><span class="slot-tag">AULA EXTRA</span><strong>${s.professor}</strong><p>${dataBR(s.data)} · ${s.hora_inicio} às ${s.hora_fim}</p><small>${s.local} · ${s.disciplina||'Disciplina não informada'}</small><button type="button" class="primary" data-slot="${s.id}">Agendar aula</button></div>`):vazio('Nenhum horário disponível no momento.')}</div>
 <div class="section-title"><h3>Meus agendamentos</h3></div>${tabela(['Data','Professor','Assunto','Status',''],meus.map(a=>h`<tr><td>${dataBR(a.data)} ${a.hora_inicio}</td><td>${a.professor}</td><td>${a.assunto}</td><td><span class="badge">${a.status}</span></td><td>${a.status==='agendado'?h`<button type="button" class="secondary danger" data-cancel="${a.id}">Cancelar</button>`:''}</td></tr>`),'Nenhuma aula extra agendada.')}
 <div id="bookingModal" class="modal hidden"><div class="modal-card"><button type="button" class="modal-close" id="closeBooking" aria-label="Fechar">×</button><h2>Agendar aula extra</h2><p id="bookingInfo"></p><form id="bookingForm"><input type="hidden" name="disponibilidade_id"><label>Matéria ou assunto<input name="assunto" required placeholder="Ex.: Dúvidas de Matemática"></label><label>Observação <textarea name="observacao" rows="3" placeholder="Opcional"></textarea></label><button class="primary full">Confirmar agendamento</button></form></div></div>`;
 const modal=c.querySelector('#bookingModal'), form=c.querySelector('#bookingForm');
 c.querySelectorAll('[data-slot]').forEach(b=>b.onclick=()=>{
  const slot=slots.find(x=>String(x.id)===b.dataset.slot);
  form.reset();form.disponibilidade_id.value=slot.id;
  c.querySelector('#bookingInfo').textContent=`${slot.professor} · ${dataBR(slot.data)} · ${slot.hora_inicio} às ${slot.hora_fim}`;
  modal.classList.remove('hidden');
 });
 c.querySelector('#closeBooking').onclick=()=>modal.classList.add('hidden');
 enviar(form,async campos=>{await post('/agendamento',campos);toast('Aula extra agendada com sucesso!');load('agendamento')});
 c.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=async()=>{if(!confirm('Cancelar esta aula extra?'))return;try{await api('/agendamento/'+b.dataset.cancel,{method:'DELETE'});toast('Agendamento cancelado.');load('agendamento')}catch(e){toast(e.message)}});
}
async function profDashboard(c){
 const d=await api('/dashboard');
 c.innerHTML=h`<div class="hero teacher"><div><small>ÁREA DOCENTE</small><h3>Olá, Prof. ${user.nome.split(' ').slice(-1)[0]}!</h3><p>Lance notas e chamada de <strong>${user.disciplina||'sua disciplina'}</strong> e gerencie seus atendimentos.</p></div><div class="hero-number">DOC</div></div>
 <div class="grid">${metrica('Alunos cadastrados',d.alunos)}${metrica('Aulas extras agendadas',d.atendimentos)}${metrica('Horários cadastrados',d.horarios)}</div>
 <div class="notice teacher-note"><b>Disciplina vinculada</b><span>Você está vinculado à disciplina <strong>${user.disciplina||'não definida'}</strong> (${user.total_aulas||'—'} aulas no ano). Notas e chamada ficam restritas a essa matéria.</span></div>`;
}
async function coordDashboard(c){
 const d=await api('/dashboard');
 c.innerHTML=h`<div class="hero teacher"><div><small>COORDENAÇÃO</small><h3>Olá, ${user.nome.split(' ')[0]}!</h3><p>Acompanhe aulas, notas, presenças e pedidos de abono.</p></div></div>
 <div class="grid">${metrica('Alunos',d.alunos)}${metrica('Professores',d.professores)}${metrica('Aulas extras agendadas',d.aulas)}${metrica('Abonos pendentes',d.abonosPendentes)}</div>
 ${d.abonosPendentes?h`<div class="card"><h3>${d.abonosPendentes} pedido(s) de abono aguardando análise</h3><button class="primary" id="analisar">Analisar agora</button></div>`:''}`;
 const b=c.querySelector('#analisar');if(b)b.onclick=()=>load('abonos');
}
const buscaAluno=(lista,termo)=>{const q=normalizar(termo);return lista.filter(a=>normalizar(a.nome).includes(q)||normalizar(a.matricula).includes(q))};
async function alunos(c){
 const rows=await api('/alunos');
 c.innerHTML=h`${intro('Alunos cadastrados','Selecione um aluno para consultar o boletim e a frequência.')}<input class="search" type="search" placeholder="Pesquisar por nome ou matrícula" aria-label="Pesquisar aluno"><div class="student-grid"></div><div id="studentDetail"></div>`;
 const lista=c.querySelector('.student-grid'), busca=c.querySelector('.search'), detalhe=c.querySelector('#studentDetail');
 const desenhar=()=>{
  const f=buscaAluno(rows,busca.value);
  lista.innerHTML=h`${f.length?f.map(a=>h`<button class="student-card" data-aluno="${a.id}"><div class="prof-avatar">${a.nome[0]}</div><div><b>${a.nome}</b><small>${a.matricula} · ${a.turma||'Sem turma'}</small><small>${a.email}</small></div><span>›</span></button>`):vazio('Nenhum aluno encontrado.')}`;
  lista.querySelectorAll('[data-aluno]').forEach(b=>b.onclick=async()=>{try{
   const d=await api(`/alunos/${b.dataset.aluno}/resumo`);
   detalhe.innerHTML=h`<div class="section-title"><h3>${d.aluno.nome}</h3></div><div class="grid two-cols">${d.notas.length?boletim(d.notas):vazio('Sem notas.')}${d.faltas.length?d.faltas.map(cartaoFrequencia):vazio('Sem frequência.')}</div>`;
   detalhe.scrollIntoView({behavior:'smooth'});
  }catch(e){toast(e.message)}});
 };
 busca.oninput=desenhar;desenhar();
}
async function chamada(c){
 let lista=[], turma='', pedido=0;
 const geral={}; // observação geral por turma
 c.innerHTML=h`${intro('Chamada',`Disciplina: ${user.disciplina}`)}<label>Data<input type="date" id="dia" value="${hojeISO()}" max="${hojeISO()}"></label><div id="turmas"></div><form class="stack"></form>`;
 const dia=c.querySelector('#dia'), form=c.querySelector('form');
 function desenhar(){
  const turmas=[...new Set(lista.map(a=>a.turma))].sort(), daTurma=lista.filter(a=>a.turma===turma);
  c.querySelector('#turmas').innerHTML=chips(turmas.map(t=>[t,t]),turma);
  c.querySelectorAll('[data-chip]').forEach(b=>b.onclick=()=>{turma=b.dataset.chip;desenhar()});
  form.innerHTML=daTurma.length?h`<label>Observação geral da aula<textarea name="geral" rows="2" maxlength="300" placeholder="Ex.: Dia de prova">${geral[turma]}</textarea></label>${daTurma.map(a=>h`<div class="card" data-id="${a.id}"><div class="row"><b class="grow">${a.nome}</b><button type="button" class="secondary step" data-passo="-1" aria-label="Remover falta de ${a.nome}">−</button><b data-qtd>${a.quantidade}</b><button type="button" class="secondary step" data-passo="1" aria-label="Adicionar falta para ${a.nome}">+</button></div><input value="${a.observacao}" maxlength="300" placeholder="Observação (opcional)" aria-label="Observação de ${a.nome}"></div>`)}<button class="primary">Salvar chamada</button>`:vazio(turmas.length?'Selecione a turma para fazer a chamada.':'Nenhum aluno cadastrado.');
  if(form.geral)form.geral.oninput=e=>geral[turma]=e.target.value;
  form.querySelectorAll('[data-id]').forEach(el=>{
   const a=lista.find(x=>String(x.id)===el.dataset.id);
   el.querySelector('input').oninput=e=>a.observacao=e.target.value;
   el.querySelectorAll('[data-passo]').forEach(b=>b.onclick=()=>{a.quantidade=Math.min(10,Math.max(0,a.quantidade+Number(b.dataset.passo)));el.querySelector('[data-qtd]').textContent=a.quantidade});
  });
 }
 async function carregar(){
  const n=++pedido;lista=[];form.innerHTML='';
  const r=await api(`/professor/chamada?data=${dia.value}`);
  if(n!==pedido)return; // ignora a resposta de uma data que já foi trocada
  lista=r;for(const t in geral)delete geral[t];
  r.forEach(x=>geral[x.turma]||=x.observacao_geral);
  desenhar();
 }
 enviar(form,async()=>{await post('/professor/chamada',{data:dia.value,observacao_geral:geral[turma],registros:lista.filter(a=>a.turma===turma).map(a=>({aluno_id:a.id,quantidade:a.quantidade,observacao:a.observacao}))});toast(`Chamada da turma ${turma} salva.`)});
 dia.onchange=()=>carregar().catch(e=>toast(e.message));
 await carregar();
}
async function historico(c){
 const todas=await api('/chamadas');
 c.innerHTML=h`${intro('Chamadas feitas','Faltas e observações registradas em cada aula.')}<input class="search" type="search" placeholder="Data, disciplina, turma, professor, aluno ou observação" aria-label="Pesquisar chamadas"><div class="stack"></div>`;
 const busca=c.querySelector('.search'), lista=c.querySelector('.stack');
 const desenhar=()=>{
  const q=normalizar(busca.value);
  const f=todas.filter(x=>normalizar([dataBR(x.data),x.disciplina,x.turma,x.professor,x.observacao_geral,...x.alunos.map(a=>a.nome)].join(' ')).includes(q));
  lista.innerHTML=h`${f.length?f.map(x=>h`<details class="card"><summary><b>${dataBR(x.data)} · ${x.disciplina} · ${x.turma}</b>${x.observacao_geral?h` · <span class="badge warn">${x.observacao_geral}</span>`:''} <span class="muted">${x.alunos.filter(a=>a.quantidade).length} com falta · ${x.professor}</span></summary>${x.alunos.map(a=>h`<p class="line"><span>${a.nome}${a.observacao?` · ${a.observacao}`:''}</span><b class="${a.quantidade?'bad':''}">${a.quantidade?`${a.quantidade} falta(s)`:'Presente'}</b></p>`)}</details>`):vazio('Nenhuma chamada encontrada.')}`;
 };
 busca.oninput=desenhar;desenhar();
}
async function lancamentos(c){
 const lista=await api('/alunos');
 c.innerHTML=h`<div class="card form-card wide"><div class="section-title"><div><h3>Lançar ou atualizar nota</h3><small>Disciplina: <strong>${user.disciplina}</strong></small></div></div><form><label>Pesquisar aluno<input type="search" id="busca" placeholder="Nome ou matrícula"></label><label>Aluno<select name="aluno_id" required></select></label><label>Etapa<select name="etapa"><option>1º Bimestre</option><option>2º Bimestre</option><option>3º Bimestre</option><option>4º Bimestre</option></select></label><label>Nota<input name="nota" type="number" min="0" max="10" step="0.01" required></label><button class="primary">Salvar nota</button></form></div>`;
 const form=c.querySelector('form'), busca=c.querySelector('#busca');
 const filtrar=()=>form.aluno_id.innerHTML=h`${buscaAluno(lista,busca.value).map(a=>h`<option value="${a.id}">${a.nome} — ${a.matricula}</option>`)}`;
 busca.oninput=filtrar;filtrar();
 enviar(form,async campos=>{await post('/professor/notas',{...campos,disciplina:user.disciplina});toast(`Nota de ${user.disciplina} salva com sucesso.`);form.nota.value=''});
}
async function horarios(c){
 const rows=await api('/professor/meus-horarios');
 c.innerHTML=h`<div class="card form-card"><h3>Abrir horário para aula extra</h3><p>Os alunos verão esses horários na área de agendamento.</p><form><label>Data<input name="data" type="date" min="${hojeISO()}" required></label><div class="two"><label>Início<input name="hora_inicio" type="time" required></label><label>Fim<input name="hora_fim" type="time" required></label></div><label>Local<input name="local" value="Sala de Atendimento"></label><button class="primary">Disponibilizar horário</button></form></div>
 <div class="section-title"><h3>Meus horários</h3></div>${tabela(['Data','Horário','Local','Situação'],rows.map(r=>h`<tr><td>${dataBR(r.data)}</td><td>${r.hora_inicio} — ${r.hora_fim}</td><td>${r.local}</td><td><span class="badge ${r.situacao==='reservado'?'warn':''}">${r.situacao}</span></td></tr>`),'Nenhum horário cadastrado.')}`;
 const form=c.querySelector('form');
 // Sugere 1 hora de duração quando o término está vazio ou ficou antes do início.
 form.hora_inicio.onchange=()=>{
  const v=form.hora_inicio.value;if(!v||form.hora_fim.value>v)return;
  const [hh,mm]=v.split(':').map(Number), t=Math.min(hh*60+mm+60,1439);
  form.hora_fim.value=[Math.floor(t/60),t%60].map(n=>String(n).padStart(2,'0')).join(':');
 };
 enviar(form,async campos=>{await post('/professor/disponibilidades',campos);toast('Horário disponibilizado!');load('horarios')});
}
async function profAgendamentos(c){
 const rows=await api('/professor/agendamentos');
 c.innerHTML=h`${intro('Aulas extras agendadas','Confira quais alunos marcaram atendimento com você.')}${tabela(['Data','Horário','Aluno','Assunto','Local','Status'],rows.map(a=>h`<tr><td>${dataBR(a.data)}</td><td>${a.hora_inicio}</td><td><b>${a.aluno}</b><small class="sub">${a.matricula}</small></td><td>${a.assunto}<small class="sub">${a.observacao}</small></td><td>${a.local}</td><td><span class="badge">${a.status}</span></td></tr>`),'Nenhuma aula extra agendada.')}`;
}
async function aulas(c){
 const todas=await api('/coordenacao/aulas');let filtro='proximas';
 c.innerHTML=h`${intro('Aulas dos professores','Horários de atendimento e aulas extras de todos os professores.')}<input class="search" type="search" placeholder="Professor, disciplina ou aluno" aria-label="Pesquisar aulas"><div id="filtros"></div><div class="stack" id="lista"></div>`;
 const busca=c.querySelector('.search');
 function desenhar(){
  c.querySelector('#filtros').innerHTML=chips([['proximas','Próximas'],['reservadas','Reservadas'],['todas','Todas']],filtro);
  c.querySelectorAll('[data-chip]').forEach(b=>b.onclick=()=>{filtro=b.dataset.chip;desenhar()});
  const q=normalizar(busca.value), hoje=hojeISO();
  const f=todas.filter(a=>(filtro!=='proximas'||a.data>=hoje)&&(filtro!=='reservadas'||a.aluno)&&[a.professor,a.disciplina,a.aluno].some(v=>normalizar(v).includes(q)));
  c.querySelector('#lista').innerHTML=h`${f.length?f.map(a=>h`<div class="card"><div class="row"><b>${a.professor}</b><span class="badge ${a.aluno?'warn':''}">${a.situacao}</span></div><p>${a.disciplina||'Sem disciplina'}</p><p>${dataBR(a.data)} · ${a.hora_inicio} às ${a.hora_fim} · ${a.local}</p>${a.aluno?h`<p>Aluno: ${a.aluno} (${a.matricula}) · Assunto: ${a.assunto}</p>`:''}</div>`):vazio('Nenhuma aula encontrada.')}`;
 }
 busca.oninput=desenhar;desenhar();
}
async function coordAbonos(c,filtro='pendente'){
 const pedidos=await api(`/coordenacao/abonos?status=${filtro}`);
 c.innerHTML=h`${intro('Abono de faltas','Analise os comprovantes enviados pelos alunos.')}${chips([['pendente','Pendentes'],['aprovado','Aprovados'],['recusado','Recusados'],['','Todos']],filtro)}<div class="stack">${pedidos.length?pedidos.map(p=>h`<div class="card"><div class="row"><b>${p.aluno}</b>${selo(p.status)}</div><p>${p.matricula}${p.turma?` · ${p.turma}`:''}</p><p>${p.disciplina} · ${periodo(p.data_falta,p.data_falta_fim)} · ${p.quantidade} falta(s)</p><p class="muted">${p.tem_foto?'📎 Com comprovante':'Sem comprovante'}</p><button class="secondary" data-abono="${p.id}">${p.status==='pendente'?'Analisar pedido':'Ver detalhes'}</button></div>`):vazio('Nenhuma solicitação aqui.')}</div><div id="detalhe" class="modal hidden"></div>`;
 c.querySelectorAll('[data-chip]').forEach(b=>b.onclick=()=>coordAbonos(c,b.dataset.chip).catch(e=>toast(e.message)));
 const modal=c.querySelector('#detalhe');
 c.querySelectorAll('[data-abono]').forEach(b=>b.onclick=async()=>{try{
  const d=await api(`/coordenacao/abonos/${b.dataset.abono}`), f=d.frequencia;
  const linha=(rotulo,valor)=>h`<p class="line"><span>${rotulo}</span><b>${valor}</b></p>`;
  modal.innerHTML=h`<div class="modal-card"><button type="button" class="modal-close" aria-label="Fechar">×</button><h2>Pedido de abono</h2><div class="row"><b>${d.aluno}</b>${selo(d.status)}</div><p>${d.matricula}${d.turma?` · ${d.turma}`:''}</p>
  ${linha('Disciplina',d.disciplina)}${linha('Falta em',periodo(d.data_falta,d.data_falta_fim))}${linha('Faltas a abonar',d.quantidade)}${f?linha('Frequência atual',`${f.percentual}% · ${f.faltas} falta(s), ${f.abonadas} abonada(s)`):''}${linha('Enviado em',dataBR(d.criado_em.slice(0,10)))}
  <h4>Chamadas nos dias pedidos</h4>${d.chamadas.length?d.chamadas.map(x=>linha(`${dataBR(x.data)}${x.observacao_geral?` · ${x.observacao_geral}`:''}${x.observacao?` · ${x.observacao}`:''}`,`${x.quantidade} falta(s)`)):h`<p class="muted">Nenhuma chamada registrada para este aluno nesse período.</p>`}
  <h4>Motivo</h4><p>${d.motivo}</p><h4>Comprovante</h4>${d.foto?h`<img class="photo" src="${d.foto}" alt="Comprovante enviado pelo aluno">`:h`<p class="muted">O aluno não anexou comprovante.</p>`}
  ${d.status==='pendente'?h`<form><label>Resposta ao aluno (obrigatória para recusar)<textarea name="resposta" rows="3" maxlength="500"></textarea></label><button class="primary" value="aprovado">✓ Aprovar abono</button><button class="secondary danger" value="recusado">✕ Recusar</button></form>`:d.resposta?h`<h4>Resposta da coordenação</h4><p>${d.resposta}</p>`:''}</div>`;
  modal.classList.remove('hidden');
  modal.querySelector('.modal-close').onclick=()=>modal.classList.add('hidden');
  const form=modal.querySelector('form');
  if(form)enviar(form,async(campos,_,botao)=>{
   const status=botao.value;
   await post(`/coordenacao/abonos/${d.id}/avaliar`,{...campos,status});
   toast(status==='aprovado'?'Abono aprovado. A frequência do aluno já foi atualizada.':'Pedido recusado.');
   await coordAbonos(c,filtro);
  });
 }catch(e){toast(e.message)}});
}
async function notificacoes(c){
 await buscarAvisos();
 // O banco grava em UTC ("AAAA-MM-DD HH:MM:SS").
 const quando=v=>new Date(v.replace(' ','T')+'Z').toLocaleString('pt-BR');
 c.innerHTML=h`${intro('Notificações','Tudo o que aconteceu na sua conta.')}<div class="stack">${avisos.length?avisos.map(n=>h`<div class="card ${n.lida?'':'unread'}"><b>${n.titulo}</b><p>${n.mensagem}</p><span class="muted">${quando(n.criado_em)}</span></div>`):vazio('Nenhuma notificação ainda.')}</div>`;
}
async function conta(c){
 c.innerHTML=h`${intro('Configurações da conta',user.email)}
 <div class="card form-card">${user.foto?h`<img class="photo round" src="${user.foto}" alt="Sua foto de perfil">`:h`<p class="muted">Sem foto de perfil</p>`}<label>Escolher foto<input type="file" id="foto" accept="image/jpeg,image/png,image/webp"></label></div>
 <div class="card form-card"><form id="dadosForm"><label>Nome completo<input name="nome" value="${user.nome}" required></label><label>Telefone<input name="telefone" type="tel" value="${user.telefone}"></label><button class="primary">Salvar dados</button></form></div>
 ${user.tipo==='professor'?h`<div class="card form-card"><form id="aulasForm"><label>Aulas totais no ano (${user.disciplina})<input name="total_aulas" type="number" min="1" max="2000" value="${user.total_aulas}" required></label><button class="primary">Salvar total de aulas</button></form></div>`:''}
 <div class="card form-card"><form id="senhaForm"><label>Senha atual<input name="senhaAtual" type="password" required autocomplete="current-password"></label><label>Nova senha<input name="senha" type="password" minlength="6" required autocomplete="new-password"></label><label>Confirmar nova senha<input name="confirmarSenha" type="password" minlength="6" required autocomplete="new-password"></label><button class="primary">Alterar senha</button></form></div>`;
 const salvar=async(campos,msg)=>{salvarUsuario((await post('/conta',campos)).usuario);toast(msg)};
 c.querySelector('#foto').onchange=async e=>{try{await salvar({foto:await reduzirFoto(e.target.files[0],256)},'Foto atualizada.');load('conta')}catch(x){toast(x.message)}};
 enviar(c.querySelector('#dadosForm'),campos=>salvar(campos,'Dados atualizados.'));
 const total=c.querySelector('#aulasForm');if(total)enviar(total,campos=>salvar(campos,'Total de aulas atualizado.'));
 enviar(c.querySelector('#senhaForm'),async(campos,form)=>{await salvar(campos,'Senha alterada.');form.reset()});
}

// --- Acesso, cadastro e recuperação de senha ---
const openModal=id=>$('#'+id).classList.remove('hidden');
const closeModal=id=>$('#'+id).classList.add('hidden');
$$('.role').forEach(b=>b.onclick=()=>{
 $$('.role').forEach(x=>x.classList.toggle('active',x===b));role=b.dataset.role;
 const [icone,titulo,hint,cadastro]=ROLES[role];
 $('#tipo').value=role;$('#roleIcon').textContent=icone;$('#loginTitle').textContent=titulo;$('#loginText').textContent=`Entre usando exclusivamente seu e-mail ${hint}.`;$('#emailHint').textContent=hint;$('#loginEmail').placeholder=`${role}@escola.com`;$('#registerLink').textContent=cadastro;
});
$('#demoFill').onclick=()=>{$('#loginEmail').value=`${$('#tipo').value}@escola.com`;$('#loginSenha').value='123456'};
enviar($('#loginForm'),async()=>{const d=await post('/auth/login',{email:$('#loginEmail').value,senha:$('#loginSenha').value,tipo:$('#tipo').value});token=d.token;localStorage.setItem('portal_token',token);await showApp()});
$('#logout').onclick=async()=>{try{await api('/auth/logout',{method:'POST'})}catch{}sair()};
$('#avatar').onclick=()=>load('conta');
$('#registerLink').onclick=()=>openModal(ROLES[role][4]);
$('#forgotLink').onclick=()=>{if(role!=='professor')return toast('A recuperação por e-mail é exclusiva do acesso docente.');openModal('forgotModal')};
$$('[data-close]').forEach(b=>b.onclick=()=>closeModal(b.dataset.close));
for(const [formId,tipo,modalId] of [['registerForm','aluno','registerModal'],['registerProfessorForm','professor','registerProfessorModal'],['registerCoordinatorForm','coordenador','registerCoordinatorModal']])
 enviar($('#'+formId),async(campos,form)=>{await post('/auth/cadastro-'+tipo,campos);toast('Conta criada! Agora entre com seu e-mail e senha.');form.reset();closeModal(modalId)});
enviar($('#forgotForm'),async(campos,form)=>{const d=await post('/auth/esqueci-senha',campos);toast(d.mensagem);if(d.link)prompt('Modo de demonstração: link de recuperação gerado. Copie para testar:',d.link);form.reset();closeModal('forgotModal')});
enviar($('#resetForm'),async campos=>{const d=await post('/auth/redefinir-senha',campos);toast(d.mensagem);closeModal('resetModal');history.replaceState({},'',location.pathname)});
const resetParam=new URLSearchParams(location.search).get('reset');if(resetParam){$('#resetToken').value=resetParam;openModal('resetModal')}

if(token)showApp();else sair();
