// =============================================================================
// app.js — Painel Vigia · Engel Advogados
//
// Mesma arquitetura de UI do Painel Vigia da Advocacia Escalável (barra
// pegajosa, popover de período, gráficos com eixo/grade/tooltip, estados de
// carregando/vazio/erro, toast). O que é próprio da Engel:
//
//  - painel único com controle de acesso por departamento (Comercial /
//    Sucesso do Cliente), resolvido no back-end por /api/permissoes;
//  - seletor de IA supervisora dentro do departamento (SDR, Fechamento de
//    Contratos, Sucesso do Cliente);
//  - aba Atendimentos com filtros de auditoria (sem resposta > 1h, falhas da
//    IA, janela oficial encerrando) e histórico de feedbacks da Laila.
// =============================================================================

const API_BASE = 'https://webhook.prod.advocaciaescalaveldev.shop/webhook';
const API_KEY = 'vigia-engel-k7x9mP2qL8wZ4nR1';
const URL_PERMISSOES = '/api/permissoes';
const SUPORTE_URL = 'https://engeladvogados.bitrix24.com.br/online/?IM_DIALOG=67807';
const CHAT_BASE = 'https://engeladvogados.bitrix24.com.br/online/?IM_DIALOG=chat';
const TEMA_STORAGE_KEY = 'ae-tema:painel-vigia-engel';

const DEPARTAMENTOS = {
  comercial: {
    nome: 'Comercial',
    agentes: [
      { id: 'sdr', nome: 'IA Supervisora SDR', papel: 'Qualificação', marca: 'S' },
      { id: 'fechamento', nome: 'IA Supervisora de Fechamento', papel: 'Contratos', marca: 'F' }
    ],
    status: [
      ['todos', 'Todos os status'], ['qualificado', 'Qualificado'],
      ['fechado', 'Contrato fechado'], ['desqualificado', 'Desqualificado']
    ]
  },
  sucesso_cliente: {
    nome: 'Sucesso do Cliente',
    agentes: [
      { id: 'sucesso', nome: 'IA Supervisora de Sucesso do Cliente', papel: 'Pós-venda', marca: 'C' }
    ],
    status: [
      ['todos', 'Todos os status'], ['em_andamento', 'Em andamento (criado, não concluído)'],
      ['concluido', 'Concluído'], ['resolvido', 'Concluído — resolvido pela IA'],
      ['transferido', 'Concluído — transferido'], ['transferido_sem_atendimento', 'Transferido e não atendido']
    ]
  }
};

const CHIPS_AUDITORIA = [
  { chave: 'sem_resposta_60min', rotulo: 'Sem resposta há +1h' },
  { chave: 'falha_ia', rotulo: 'Falhas da IA' },
  { chave: 'janela_2h', rotulo: 'Janela oficial encerrando' },
  { chave: 'insatisfacao', rotulo: 'Cliente insatisfeito', soDepartamento: 'sucesso_cliente' },
  { chave: 'com_feedback', rotulo: 'Com feedback da Laila', soDepartamento: 'sucesso_cliente', precisaPermissao: true }
];

// Nome de exibição da IA supervisionada, usado no rótulo "Score de …" da aba
// Qualidade da IA — o Vigia (agora "Supervisora") é quem avalia, não quem é
// avaliado, então o rótulo precisa nomear a IA sob avaliação, não o auditor.
const NOME_IA_AVALIADA = {
  sdr: 'IA Supervisora SDR',
  fechamento: 'IA Supervisora de Fechamento',
  sucesso: 'Sofia'
};

const nf = new Intl.NumberFormat('pt-BR');
const nf1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Nota do COLABORADOR (Sucesso do Cliente). Metodologia nova: 0 a 4 (escala_score = 4), 2 casas decimais.
// Avaliações antigas seguem em 0-100 (escala_score = 100) e não são recalculadas. A nota da IA é sempre 0-100.
// Time de Sucesso do Cliente: os únicos colaboradores exibidos na Visão geral (fila, prioridades e
// qualidade) e nas opções do filtro Responsável = colaboradores do Relatório diário individual +
// Giovana Campêlo e Ana Manosso. Quem RECEBE o relatório é configurado no workflow do relatório,
// não aqui. Manter igual a TIME_SUCESSO_CLIENTE do workflow da API (métricas e atendimentos).
const TIME_SUCESSO_CLIENTE = ['Ana Bueno', 'Ana Manosso', 'Giovana Campêlo', 'Isabella Almeida',
  'Julia Lang', 'Juliana Miranda', 'Matheus Rodrigues', 'Rafaela Espósito'];
// Outras grafias do mesmo colaborador que aparecem nos dados (nome antigo no Bitrix, sem acento).
const VARIANTES_NOME = { 'juliana lopes miranda': 'Juliana Miranda', 'giovana campelo': 'Giovana Campêlo', 'rafaela esposito': 'Rafaela Espósito' };
const porNome = (a, b) => String(a).localeCompare(String(b), 'pt-BR', { sensitivity: 'base' });
function nomeDoTime(nome) {
  const n = String(nome || '').trim().toLowerCase();
  return TIME_SUCESSO_CLIENTE.find(t => t.toLowerCase() === n) || VARIANTES_NOME[n] || null;
}
// Links do Bitrix24 da Engel (negócio e conversa no Contact Center).
const PORTAL_BITRIX = 'https://engeladvogados.bitrix24.com.br';
const linkNegocio = (id) => id ? `${PORTAL_BITRIX}/crm/deal/details/${encodeURIComponent(id)}/` : null;
const linkConversa = (chatId) => chatId ? `${PORTAL_BITRIX}/online/?IM_DIALOG=chat${encodeURIComponent(chatId)}` : null;
const ESCALA_NOVA_COLABORADOR = 4;
function escalaDaNota(escala) { return Number(escala) === ESCALA_NOVA_COLABORADOR ? ESCALA_NOVA_COLABORADOR : 100; }
function pctDaNota(valor, escala) { return Math.max(0, Math.min(100, num(valor) / escalaDaNota(escala) * 100)); }
function notaFormatada(valor, escala) { return escalaDaNota(escala) === ESCALA_NOVA_COLABORADOR ? nf2.format(num(valor)) : nf.format(num(valor)); }
// Faixas gerenciais do colaborador na escala 0-4 (mesma proporção das faixas 0-100: 50% / 70% / 85%).
function classificacaoColaborador(valor, escala) {
  const p = pctDaNota(valor, escala);
  return p >= 85 ? 'Excelente' : p >= 70 ? 'Bom' : p >= 50 ? 'Regular' : 'Crítico';
}
const df = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const hf = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const NOMES_MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const $ = (id) => document.getElementById(id);
function escapeHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function num(v) { return Number(v) || 0; }
function pct(parte, total) { return total > 0 ? (parte / total) * 100 : 0; }

const estado = {
  permissoes: null,
  demo: false,
  departamento: null,
  agente: null,
  secao: 'visao',
  colaborador: null,
  status: 'todos',
  avaliado: 'sim', // 'sim' | 'nao' | 'todos' - só afeta a aba Atendimentos
  baseData: 'criacao',
  // Componente avaliado (só Sucesso do Cliente): 'ambos' | 'ia' | 'humano'.
  // Define quais notas e critérios a Supervisora devolve nas métricas.
  componente: 'ambos',
  periodos: [],
  periodoRotulo: 'Hoje',
  periodoPreset: 'hoje',
  sinais: { sem_resposta_60min: false, falha_ia: false, janela_2h: false, insatisfacao: false, com_feedback: false },
  // Filtros categóricos adicionais da aba Atendimentos — ver README, seção
  // "Pendências de backend" para o que ainda precisa existir na API.
  filtroMotivoFalha: null,
  filtroCriterio: null,
  // Auditoria de colaboradores (Sucesso do Cliente): critério e falha do
  // colaborador, e o resultado procurado nos filtros de critério.
  filtroCriterioColaborador: null,
  filtroFalhaColaborador: null,
  colaboradorNome: null,   // Sucesso do Cliente: um colaborador do time escolhido no filtro Responsável
  destaqueColab: null,     // colaborador em destaque nos gráficos de Qualidade (só visual, não refaz a consulta)
  filtroCriterioResultado: 'nao_atendido', // 'nao_atendido' | 'atendido' | 'avaliado'
  // Opções devolvidas pelo endpoint de atendimentos (critérios e falhas registrados).
  opcoesFiltro: null,
  filtroTipoAtendimento: null,
  filtroMotivoTransferencia: null,
  // Faixa de nota vinda do drill-down da Visão geral: { rotulo, min, max }.
  filtroFaixa: null,
  // Fila de conversas vinda do drill-down do bloco "Agora": { tipo, colaborador }.
  // Independe do período (é o estado do momento) — ver ROTULOS_FILA.
  filtroFila: null,
  pagina: 1,
  limite: 25,
  dados: null,
  lista: null,
  sessaoDrawer: null
};

function dep() { return DEPARTAMENTOS[estado.departamento]; }
function podeDarFeedback() {
  return !!(estado.permissoes && estado.permissoes.pode_dar_feedback) && estado.departamento === 'sucesso_cliente';
}

// =============================================================================
// Períodos
// =============================================================================
function periodoDia(d) {
  return {
    desde: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).toISOString(),
    ate: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).toISOString()
  };
}
function periodoMes(ano, mes) {
  return {
    desde: new Date(ano, mes, 1).toISOString(),
    ate: new Date(ano, mes + 1, 0, 23, 59, 59, 999).toISOString()
  };
}
function periodoAno(ano) {
  return { desde: new Date(ano, 0, 1).toISOString(), ate: new Date(ano, 11, 31, 23, 59, 59, 999).toISOString() };
}
function segundaDaSemana(d) {
  const dia = d.getDay();
  const seg = new Date(d);
  seg.setDate(d.getDate() + ((dia === 0 ? -6 : 1) - dia));
  seg.setHours(0, 0, 0, 0);
  return seg;
}
function periodoSemana(ref) {
  const seg = segundaDaSemana(ref);
  const dom = new Date(seg);
  dom.setDate(seg.getDate() + 6);
  dom.setHours(23, 59, 59, 999);
  return { desde: seg.toISOString(), ate: dom.toISOString() };
}

const PRESETS = {
  'hoje': { rotulo: 'Hoje', calcular: () => periodoDia(new Date()) },
  'semana-atual': { rotulo: 'Semana atual', calcular: () => periodoSemana(new Date()) },
  'semana-anterior': { rotulo: 'Semana anterior', calcular: () => periodoSemana(new Date(Date.now() - 7 * 86400000)) },
  'mes-atual': { rotulo: 'Mês atual', calcular: () => { const a = new Date(); return periodoMes(a.getFullYear(), a.getMonth()); } },
  'mes-anterior': { rotulo: 'Mês anterior', calcular: () => { const a = new Date(); const m = a.getMonth() - 1; return m < 0 ? periodoMes(a.getFullYear() - 1, 11) : periodoMes(a.getFullYear(), m); } },
  'trimestre-atual': { rotulo: 'Trimestre atual', calcular: () => { const a = new Date(); const i = Math.floor(a.getMonth() / 3) * 3; return { desde: new Date(a.getFullYear(), i, 1).toISOString(), ate: new Date(a.getFullYear(), i + 3, 0, 23, 59, 59, 999).toISOString() }; } },
  'semestre-atual': { rotulo: 'Semestre atual', calcular: () => { const a = new Date(); const i = a.getMonth() < 6 ? 0 : 6; return { desde: new Date(a.getFullYear(), i, 1).toISOString(), ate: new Date(a.getFullYear(), i + 6, 0, 23, 59, 59, 999).toISOString() }; } },
  'ano-atual': { rotulo: 'Ano atual', calcular: () => periodoAno(new Date().getFullYear()) }
};

function formatarBucket(bucket, granularidade) {
  if (!bucket) return '';
  const p = String(bucket).split('-');
  if (granularidade === 'mes') return NOMES_MES[Number(p[1]) - 1] + '/' + p[0].slice(2);
  return p[2] + '/' + p[1];
}

// camposMedia (opcional): campos que são médias (ex.: nota média) e por isso
// não podem ser somados quando dois buckets caem no mesmo dia — viram a média
// simples dos valores não nulos. Sem o parâmetro o comportamento é o de antes.
function agruparSeriePorDia(dados, camposMedia) {
  const mapa = new Map();
  const ordem = [];
  const medias = camposMedia || [];
  const contagem = new Map();
  dados.forEach(d => {
    const data = new Date(d.bucket);
    const chave = isNaN(data)
      ? String(d.bucket)
      : data.getFullYear() + '-' + String(data.getMonth() + 1).padStart(2, '0') + '-' + String(data.getDate()).padStart(2, '0');
    if (!mapa.has(chave)) {
      const copia = Object.assign({}, d, { bucket: chave });
      mapa.set(chave, copia);
      ordem.push(chave);
      const cont = {};
      medias.forEach(k => { cont[k] = typeof d[k] === 'number' ? 1 : 0; });
      contagem.set(chave, cont);
    } else {
      const alvo = mapa.get(chave);
      const cont = contagem.get(chave);
      Object.keys(d).forEach(k => {
        if (k === 'bucket') return;
        if (typeof d[k] !== 'number') return;
        if (medias.indexOf(k) !== -1) {
          alvo[k] = (num(alvo[k]) * cont[k] + d[k]) / (cont[k] + 1);
          cont[k] += 1;
        } else {
          alvo[k] = num(alvo[k]) + d[k];
        }
      });
    }
  });
  return ordem.sort().map(c => mapa.get(c));
}

// =============================================================================
// Tooltip / toast
// =============================================================================
function mostrarTip(html, evento) {
  const tip = $('vg-tip');
  tip.hidden = false;
  tip.innerHTML = html;
  posicionarTip(evento);
  requestAnimationFrame(() => tip.classList.add('is-visivel'));
}
function posicionarTip(evento) {
  const tip = $('vg-tip');
  const caixa = tip.getBoundingClientRect();
  let x = evento.clientX + 14;
  let y = evento.clientY - caixa.height - 12;
  if (x + caixa.width > window.innerWidth - 8) x = evento.clientX - caixa.width - 14;
  if (y < 8) y = evento.clientY + 18;
  tip.style.left = Math.max(8, x) + 'px';
  tip.style.top = y + 'px';
}
function esconderTip() {
  const tip = $('vg-tip');
  tip.classList.remove('is-visivel');
  tip.hidden = true;
}

let toastTimer = null;
function mostrarToast(msg) {
  const el = $('vg-toast');
  el.hidden = false;
  el.innerHTML = '<span class="vg-toast__ponto"></span><span>' + escapeHtml(msg) + '</span>';
  requestAnimationFrame(() => el.classList.add('is-visivel'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visivel');
    setTimeout(() => { el.hidden = true; }, 250);
  }, 5000);
}

// =============================================================================
// Estados
// =============================================================================
function blocoVazio(titulo, texto) {
  return `<div class="vg-estado">
    <span class="vg-estado__icone" aria-hidden="true">—</span>
    <p class="vg-estado__titulo">${escapeHtml(titulo)}</p>
    <p class="vg-estado__texto">${escapeHtml(texto || '')}</p>
  </div>`;
}
function blocoErro(texto, comCard) {
  return `<div class="vg-estado vg-estado--erro${comCard ? ' vg-estado--card' : ''}">
    <span class="vg-estado__icone" aria-hidden="true">!</span>
    <p class="vg-estado__titulo">Não foi possível carregar os dados</p>
    <p class="vg-estado__texto">${escapeHtml(texto || 'Tente novamente em alguns instantes.')}</p>
    <button class="ae-btn" type="button" data-acao="recarregar">↻ Tentar de novo</button>
  </div>`;
}
function skeletonKpis(q) {
  let h = '';
  for (let i = 0; i < q; i++) h += '<div class="vg-kpi"><div class="vg-skel vg-skel--rotulo"></div><div class="vg-skel vg-skel--valor"></div></div>';
  return h;
}
function skeletonGraficos(q) {
  let h = '';
  for (let i = 0; i < q; i++) h += `<div class="vg-card${i === 0 ? ' vg-card--largo' : ''}"><div class="vg-skel vg-skel--titulo"></div><div class="vg-skel vg-skel--plot"></div></div>`;
  return h;
}
function pintarCarregandoMetricas() {
  const secao = estado.secao === 'qualidade' ? 'qualidade' : 'visao';
  if (secao === 'visao') { $('kpis-visao').className = 'vg-kpis'; $('graficos-visao').className = 'vg-graficos'; }
  $('kpis-' + secao).innerHTML = skeletonKpis(secao === 'visao' ? (estado.agente === 'sucesso' ? 6 : 5) : 3);
  $('graficos-' + secao).innerHTML = skeletonGraficos(3);
}

// =============================================================================
// KPI
// =============================================================================
// drill (opcional): objeto de filtros aplicado ao abrir a aba Atendimentos —
// mesmo formato aceito por irParaAtendimentos.
function drillAttr(patch) { return `data-drill="${escapeHtml(JSON.stringify(patch || {}))}"`; }

function cardKpi({ rotulo, valor, apoio, tag, alerta, medidorPct, sinal, status, drill }) {
  const tagEl = tag ? `<span class="vg-kpi__tag">${escapeHtml(tag)}</span>` : '';
  const medidor = medidorPct != null ? `<span class="vg-kpi__medidor"><i style="width:${Math.max(0, Math.min(100, medidorPct))}%"></i></span>` : '';
  const apoioEl = apoio ? `<span class="vg-kpi__apoio">${escapeHtml(apoio)}</span>` : '';
  const miolo = `<div class="vg-kpi__topo">
      <span class="vg-kpi__rotulo" title="${escapeHtml(rotulo)}">${escapeHtml(rotulo)}</span>${tagEl}
    </div>
    <span class="vg-kpi__valor">${valor}</span>${medidor}${apoioEl}`;

  if (sinal || status || drill) {
    const atributo = sinal ? `data-sinal="${sinal}"` : (status ? `data-status="${status}"` : drillAttr(drill));
    return `<button class="vg-kpi${alerta ? ' vg-kpi--alerta' : ''}" type="button" ${atributo}>
      ${miolo}<span class="vg-kpi__ir">ver atendimentos →</span></button>`;
  }
  return `<div class="vg-kpi${alerta ? ' vg-kpi--alerta' : ''}">${miolo}</div>`;
}

// =============================================================================
// Gráficos (Ajustados para ocultar o card se não houver dados)
// =============================================================================
function ticksEixo(max) {
  const passos = 4;
  const bruto = max / passos;
  const magnitude = Math.pow(10, Math.floor(Math.log10(bruto || 1)));
  const passo = Math.max(1, Math.ceil(bruto / magnitude) * magnitude);
  const ticks = [];
  for (let v = 0; v <= passo * passos; v += passo) ticks.push(v);
  return { ticks, topo: passo * passos };
}

function graficoBarras(container, dados, series, granularidade, opcoes) {
  const el = typeof container === 'string' ? $(container) : container;
  if (!el) return;
  const card = el.closest('.vg-card');
  const cfg = opcoes || {};

  if (granularidade !== 'mes' && dados && dados.length) dados = agruparSeriePorDia(dados);
  const totais = dados ? dados.map(d => series.reduce((acc, s) => acc + num(d[s.chave]), 0)) : [];
  // legendaPct / aoClicarSerie: opcionais, usados na distribuição por faixa.
  const somaTotal = totais.reduce((a, b) => a + b, 0);

  if (!dados || !dados.length || somaTotal === 0) {
    if (card) card.hidden = true;
    el.innerHTML = '';
    return;
  }
  if (card) card.hidden = false;

  const { ticks, topo } = ticksEixo(Math.max(...totais, 1));

  const legenda = series.map((s, i) => {
    const soma = dados.reduce((acc, d) => acc + num(d[s.chave]), 0);
    const part = cfg.legendaPct ? ` <span class="vg-legenda__pct">${nf1.format(pct(soma, somaTotal))}%</span>` : '';
    const miolo = `<span class="vg-legenda__cor" style="background:${s.cor}"></span>${escapeHtml(s.rotulo)} <b>${nf.format(soma)}</b>${part}`;
    return cfg.aoClicarSerie
      ? `<button class="vg-legenda__item vg-legenda__item--clicavel" type="button" data-s="${i}" title="Ver atendimentos de ${escapeHtml(s.rotulo)}">${miolo}</button>`
      : `<span class="vg-legenda__item">${miolo}</span>`;
  }).join('') + (cfg.taxaRotulo ? `<span class="vg-legenda__item">${escapeHtml(cfg.taxaRotulo)} <b>${nf1.format(cfg.taxaValor)}%</b></span>` : '');

  const linhas = ticks.map(v => `<div class="vg-plot__linha${v === 0 ? ' vg-plot__linha--base' : ''}" style="bottom:${pct(v, topo)}%">
      <span class="vg-plot__tick">${nf.format(v)}</span></div>`).join('');

  const trilhas = dados.map((d, i) => {
    const total = totais[i];
    const segs = series.map(s => {
      const valor = num(d[s.chave]);
      if (!valor || !total) return '';
      return `<span class="vg-coluna__seg" style="height:${pct(valor, total)}%;background:${s.cor}"></span>`;
    }).join('');
    return `<div class="vg-trilha" data-i="${i}">
      <span class="vg-trilha__total">${total ? nf.format(total) : ''}</span>
      <span class="vg-coluna" style="height:${pct(total, topo)}%">${segs}</span>
    </div>`;
  }).join('');

  el.innerHTML = `<div class="vg-legenda">${legenda}</div>
    <div class="vg-plot"><div class="vg-plot__area">${linhas}<div class="vg-trilhas">${trilhas}</div></div></div>
    <div class="vg-xrow">${dados.map(d => `<span class="vg-xlab">${escapeHtml(formatarBucket(d.bucket, granularidade))}</span>`).join('')}</div>`;

  el.querySelectorAll('.vg-trilha').forEach(trilha => {
    const i = Number(trilha.dataset.i);
    const d = dados[i];
    const conteudo = () => {
      const linhasTip = series.filter(s => num(d[s.chave]) > 0).map(s =>
        `<span class="vg-tip__linha"><span class="vg-tip__ponto" style="background:${s.cor}"></span><span>${escapeHtml(s.rotulo)}</span><b>${nf.format(num(d[s.chave]))}</b></span>`
      ).join('');
      const taxa = cfg.taxaBucket
        ? `<div class="vg-tip__total"><span>${escapeHtml(cfg.taxaRotulo || 'Taxa')}</span><b>${nf1.format(cfg.taxaBucket(d))}%</b></div>`
        : '';
      return `<div class="vg-tip__titulo">${escapeHtml(formatarBucket(d.bucket, granularidade))}</div>
        ${linhasTip || '<span class="vg-tip__linha"><span></span><span>Sem registros</span><b>0</b></span>'}
        <div class="vg-tip__total"><span>Total</span><b>${nf.format(totais[i])}</b></div>${taxa}`;
    };
    trilha.addEventListener('mouseenter', (e) => mostrarTip(conteudo(), e));
    trilha.addEventListener('mousemove', posicionarTip);
    trilha.addEventListener('mouseleave', esconderTip);
  });

  if (cfg.aoClicarSerie) {
    el.querySelectorAll('.vg-legenda__item--clicavel').forEach(botao => {
      botao.addEventListener('click', () => cfg.aoClicarSerie(series[Number(botao.dataset.s)]));
    });
  }
}

function graficoComposicao(container, partes, opcoes) {
  const el = typeof container === 'string' ? $(container) : container;
  if (!el) return;
  const card = el.closest('.vg-card');
  const total = partes ? partes.reduce((acc, p) => acc + num(p.valor), 0) : 0;
  if (!total) {
    if (card) card.hidden = true;
    el.innerHTML = '';
    return;
  }
  if (card) card.hidden = false;

  const segs = partes.filter(p => num(p.valor) > 0).map(p =>
    `<span class="vg-comp__seg" style="width:${pct(num(p.valor), total)}%;background:${p.cor}" title="${escapeHtml(p.rotulo)}: ${nf.format(num(p.valor))}"></span>`
  ).join('');
  const cfg = opcoes || {};
  const linhas = partes.map((p, i) =>
    `<span class="vg-comp__linha${cfg.aoClicarParte ? ' vg-comp__linha--clicavel' : ''}"${cfg.aoClicarParte ? ` data-i="${i}" role="button" tabindex="0"` : ''}>
      <span class="vg-comp__ponto" style="background:${p.cor}"></span>
      <span class="vg-comp__nome">${escapeHtml(p.rotulo)}</span>
      <span class="vg-comp__valor">${nf.format(num(p.valor))}</span>
      <span class="vg-comp__pct">${nf1.format(pct(num(p.valor), total))}%</span>
    </span>`).join('');
  el.innerHTML = `<div class="vg-comp">${segs}</div><div class="vg-comp__legenda">${linhas}</div>
    ${(cfg.rodape) ? `<p class="vg-card__apoio" style="margin-top:12px">${escapeHtml(cfg.rodape)}</p>` : ''}`;

  if (cfg.aoClicarParte) {
    el.querySelectorAll('.vg-comp__linha--clicavel').forEach(linha => {
      linha.addEventListener('click', () => cfg.aoClicarParte(partes[Number(linha.dataset.i)]));
      linha.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cfg.aoClicarParte(partes[Number(linha.dataset.i)]); } });
    });
  }
}

function graficoBarrasH(container, dados, campoRotulo, campoValor, opcoes) {
  const el = typeof container === 'string' ? $(container) : container;
  if (!el) return;
  const card = el.closest('.vg-card');
  const cfg = opcoes || {};
  // Opcionais: ignorarNulos (descarta itens sem valor), ordemCrescente (pior
  // primeiro, para diagnóstico), max (escala fixa, ex.: 100 para notas),
  // corPorValor (cor por item) e mensagemVazio ([título, texto] em vez de
  // ocultar o card quando não há dado).
  if (cfg.ignorarNulos && dados) dados = dados.filter(d => d[campoValor] != null && d[campoValor] !== '');
  const soma = dados ? dados.reduce((acc, d) => acc + num(d[campoValor]), 0) : 0;
  if (!dados || !dados.length || soma === 0) {
    if (cfg.mensagemVazio) {
      if (card) card.hidden = false;
      el.innerHTML = blocoVazio(cfg.mensagemVazio[0], cfg.mensagemVazio[1]);
      return;
    }
    if (card) card.hidden = true;
    el.innerHTML = '';
    return;
  }
  if (card) card.hidden = false;

  const itens = dados.slice().sort((a, b) => cfg.ordemCrescente
    ? num(a[campoValor]) - num(b[campoValor])
    : num(b[campoValor]) - num(a[campoValor]));
  const max = cfg.max || Math.max(...itens.map(d => num(d[campoValor])), 1);
  el.innerHTML = '<div class="vg-barras">' + itens.map(d => {
    const valor = num(d[campoValor]);
    const rotulo = String(d[campoRotulo] == null ? '—' : d[campoRotulo]);
    const parte = cfg.semParticipacao ? '' : cfg.campoSecundario
      ? ` <span class="vg-comp__pct">${escapeHtml(cfg.formatadorSecundario ? cfg.formatadorSecundario(d[cfg.campoSecundario]) : nf.format(num(d[cfg.campoSecundario])))}</span>`
      : ` <span class="vg-comp__pct">${nf1.format(pct(valor, soma))}%</span>`;
    return `<div class="vg-barras__linha${cfg.aoClicarItem ? ' vg-barras__linha--clicavel' : ''}"${cfg.aoClicarItem ? ' role="button" tabindex="0"' : ''}>
      <span class="vg-barras__rotulo" title="${escapeHtml(rotulo)}">${escapeHtml(rotulo)}</span>
      <span class="vg-barras__trilha"><i class="vg-barras__preenchido" style="width:${Math.min(100, pct(valor, max))}%;${(cfg.corPorValor ? cfg.corPorValor(valor, d) : cfg.cor) ? 'background:' + (cfg.corPorValor ? cfg.corPorValor(valor, d) : cfg.cor) : ''}"></i></span>
      <span class="vg-barras__valor">${cfg.formatador ? cfg.formatador(valor) : nf.format(valor)}${parte}</span>
    </div>`;
  }).join('') + '</div>';

  if (cfg.aoClicarItem) {
    el.querySelectorAll('.vg-barras__linha--clicavel').forEach((linha, i) => {
      linha.addEventListener('click', () => cfg.aoClicarItem(itens[i]));
      linha.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cfg.aoClicarItem(itens[i]); } });
    });
  }
}

// Linha multissérie — mesmo vocabulário visual de vg-plot (eixo, grade,
// tooltip). Valores nulos quebram a linha em vez de cair para zero, para não
// inventar queda onde só falta dado. Opções: max (100 = escala fixa de nota ou
// percentual), altura, camposMedia (ver agruparSeriePorDia), extrasTip(d) →
// [[rótulo, valor]] e mensagemVazio ([título, texto]) quando nenhuma série tem
// valor. Por série: chave ou valor(d), rotulo, cor, tracejada, formato
// ('nota' | 'pct' | 'int'), agregado (número para a legenda) ou peso (campo
// usado como peso da média da legenda) ou somar (legenda com a soma).
function graficoLinha(container, dados, series, granularidade, opcoes) {
  const el = typeof container === 'string' ? $(container) : container;
  if (!el) return;
  const card = el.closest('.vg-card');
  const cfg = opcoes || {};

  if (granularidade !== 'mes' && dados && dados.length) dados = agruparSeriePorDia(dados, cfg.camposMedia);
  dados = dados || [];
  const valorDe = (s, d) => {
    const v = s.valor ? s.valor(d) : d[s.chave];
    return (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Number(v);
  };
  const matriz = series.map(s => dados.map(d => valorDe(s, d)));
  const temValor = matriz.some(l => l.some(v => v !== null));

  if (!dados.length || !temValor) {
    if (cfg.mensagemVazio) {
      if (card) card.hidden = false;
      el.innerHTML = blocoVazio(cfg.mensagemVazio[0], cfg.mensagemVazio[1]);
    } else {
      if (card) card.hidden = true;
      el.innerHTML = '';
    }
    return;
  }
  if (card) card.hidden = false;

  const valores = [].concat(...matriz).filter(v => v !== null);
  const { ticks, topo } = cfg.max ? { ticks: [0, 25, 50, 75, 100], topo: 100 } : ticksEixo(Math.max(1, ...valores));
  const n = dados.length;
  const xPct = (i) => ((i + 0.5) / n) * 100;
  const yPct = (v) => Math.max(0, Math.min(100, pct(v, topo)));
  const formatar = (s, v) => {
    if (v === null) return '—';
    if (s.formato === 'pct') return nf1.format(v) + '%';
    return nf.format(Math.round(v));
  };
  const agregado = (s, i) => {
    if (s.agregado != null) return s.agregado;
    const lista = matriz[i];
    if (s.somar) return lista.reduce((a, v) => a + (v || 0), 0);
    let somaP = 0, somaV = 0;
    lista.forEach((v, j) => {
      if (v === null) return;
      const w = s.peso ? num(dados[j][s.peso]) : 1;
      somaP += w; somaV += v * w;
    });
    return somaP ? somaV / somaP : null;
  };

  const legenda = series.map((s, i) => {
    const ag = agregado(s, i);
    return `<span class="vg-legenda__item"><span class="vg-legenda__cor${s.tracejada ? ' vg-legenda__cor--tracejada' : ''}" style="background:${s.cor};color:${s.cor}"></span>${escapeHtml(s.rotulo)}${ag !== null ? ` <b>${formatar(s, ag)}</b>` : ''}</span>`;
  }).join('');

  const linhasGrade = ticks.map(v => `<div class="vg-plot__linha${v === 0 ? ' vg-plot__linha--base' : ''}" style="bottom:${pct(v, topo)}%">
      <span class="vg-plot__tick">${nf.format(v)}</span></div>`).join('');

  const caminhos = series.map((s, i) => {
    let d = '';
    let aberto = false;
    matriz[i].forEach((v, j) => {
      if (v === null) { aberto = false; return; }
      const x = (xPct(j) * 10).toFixed(2);
      const y = (1000 - yPct(v) * 10).toFixed(2);
      d += (aberto ? ' L' : ' M') + x + ' ' + y;
      aberto = true;
    });
    return d ? `<path d="${d.trim()}" fill="none" stroke="${s.cor}" stroke-width="${s.tracejada ? 1.75 : 2.25}" stroke-linejoin="round" stroke-linecap="round"${s.tracejada ? ' stroke-dasharray="5 4"' : ''} vector-effect="non-scaling-stroke"></path>` : '';
  }).join('');

  const pontos = series.map((s, i) => matriz[i].map((v, j) => v === null ? '' :
    `<span class="vg-linha__ponto${s.tracejada ? ' vg-linha__ponto--leve' : ''}" style="left:${xPct(j)}%;bottom:${yPct(v)}%;--cor:${s.cor}"></span>`
  ).join('')).join('');

  const passoRotulo = Math.max(1, Math.ceil(n / 12));
  const rotulosX = dados.map((d, j) => (j % passoRotulo === 0 || j === n - 1)
    ? `<span class="vg-linha__xlab" style="left:${xPct(j)}%">${escapeHtml(formatarBucket(d.bucket, granularidade))}</span>` : '').join('');

  el.innerHTML = `<div class="vg-legenda">${legenda}</div>
    <div class="vg-plot"><div class="vg-plot__area vg-linha__area${n <= 3 ? ' vg-linha__area--poucos' : ''}" style="height:${cfg.altura || 186}px">${linhasGrade}
      <svg class="vg-linha__svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">${caminhos}</svg>
      <div class="vg-linha__pontos">${pontos}</div>
      <div class="vg-linha__alvos">${dados.map((d, j) => `<div class="vg-linha__alvo" data-i="${j}"></div>`).join('')}</div>
    </div></div>
    <div class="vg-linha__x">${rotulosX}</div>`;

  el.querySelectorAll('.vg-linha__alvo').forEach(alvo => {
    const j = Number(alvo.dataset.i);
    const d = dados[j];
    const conteudo = () => {
      const linhasTip = series.map((s, i) => `<span class="vg-tip__linha"><span class="vg-tip__ponto" style="background:${s.cor}"></span><span>${escapeHtml(s.rotulo)}</span><b>${formatar(s, matriz[i][j])}</b></span>`).join('');
      const extras = cfg.extrasTip ? cfg.extrasTip(d) : [];
      const extrasHtml = extras.length
        ? '<div class="vg-tip__total vg-tip__total--lista">' + extras.map(e => `<span>${escapeHtml(e[0])}</span><b>${escapeHtml(e[1])}</b>`).join('') + '</div>'
        : '';
      return `<div class="vg-tip__titulo">${escapeHtml(formatarBucket(d.bucket, granularidade))}</div>${linhasTip}${extrasHtml}`;
    };
    alvo.addEventListener('mouseenter', (e) => mostrarTip(conteudo(), e));
    alvo.addEventListener('mousemove', posicionarTip);
    alvo.addEventListener('mouseleave', esconderTip);
  });
}

function cardGrafico(id, titulo, apoio, largo, nota) {
  return `<div class="vg-card${largo ? ' vg-card--largo' : ''}">
    <div class="vg-card__cabecalho">
      <div>
        <h2 class="vg-card__titulo">${escapeHtml(titulo)}</h2>
        ${apoio ? `<p class="vg-card__apoio">${escapeHtml(apoio)}</p>` : ''}
      </div>
      ${nota ? `<span class="vg-card__nota">${escapeHtml(nota)}</span>` : ''}
    </div>
    <div id="${id}"></div>
  </div>`;
}

function notaGranularidade(dados) { return dados.granularidade === 'mes' ? 'por mês' : 'por dia'; }

// =============================================================================
// Visão geral por IA supervisora
// =============================================================================
const KPI_ALERTAS = (k) => [
  cardKpi({
    rotulo: 'Janela oficial encerrando',
    valor: nf.format(num(k.janela_2h_agora)),
    tag: 'agora',
    alerta: num(k.janela_2h_agora) > 0,
    apoio: 'faltam 2h ou menos para o fim da janela da API oficial',
    sinal: 'janela_2h'
  }),
  cardKpi({
    rotulo: 'Sem resposta > 1h',
    valor: nf.format(num(k.sem_resposta_60min_agora)),
    tag: 'agora',
    alerta: num(k.sem_resposta_60min_agora) > 0,
    apoio: 'cliente aguardando resposta, independe do período',
    sinal: 'sem_resposta_60min'
  })
];

function pintarVisaoSdr(dados) {
  const k = dados.kpis || {};
  $('kpis-visao').innerHTML = [
    cardKpi({ rotulo: 'Qualificações', valor: nf.format(num(k.qualificacoes)), apoio: 'leads qualificados no período' }),
    cardKpi({
      rotulo: 'Taxa de qualificação',
      valor: nf1.format(num(k.taxa_qualificacao_pct)) + '%',
      medidorPct: num(k.taxa_qualificacao_pct),
      apoio: nf.format(num(k.qualificacoes)) + ' de ' + nf.format(num(k.total_atendimentos)) + ' atendimentos'
    }),
    cardKpi({ rotulo: 'Atendimentos', valor: nf.format(num(k.total_atendimentos)), apoio: 'conversas iniciadas no período' }),
    cardKpi({ rotulo: 'Desqualificados', valor: nf.format(num(k.desqualificados)), apoio: 'motivos no gráfico abaixo' })
  ].concat(KPI_ALERTAS(k)).join('');

  $('graficos-visao').innerHTML =
    cardGrafico('g-serie', 'Qualificações x desqualificações', 'volume por desfecho, com a taxa de qualificação no tooltip', true, notaGranularidade(dados)) +
    cardGrafico('g-composicao', 'Composição do período', 'participação de cada desfecho') +
    cardGrafico('g-motivos', 'Motivos de desqualificação', 'quantidade por motivo') +
    cardGrafico('g-objecoes', 'Objeções identificadas', 'menções nas conversas do período', true);

  graficoBarras('g-serie', dados.serie, [
    { chave: 'qualificados', rotulo: 'Qualificados', cor: 'var(--ae-serie-2)' },
    { chave: 'desqualificados', rotulo: 'Desqualificados', cor: 'var(--ae-serie-1)' }
  ], dados.granularidade, {
    taxaRotulo: 'Taxa de qualificação',
    taxaValor: num(k.taxa_qualificacao_pct),
    taxaBucket: (d) => pct(num(d.qualificados), num(d.qualificados) + num(d.desqualificados))
  });

  graficoComposicao('g-composicao', [
    { rotulo: 'Qualificados', valor: num(k.qualificacoes), cor: 'var(--ae-serie-2)' },
    { rotulo: 'Desqualificados', valor: num(k.desqualificados), cor: 'var(--ae-serie-1)' }
  ], { rodape: nf.format(num(k.total_atendimentos)) + ' atendimentos no período' });

  graficoBarrasH('g-motivos', dados.motivos_desqualificacao, 'motivo', 'quantidade', { cor: 'var(--ae-serie-1)' });
  graficoBarrasH('g-objecoes', dados.objecoes, 'objecao', 'quantidade', { cor: 'var(--ae-serie-3)' });
}

function pintarVisaoFechamento(dados) {
  const k = dados.kpis || {};
  $('kpis-visao').innerHTML = [
    cardKpi({ rotulo: 'Contratos fechados', valor: nf.format(num(k.fechamentos)), apoio: 'no período selecionado' }),
    cardKpi({
      rotulo: 'Taxa de fechamento',
      valor: nf1.format(num(k.taxa_fechamento_pct)) + '%',
      medidorPct: num(k.taxa_fechamento_pct),
      apoio: nf.format(num(k.fechamentos)) + ' de ' + nf.format(num(k.qualificacoes)) + ' qualificações'
    }),
    cardKpi({
      rotulo: 'Qualificações',
      valor: nf.format(num(k.qualificacoes)),
      apoio: 'taxa de qualificação ' + nf1.format(num(k.taxa_qualificacao_pct)) + '%',
      medidorPct: num(k.taxa_qualificacao_pct)
    }),
    cardKpi({ rotulo: 'Atendimentos', valor: nf.format(num(k.total_atendimentos)), apoio: 'conversas iniciadas no período' }),
    cardKpi({ rotulo: 'Desqualificados', valor: nf.format(num(k.desqualificados)), apoio: 'motivos no gráfico abaixo' })
  ].concat(KPI_ALERTAS(k)).join('');

  $('graficos-visao').innerHTML =
    cardGrafico('g-serie', 'Fechamentos x qualificações sem contrato', 'volume por desfecho, com a taxa de fechamento no tooltip', true, notaGranularidade(dados)) +
    cardGrafico('g-funil', 'Do atendimento ao contrato', 'funil do período') +
    cardGrafico('g-composicao', 'Composição das qualificações', 'fechado x em aberto') +
    cardGrafico('g-objecoes', 'Objeções identificadas', 'o que travou o fechamento') +
    cardGrafico('g-motivos', 'Motivos de desqualificação', 'quantidade por motivo');

  graficoBarras('g-serie', dados.serie, [
    { chave: 'fechados', rotulo: 'Contratos fechados', cor: 'var(--ae-serie-2)' },
    { chave: 'nao_fechados', rotulo: 'Qualificados sem contrato', cor: 'var(--ae-serie-1)' }
  ], dados.granularidade, {
    taxaRotulo: 'Taxa de fechamento',
    taxaValor: num(k.taxa_fechamento_pct),
    taxaBucket: (d) => pct(num(d.fechados), num(d.qualificados))
  });

  graficoBarrasH('g-funil', [
    { etapa: 'Atendimentos', quantidade: num(k.total_atendimentos) },
    { etapa: 'Qualificações', quantidade: num(k.qualificacoes) },
    { etapa: 'Contratos fechados', quantidade: num(k.fechamentos) }
  ], 'etapa', 'quantidade', { cor: 'var(--ae-serie-4)', semParticipacao: true });

  graficoComposicao('g-composicao', [
    { rotulo: 'Com contrato fechado', valor: num(k.fechamentos), cor: 'var(--ae-serie-2)' },
    { rotulo: 'Qualificados sem contrato', valor: Math.max(0, num(k.qualificacoes) - num(k.fechamentos)), cor: 'var(--ae-serie-1)' }
  ], { rodape: nf.format(num(k.qualificacoes)) + ' qualificações no período' });

  graficoBarrasH('g-objecoes', dados.objecoes, 'objecao', 'quantidade', { cor: 'var(--ae-serie-3)' });
  graficoBarrasH('g-motivos', dados.motivos_desqualificacao, 'motivo', 'quantidade', { cor: 'var(--ae-serie-1)' });
}

// -----------------------------------------------------------------------------
// Sucesso do Cliente — Visão geral como resumo executivo, na sequência
// Resultado → Qualidade → Diagnóstico → Risco → Ação. Todo indicador abre a
// aba Atendimentos já filtrada (drill-down), e o que é estado do momento
// ("agora") fica separado do que é histórico do período.
// -----------------------------------------------------------------------------

// Faixas gerenciais da nota de efetividade (classificação final do Vigia).
const FAIXAS_CLASSIFICACAO = [
  { chave: 'critico', rotulo: 'Crítico', min: 0, max: 49, cor: 'var(--vg-faixa-critico)' },
  { chave: 'regular', rotulo: 'Regular', min: 50, max: 69, cor: 'var(--vg-faixa-regular)' },
  { chave: 'bom', rotulo: 'Bom', min: 70, max: 84, cor: 'var(--vg-faixa-bom)' },
  { chave: 'excelente', rotulo: 'Excelente', min: 85, max: 100, cor: 'var(--vg-faixa-excelente)' }
];
const ROTULOS_COMPONENTE = { ambos: 'IA e humano', ia: 'Somente IA', humano: 'Somente humano' };
const LIMITE_CRITERIO_OK = 70; // abaixo disso o critério aparece em destaque

function faixaDeRotulo(rotulo) {
  const m = String(rotulo || '').match(/(\d+)\D+(\d+)/);
  return m ? { rotulo: String(rotulo), min: Number(m[1]), max: Number(m[2]) } : null;
}
function somaCampo(lista, campo) { return (lista || []).reduce((acc, d) => acc + num(d[campo]), 0); }
function temAlgumCampo(lista, campos) { return (lista || []).some(d => campos.some(c => d[c] != null)); }
function maiorPor(lista, campo) { return (lista || []).slice().sort((a, b) => num(b[campo]) - num(a[campo]))[0]; }

function blocoVisao(id, titulo, apoio, conteudo, classeExtra, tag) {
  return `<section class="vg-bloco${classeExtra ? ' ' + classeExtra : ''}" id="bloco-${id}" aria-label="${escapeHtml(titulo)}">
    <header class="vg-bloco__cabecalho">
      <h2 class="vg-bloco__titulo">${escapeHtml(titulo)}</h2>${tag ? `<span class="vg-kpi__tag">${escapeHtml(tag)}</span>` : ''}
      ${apoio ? `<p class="vg-bloco__apoio">${escapeHtml(apoio)}</p>` : ''}
    </header>
    <div class="vg-graficos">${conteudo}</div>
  </section>`;
}

// Um bloco sem nenhum card visível (todos sem dado) some inteiro, para não
// deixar título de seção solto.
function ocultarBlocosVazios(container) {
  container.querySelectorAll('.vg-bloco').forEach(bloco => {
    const cards = bloco.querySelectorAll('.vg-card');
    bloco.hidden = cards.length > 0 && Array.from(cards).every(c => c.hidden);
  });
}

// -----------------------------------------------------------------------------
// Padrão dos quadros da Visão geral: tabela de números simples (mesma leitura do
// quadro da fila), destaque em rosa só onde pede atenção, e cada nome ou número
// clicável — abre a aba Atendimentos com o filtro correspondente (data-drill).
// -----------------------------------------------------------------------------
const ROTULOS_FILA = {
  ativas: 'Conversas ativas',
  aguardando: 'Aguardando a equipe',
  mais_24h: 'Sem resposta há +24 h',
  mais_72h: 'Sem resposta há +72 h',
  mais_168h: 'Sem resposta há +7 dias',
  irritados: 'Irritados ou insatisfeitos',
  risco_alto: 'Risco alto',
  critica: 'Casos críticos',
  alta: 'Prioridade alta',
  critica_alta: 'Críticos e prioridade alta'
};

// Número clicável dentro de uma célula de tabela.
function numDrill(texto, patch, titulo) {
  return `<button class="vg-num" type="button" ${drillAttr(patch)} title="${escapeHtml(titulo || 'ver na aba Atendimentos')}">${texto}</button>`;
}

// Tabela de itens (motivo/tipo) com colunas numéricas. Esconde o card quando não há dados.
//   op = { rotulo, campo, drill: item => patch, colunas: [{ titulo, valor: item => n|null, formato, alerta: n => bool, semClique }] }
function tabelaDrill(id, lista, op) {
  const el = typeof id === 'string' ? $(id) : id;
  if (!el) return;
  const card = el.closest('.vg-card');
  const itens = (lista || []).filter(d => d && d[op.campo] != null && String(d[op.campo]).trim() !== '');
  if (!itens.length) { if (card) card.hidden = true; el.innerHTML = ''; return; }
  if (card) card.hidden = false;
  const linha = (d) => {
    const nome = String(d[op.campo]);
    const patch = op.drill(d);
    const titulo = 'ver os atendimentos de “' + nome + '” na aba Atendimentos';
    const cels = op.colunas.map(c => {
      const v = c.valor(d);
      if (v == null) return '<td class="vg-fila__num vg-fila__num--nd">—</td>';
      const txt = c.formato ? c.formato(v) : nf.format(Math.round(v));
      const alerta = c.alerta && c.alerta(v) && v > 0;
      return `<td class="vg-fila__num${alerta ? ' vg-fila__num--alerta' : ''}">${c.semClique ? txt : numDrill(txt, patch, titulo)}</td>`;
    }).join('');
    return `<tr><th scope="row" class="vg-fila__nome"><button class="vg-fila__pessoa" type="button" ${drillAttr(patch)} title="${escapeHtml(titulo)}">${escapeHtml(nome)} <span aria-hidden="true">↗</span></button></th>${cels}</tr>`;
  };
  el.innerHTML = `<div class="vg-matriz-wrap"><table class="vg-fila vg-fila--compacta">
    <thead><tr><th scope="col" class="vg-fila__nome">${escapeHtml(op.rotulo)}</th>${op.colunas.map(c => `<th scope="col">${escapeHtml(c.titulo)}</th>`).join('')}</tr></thead>
    <tbody>${itens.map(linha).join('')}</tbody>
  </table></div>`;
}

function pintarVisaoSucesso(dados) {
  const k = dados.kpis || {};

  const falhaLista = (dados.falha_critica || []).filter(f => !semFalhaCritica(f.motivo));
  let totalFalhasIa = num(k.falhas_ia);
  if (Array.isArray(dados.falha_critica)) totalFalhasIa = falhaLista.reduce((acc, f) => acc + num(f.quantidade), 0);

  const classif = Array.isArray(dados.distribuicao_classificacao_serie) && dados.distribuicao_classificacao_serie.length
    ? dados.distribuicao_classificacao_serie : null;
  const criticos = k.atendimentos_criticos != null ? num(k.atendimentos_criticos) : (classif ? somaCampo(classif, 'critico') : null);
  const totalClassificados = classif ? FAIXAS_CLASSIFICACAO.reduce((acc, f) => acc + somaCampo(classif, f.chave), 0) : num(k.avaliados);
  const faixaCritica = FAIXAS_CLASSIFICACAO[0];
  const drillCritico = { faixa: { rotulo: faixaCritica.rotulo + ' (' + faixaCritica.min + '–' + faixaCritica.max + ')', min: faixaCritica.min, max: faixaCritica.max } };

  // ---------------------------------------------------------------- KPIs
  const refPeriodo = estado.periodoRotulo + (estado.baseData === 'conclusao' ? ' · por data de conclusão' : ' · por data de criação');
  const cardsPeriodo = [
    cardKpi({
      rotulo: 'Atendimentos',
      valor: nf.format(num(k.total_atendimentos)),
      apoio: nf.format(num(k.resolvidos)) + ' resolvidos · ' + nf.format(num(k.transferidos)) + ' transferidos',
      drill: {}
    }),
    cardKpi({
      rotulo: 'Taxa de resolução',
      valor: nf1.format(num(k.taxa_resolucao_pct)) + '%',
      medidorPct: num(k.taxa_resolucao_pct),
      apoio: nf.format(num(k.resolvidos)) + ' resolvidos sem humano',
      drill: { status: 'resolvido' }
    }),
    cardKpi({
      rotulo: 'Atendimentos críticos',
      valor: criticos !== null ? nf.format(criticos) : '—',
      alerta: num(criticos) > 0,
      apoio: criticos !== null
        ? 'nota 0–49' + (totalClassificados ? ' · ' + nf1.format(pct(criticos, totalClassificados)) + '% dos avaliados' : '')
        : 'nota 0–49 — sem dado no período',
      drill: drillCritico
    }),
    cardKpi({
      rotulo: 'Falhas críticas da IA',
      valor: nf.format(totalFalhasIa),
      alerta: totalFalhasIa > 0,
      apoio: num(k.avaliados) ? nf1.format(pct(totalFalhasIa, num(k.avaliados))) + '% dos avaliados' : 'atendimentos com falha crítica',
      sinal: 'falha_ia'
    }),
    cardKpi({
      rotulo: 'Clientes insatisfeitos',
      valor: nf.format(num(k.clientes_insatisfeitos)),
      alerta: num(k.clientes_insatisfeitos) > 0,
      apoio: 'insatisfação detectada pela Supervisora',
      sinal: 'insatisfacao'
    })
  ].join('');

  // "Agora": fila de conversas do time (mesma leitura do painel de Pós-venda), independe do período.
  const fila = dados.fila_operacao || null;
  const r = (fila && fila.resumo) || {};
  const h = (v) => v == null ? '—' : nf.format(Math.round(num(v))) + ' h';
  const cardsAgora = fila ? [
    cardKpi({
      rotulo: 'Conversas ativas',
      drill: { fila: 'ativas', filaColaborador: estado.colaboradorNome || undefined },
      valor: nf.format(num(r.ativas)),
      apoio: 'abertas e com mensagem nos últimos ' + nf.format(num(fila.janela_dias) || 30) + ' dias'
    }),
    cardKpi({
      rotulo: 'Aguardando a equipe',
      drill: { fila: 'aguardando', filaColaborador: estado.colaboradorNome || undefined },
      valor: nf.format(num(r.aguardando)),
      alerta: num(r.aguardando) > 0,
      apoio: num(r.ativas) ? nf1.format(pct(num(r.aguardando), num(r.ativas))) + '% das ativas · última mensagem é do cliente' : 'última mensagem é do cliente'
    }),
    cardKpi({
      rotulo: 'Tempo médio sem resposta',
      drill: { fila: 'aguardando', filaColaborador: estado.colaboradorNome || undefined },
      valor: h(r.media_horas_sem_resposta),
      apoio: 'mediana ' + h(r.mediana_horas_sem_resposta) + ' · horas corridas'
    }),
    cardKpi({
      rotulo: 'Sem resposta há +24 h',
      drill: { fila: 'mais_24h', filaColaborador: estado.colaboradorNome || undefined },
      valor: nf.format(num(r.mais_24h)),
      alerta: num(r.mais_24h) > 0,
      apoio: nf.format(num(r.mais_168h)) + ' há mais de 7 dias'
    }),
    cardKpi({
      rotulo: 'Clientes irritados ou insatisfeitos',
      drill: { fila: 'irritados', filaColaborador: estado.colaboradorNome || undefined },
      valor: nf.format(num(r.irritados)),
      alerta: num(r.irritados) > 0,
      apoio: plural(num(r.risco_alto), 'com risco alto', 'com risco alto') + ' (OAB, Procon, Reclame Aqui…)'
    }),
    cardKpi({
      rotulo: 'Casos críticos',
      drill: { fila: 'critica', filaColaborador: estado.colaboradorNome || undefined },
      valor: nf.format(num(r.criticas)),
      alerta: num(r.criticas) > 0,
      apoio: '+ ' + plural(num(r.altas), 'de prioridade alta', 'de prioridade alta')
    })
  ].join('') : '';

  const kpis = $('kpis-visao');
  kpis.className = 'vg-kpis vg-kpis--agrupado' + (fila ? ' vg-kpis--empilhado' : '');
  kpis.innerHTML = `<div class="vg-kpi-grupo">
      <div class="vg-kpi-grupo__topo"><span class="vg-kpi-grupo__rotulo">No período</span><span class="vg-kpi-grupo__ref">${escapeHtml(refPeriodo)}</span></div>
      <div class="vg-kpi-grupo__cards">${cardsPeriodo}</div>
    </div>` + (fila ? `
    <div class="vg-kpi-grupo vg-kpi-grupo--agora">
      <div class="vg-kpi-grupo__topo"><span class="vg-kpi-grupo__rotulo"><i class="vg-pulso" aria-hidden="true"></i>Agora · fila de conversas</span><span class="vg-kpi-grupo__ref">independe do período · ${escapeHtml(estado.colaboradorNome || 'time de Sucesso do Cliente')} · atualizado às ${fila.gerado_em ? hf.format(new Date(fila.gerado_em)) : '—'}</span>
      <button class="vg-link vg-link--topo" type="button" data-rolar="fila">ver quadro e prioridades ↓</button></div>
      <div class="vg-kpi-grupo__cards vg-kpi-grupo__cards--agora">${cardsAgora}</div>
    </div>` : '');

  // ------------------------------------------------------------- Blocos
  const tipos = dados.tipos_atendimento || [];
  const temNotaTipo = tipos.some(t => t.nota_media != null);
  const colabQ = dados.colaboradores_qualidade || null;
  const infoColab = infoQualidadeColaboradores(colabQ);

  $('graficos-visao').className = 'vg-graficos vg-graficos--blocos';
  $('graficos-visao').innerHTML =
    blocoVisao('fila', 'Fila agora, por colaborador', 'quem tem cliente esperando e há quanto tempo — clique em um nome ou número para abrir essas conversas na aba Atendimentos',
      cardGrafico('g-fila-quadro', 'Quadro por colaborador', 'conversas ativas do time; horas corridas desde a 1ª mensagem do cliente ainda sem resposta', true) +
      cardGrafico('g-fila-tempo', 'Tempo médio sem resposta', 'média em horas das conversas aguardando a equipe, com a quantidade ao lado; em destaque acima de 7 dias', true),
      'vg-bloco--risco', 'agora') +
    blocoVisao('prioridades', 'O que priorizar', 'casos críticos e de prioridade alta de cada colaborador, com o trecho do cliente que gerou o alerta e os atalhos para o Bitrix24 — “ver todos” abre a lista completa na aba Atendimentos',
      '<div class="vg-card vg-card--largo"><div id="g-prioridades"></div></div>', 'vg-bloco--risco', 'agora') +
    blocoVisao('qualidade', 'Qualidade', 'como cada colaborador do time de Sucesso do Cliente se sai no geral e em cada critério — só humanos, metodologia nova (nota de 0 a 4) · no período. Clique em um número para abrir os atendimentos na aba Atendimentos',
      cardGrafico('g-colab-media', 'Média geral por colaborador', 'nota de 0 a 4, com a faixa gerencial e o critério mais baixo de cada pessoa', true) +
      cardGrafico('g-colab-criterios', 'Média por critério e colaborador', 'nota de 0 a 100 — o clique abre os atendimentos da pessoa que não atenderam o critério; “—” = critério não aplicável, nunca zero', true),
      'vg-bloco--padrao', 'período') +
    blocoVisao('diagnostico', 'Diagnóstico da IA', 'onde a Sofia erra ou transfere — no período. Clique em uma linha para abrir esses atendimentos na aba Atendimentos',
      cardGrafico('g-falhas', 'Motivos de falha crítica', 'atendimentos por motivo') +
      cardGrafico('g-tipos', 'Tipos de atendimento',
        temNotaTipo ? 'volume e nota média da Sofia por tipo, do pior para o melhor' : 'volume por tipo de atendimento') +
      cardGrafico('g-transferencia', 'Motivos de transferência', 'transferências por motivo'),
      'vg-bloco--padrao', 'período');

  pintarFila(fila);
  pintarQualidadeColaboradores(colabQ, infoColab);

  const totalFalhas = somaCampo(falhaLista, 'quantidade');
  tabelaDrill('g-falhas', falhaLista.slice().sort((a, b) => num(b.quantidade) - num(a.quantidade)), {
    rotulo: 'Motivo', campo: 'motivo',
    drill: d => ({ motivoFalha: d.motivo }),
    colunas: [
      { titulo: 'Atendimentos', valor: d => num(d.quantidade) },
      { titulo: '% das falhas', valor: d => pct(num(d.quantidade), totalFalhas), formato: v => nf1.format(v) + '%', semClique: true }
    ]
  });
  const totalTipos = somaCampo(tipos, 'quantidade');
  const colunasTipo = [
    { titulo: 'Atendimentos', valor: d => num(d.quantidade) },
    { titulo: '% do total', valor: d => pct(num(d.quantidade), totalTipos), formato: v => nf1.format(v) + '%', semClique: true }
  ];
  if (temNotaTipo) colunasTipo.push({ titulo: 'Nota média da Sofia', valor: d => d.nota_media == null ? null : num(d.nota_media), alerta: v => v < LIMITE_CRITERIO_OK });
  tabelaDrill('g-tipos', tipos.slice().sort(temNotaTipo
    ? (a, b) => (a.nota_media == null) - (b.nota_media == null) || num(a.nota_media) - num(b.nota_media)
    : (a, b) => num(b.quantidade) - num(a.quantidade)), {
    rotulo: 'Tipo', campo: 'tipo',
    drill: d => ({ tipoAtendimento: d.tipo }),
    colunas: colunasTipo
  });
  const transf = dados.motivos_transferencia || [];
  const totalTransf = somaCampo(transf, 'quantidade');
  tabelaDrill('g-transferencia', transf.slice().sort((a, b) => num(b.quantidade) - num(a.quantidade)), {
    rotulo: 'Motivo', campo: 'motivo',
    drill: d => ({ motivoTransferencia: d.motivo }),
    colunas: [
      { titulo: 'Transferências', valor: d => num(d.quantidade) },
      { titulo: '% do total', valor: d => pct(num(d.quantidade), totalTransf), formato: v => nf1.format(v) + '%', semClique: true }
    ]
  });

  ocultarBlocosVazios($('graficos-visao'));
}

// -----------------------------------------------------------------------------
// Fila de conversas (Visão geral de Sucesso do Cliente)
//
// Lê `fila_operacao` do endpoint de métricas:
//   { gerado_em, janela_dias, resumo: {...},
//     por_colaborador: [{ colaborador, ativas, aguardando, media_horas_sem_resposta,
//       mediana_horas_sem_resposta, maior_espera_horas, mais_24h, mais_168h,
//       irritados, risco_alto, criticas, altas }],
//     prioridades: [{ session_id, chat_id, deal_id, cliente, colaborador, prioridade,
//       horas_sem_resposta, aguardando, risco_alto, irritacao, trecho_evidencia, ultima_msg_cliente }] }
// Prioridade (mesma régua do painel de Pós-venda): risco alto 40 · irritação 20 ·
// espera 24h 5 / 72h 15 / 7d 20 / 30d 25 · 3+ mensagens sem resposta 5.
// Crítica ≥ 50 · Alta ≥ 30. Nada é recalculado aqui.
// -----------------------------------------------------------------------------
const PRIORIDADES_POR_COLABORADOR = 5;
const ROTULO_PRIORIDADE = { critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa' };

function horasLegiveis(v) {
  if (v == null) return '—';
  const n = num(v);
  return n >= 48 ? nf.format(Math.round(n)) + ' h (' + nf1.format(n / 24) + ' d)' : nf.format(Math.round(n)) + ' h';
}

function pintarFila(fila) {
  const elQuadro = $('g-fila-quadro');
  const elTempo = $('g-fila-tempo');
  const elPrio = $('g-prioridades');
  if (!elQuadro || !elPrio) return;

  if (!fila) {
    const vazio = blocoVazio('Fila indisponível', 'A API ainda não devolve a fila de conversas (fila_operacao). Publique a versão nova do workflow da API do painel.');
    elQuadro.innerHTML = vazio;
    elTempo.closest('.vg-card').hidden = true;
    elPrio.innerHTML = vazio;
    return;
  }

  const lista = (fila.por_colaborador || []).filter(c => nomeDoTime(c.colaborador));
  // Célula numérica; com `tipo`, o número abre a aba Atendimentos filtrada por esse recorte da fila.
  const cel = (v, alerta, tipo, colab) => {
    const txt = v == null ? '—' : nf.format(Math.round(num(v)));
    const cls = 'vg-fila__num' + (alerta && num(v) > 0 ? ' vg-fila__num--alerta' : '');
    if (!tipo || v == null || num(v) === 0) return `<td class="${cls}">${txt}</td>`;
    const titulo = 'ver ' + ROTULOS_FILA[tipo].toLowerCase() + (colab ? ' — ' + colab : ' — time') + ' na aba Atendimentos';
    return `<td class="${cls}">${numDrill(txt, { fila: tipo, filaColaborador: colab || undefined }, titulo)}</td>`;
  };
  const soma = (campo) => lista.reduce((a, c) => a + num(c[campo]), 0);
  if (!lista.length) {
    elQuadro.innerHTML = blocoVazio('Nenhuma conversa ativa', 'O time não tem conversas abertas com mensagem nos últimos 30 dias.');
  } else {
    elQuadro.innerHTML = `<div class="vg-matriz-wrap"><table class="vg-fila">
      <thead><tr>
        <th scope="col" class="vg-fila__nome">Colaborador</th>
        <th scope="col">Ativas</th><th scope="col">Aguardando</th>
        <th scope="col" title="média das horas sem resposta das conversas aguardando">Média sem resposta (h)</th>
        <th scope="col">Maior espera (h)</th><th scope="col">+24 h</th><th scope="col">+7 dias</th>
        <th scope="col" title="insatisfação detectada pela Supervisora ou termos de irritação na mensagem do cliente">Irritados</th>
        <th scope="col" title="OAB, Procon, Reclame Aqui, consumidor.gov, troca de advogado">Risco alto</th>
        <th scope="col">Críticos</th><th scope="col">Alta</th>
      </tr></thead>
      <tbody>${lista.map(c => `<tr>
        <th scope="row" class="vg-fila__nome"><button class="vg-fila__pessoa" type="button" ${drillAttr({ fila: 'ativas', filaColaborador: c.colaborador })} title="ver as conversas ativas de ${escapeHtml(c.colaborador)} na aba Atendimentos">${escapeHtml(c.colaborador)} <span aria-hidden="true">↗</span></button></th>
        ${cel(c.ativas, false, 'ativas', c.colaborador)}${cel(c.aguardando, false, 'aguardando', c.colaborador)}${cel(c.media_horas_sem_resposta, false, 'aguardando', c.colaborador)}${cel(c.maior_espera_horas, false, 'aguardando', c.colaborador)}
        ${cel(c.mais_24h, false, 'mais_24h', c.colaborador)}${cel(c.mais_168h, true, 'mais_168h', c.colaborador)}${cel(c.irritados, false, 'irritados', c.colaborador)}${cel(c.risco_alto, true, 'risco_alto', c.colaborador)}${cel(c.criticas, true, 'critica', c.colaborador)}${cel(c.altas, false, 'alta', c.colaborador)}
      </tr>`).join('')}</tbody>
      ${lista.length > 1 ? `<tfoot><tr><th scope="row" class="vg-fila__nome">Time</th>
        ${cel(soma('ativas'), false, 'ativas')}${cel(soma('aguardando'), false, 'aguardando')}${cel(fila.resumo && fila.resumo.media_horas_sem_resposta, false, 'aguardando')}<td class="vg-fila__num">—</td>
        ${cel(soma('mais_24h'), false, 'mais_24h')}${cel(soma('mais_168h'), false, 'mais_168h')}${cel(soma('irritados'), false, 'irritados')}${cel(soma('risco_alto'), false, 'risco_alto')}${cel(soma('criticas'), false, 'critica')}${cel(soma('altas'), false, 'alta')}</tr></tfoot>` : ''}
    </table></div>
    <p class="vg-card__apoio vg-nota-rodape">Fonte: conversas de Sucesso do Cliente abertas no Supabase com mensagem nos últimos 30 dias. Avisos automáticos (“irei cuidar do seu atendimento”, encerramento) não contam como resposta. Os números podem diferir do Contact Center do Bitrix24, que considera o status da conversa e o funil do negócio.</p>`;
  }

  graficoBarrasH(elTempo, lista.filter(c => num(c.aguardando) > 0), 'colaborador', 'media_horas_sem_resposta', {
    ignorarNulos: true,
    formatador: v => nf.format(Math.round(v)) + ' h',
    campoSecundario: 'aguardando',
    formatadorSecundario: v => nf.format(num(v)) + ' aguardando',
    corPorValor: v => v >= 168 ? 'var(--vg-faixa-critico)' : 'var(--ae-serie-4)',
    mensagemVazio: ['Ninguém aguardando resposta', 'Nenhuma conversa do time está com a última mensagem do cliente.'],
    aoClicarItem: (d) => irParaAtendimentos({ fila: 'aguardando', filaColaborador: d.colaborador })
  });

  // ---- O que priorizar: até 5 casos por colaborador, na ordem do quadro ----
  const prio = (fila.prioridades || []).filter(p => nomeDoTime(p.colaborador));
  if (!prio.length) {
    elPrio.innerHTML = blocoVazio('Nenhum caso crítico ou de prioridade alta', 'Sem sinais de risco, irritação ou espera longa nas conversas ativas do time.');
    return;
  }
  const ordemNomes = lista.map(c => c.colaborador);
  const grupos = {};
  prio.forEach(p => { const n = nomeDoTime(p.colaborador); (grupos[n] = grupos[n] || []).push(p); });
  const nomes = Object.keys(grupos).sort((a, b) => {
    const ca = grupos[a].filter(p => p.prioridade === 'critica').length, cb = grupos[b].filter(p => p.prioridade === 'critica').length;
    return cb - ca || grupos[b].length - grupos[a].length || ordemNomes.indexOf(a) - ordemNomes.indexOf(b);
  });
  const caso = (p) => {
    const sinais = [];
    if (p.risco_alto) sinais.push('risco alto');
    if (p.irritacao) sinais.push(p.insatisfacao ? 'insatisfação' : 'irritação');
    if (num(p.msgs_cliente_aguardando) >= 3) sinais.push(nf.format(num(p.msgs_cliente_aguardando)) + ' mensagens sem resposta');
    const espera = p.aguardando ? horasLegiveis(p.horas_sem_resposta) + ' sem resposta' : 'já respondido — acompanhar';
    const trecho = p.trecho_evidencia || p.ultima_msg_cliente;
    const neg = linkNegocio(p.deal_id), conv = linkConversa(p.chat_id);
    return `<li class="vg-prio vg-prio--${escapeHtml(p.prioridade)}">
      <span class="vg-prio__selo">${escapeHtml(ROTULO_PRIORIDADE[p.prioridade] || p.prioridade)}</span>
      <div class="vg-prio__corpo">
        <p class="vg-prio__titulo"><b>${escapeHtml(String(p.cliente || 'Cliente sem nome').replace(/\s+/g, ' '))}</b><span>${escapeHtml(espera)}${sinais.length ? ' · ' + escapeHtml(sinais.join(' · ')) : ''}</span></p>
        ${trecho ? `<p class="vg-prio__trecho">“${escapeHtml(trecho)}${String(trecho).length >= 180 ? '…' : ''}”</p>` : ''}
        <p class="vg-prio__links">${conv ? `<a href="${conv}" target="_blank" rel="noopener">Conversa ↗</a>` : ''}${neg ? `<a href="${neg}" target="_blank" rel="noopener">Negócio ↗</a>` : '<span>sem negócio vinculado</span>'}</p>
      </div>
    </li>`;
  };
  elPrio.innerHTML = '<div class="vg-prio-grade">' + nomes.map(n => {
    const itens = grupos[n];
    const crit = itens.filter(p => p.prioridade === 'critica').length;
    return `<section class="vg-prio-grupo">
      <header><b>${escapeHtml(n)}</b><span>${crit ? plural(crit, 'crítico', 'críticos') + ' · ' : ''}${plural(itens.length - crit, 'alta', 'altas')}
        · <button class="vg-link" type="button" ${drillAttr({ fila: 'critica_alta', filaColaborador: n })} title="abrir os casos críticos e de prioridade alta de ${escapeHtml(n)} na aba Atendimentos">ver todos →</button></span></header>
      <ol>${itens.slice(0, PRIORIDADES_POR_COLABORADOR).map(caso).join('')}</ol>
      ${itens.length > PRIORIDADES_POR_COLABORADOR ? `<p class="vg-card__apoio">+ ${plural(itens.length - PRIORIDADES_POR_COLABORADOR, 'outro caso', 'outros casos')} — a lista mostra os ${PRIORIDADES_POR_COLABORADOR} de maior prioridade; “ver todos” abre a lista completa</p>` : ''}
    </section>`;
  }).join('') + '</div>' +
  '<p class="vg-card__apoio vg-nota-rodape">Sinais por palavra-chave na mensagem do cliente (OAB, Procon, Reclame Aqui, consumidor.gov, troca de advogado; descaso, absurdo, “ninguém responde”…) e insatisfação detectada pela Supervisora. Confira sempre o trecho antes de agir.</p>';
}

// -----------------------------------------------------------------------------
// Qualidade dos colaboradores (Visão geral de Sucesso do Cliente)
//
// Os dois gráficos leem `colaboradores_qualidade`, devolvido pelo endpoint de
// métricas (mesmos filtros da aba Atendimentos, mesma view de auditoria humana):
//   { escala_max: 4, criterios: [nome…],
//     colaboradores: [{ colaborador, avaliacoes, media_nota, criterios: [{ criterio, media, quantidade }] }],
//     equipe: { avaliacoes, media_nota, criterios: [...] },
//     fora_do_grafico: { sem_colaborador_identificado, escala_anterior } }
// O painel só ordena e desenha: nenhuma média é recalculada aqui. Critério sem
// avaliação (media = null) aparece como "—", nunca como zero.
// -----------------------------------------------------------------------------
const MIN_AVALIACOES_COLABORADOR = 5;  // sinalização visual: poucas avaliações no período
const MIN_AVALIACOES_CRITERIO = 3;     // idem, por critério

// Faixa gerencial (mesmos cortes de FAIXAS_CLASSIFICACAO: 85 / 70 / 50 % da nota máxima).
function faixaDePct(p) {
  const ordem = FAIXAS_CLASSIFICACAO.slice().sort((a, b) => b.min - a.min);
  return ordem.find(f => p >= f.min) || FAIXAS_CLASSIFICACAO[0];
}

function plural(n, um, varios) { return nf.format(n) + ' ' + (n === 1 ? um : varios); }

function infoQualidadeColaboradores(q) {
  if (estado.colaborador === 'ia' || estado.componente === 'ia') return { situacao: 'somente_ia' };
  if (!q || !Array.isArray(q.colaboradores)) return { situacao: 'indisponivel' };

  // Só o time de Sucesso do Cliente, em ordem alfabética (a API já restringe; aqui é garantia).
  const lista = q.colaboradores
    .filter(c => c && nomeDoTime(c.colaborador) && num(c.avaliacoes) > 0 && c.media_nota != null)
    .map(c => Object.assign({}, c, { colaborador: nomeDoTime(c.colaborador) }))
    .sort((a, b) => porNome(a.colaborador, b.colaborador));
  // Com um colaborador escolhido no filtro, não há "equipe": só os dados dele.
  const equipe = !estado.colaboradorNome && q.equipe && num(q.equipe.avaliacoes) > 0 && q.equipe.media_nota != null ? q.equipe : null;

  const fora = q.fora_do_grafico || {};
  const notas = [];
  if (num(fora.sem_colaborador_identificado) > 0) {
    notas.push(plural(num(fora.sem_colaborador_identificado), 'avaliação sem colaborador identificado ficou', 'avaliações sem colaborador identificado ficaram') + ' fora');
  }
  if (num(fora.outros_colaboradores) > 0) {
    notas.push(plural(num(fora.outros_colaboradores), 'avaliação de colaborador fora do time de Sucesso do Cliente ficou', 'avaliações de colaboradores fora do time de Sucesso do Cliente ficaram') + ' fora');
  }
  if (num(fora.escala_anterior) > 0) {
    notas.push(plural(num(fora.escala_anterior), 'avaliação da metodologia anterior (0–100) ficou', 'avaliações da metodologia anterior (0–100) ficaram') + ' fora');
  }
  return { situacao: lista.length ? 'ok' : 'vazio', lista, equipe, nomesCriterios: Array.isArray(q.criterios) ? q.criterios : [], notaFora: notas.join(' · ') };
}

function estadoVazioColaboradores(info) {
  if (info.situacao === 'somente_ia') {
    return blocoVazio('Somente colaboradores humanos',
      'O filtro atual isola a IA (Sofia). Em “Responsável” escolha colaboradores e, em “Componente avaliado”, IA e humano ou somente humano.');
  }
  if (info.situacao === 'indisponivel') {
    return blocoVazio('Dados dos colaboradores indisponíveis',
      'A API de métricas ainda não devolve “colaboradores_qualidade”. Publique a versão atualizada do workflow da API.');
  }
  return blocoVazio('Nenhuma avaliação de colaborador nos filtros atuais',
    'Só entram avaliações já concluídas da metodologia nova (nota de 0 a 4) de colaboradores do time de Sucesso do Cliente.' + (info.notaFora ? ' ' + info.notaFora + '.' : ''));
}

function legendaFaixas(formatar) {
  return '<div class="vg-legenda vg-legenda--faixas">' + FAIXAS_CLASSIFICACAO.slice().sort((a, b) => b.min - a.min).map((f, i, todas) => {
    const acima = todas[i - 1];
    const texto = !acima ? '≥ ' + formatar(f.min) : f.min === 0 ? '< ' + formatar(acima.min) : formatar(f.min) + ' a < ' + formatar(acima.min);
    return `<span class="vg-legenda__item"><i class="vg-legenda__cor" style="background:${f.cor}"></i>${escapeHtml(f.rotulo)} <b>${escapeHtml(texto)}</b></span>`;
  }).join('') + '</div>';
}

// Nome clicável (destaca o colaborador nos dois gráficos) + atalho para os atendimentos auditados dele.
function celulaNomeColaborador(nome) {
  const ativo = estado.destaqueColab === nome;
  return `<button class="vg-colab-nome" type="button" data-destacar="${escapeHtml(nome)}" aria-pressed="${ativo}" title="${ativo ? 'Remover destaque' : 'Destacar ' + escapeHtml(nome) + ' nos gráficos'}">${escapeHtml(nome)}</button>` +
    `<button class="vg-colab-link" type="button" data-ver-atend="${escapeHtml(nome)}" title="Ver os atendimentos auditados de ${escapeHtml(nome)}" aria-label="Ver os atendimentos auditados de ${escapeHtml(nome)}">↗</button>`;
}

function avisoDestaque() {
  return estado.destaqueColab
    ? `<p class="vg-destaque-aviso">Em destaque: <b>${escapeHtml(estado.destaqueColab)}</b> <button class="vg-link" type="button" data-destacar="${escapeHtml(estado.destaqueColab)}">limpar destaque</button></p>`
    : '';
}

function pintarQualidadeColaboradores(q, info) {
  const elMedia = $('g-colab-media');
  const elCriterios = $('g-colab-criterios');
  if (!elMedia || !elCriterios) return;
  estado.colabRender = { q, info };

  if (info.situacao !== 'ok') {
    elMedia.innerHTML = estadoVazioColaboradores(info);
    elCriterios.innerHTML = estadoVazioColaboradores(info);
    return;
  }
  if (estado.destaqueColab && !info.lista.some(c => c.colaborador === estado.destaqueColab)) estado.destaqueColab = null;
  const dest = estado.destaqueColab;
  elMedia.classList.toggle('tem-destaque', !!dest);
  elCriterios.classList.toggle('tem-destaque', !!dest);

  const rodape = info.notaFora ? `<p class="vg-card__apoio vg-nota-rodape">${escapeHtml(info.notaFora)} — não entram nas médias.</p>` : '';
  const pouco = info.lista.some(c => num(c.avaliacoes) < MIN_AVALIACOES_COLABORADOR);

  // Quadros no padrão da fila: números simples; em rosa só a faixa Crítica
  // (< 50% da nota máxima). Cada número abre os atendimentos na aba Atendimentos.
  const nomes = info.nomesCriterios.length ? info.nomesCriterios : ((info.lista[0] && info.lista[0].criterios) || []).map(c => c.criterio);
  const LIMITE_DESTAQUE = FAIXAS_CLASSIFICACAO.find(f => f.chave === 'regular').min; // 50
  const abaixo = (p) => p < LIMITE_DESTAQUE;
  const criteriosValidos = (c) => (c.criterios || []).filter(x => x.media != null && num(x.quantidade) > 0);
  const notaEscala = (v) => nf2.format(v * ESCALA_NOVA_COLABORADOR / 100);
  const legenda = `<p class="vg-card__apoio vg-quadro-legenda">Faixas: Excelente ≥ ${notaEscala(85)} · Bom ≥ ${notaEscala(70)} · Regular ≥ ${notaEscala(50)} · Crítico &lt; ${notaEscala(50)} (de 4). <span class="vg-quadro-legenda__alerta">Em destaque</span>: faixa Crítica.</p>`;

  // ---- Quadro 1: média geral por colaborador ----
  const faixaCel = (f) => `<td class="vg-fila__txt"><span class="vg-faixa"><i style="background:${f.cor}"></i>${escapeHtml(f.rotulo)}</span></td>`;
  const linha1 = (c, equipe) => {
    const valor = num(c.media_nota);
    const p = pctDaNota(valor, ESCALA_NOVA_COLABORADOR);
    const faixa = faixaDePct(p);
    const poucas = !equipe && num(c.avaliacoes) < MIN_AVALIACOES_COLABORADOR;
    const patchPessoa = equipe ? null : { colaborador: c.colaborador };
    const piorItem = criteriosValidos(c).sort((a, b) => num(a.media) - num(b.media))[0];
    const tituloPessoa = equipe ? '' : 'ver os atendimentos auditados de ' + c.colaborador + ' na aba Atendimentos';
    const avaliacoes = nf.format(num(c.avaliacoes));
    const nota = nf2.format(valor);
    let pior = '<td class="vg-fila__txt vg-fila__num--nd">—</td>';
    if (piorItem) {
      const pv = num(piorItem.media);
      const texto = `${escapeHtml(piorItem.criterio)} · ${nf.format(Math.round(pv))}`;
      const patchCrit = Object.assign({ criterio: piorItem.criterio, criterioComponente: 'humano' }, patchPessoa || {});
      pior = `<td class="vg-fila__txt${abaixo(pv) ? ' vg-fila__num--alerta' : ''}">${numDrill(texto, patchCrit, 'ver os atendimentos ' + (equipe ? 'do time' : 'de ' + c.colaborador) + ' que não atenderam ' + piorItem.criterio)}</td>`;
    }
    return `<tr class="${!equipe && dest === c.colaborador ? 'is-destaque' : ''}${poucas ? ' vg-fila__linha--pouco' : ''}">
      <th scope="row" class="vg-fila__nome">${equipe ? 'Média da equipe' : `<span class="vg-colab-rotulo">${celulaNomeColaborador(c.colaborador)}</span>`}</th>
      <td class="vg-fila__num">${equipe ? avaliacoes : numDrill(avaliacoes, patchPessoa, tituloPessoa)}</td>
      <td class="vg-fila__num${abaixo(p) ? ' vg-fila__num--alerta' : ''}">${equipe ? nota : numDrill(nota, patchPessoa, tituloPessoa)}</td>
      ${faixaCel(faixa)}${pior}
    </tr>`;
  };
  elMedia.innerHTML = legenda + avisoDestaque() +
    `<div class="vg-matriz-wrap"><table class="vg-fila vg-fila--compacta vg-quadro">
      <thead><tr><th scope="col" class="vg-fila__nome">Colaborador</th><th scope="col">Avaliações</th><th scope="col">Nota média (0–4)</th><th scope="col" class="vg-fila__txt">Faixa</th><th scope="col" class="vg-fila__txt">Critério mais baixo (0–100)</th></tr></thead>
      <tbody>${info.lista.map(c => linha1(c, false)).join('')}</tbody>
      ${info.equipe ? `<tfoot>${linha1(info.equipe, true)}</tfoot>` : ''}
    </table></div>` +
    (pouco ? `<p class="vg-card__apoio vg-nota-rodape">Linhas esmaecidas: menos de ${MIN_AVALIACOES_COLABORADOR} avaliações no período — leia com cautela.</p>` : '') + rodape;

  // ---- Quadro 2: média por critério e colaborador (0-100) ----
  const celula = (c, nome, rotuloLinha, pessoa) => {
    const item = (c.criterios || []).find(x => x.criterio === nome);
    const qtd = item ? num(item.quantidade) : 0;
    if (!item || item.media == null || qtd === 0) {
      return `<td class="vg-fila__num vg-fila__num--nd" title="${escapeHtml(rotuloLinha + ' · ' + nome)}: critério não aplicável nos atendimentos do período">—</td>`;
    }
    const valor = num(item.media);
    const faixa = faixaDePct(valor);
    const poucas = qtd < MIN_AVALIACOES_CRITERIO;
    const titulo = `${rotuloLinha} · ${nome}: ${nf1.format(valor)} de 100 (${faixa.rotulo}) em ${nf.format(qtd)} ${qtd === 1 ? 'avaliação' : 'avaliações'}${poucas ? ', poucas' : ''} — clique para ver os atendimentos que não atenderam o critério`;
    const patch = Object.assign({ criterio: nome, criterioComponente: 'humano' }, pessoa ? { colaborador: pessoa } : {});
    return `<td class="vg-fila__num${abaixo(valor) ? ' vg-fila__num--alerta' : ''}${poucas ? ' vg-fila__num--pouco' : ''}">${numDrill(nf.format(Math.round(valor)), patch, titulo)}</td>`;
  };
  const poucoCrit = info.lista.concat(info.equipe ? [info.equipe] : []).some(c => (c.criterios || []).some(x => x.media != null && num(x.quantidade) > 0 && num(x.quantidade) < MIN_AVALIACOES_CRITERIO));
  elCriterios.innerHTML = `<p class="vg-card__apoio vg-quadro-legenda"><span class="vg-quadro-legenda__alerta">Em destaque</span>: abaixo de ${LIMITE_DESTAQUE} (faixa Crítica).</p>` + avisoDestaque() +
    `<div class="vg-matriz-wrap"><table class="vg-fila vg-quadro">
      <thead><tr><th scope="col" class="vg-fila__nome">Colaborador</th>${nomes.map(n => `<th scope="col">${escapeHtml(n)}</th>`).join('')}</tr></thead>
      <tbody>${info.lista.map(c => `<tr class="${dest === c.colaborador ? 'is-destaque' : ''}"><th scope="row" class="vg-fila__nome"><span class="vg-colab-rotulo">${celulaNomeColaborador(c.colaborador)}</span><small>${nf.format(num(c.avaliacoes))} aval.</small></th>${nomes.map(n => celula(c, n, c.colaborador, c.colaborador)).join('')}</tr>`).join('')}</tbody>
      ${info.equipe ? `<tfoot><tr><th scope="row" class="vg-fila__nome">Média da equipe<small>${nf.format(num(info.equipe.avaliacoes))} aval.</small></th>${nomes.map(n => celula(info.equipe, n, 'Média da equipe', null)).join('')}</tr></tfoot>` : ''}
    </table></div>` +
    (poucoCrit ? `<p class="vg-card__apoio vg-nota-rodape">Valores em itálico: menos de ${MIN_AVALIACOES_CRITERIO} avaliações no critério — leia com cautela. Passe o mouse sobre um valor para ver a quantidade.</p>` : '');
}

// Destaque (só visual, sem nova consulta) e atalho para os atendimentos auditados do colaborador.
function destacarColaborador(nome) {
  estado.destaqueColab = estado.destaqueColab === nome ? null : nome;
  if (estado.colabRender) pintarQualidadeColaboradores(estado.colabRender.q, estado.colabRender.info);
}

function verAtendimentosDoColaborador(nome) {
  const n = nomeDoTime(nome);
  if (!n) return;
  // Mantém período, data de referência, status e demais filtros: só acrescenta o colaborador.
  estado.colaboradorNome = n;
  estado.colaborador = 'colaboradores';
  estado.pagina = 1;
  estado.dados = null;
  sincronizarSelectsFiltro();
  atualizarResumoFiltros();
  selecionarSecao('auditoria');
}

function ligarGraficosColaboradores() {
  $('graficos-visao').addEventListener('click', (e) => {
    const ver = e.target.closest('[data-ver-atend]');
    if (ver) { verAtendimentosDoColaborador(ver.dataset.verAtend); return; }
    const dst = e.target.closest('[data-destacar]');
    if (dst) destacarColaborador(dst.dataset.destacar);
  });
}

// =============================================================================
// Qualidade da IA
// =============================================================================
const CORES_FAIXA = ['var(--ae-serie-7)', 'var(--ae-serie-1)', 'var(--ae-serie-3)', 'var(--ae-serie-2)', 'var(--ae-serie-5)'];

function semFalhaCritica(motivo) {
  const m = String(motivo || '').trim().toLowerCase();
  return m === 'nenhuma' || m === 'nenhum' || m === '';
}

function pintarQualidade(dados) {
  const k = dados.kpis || {};
  const faixas = (dados.distribuicao_score_faixas || []).map((f, i) => ({ chave: f.chave, rotulo: f.rotulo, cor: CORES_FAIXA[i % CORES_FAIXA.length] }));

  const falhaCriticaLista = (dados.falha_critica || []).filter(f => !semFalhaCritica(f.motivo));
  const comFalhaCritica = Array.isArray(dados.falha_critica)
    ? falhaCriticaLista.reduce((acc, f) => acc + num(f.quantidade), 0)
    : num(k.com_falha_critica);

  $('kpis-qualidade').innerHTML = [
    cardKpi({
      rotulo: 'Efetividade média da IA',
      valor: k.efetividade_media_pct != null ? nf.format(num(k.efetividade_media_pct)) + '%' : '—',
      apoio: 'score da ' + (NOME_IA_AVALIADA[estado.agente] || 'IA') + ' no período',
      medidorPct: num(k.efetividade_media_pct)
    }),
    cardKpi({ rotulo: 'Atendimentos avaliados', valor: nf.format(num(k.avaliados)), apoio: 'com score da ' + (NOME_IA_AVALIADA[estado.agente] || 'IA') + ' no período' }),
    cardKpi({
      rotulo: 'Com falha crítica',
      valor: nf.format(comFalhaCritica),
      alerta: comFalhaCritica > 0,
      apoio: num(k.avaliados) ? nf1.format(pct(comFalhaCritica, num(k.avaliados))) + '% dos avaliados' : '—',
      sinal: 'falha_ia'
    })
  ].join('');

  $('graficos-qualidade').innerHTML =
    cardGrafico('q-distribuicao', 'Distribuição do score de efetividade', 'atendimentos por faixa de nota, ao longo do tempo', true, notaGranularidade(dados)) +
    cardGrafico('q-criterios', 'Critérios avaliados', 'taxa de aprovação por critério, com a quantidade avaliada ao lado') +
    cardGrafico('q-falha', 'Motivo de falha crítica', 'quantidade por motivo');

  graficoBarras('q-distribuicao', dados.distribuicao_score_serie, faixas, dados.granularidade);
  graficoBarrasH('q-criterios', dados.criterios, 'criterio', 'taxa_aprovacao_pct', {
    formatador: v => nf1.format(v) + '%',
    campoSecundario: 'quantidade_avaliada',
    formatadorSecundario: v => nf.format(num(v)) + ' aval.',
    cor: 'var(--ae-serie-2)',
    aoClicarItem: (d) => irParaAtendimentos({ criterio: d.criterio, criterioComponente: d.componente })
  });
  graficoBarrasH('q-falha', falhaCriticaLista, 'motivo', 'quantidade', {
    cor: 'var(--ae-serie-7)',
    aoClicarItem: (d) => irParaAtendimentos({ motivoFalha: d.motivo })
  });
}

// =============================================================================
// Atendimentos (auditoria)
// =============================================================================
const LARGURAS_COLUNA = {
  'Cliente': 16, 'Responsável': 10, 'Tipo': 8, 'Criado em': 9, 'Concluído em': 9,
  'Status': 8, 'Score': 7, 'Avaliação da Supervisora': 23, 'Sinais': 15, 'Feedbacks (Laila)': 10
};

function pintarColgroup() {
  $('tabela-colgroup').innerHTML = colunas()
    .map((nome) => `<col style="width:${LARGURAS_COLUNA[nome] || 10}%">`)
    .join('');
}

function colunas() {
  const base = ['Cliente', 'Responsável'];
  if (estado.departamento === 'sucesso_cliente') base.push('Tipo');
  base.push('Criado em');
  if (estado.departamento === 'sucesso_cliente') base.push('Concluído em');
  base.push('Status', 'Score', 'Avaliação da Supervisora', 'Sinais');
  if (podeDarFeedback()) base.push('Feedbacks (Laila)');
  return base;
}

function pintarChipsAuditoria(contadores) {
  const chips = CHIPS_AUDITORIA.filter(c =>
    (!c.soDepartamento || c.soDepartamento === estado.departamento) && (!c.precisaPermissao || podeDarFeedback())
  );
  $('chips-auditoria').innerHTML = chips.map(c => {
    const qtd = contadores && contadores[c.chave] != null ? `<span class="ae-chip__cont">${nf.format(contadores[c.chave])}</span>` : '';
    return `<button class="ae-chip${estado.sinais[c.chave] ? ' is-ativo' : ''}" type="button" data-sinal="${c.chave}">${escapeHtml(c.rotulo)}${qtd}</button>`;
  }).join('');
}

function skeletonTabela() {
  const total = colunas().length;
  pintarColgroup();
  $('tabela-cabecalho').innerHTML = '<tr>' + colunas().map(c => `<th>${escapeHtml(c)}</th>`).join('') + '</tr>';
  let html = '';
  for (let i = 0; i < 6; i++) {
    html += '<tr>' + Array.from({ length: total }, () => '<td><div class="vg-skel" style="height:13px"></div></td>').join('') + '</tr>';
  }
  $('tabela-corpo').innerHTML = html;
  $('tabela-meta').textContent = 'Carregando…';
  $('paginacao').innerHTML = '';
}

function badgeStatus(status) {
  const mapa = {
    qualificado: ['ae-badge--ok', 'Qualificado'],
    fechado: ['ae-badge--ok', 'Contrato fechado'],
    desqualificado: ['ae-badge--erro', 'Desqualificado'],
    resolvido: ['ae-badge--ok', 'Resolvido pela IA'],
    transferido: ['ae-badge--info', 'Transferido'],
    transferido_sem_atendimento: ['ae-badge--erro', 'Transferido e não atendido'],
    em_andamento: ['ae-badge--alerta', 'Em andamento'],
    concluido: ['ae-badge--info', 'Concluído']
  };
  const b = mapa[status];
  return b ? `<span class="ae-badge ${b[0]}">${b[1]}</span>` : '<span class="vg-vazio-celula">—</span>';
}

function celulaScore(item) {
  if (item.sem_avaliacao_humana) return '<span class="vg-vazio-celula">Sem avaliação humana disponível</span>';
  if (item.score_efetividade == null) {
    if (item.aguardando_prazo === true) return '<span class="vg-vazio-celula" title="Há pendência com o colaborador ainda dentro do prazo de resposta (1 dia útil, seg-sex 08h-17h). A nota sai quando o prazo vencer ou ele responder.">Aguardando prazo de resposta</span>';
    return item.auditado === false
      ? '<span class="vg-vazio-celula">Aguardando auditoria</span>'
      : '<span class="vg-vazio-celula">—</span>';
  }
  const v = num(item.score_efetividade);
  // escala_score só existe na nota do colaborador; a nota da IA é sempre 0-100.
  if (item.escala_score != null) {
    const nova = escalaDaNota(item.escala_score) === ESCALA_NOVA_COLABORADOR;
    const dica = nova ? `Nota do colaborador: ${nf2.format(v)} de 4 · ${classificacaoColaborador(v, item.escala_score)}`
      : 'Nota do colaborador na metodologia anterior (0 a 100) — não comparável com a nova nota (0 a 4)';
    return `<span class="vg-score ${nova ? 'vg-score--4pts' : 'vg-score--legado'}" title="${escapeHtml(dica)}">
      <span class="vg-score__valor">${notaFormatada(v, item.escala_score)}${nova ? '<span class="vg-score__max"> / 4</span>' : ''}</span>
      <span class="vg-score__medidor"><i style="width:${pctDaNota(v, item.escala_score)}%"></i></span>
      ${nova ? '' : '<span class="vg-score__legado">escala anterior</span>'}</span>`;
  }
  return `<span class="vg-score"><span class="vg-score__valor">${nf.format(v)}</span>
    <span class="vg-score__medidor"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></span></span>`;
}

// Bloco secundário exibido em "Colaboradores e IA" e "Somente IA": quando a
// sessão também tem uma avaliação real de colaborador (Sucesso do Cliente,
// via vw_qualidade_humana_sucesso_cliente), mostra as duas notas lado a lado
// em vez de só a nota da Sofia. Nunca substitui a avaliação da Sofia.
function celulaAvaliacaoColaborador(av) {
  if (!av) return '';
  const nome = escapeHtml(av.responsavel || 'Colaborador');
  let corpo;
  if (av.score_efetividade != null) {
    const nova = escalaDaNota(av.escala_score) === ESCALA_NOVA_COLABORADOR;
    const rotuloNota = `<b title="${nova ? 'Nota de 0 a 4' : 'Metodologia anterior (0 a 100)'}">${notaFormatada(av.score_efetividade, av.escala_score)}${nova ? ' / 4' : ''}</b>`;
    corpo = `${rotuloNota} — ${av.justificativa_avaliacao ? escapeHtml(av.justificativa_avaliacao) : '<span class="vg-vazio-celula">sem justificativa</span>'}`;
  } else if (av.aguardando_prazo === true) {
    corpo = 'Aguardando prazo de resposta';
  } else {
    corpo = av.auditado === false ? 'Aguardando auditoria' : '<span class="vg-vazio-celula">—</span>';
  }
  const falha = av.falha_critica && !semFalhaCritica(av.falha_critica)
    ? `<span class="vg-avaliacao-colaborador__falha"><span class="ae-badge ae-badge--erro">${escapeHtml(av.falha_critica)}</span></span>` : '';
  return `<div class="vg-avaliacao-colaborador"><span class="vg-avaliacao-colaborador__rotulo">Colaborador — ${nome}</span>${falha}${corpo}</div>`;
}

// Critérios avaliados no atendimento: atendido (✓), não atendido (✕) ou não
// se aplica (–, critério excluído do cálculo por renormalização). O status
// vem de `atendido` (true/false/null); só na ausência dele, uma `nota` por
// critério vira atendido quando >= LIMITE_CRITERIO_OK.
function statusCriterio(c) {
  if (c.atendido === true || c.atendido === false) return c.atendido;
  if (c.nota != null && c.nota !== '') return num(c.nota) >= LIMITE_CRITERIO_OK;
  return null;
}

function blocoCriterios(titulo, criterios, criterioEmFoco) {
  const lista = (criterios || []).filter(c => c && c.criterio);
  if (!lista.length) return '';
  const aplicaveis = lista.filter(c => statusCriterio(c) !== null);
  const atendidos = aplicaveis.filter(c => statusCriterio(c) === true).length;
  const linhas = lista.map(c => {
    const st = statusCriterio(c);
    const classe = st === true ? 'ok' : (st === false ? 'nao' : 'na');
    const icone = st === true ? '✓' : (st === false ? '✕' : '–');
    const texto = st === true ? 'atendido' : (st === false ? 'não atendido' : 'não se aplica');
    const foco = criterioEmFoco && criterioEmFoco === c.criterio ? ' is-foco' : '';
    const dica = c.criterio + ' — ' + texto + (c.nota != null && c.nota !== '' ? ' · nota ' + nf.format(num(c.nota)) : '') + (c.justificativa ? ' · ' + c.justificativa : '');
    return `<li class="vg-crit vg-crit--${classe}${foco}" title="${escapeHtml(dica)}">
        <span class="vg-crit__icone" aria-hidden="true">${icone}</span>
        <span class="vg-crit__nome">${escapeHtml(c.criterio)}</span>
        <span class="vg-sr"> — ${texto}</span>
      </li>`;
  }).join('');
  const placar = aplicaveis.length
    ? `<span class="vg-crits__placar${atendidos < aplicaveis.length ? ' is-falha' : ''}" title="${atendidos} de ${aplicaveis.length} critérios aplicáveis atendidos">${atendidos}/${aplicaveis.length}</span>`
    : '';
  return `<div class="vg-crits">
      <div class="vg-crits__topo"><span class="vg-crits__titulo" title="${escapeHtml(titulo)}">${escapeHtml(titulo)}</span>${placar}</div>
      <ul class="vg-crits__lista">${linhas}</ul>
    </div>`;
}

function celulaSinais(item) {
  const chips = [];
  // Sinais da fila de conversas (só quando a lista vem do filtro da fila).
  const f = item.fila;
  let trechoFila = '';
  if (f) {
    if (f.prioridade === 'critica' || f.prioridade === 'alta') chips.push(`<span class="ae-badge ae-badge--${f.prioridade === 'critica' ? 'erro' : 'alerta'}">prioridade ${escapeHtml(ROTULO_PRIORIDADE[f.prioridade].toLowerCase())}</span>`);
    const hs = num(f.horas_sem_resposta);
    const espera = hs >= 48 ? nf.format(Math.round(hs / 24)) + ' d' : nf.format(Math.round(hs)) + ' h';
    if (f.aguardando) chips.push(`<span class="ae-badge ae-badge--alerta" title="${escapeHtml(horasLegiveis(f.horas_sem_resposta))} desde a 1ª mensagem do cliente sem resposta">espera ${espera}</span>`);
    else chips.push('<span class="ae-badge ae-badge--ok">respondido</span>');
    if (num(f.msgs_cliente_aguardando) >= 3) chips.push(`<span class="ae-badge ae-badge--alerta" title="mensagens do cliente sem resposta">${nf.format(num(f.msgs_cliente_aguardando))} msgs</span>`);
    if (f.risco_alto) chips.push('<span class="ae-badge ae-badge--erro">risco alto</span>');
    if (f.irritacao && !f.insatisfacao) chips.push('<span class="ae-badge ae-badge--alerta">irritação</span>');
    if (f.trecho_evidencia && (f.risco_alto || f.irritacao)) trechoFila = `<p class="vg-prio__trecho">“${escapeHtml(f.trecho_evidencia)}”</p>`;
    const neg = linkNegocio(f.deal_id);
    if (neg) trechoFila += `<p class="vg-prio__links"><a href="${neg}" target="_blank" rel="noopener">Negócio ↗</a></p>`;
  }
  if (item.falha_critica) chips.push(`<span class="ae-badge ae-badge--erro">${escapeHtml(item.falha_critica)}</span>`);
  if (item.sem_resposta_60min) chips.push('<span class="ae-badge ae-badge--alerta">+1h sem resposta</span>');
  if (item.janela_2h) chips.push('<span class="ae-badge ae-badge--alerta">janela ≤2h</span>');
  if (item.insatisfacao) chips.push('<span class="ae-badge ae-badge--erro">insatisfeito</span>');

  // Critérios do colaborador e da IA, conforme o componente avaliado. Aceita
  // critérios humanos em avaliacao_colaborador.criterios ou em item.criterios
  // com componente = 'humano'.
  const av = item.avaliacao_colaborador;
  const todos = (item.criterios || []).map(c => Object.assign({ componente: 'ia' }, c))
    .concat(((av && av.criterios) || []).map(c => Object.assign({}, c, { componente: 'humano' })));
  const componente = estado.departamento === 'sucesso_cliente' ? estado.componente : 'ambos';
  const nomeColaborador = (av && av.responsavel) || (item.origem === 'colaboradores' ? item.responsavel : '');
  const grupos = [];
  if (componente !== 'ia') {
    grupos.push(blocoCriterios('Colaborador' + (nomeColaborador ? ' — ' + nomeColaborador : ''), todos.filter(c => c.componente === 'humano'), estado.filtroCriterioColaborador));
  }
  if (componente !== 'humano') {
    grupos.push(blocoCriterios(NOME_IA_AVALIADA[estado.agente] || 'IA', todos.filter(c => c.componente !== 'humano'), estado.filtroCriterio));
  }
  const criterios = grupos.filter(Boolean).join('');

  if (!chips.length && !criterios && !trechoFila) return '<span class="vg-vazio-celula">—</span>';
  return (chips.length ? '<div class="vg-sinais">' + chips.join('') + '</div>' : '') + trechoFila + criterios;
}

function celulaFeedback(item) {
  const total = num(item.feedbacks && item.feedbacks.total);
  const ultimo = item.feedbacks && item.feedbacks.ultimo;
  const texto = total ? total + ' feedback' + (total > 1 ? 's' : '') : 'Sem feedback';
  return `<button class="vg-fb${total ? '' : ' vg-fb--vazio'}" type="button" data-sessao="${escapeHtml(item.session_id)}" data-cliente="${escapeHtml(item.contact_name || '')}">${texto}</button>
    ${ultimo ? `<span class="vg-fb__ultimo">último: ${escapeHtml(String(ultimo.texto).slice(0, 68))}${String(ultimo.texto).length > 68 ? '…' : ''}</span>` : ''}`;
}

function renderizarTabela(dados) {
  pintarChipsAuditoria(dados.contadores);
  const cols = colunas();
  pintarColgroup();
  $('tabela-cabecalho').innerHTML = '<tr>' + cols.map(c => `<th>${escapeHtml(c)}</th>`).join('') + '</tr>';
  $('tabela-meta').textContent = (num(dados.total) ? nf.format(num(dados.total)) + ' no filtro atual' : '') +
    (dados.recorte === 'alertas_agora' ? (num(dados.total) ? ' · ' : '') + 'alertas ativos agora (o período não se aplica)' : '') +
    (dados.recorte === 'fila_agora' ? (num(dados.total) ? ' · ' : '') + 'fila de conversas agora, da maior espera para a menor (o período não se aplica)' : '');

  if (!dados.itens || !dados.itens.length) {
    $('tabela-corpo').innerHTML = `<tr><td colspan="${cols.length}">${blocoVazio('Nenhum atendimento encontrado', 'Nenhum atendimento nesse período com esses filtros. Amplie o período ou remova um sinal.')}</td></tr>`;
    renderizarPaginacao(dados);
    return;
  }

  $('tabela-corpo').innerHTML = dados.itens.map(item => {
    const nome = escapeHtml(item.contact_name || 'Não informado');
    const cliente = item.chat_id
      ? `<a class="vg-cliente__nome" title="Abrir a conversa no Bitrix24" href="${CHAT_BASE}${encodeURIComponent(item.chat_id)}" target="_blank" rel="noopener">${nome}</a>`
      : `<span class="vg-cliente__nome">${nome}</span>`;
    let tr = `<td><span class="vg-cliente">${cliente}<span class="vg-cliente__meta">${escapeHtml(item.session_id || '')}</span></span></td>
      <td>${escapeHtml(item.responsavel || '—')}</td>`;
    if (estado.departamento === 'sucesso_cliente') tr += `<td>${escapeHtml(item.tipo_atendimento || '—')}</td>`;
    tr += `<td>${item.started_at ? df.format(new Date(item.started_at)) : '<span class="vg-vazio-celula">—</span>'}</td>`;
    if (estado.departamento === 'sucesso_cliente') {
      tr += `<td>${item.finished_at ? df.format(new Date(item.finished_at)) : '<span class="vg-vazio-celula">em andamento</span>'}</td>`;
    }
    tr += `<td>${badgeStatus(item.status)}${item.motivo_transferencia ? `<span class="vg-cliente__meta">${escapeHtml(item.motivo_transferencia)}</span>` : ''}${item.motivo_desqualificacao ? `<span class="vg-cliente__meta">${escapeHtml(item.motivo_desqualificacao)}</span>` : ''}</td>
      <td class="vg-tabela__num">${celulaScore(item)}</td>
      <td>${item.justificativa_avaliacao ? `<span class="vg-avaliacao" title="Clique para expandir">${escapeHtml(item.justificativa_avaliacao)}</span>` : (item.sem_avaliacao_humana ? '' : '<span class="vg-vazio-celula">—</span>')}${celulaAvaliacaoColaborador(item.avaliacao_colaborador)}</td>
      <td>${celulaSinais(item)}</td>`;
    if (podeDarFeedback()) tr += `<td>${celulaFeedback(item)}</td>`;
    return '<tr>' + tr + '</tr>';
  }).join('');

  renderizarPaginacao(dados);
}

function renderizarPaginacao(dados) {
  const total = num(dados.total);
  const totalPaginas = Math.max(1, Math.ceil(total / estado.limite));
  const inicio = total ? (estado.pagina - 1) * estado.limite + 1 : 0;
  const fim = Math.min(total, estado.pagina * estado.limite);
  $('paginacao').innerHTML = `
    <span class="vg-paginacao__info">${total ? nf.format(inicio) + '–' + nf.format(fim) + ' de ' + nf.format(total) : 'Nenhum resultado'}</span>
    <span class="vg-paginacao__nav">
      <span class="vg-paginacao__info">Página ${estado.pagina} de ${totalPaginas}</span>
      <button class="ae-btn" id="pg-anterior" type="button" ${estado.pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button>
      <button class="ae-btn" id="pg-proxima" type="button" ${estado.pagina >= totalPaginas ? 'disabled' : ''}>Próxima ›</button>
    </span>`;
  const a = $('pg-anterior'), p = $('pg-proxima');
  if (a) a.addEventListener('click', () => { estado.pagina--; carregarAtendimentos(); });
  if (p) p.addEventListener('click', () => { estado.pagina++; carregarAtendimentos(); });
}

// =============================================================================
// API + modo demonstração
// =============================================================================
function ativarDemo(motivo) {
  if (!estado.demo) {
    estado.demo = true;
    $('aviso-demo').hidden = false;
    if (motivo) $('aviso-demo-texto').textContent = motivo;
  }
}

function parametrosFiltro() {
  return {
    departamento: estado.departamento,
    agente: estado.agente,
    periodos: JSON.stringify(estado.periodos),
    status: estado.status,
    avaliado: estado.avaliado,
    base_data: estado.baseData,
    scope_token: (estado.permissoes && estado.permissoes.scope_token) || '',
    ...(estado.colaborador ? { colaborador: estado.colaborador } : {}),
    ...(estado.departamento === 'sucesso_cliente' && estado.colaboradorNome ? { colaborador_nome: estado.colaboradorNome } : {}),
    ...(estado.departamento === 'sucesso_cliente' ? { componente: estado.componente } : {}),
    ...(estado.filtroFaixa ? { score_min: estado.filtroFaixa.min, score_max: estado.filtroFaixa.max } : {}),
    ...(estado.filtroMotivoFalha ? { motivo_falha: estado.filtroMotivoFalha } : {}),
    ...(estado.filtroCriterio ? { criterio: estado.filtroCriterio } : {}),
    ...(estado.departamento === 'sucesso_cliente' && estado.filtroCriterioColaborador ? { criterio_colaborador: estado.filtroCriterioColaborador } : {}),
    ...(estado.departamento === 'sucesso_cliente' && estado.filtroFalhaColaborador ? { falha_colaborador: estado.filtroFalhaColaborador } : {}),
    ...(temFiltroCriterio() ? { criterio_resultado: estado.filtroCriterioResultado } : {}),
    ...(estado.filtroTipoAtendimento ? { tipo_atendimento: estado.filtroTipoAtendimento } : {}),
    ...(estado.filtroMotivoTransferencia ? { motivo_transferencia: estado.filtroMotivoTransferencia } : {}),
    ...(estado.departamento === 'sucesso_cliente' && estado.filtroFila ? { fila: estado.filtroFila.tipo } : {}),
    ...(estado.departamento === 'sucesso_cliente' && estado.filtroFila && estado.filtroFila.colaborador ? { fila_colaborador: estado.filtroFila.colaborador } : {})
  };
}

function temFiltroCriterio() {
  return !!estado.filtroCriterio || (estado.departamento === 'sucesso_cliente' && !!estado.filtroCriterioColaborador);
}

function sinaisAtivos() {
  const out = {};
  Object.keys(estado.sinais).forEach(k => { if (estado.sinais[k]) out[k] = '1'; });
  return out;
}

function erroApi(mensagem, status, rede) {
  const e = new Error(mensagem);
  e.status = status || 0;
  e.rede = !!rede;
  return e;
}

// Requisição ao n8n com o scope_token vigente. O token vale 30 min: é renovado
// quando falta pouco para expirar e, se o n8n ainda assim responder 403, é
// renovado uma vez e a requisição é repetida.
async function requisicaoApi(montar) {
  await garantirEscopoValido();
  let resposta;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      resposta = await fetch(...montar(tokenEscopo()));
    } catch (e) {
      throw erroApi('a API não respondeu', 0, true);
    }
    if (resposta.status !== 403 || tentativa === 1) break;
    if (!(await renovarEscopo())) break;
  }
  return resposta;
}

async function chamarApi(path, params) {
  const resposta = await requisicaoApi((token) => {
    const query = new URLSearchParams({ ...params, scope_token: token, api_key: API_KEY }).toString();
    return [API_BASE.replace(/\/$/, '') + '/' + path + '?' + query, { method: 'GET' }];
  });
  if (resposta.status === 403) throw erroApi('sem permissão para este departamento', 403);
  if (!resposta.ok) throw erroApi('Falha na API (' + resposta.status + ')', resposta.status, [502, 503, 504].indexOf(resposta.status) !== -1);
  return resposta.json();
}

// Modo demonstração só quando a API não responde (rede/gateway) ou a sessão já
// é de demonstração. Com sessão real, erro HTTP vira estado de erro na tela —
// trocar por dados de exemplo mostraria resultados que não seguem os filtros.
function deveUsarDemo(e) {
  return estado.demo || !estado.permissoes || estado.permissoes.demo || (e && e.rede);
}

async function carregarMetricas(forcar) {
  if (estado.dados && !forcar) { pintarMetricas(); return; }
  pintarCarregandoMetricas();
  marcarCarregando(true);
  try {
    estado.dados = estado.demo
      ? window.VigiaDemo.metricas(estado.agente, estado.periodos, { componente: estado.componente, colaboradorNome: estado.colaboradorNome })
      : await chamarApi('painel-vigia-engel-metricas', parametrosFiltro());
    pintarMetricas();
    marcarAtualizado();
  } catch (e) {
    if (!deveUsarDemo(e)) {
      const secao = estado.secao === 'qualidade' ? 'qualidade' : 'visao';
      $('kpis-' + secao).innerHTML = '';
      $('graficos-' + secao).innerHTML = `<div class="vg-card vg-card--largo">${blocoErro(e.message)}</div>`;
      mostrarToast('Erro ao carregar as métricas: ' + e.message);
      marcarCarregando(false);
      return;
    }
    ativarDemo('A API da Supervisora não respondeu (' + e.message + '), então o painel exibe um conjunto de exemplo. Nenhum número aqui é dado real da operação.');
    try {
      estado.dados = window.VigiaDemo.metricas(estado.agente, estado.periodos, { componente: estado.componente, colaboradorNome: estado.colaboradorNome });
      pintarMetricas();
      marcarAtualizado();
    } catch (e2) {
      const secao = estado.secao === 'qualidade' ? 'qualidade' : 'visao';
      $('kpis-' + secao).innerHTML = '';
      $('graficos-' + secao).innerHTML = `<div class="vg-card vg-card--largo">${blocoErro(e.message)}</div>`;
      mostrarToast('Erro ao carregar as métricas: ' + e.message);
    }
  }
  marcarCarregando(false);
}

function pintarMetricas() {
  const dados = estado.dados;
  if (!dados) return;
  popularFiltrosDinamicos(dados);
  $('kpis-visao').className = 'vg-kpis';
  $('graficos-visao').className = 'vg-graficos';
  if (estado.secao === 'qualidade') pintarQualidade(dados);
  else if (estado.agente === 'sdr') pintarVisaoSdr(dados);
  else if (estado.agente === 'fechamento') pintarVisaoFechamento(dados);
  else pintarVisaoSucesso(dados);
  if (window.BX24 && BX24.fitWindow) BX24.fitWindow();
}

async function carregarAtendimentos() {
  skeletonTabela();
  marcarCarregando(true);
  const params = { ...parametrosFiltro(), ...sinaisAtivos(), limite: estado.limite, pagina: estado.pagina };
  try {
    estado.lista = estado.demo
      ? window.VigiaDemo.atendimentos(estado.agente, { ...params, colaborador: estado.colaborador, base_data: estado.baseData })
      : await chamarApi('painel-vigia-engel-atendimentos', params);

    // Motivo de falha, faixa de nota e demais filtros são aplicados pelo
    // endpoint — total, contadores e paginação já chegam consistentes.
    if (estado.lista && estado.lista.opcoes_filtro) popularOpcoesAtendimentos(estado.lista.opcoes_filtro);
    renderizarTabela(estado.lista);
    marcarAtualizado();
  } catch (e) {
    if (!deveUsarDemo(e)) {
      $('tabela-meta').textContent = '';
      $('tabela-corpo').innerHTML = `<tr><td colspan="${colunas().length}">${blocoErro(e.message)}</td></tr>`;
      $('paginacao').innerHTML = '';
      mostrarToast('Erro ao carregar os atendimentos: ' + e.message);
      marcarCarregando(false);
      if (window.BX24 && BX24.fitWindow) BX24.fitWindow();
      return;
    }
    ativarDemo('A API da Supervisora não respondeu (' + e.message + '), então o painel exibe um conjunto de exemplo. Nenhum número aqui é dado real da operação.');
    try {
      estado.lista = window.VigiaDemo.atendimentos(estado.agente, { ...params, colaborador: estado.colaborador, base_data: estado.baseData });
      renderizarTabela(estado.lista);
    } catch (e2) {
      $('tabela-meta').textContent = '';
      $('tabela-corpo').innerHTML = `<tr><td colspan="${colunas().length}">${blocoErro(e.message)}</td></tr>`;
      $('paginacao').innerHTML = '';
      mostrarToast('Erro ao carregar os atendimentos: ' + e.message);
    }
  }
  marcarCarregando(false);
  if (window.BX24 && BX24.fitWindow) BX24.fitWindow();
}

// =============================================================================
// Feedbacks da Laila — histórico append-only
// =============================================================================
function totalFeedbacks(sessionId) {
  const item = ((estado.lista && estado.lista.itens) || []).find(a => a.session_id === sessionId);
  return item && item.feedbacks ? num(item.feedbacks.total) : 0;
}

async function abrirDrawer(sessionId, cliente) {
  estado.sessaoDrawer = sessionId;
  $('drawer-fundo').hidden = false;
  $('drawer-titulo').textContent = 'Feedbacks — ' + (cliente || sessionId);
  $('drawer-status').textContent = '';
  $('drawer-status').className = 'vg-status';
  $('drawer-texto').value = '';
  $('drawer-corpo').innerHTML = '<div class="vg-skel" style="height:70px"></div>';
  try {
    const dados = estado.demo
      ? window.VigiaDemo.feedbacks(sessionId, totalFeedbacks(sessionId))
      : await chamarApi('painel-vigia-engel-feedbacks', { session_id: sessionId, departamento: estado.departamento });
    renderThread(dados.itens || []);
  } catch (e) {
    renderThread(window.VigiaDemo.feedbacks(sessionId, totalFeedbacks(sessionId)).itens);
  }
}

function renderThread(itens) {
  if (!itens.length) {
    $('drawer-corpo').innerHTML = blocoVazio('Nenhum feedback ainda', 'Este atendimento não tem feedback registrado.');
    return;
  }
  $('drawer-corpo').innerHTML = itens.map(f => `<article class="vg-msg">
      <div class="vg-msg__topo">
        <span class="vg-msg__autor">${escapeHtml(f.autor || 'Laila Oliveira')}</span>
        <span class="vg-msg__data">${f.criado_em ? df.format(new Date(f.criado_em)) : ''}</span>
      </div>
      <p class="vg-msg__texto">${escapeHtml(f.texto)}</p>
    </article>`).join('');
}

async function enviarFeedback() {
  const texto = ($('drawer-texto').value || '').trim();
  const status = $('drawer-status');
  if (!texto) {
    status.textContent = 'Escreva a mensagem antes de enviar.';
    status.className = 'vg-status vg-status--erro';
    return;
  }
  const botao = $('drawer-enviar');
  botao.disabled = true;
  status.textContent = 'Enviando…';
  status.className = 'vg-status';

  const autor = (estado.permissoes && estado.permissoes.usuario && estado.permissoes.usuario.nome) || 'Laila Oliveira';
  try {
    if (estado.demo) {
      window.VigiaDemo.novoFeedback(estado.sessaoDrawer, texto, autor);
    } else {
      const sessao = estado.sessaoDrawer;
      const resposta = await requisicaoApi((token) => [API_BASE + '/painel-vigia-engel-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessao,
          departamento: estado.departamento,
          texto, autor,
          scope_token: token
        })
      }]);
      if (!resposta.ok) {
        let motivo = '';
        try { motivo = ((await resposta.json()) || {}).error || ''; } catch (e2) { /* corpo vazio */ }
        throw new Error('HTTP ' + resposta.status + (motivo ? ' — ' + motivo : ''));
      }
    }
    status.textContent = 'Feedback registrado. O histórico anterior foi preservado.';
    status.className = 'vg-status vg-status--ok';
    $('drawer-texto').value = '';
    const dados = estado.demo
      ? window.VigiaDemo.feedbacks(estado.sessaoDrawer, 0)
      : await chamarApi('painel-vigia-engel-feedbacks', { session_id: estado.sessaoDrawer, departamento: estado.departamento });
    renderThread(dados.itens || []);
    const corpo = $('drawer-corpo');
    corpo.scrollTop = corpo.scrollHeight;
    carregarAtendimentos();
  } catch (e) {
    status.textContent = 'Não foi possível enviar (' + e.message + ').';
    status.className = 'vg-status vg-status--erro';
  }
  botao.disabled = false;
}

function fecharDrawer() { $('drawer-fundo').hidden = true; estado.sessaoDrawer = null; }

// =============================================================================
// Feedback de carregamento
// =============================================================================
function marcarCarregando(ligado) { $('btn-atualizar').classList.toggle('is-carregando', ligado); }
function marcarAtualizado() { $('atualizado').textContent = 'Atualizado às ' + hf.format(new Date()); }

// =============================================================================
// Filtros
// =============================================================================
const ROTULOS_COLABORADOR = { ia: 'Somente IA', colaboradores: 'Somente colaboradores' };
const ROTULOS_AVALIADO = { sim: 'Avaliados pela Supervisora', nao: 'Não avaliados', todos: 'Todos' };
const ROTULOS_RESULTADO_CRITERIO = { nao_atendido: 'Não atendido', atendido: 'Atendido', avaliado: 'Avaliado (qualquer resultado)' };
// Sinais que descrevem o estado atual (KPIs *_agora), não o período.
const SINAIS_AGORA = ['janela_2h', 'sem_resposta_60min'];

function rotuloStatus(valor) {
  const item = (dep().status || []).find(s => s[0] === valor);
  return item ? item[1] : valor;
}

function atualizarResumoFiltros() {
  const pilulas = [];
  if (estado.colaboradorNome) {
    pilulas.push(`<span class="vg-pilula">Colaborador: <b>${escapeHtml(estado.colaboradorNome)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="colaborador" aria-label="Remover filtro de colaborador">×</button></span>`);
  } else if (estado.colaborador) {
    pilulas.push(`<span class="vg-pilula">Origem: <b>${escapeHtml(ROTULOS_COLABORADOR[estado.colaborador] || estado.colaborador)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="colaborador" aria-label="Remover filtro de origem">×</button></span>`);
  }
  if (estado.departamento === 'sucesso_cliente' && estado.baseData !== 'criacao') {
    pilulas.push(`<span class="vg-pilula">Período por: <b>data de conclusão</b>
      <button class="vg-pilula__x" type="button" data-limpar="base-data" aria-label="Voltar para data de criação">×</button></span>`);
  }
  if (estado.status !== 'todos') {
    pilulas.push(`<span class="vg-pilula">Status: <b>${escapeHtml(rotuloStatus(estado.status))}</b>
      <button class="vg-pilula__x" type="button" data-limpar="status" aria-label="Remover filtro de status">×</button></span>`);
  }
  if (!estado.periodoPreset) {
    pilulas.push(`<span class="vg-pilula">Período: <b>${escapeHtml(estado.periodoRotulo)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="periodo" aria-label="Voltar período para hoje">×</button></span>`);
  }
  Object.keys(estado.sinais).filter(k => estado.sinais[k]).forEach(k => {
    const chip = CHIPS_AUDITORIA.find(c => c.chave === k);
    pilulas.push(`<span class="vg-pilula">Sinal: <b>${escapeHtml(chip ? chip.rotulo : k)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="sinal:${k}" aria-label="Remover sinal">×</button></span>`);
  });
  if (estado.filtroCriterio) {
    pilulas.push(`<span class="vg-pilula">Critério: <b>${escapeHtml(estado.filtroCriterio)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="criterio" aria-label="Remover filtro de critério">×</button></span>`);
  }
  if (estado.departamento === 'sucesso_cliente' && estado.filtroCriterioColaborador) {
    pilulas.push(`<span class="vg-pilula">Critério do colaborador: <b>${escapeHtml(estado.filtroCriterioColaborador)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="criterio-colaborador" aria-label="Remover filtro de critério do colaborador">×</button></span>`);
  }
  if (temFiltroCriterio() && estado.filtroCriterioResultado !== 'nao_atendido') {
    pilulas.push(`<span class="vg-pilula">Resultado no critério: <b>${escapeHtml(ROTULOS_RESULTADO_CRITERIO[estado.filtroCriterioResultado])}</b>
      <button class="vg-pilula__x" type="button" data-limpar="criterio-resultado" aria-label="Voltar resultado para não atendido">×</button></span>`);
  }
  if (estado.departamento === 'sucesso_cliente' && estado.filtroFalhaColaborador) {
    pilulas.push(`<span class="vg-pilula">Falha do colaborador: <b>${escapeHtml(rotuloFalhaColaborador(estado.filtroFalhaColaborador))}</b>
      <button class="vg-pilula__x" type="button" data-limpar="falha-colaborador" aria-label="Remover filtro de falha do colaborador">×</button></span>`);
  }
  if (estado.avaliado !== 'sim') {
    pilulas.push(`<span class="vg-pilula">Avaliação: <b>${escapeHtml(ROTULOS_AVALIADO[estado.avaliado] || estado.avaliado)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="avaliado" aria-label="Voltar para avaliados pela Supervisora">×</button></span>`);
  }
  if (estado.filtroMotivoFalha) {
    pilulas.push(`<span class="vg-pilula">Falha: <b>${escapeHtml(estado.filtroMotivoFalha)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="motivo-falha" aria-label="Remover filtro de falha">×</button></span>`);
  }
  if (estado.filtroTipoAtendimento) {
    pilulas.push(`<span class="vg-pilula">Tipo: <b>${escapeHtml(estado.filtroTipoAtendimento)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="tipo-atendimento" aria-label="Remover filtro de tipo">×</button></span>`);
  }
  if (estado.filtroMotivoTransferencia) {
    pilulas.push(`<span class="vg-pilula">Transferência: <b>${escapeHtml(estado.filtroMotivoTransferencia)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="motivo-transferencia" aria-label="Remover filtro de transferência">×</button></span>`);
  }
  if (estado.departamento === 'sucesso_cliente' && estado.filtroFila) {
    pilulas.push(`<span class="vg-pilula vg-pilula--agora">Fila agora: <b>${escapeHtml(ROTULOS_FILA[estado.filtroFila.tipo] || estado.filtroFila.tipo)}</b>${estado.filtroFila.colaborador ? ' · <b>' + escapeHtml(estado.filtroFila.colaborador) + '</b>' : ' · time'}
      <button class="vg-pilula__x" type="button" data-limpar="fila" aria-label="Remover filtro da fila">×</button></span>`);
  }
  if (estado.filtroFaixa) {
    pilulas.push(`<span class="vg-pilula">Faixa: <b>${escapeHtml(estado.filtroFaixa.rotulo)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="faixa" aria-label="Remover filtro de faixa">×</button></span>`);
  }
  if (estado.departamento === 'sucesso_cliente' && estado.componente !== 'ambos') {
    pilulas.push(`<span class="vg-pilula">Componente: <b>${escapeHtml(ROTULOS_COMPONENTE[estado.componente] || estado.componente)}</b>
      <button class="vg-pilula__x" type="button" data-limpar="componente" aria-label="Remover filtro de componente">×</button></span>`);
  }

  $('filtros-resumo').innerHTML = pilulas.join('') + (pilulas.length ? '<button class="vg-limpar" type="button" data-limpar="tudo">Limpar filtros</button>' : '');
  $('filtro-colaborador').classList.toggle('is-alterado', !!estado.colaborador || !!estado.colaboradorNome);
  $('filtro-status').classList.toggle('is-alterado', estado.status !== 'todos');
  $('filtro-base-data').classList.toggle('is-alterado', estado.baseData !== 'criacao');
  $('filtro-criterio').classList.toggle('is-alterado', !!estado.filtroCriterio);
  $('filtro-motivo-falha').classList.toggle('is-alterado', !!estado.filtroMotivoFalha);
  $('btn-periodo').classList.toggle('is-alterado', !estado.periodoPreset);
  $('filtro-componente').classList.toggle('is-alterado', estado.componente !== 'ambos');
  $('filtro-avaliado').classList.toggle('is-alterado', estado.avaliado !== 'sim');
  $('filtro-criterio-colaborador').classList.toggle('is-alterado', !!estado.filtroCriterioColaborador);
  $('filtro-falha-colaborador').classList.toggle('is-alterado', !!estado.filtroFalhaColaborador);
  $('filtro-criterio-resultado').classList.toggle('is-alterado', estado.filtroCriterioResultado !== 'nao_atendido');
  // "Resultado no critério" só faz sentido com algum critério escolhido.
  $('filtro-criterio-resultado-wrap').hidden = !temFiltroCriterio();

  // Contador do botão "Mais filtros": quantos filtros secundários estão ativos.
  const secundarios = [
    estado.status !== 'todos',
    !!estado.filtroCriterio,
    !!estado.filtroMotivoFalha,
    estado.avaliado !== 'sim',
    estado.departamento === 'sucesso_cliente' && estado.componente !== 'ambos',
    estado.departamento === 'sucesso_cliente' && !!estado.filtroCriterioColaborador,
    estado.departamento === 'sucesso_cliente' && !!estado.filtroFalhaColaborador,
    temFiltroCriterio() && estado.filtroCriterioResultado !== 'nao_atendido'
  ].filter(Boolean).length;
  $('mais-filtros-contador').hidden = !secundarios;
  $('mais-filtros-contador').textContent = secundarios;
  $('btn-mais-filtros').classList.toggle('is-alterado', secundarios > 0);
}

function sincronizarSelectsFiltro() {
  $('filtro-colaborador').value = valorSelectResponsavel();
  $('filtro-status').value = estado.status;
  $('filtro-criterio').value = estado.filtroCriterio || '';
  $('filtro-motivo-falha').value = estado.filtroMotivoFalha || '';
  $('filtro-componente').value = estado.componente;
  $('filtro-avaliado').value = estado.avaliado;
  $('filtro-criterio-colaborador').value = estado.filtroCriterioColaborador || '';
  $('filtro-falha-colaborador').value = estado.filtroFalhaColaborador || '';
  $('filtro-criterio-resultado').value = estado.filtroCriterioResultado;
}

function irParaAtendimentos(patch) {
  Object.keys(estado.sinais).forEach(k => { estado.sinais[k] = false; });
  estado.filtroMotivoFalha = null;
  estado.filtroCriterio = null;
  estado.filtroCriterioColaborador = null;
  estado.filtroFalhaColaborador = null;
  estado.filtroCriterioResultado = 'nao_atendido';
  estado.filtroTipoAtendimento = null;
  estado.filtroMotivoTransferencia = null;
  estado.filtroFaixa = null;
  estado.filtroFila = null;
  // KPIs "agora" (janela oficial, sem resposta +1h) contam todo atendimento em
  // aberto, sem status nem avaliação: o drill-down replica esse recorte.
  if (patch.sinal && SINAIS_AGORA.indexOf(patch.sinal) !== -1) {
    estado.status = 'todos';
    estado.avaliado = 'todos';
  }
  if (patch.faixa) estado.filtroFaixa = patch.faixa;
  if (patch.status !== undefined) estado.status = patch.status;
  if (patch.sinal) estado.sinais[patch.sinal] = true;
  if (patch.motivoFalha) estado.filtroMotivoFalha = patch.motivoFalha;
  // Critério da auditoria humana vai para o filtro do colaborador.
  if (patch.criterio && patch.criterioComponente === 'humano' && estado.departamento === 'sucesso_cliente') estado.filtroCriterioColaborador = patch.criterio;
  else if (patch.criterio) estado.filtroCriterio = patch.criterio;
  if (patch.tipoAtendimento) estado.filtroTipoAtendimento = patch.tipoAtendimento;
  if (patch.motivoTransferencia) estado.filtroMotivoTransferencia = patch.motivoTransferencia;
  // Fila de conversas: mesmo recorte do bloco "Agora" — todas as conversas do
  // time (ou da pessoa), avaliadas ou não, de qualquer status, sem período.
  if (patch.fila && ROTULOS_FILA[patch.fila]) {
    estado.filtroFila = { tipo: patch.fila, colaborador: patch.filaColaborador ? nomeDoTime(patch.filaColaborador) : null };
    estado.status = 'todos';
    estado.avaliado = 'todos';
    estado.colaborador = null;
    estado.colaboradorNome = null;
    estado.componente = 'ambos';
  }
  // Colaborador do time (gráficos de Qualidade): atendimentos auditados da pessoa.
  if (patch.colaborador && nomeDoTime(patch.colaborador)) {
    estado.colaboradorNome = nomeDoTime(patch.colaborador);
    estado.colaborador = 'colaboradores';
  }
  estado.pagina = 1;
  sincronizarSelectsFiltro();
  atualizarResumoFiltros();
  selecionarSecao('auditoria');
}

function preencherSelect(sel, rotuloTodos, valores, atual, extras) {
  const lista = Array.from(new Set(valores.filter(Boolean)));
  if (atual && atual !== '__qualquer__' && lista.indexOf(atual) === -1) lista.push(atual);
  sel.innerHTML = `<option value="">${escapeHtml(rotuloTodos)}</option>` +
    (extras || []).map(o => `<option value="${escapeHtml(o[0])}">${escapeHtml(o[1])}</option>`).join('') +
    lista.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  sel.value = atual || '';
}

function popularFiltrosDinamicos(dados) {
  const criterios = (dados.criterios || []).filter(c => !c.componente || c.componente === 'ia').map(c => c.criterio);
  const motivos = (dados.falha_critica || []).map(f => f.motivo).filter(m => m && !semFalhaCritica(m));
  preencherSelect($('filtro-criterio'), 'Todos os critérios', criterios, estado.filtroCriterio);
  preencherSelect($('filtro-motivo-falha'), 'Todos os motivos de falha', motivos, estado.filtroMotivoFalha);
}

// Opções vindas do endpoint de atendimentos: critérios e falhas efetivamente
// registrados no período, inclusive os da auditoria de colaboradores. Assim a
// aba Atendimentos tem os filtros preenchidos mesmo sem passar pela Visão geral.
function popularOpcoesAtendimentos(opcoes) {
  estado.opcoesFiltro = opcoes;
  const motivo = (l) => (l || []).map(f => f.motivo).filter(m => m && !semFalhaCritica(m));
  preencherSelect($('filtro-criterio'), 'Todos os critérios', opcoes.criterios_ia || [], estado.filtroCriterio);
  preencherSelect($('filtro-motivo-falha'), 'Todos os motivos de falha', motivo(opcoes.falhas_ia), estado.filtroMotivoFalha);
  preencherSelect($('filtro-criterio-colaborador'), 'Todos os critérios', opcoes.criterios_colaborador || [], estado.filtroCriterioColaborador);
  preencherSelect($('filtro-falha-colaborador'), 'Todas as situações', motivo(opcoes.falhas_colaborador), estado.filtroFalhaColaborador,
    [['__qualquer__', 'Com qualquer falha registrada']]);
}

function rotuloFalhaColaborador(valor) {
  return valor === '__qualquer__' ? 'qualquer falha registrada' : valor;
}

function aplicarPreset(chave, semRecarregar) {
  const preset = PRESETS[chave];
  estado.periodos = [preset.calcular()];
  estado.periodoRotulo = preset.rotulo;
  estado.periodoPreset = chave;
  $('periodo-rotulo').textContent = preset.rotulo;
  document.querySelectorAll('.vg-opcao').forEach(b => b.classList.toggle('is-ativo', b.dataset.preset === chave));
  limparMarcacoesPeriodo();
  if (!semRecarregar) recarregarPorFiltro();
}

function limparMarcacoesPeriodo() {
  document.querySelectorAll('#periodo-popup input[type="checkbox"]').forEach(cb => { cb.checked = false; });
  $('periodo-custom-desde').value = '';
  $('periodo-custom-ate').value = '';
  atualizarContagemPeriodo();
}

function atualizarContagemPeriodo() {
  const marcados = document.querySelectorAll('#periodo-popup input[type="checkbox"]:checked').length;
  const temData = !!($('periodo-custom-desde').value || $('periodo-custom-ate').value);
  const total = marcados + (temData ? 1 : 0);
  $('periodo-contagem').textContent = total ? total + (total === 1 ? ' período marcado' : ' períodos marcados') : 'Nenhum conjunto marcado';
}

function recarregarPorFiltro() {
  estado.dados = null;
  estado.pagina = 1;
  atualizarResumoFiltros();
  atualizarTudo();
}

// =============================================================================
// Popover "Mais filtros" (filtros secundários)
// =============================================================================
function abrirPopupMais() { $('mais-filtros-popup').hidden = false; $('btn-mais-filtros').setAttribute('aria-expanded', 'true'); }
function fecharPopupMais() { $('mais-filtros-popup').hidden = true; $('btn-mais-filtros').setAttribute('aria-expanded', 'false'); }

function ligarPopupMais() {
  $('btn-mais-filtros').addEventListener('click', (e) => {
    e.stopPropagation();
    fecharPopupPeriodo();
    if ($('mais-filtros-popup').hidden) abrirPopupMais(); else fecharPopupMais();
  });
  $('mais-filtros-popup').addEventListener('click', (e) => e.stopPropagation());
  $('btn-mais-filtros-fechar').addEventListener('click', fecharPopupMais);
  $('btn-periodo').addEventListener('click', fecharPopupMais);
  document.addEventListener('click', fecharPopupMais);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharPopupMais(); });
}

// =============================================================================
// Popover de período
// =============================================================================
function abrirPopupPeriodo() { $('periodo-popup').hidden = false; $('btn-periodo').setAttribute('aria-expanded', 'true'); }
function fecharPopupPeriodo() { $('periodo-popup').hidden = true; $('btn-periodo').setAttribute('aria-expanded', 'false'); }

function popularListasPeriodo() {
  const agora = new Date();
  const meses = $('lista-meses');
  for (let i = 0; i < 24; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" data-tipo="mes" data-ano="${d.getFullYear()}" data-mes="${d.getMonth()}"> ${NOMES_MES[d.getMonth()]}/${d.getFullYear()}`;
    meses.appendChild(l);
  }
  const semanas = $('lista-semanas');
  for (let i = 0; i < 12; i++) {
    const seg = segundaDaSemana(new Date(Date.now() - i * 7 * 86400000));
    const dom = new Date(seg);
    dom.setDate(seg.getDate() + 6);
    const rotulo = `${String(seg.getDate()).padStart(2, '0')}/${String(seg.getMonth() + 1).padStart(2, '0')} – ${String(dom.getDate()).padStart(2, '0')}/${String(dom.getMonth() + 1).padStart(2, '0')}`;
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" data-tipo="semana" data-inicio="${seg.toISOString()}"> ${rotulo}`;
    semanas.appendChild(l);
  }
  const anos = $('lista-anos');
  for (let i = 0; i < 5; i++) {
    const ano = agora.getFullYear() - i;
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" data-tipo="ano" data-ano="${ano}"> ${ano}`;
    anos.appendChild(l);
  }
}

function ligarPopupPeriodo() {
  popularListasPeriodo();
  $('btn-periodo').addEventListener('click', (e) => {
    e.stopPropagation();
    if ($('periodo-popup').hidden) abrirPopupPeriodo(); else fecharPopupPeriodo();
  });
  $('periodo-popup').addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => fecharPopupPeriodo());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fecharPopupPeriodo(); fecharDrawer(); } });
  $('btn-periodo-cancelar').addEventListener('click', fecharPopupPeriodo);
  $('btn-periodo-limpar').addEventListener('click', limparMarcacoesPeriodo);
  $('periodo-popup').addEventListener('change', atualizarContagemPeriodo);

  document.querySelectorAll('.vg-opcao').forEach(botao => {
    botao.addEventListener('click', () => { aplicarPreset(botao.dataset.preset); fecharPopupPeriodo(); });
  });

  $('btn-periodo-aplicar').addEventListener('click', () => {
    const periodos = [];
    document.querySelectorAll('#lista-meses input:checked').forEach(cb => periodos.push(periodoMes(Number(cb.dataset.ano), Number(cb.dataset.mes))));
    document.querySelectorAll('#lista-semanas input:checked').forEach(cb => periodos.push(periodoSemana(new Date(cb.dataset.inicio))));
    document.querySelectorAll('#lista-anos input:checked').forEach(cb => periodos.push(periodoAno(Number(cb.dataset.ano))));
    const desde = $('periodo-custom-desde').value;
    const ate = $('periodo-custom-ate').value;
    if (desde && ate) periodos.push({ desde: new Date(desde + 'T00:00:00').toISOString(), ate: new Date(ate + 'T23:59:59').toISOString() });
    else if (desde) periodos.push(periodoDia(new Date(desde + 'T00:00:00')));
    else if (ate) periodos.push(periodoDia(new Date(ate + 'T00:00:00')));
    if (!periodos.length) { fecharPopupPeriodo(); return; }

    estado.periodos = periodos;
    estado.periodoPreset = null;
    estado.periodoRotulo = periodos.length === 1 ? 'Período personalizado' : periodos.length + ' períodos';
    $('periodo-rotulo').textContent = estado.periodoRotulo;
    document.querySelectorAll('.vg-opcao').forEach(b => b.classList.remove('is-ativo'));
    fecharPopupPeriodo();
    recarregarPorFiltro();
  });
}

// =============================================================================
// Logo e tema
// =============================================================================
async function carregarLogos() {
  try {
    const [completo, isotipo] = await Promise.all([
      fetch('assets/logo-completo.svg').then(r => r.text()),
      fetch('assets/isotipo-gradiente.svg').then(r => r.text())
    ]);
    $('logo-completo').innerHTML = completo;
    $('logo-rodape').innerHTML = completo;
    $('logo-isotipo').innerHTML = isotipo;
    const appicon = $('logo-appicon');
    if (appicon) appicon.innerHTML = isotipo;
  } catch (e) {
    console.warn('Não foi possível carregar os SVGs da marca.', e);
  }
}

function aplicarTema(tema) {
  document.documentElement.setAttribute('data-tema', tema);
  try { localStorage.setItem(TEMA_STORAGE_KEY, tema); } catch (e) {}
  if (estado.dados && estado.secao !== 'auditoria') pintarMetricas();
}
function alternarTema() {
  const atual = document.documentElement.getAttribute('data-tema') || 'claro';
  aplicarTema(atual === 'claro' ? 'escuro' : 'claro');
}

// =============================================================================
// Permissões
// =============================================================================
function authBitrix() {
  try {
    if (window.BX24 && typeof BX24.getAuth === 'function') return BX24.getAuth();
  } catch (e) { /* fora do portal */ }
  return null;
}

async function carregarPermissoes() {
  const auth = authBitrix();
  if (/[?&]demo=1/.test(location.search) || !auth || !auth.member_id) {
    ativarDemo('O painel está fora do Bitrix24 (ou sem sessão válida), então exibe um conjunto de exemplo. Nenhum número aqui é dado real da operação.');
    return window.VigiaDemo.permissoes;
  }
  try {
    return await solicitarPermissoes(auth);
  } catch (e) {
    ativarDemo('Não foi possível confirmar suas permissões na API da Supervisora, então o painel exibe um conjunto de exemplo. Nenhum número aqui é dado real da operação.');
    return window.VigiaDemo.permissoes;
  }
}

async function solicitarPermissoes(auth) {
  const resposta = await fetch(URL_PERMISSOES, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      memberId: auth.member_id, domain: auth.domain,
      accessToken: auth.access_token, refreshToken: auth.refresh_token, expiresIn: auth.expires_in
    })
  });
  if (!resposta.ok) throw erroApi('HTTP ' + resposta.status, resposta.status);
  return resposta.json();
}

// Token de acesso do Bitrix24 renovado (o access_token vale ~1h).
function authBitrixRenovado() {
  return new Promise((resolve) => {
    try {
      if (window.BX24 && typeof BX24.refreshAuth === 'function') {
        BX24.refreshAuth((auth) => resolve(auth || authBitrix()));
        return;
      }
    } catch (e) { /* segue com a auth atual */ }
    resolve(authBitrix());
  });
}

function tokenEscopo() {
  return (estado.permissoes && estado.permissoes.scope_token) || '';
}

let renovacaoEscopo = null;
// Renova o scope_token (30 min) chamando /api/permissoes de novo. Uma única
// renovação por vez; se o access_token do Bitrix24 expirou, renova-o antes.
function renovarEscopo() {
  if (!estado.permissoes || estado.permissoes.demo || estado.demo) return Promise.resolve(false);
  if (!renovacaoEscopo) {
    renovacaoEscopo = (async () => {
      let auth = authBitrix();
      if (!auth || !auth.member_id) return false;
      let dados;
      try {
        dados = await solicitarPermissoes(auth);
      } catch (e) {
        if (e.status !== 401) return false;
        auth = await authBitrixRenovado();
        if (!auth || !auth.member_id) return false;
        dados = await solicitarPermissoes(auth);
      }
      if (!dados || !dados.scope_token) return false;
      estado.permissoes.scope_token = dados.scope_token;
      estado.permissoes.expira_em = dados.expira_em;
      if (typeof dados.pode_dar_feedback === 'boolean') estado.permissoes.pode_dar_feedback = dados.pode_dar_feedback;
      return true;
    })().catch(() => false).finally(() => { renovacaoEscopo = null; });
  }
  return renovacaoEscopo;
}

async function garantirEscopoValido() {
  const expira = estado.permissoes && estado.permissoes.expira_em ? Date.parse(estado.permissoes.expira_em) : NaN;
  if (Number.isFinite(expira) && expira - Date.now() < 2 * 60 * 1000) await renovarEscopo();
}

function departamentosPermitidos() {
  const lista = (estado.permissoes && estado.permissoes.departamentos) || [];
  return Object.keys(DEPARTAMENTOS).filter(d => lista.indexOf(d) !== -1);
}

// =============================================================================
// Shell: departamento, IA, seção
// =============================================================================
function pintarSegDepartamento() {
  const deps = departamentosPermitidos();
  $('seg-departamento').innerHTML = deps.map(d =>
    `<button class="vg-seg__item${d === estado.departamento ? ' is-ativo' : ''}" type="button" data-departamento="${d}" aria-pressed="${d === estado.departamento}">${escapeHtml(DEPARTAMENTOS[d].nome)}</button>`
  ).join('');
  $('seg-departamento').hidden = deps.length < 2;
}

function pintarSegAgente() {
  const agentes = dep().agentes;
  $('seg-agente').innerHTML = agentes.map(a =>
    `<button class="vg-agente${a.id === estado.agente ? ' is-ativo' : ''}" type="button" data-agente="${a.id}">
      <span class="vg-agente__marca" aria-hidden="true">${a.marca}</span>
      <span><span class="vg-agente__nome">${escapeHtml(a.nome)}</span><span class="vg-agente__papel">${escapeHtml(a.papel)}</span></span>
    </button>`).join('');
  $('seg-agente').hidden = agentes.length < 2;
}

function pintarFiltrosDoDepartamento() {
  const origens = [['todos', 'Colaboradores e IA'], ['ia', 'Somente IA'], ['colaboradores', 'Somente colaboradores']];
  const optsOrigem = origens.map(o => `<option value="${o[0]}">${escapeHtml(o[1])}</option>`).join('');
  const optsTime = estado.departamento === 'sucesso_cliente'
    ? `<optgroup label="Colaborador do time">${TIME_SUCESSO_CLIENTE.slice().sort(porNome).map(n => `<option value="nome:${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}</optgroup>`
    : '';
  $('filtro-colaborador').innerHTML = optsOrigem + optsTime;
  $('filtro-colaborador').value = valorSelectResponsavel();
  $('filtro-base-data').hidden = estado.departamento !== 'sucesso_cliente';
  $('filtro-base-data').value = estado.baseData;
  $('filtro-componente-wrap').hidden = estado.departamento !== 'sucesso_cliente';
  $('filtro-componente').value = estado.componente;
  // A auditoria de colaboradores existe só em Sucesso do Cliente.
  $('filtros-colaborador-wrap').hidden = estado.departamento !== 'sucesso_cliente';
  const statusDisponiveis = dep().status.filter(s => !(estado.baseData === 'conclusao' && s[0] === 'em_andamento'));
  if (estado.status === 'em_andamento' && estado.baseData === 'conclusao') estado.status = 'todos';
  $('filtro-status').innerHTML = statusDisponiveis.map(s =>
    `<option value="${s[0]}"${estado.status === s[0] ? ' selected' : ''}>${escapeHtml(s[1])}</option>`).join('');
}

function valorSelectResponsavel() {
  return estado.colaboradorNome ? 'nome:' + estado.colaboradorNome : (estado.colaborador || 'todos');
}

function selecionarDepartamento(departamento) {
  if (departamentosPermitidos().indexOf(departamento) === -1) return;
  estado.departamento = departamento;
  estado.agente = DEPARTAMENTOS[departamento].agentes[0].id;
  estado.status = 'todos';
  estado.colaborador = null;
  estado.colaboradorNome = null;
  estado.destaqueColab = null;
  estado.baseData = departamento === 'sucesso_cliente' ? 'conclusao' : 'criacao';
  Object.keys(estado.sinais).forEach(k => { estado.sinais[k] = false; });
  estado.filtroMotivoFalha = null;
  estado.filtroCriterio = null;
  estado.filtroCriterioColaborador = null;
  estado.filtroFalhaColaborador = null;
  estado.filtroCriterioResultado = 'nao_atendido';
  estado.opcoesFiltro = null;
  estado.filtroTipoAtendimento = null;
  estado.filtroMotivoTransferencia = null;
  estado.filtroFaixa = null;
  estado.filtroFila = null;
  estado.componente = 'ambos';
  estado.dados = null;
  estado.pagina = 1;
  pintarSegDepartamento();
  pintarSegAgente();
  pintarFiltrosDoDepartamento();
  atualizarResumoFiltros();
  atualizarTudo();
}

function selecionarAgente(agente) {
  estado.agente = agente;
  estado.dados = null;
  estado.pagina = 1;
  pintarSegAgente();
  atualizarTudo();
}

function selecionarSecao(secao) {
  document.querySelectorAll('.vg-abas__item').forEach(b => {
    const ativo = b.dataset.secao === secao;
    b.classList.toggle('is-ativo', ativo);
    b.setAttribute('aria-selected', ativo ? 'true' : 'false');
  });
  $('secao-visao').hidden = secao !== 'visao';
  $('secao-qualidade').hidden = secao !== 'qualidade';
  $('secao-auditoria').hidden = secao !== 'auditoria';
  estado.secao = secao;
  esconderTip();
  atualizarTudo();
}

async function atualizarTudo(forcar) {
  if (estado.secao === 'auditoria') await carregarAtendimentos();
  else await carregarMetricas(forcar);
}

// =============================================================================
// Eventos
// =============================================================================
function ligarNavegacao() {
  ligarGraficosColaboradores();
  $('seg-departamento').addEventListener('click', (e) => {
    const b = e.target.closest('[data-departamento]');
    if (b) selecionarDepartamento(b.dataset.departamento);
  });
  $('seg-agente').addEventListener('click', (e) => {
    const b = e.target.closest('[data-agente]');
    if (b) selecionarAgente(b.dataset.agente);
  });
  document.querySelectorAll('.vg-abas__item').forEach(b => {
    b.addEventListener('click', () => selecionarSecao(b.dataset.secao));
  });

  $('filtro-colaborador').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v.indexOf('nome:') === 0) {
      // Um colaborador do time: só avaliações dele (a origem passa a ser "colaboradores").
      estado.colaboradorNome = nomeDoTime(v.slice(5));
      estado.colaborador = estado.colaboradorNome ? 'colaboradores' : null;
    } else {
      estado.colaboradorNome = null;
      estado.colaborador = v === 'todos' ? null : v;
    }
    estado.destaqueColab = null;
    recarregarPorFiltro();
  });
  $('filtro-status').addEventListener('change', (e) => {
    estado.status = e.target.value;
    recarregarPorFiltro();
  });
  $('filtro-avaliado').addEventListener('change', (e) => {
    estado.avaliado = e.target.value;
    recarregarPorFiltro();
  });
  $('filtro-base-data').addEventListener('change', (e) => {
    estado.baseData = e.target.value;
    pintarFiltrosDoDepartamento();
    recarregarPorFiltro();
  });
  $('filtro-criterio').addEventListener('change', (e) => {
    estado.filtroCriterio = e.target.value || null;
    recarregarPorFiltro();
  });
  $('filtro-motivo-falha').addEventListener('change', (e) => {
    estado.filtroMotivoFalha = e.target.value || null;
    recarregarPorFiltro();
  });
  $('filtro-criterio-colaborador').addEventListener('change', (e) => {
    estado.filtroCriterioColaborador = e.target.value || null;
    recarregarPorFiltro();
  });
  $('filtro-falha-colaborador').addEventListener('change', (e) => {
    estado.filtroFalhaColaborador = e.target.value || null;
    recarregarPorFiltro();
  });
  $('filtro-criterio-resultado').addEventListener('change', (e) => {
    estado.filtroCriterioResultado = e.target.value || 'nao_atendido';
    recarregarPorFiltro();
  });
  $('filtro-componente').addEventListener('change', (e) => {
    estado.componente = e.target.value || 'ambos';
    recarregarPorFiltro();
  });
  $('filtro-limite').addEventListener('change', (e) => {
    estado.limite = Number(e.target.value);
    estado.pagina = 1;
    carregarAtendimentos();
  });

  $('filtros-resumo').addEventListener('click', (e) => {
    const alvo = e.target.closest('[data-limpar]');
    if (!alvo) return;
    const qual = alvo.dataset.limpar;
    if (qual === 'colaborador' || qual === 'tudo') { estado.colaborador = null; estado.colaboradorNome = null; estado.destaqueColab = null; $('filtro-colaborador').value = 'todos'; }
    if (qual === 'status' || qual === 'tudo') { estado.status = 'todos'; $('filtro-status').value = 'todos'; }
    if (qual === 'avaliado' || qual === 'tudo') { estado.avaliado = 'sim'; $('filtro-avaliado').value = 'sim'; }
    if (qual === 'base-data' || qual === 'tudo') {
      estado.baseData = estado.departamento === 'sucesso_cliente' ? 'conclusao' : 'criacao';
      $('filtro-base-data').value = estado.baseData;
    }
    if (qual === 'periodo' || qual === 'tudo') aplicarPreset('hoje', true);
    if (qual === 'criterio' || qual === 'tudo') { estado.filtroCriterio = null; $('filtro-criterio').value = ''; }
    if (qual === 'motivo-falha' || qual === 'tudo') { estado.filtroMotivoFalha = null; $('filtro-motivo-falha').value = ''; }
    if (qual === 'criterio-colaborador' || qual === 'tudo') { estado.filtroCriterioColaborador = null; $('filtro-criterio-colaborador').value = ''; }
    if (qual === 'falha-colaborador' || qual === 'tudo') { estado.filtroFalhaColaborador = null; $('filtro-falha-colaborador').value = ''; }
    if (qual === 'criterio-resultado' || qual === 'tudo') { estado.filtroCriterioResultado = 'nao_atendido'; $('filtro-criterio-resultado').value = 'nao_atendido'; }
    if (qual === 'tipo-atendimento' || qual === 'tudo') estado.filtroTipoAtendimento = null;
    if (qual === 'motivo-transferencia' || qual === 'tudo') estado.filtroMotivoTransferencia = null;
    if (qual === 'faixa' || qual === 'tudo') estado.filtroFaixa = null;
    if (qual === 'fila' || qual === 'tudo') estado.filtroFila = null;
    if (qual === 'componente' || qual === 'tudo') { estado.componente = 'ambos'; $('filtro-componente').value = 'ambos'; }
    if (qual === 'tudo') Object.keys(estado.sinais).forEach(k => { estado.sinais[k] = false; });
    if (qual.indexOf('sinal:') === 0) estado.sinais[qual.split(':')[1]] = false;
    recarregarPorFiltro();
  });

  $('chips-auditoria').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sinal]');
    if (!b) return;
    estado.sinais[b.dataset.sinal] = !estado.sinais[b.dataset.sinal];
    estado.pagina = 1;
    atualizarResumoFiltros();
    carregarAtendimentos();
  });

  document.querySelectorAll('#kpis-visao, #kpis-qualidade').forEach(el => {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sinal], [data-status]');
      if (!b) return;
      if (b.dataset.sinal) irParaAtendimentos({ sinal: b.dataset.sinal });
      else irParaAtendimentos({ status: b.dataset.status });
    });
  });

  // Drill-down genérico da Visão geral: KPIs, faixas, alertas e "Onde agir"
  // carregam o filtro em data-drill; data-rolar leva a um bloco da própria aba.
  $('secao-visao').addEventListener('click', (e) => {
    const rolar = e.target.closest('[data-rolar]');
    if (rolar) {
      const alvo = $('bloco-' + rolar.dataset.rolar);
      if (!alvo) return;
      if (window.BX24 && typeof BX24.scrollParentWindow === 'function') BX24.scrollParentWindow(alvo.getBoundingClientRect().top + window.scrollY - 20);
      else alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const b = e.target.closest('[data-drill]');
    if (!b) return;
    try { irParaAtendimentos(JSON.parse(b.dataset.drill || '{}')); } catch (err) { irParaAtendimentos({}); }
  });

  $('tabela-corpo').addEventListener('click', (e) => {
    const fb = e.target.closest('.vg-fb');
    if (fb) { abrirDrawer(fb.dataset.sessao, fb.dataset.cliente); return; }
    const avaliacao = e.target.closest('.vg-avaliacao');
    if (avaliacao) avaliacao.classList.toggle('is-expandida');
  });

  $('drawer-enviar').addEventListener('click', enviarFeedback);
  $('drawer-fechar').addEventListener('click', fecharDrawer);
  $('drawer-cancelar').addEventListener('click', fecharDrawer);
  $('drawer-fundo').addEventListener('click', (e) => { if (e.target === $('drawer-fundo')) fecharDrawer(); });

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-acao="recarregar"]')) atualizarTudo(true);
  });

  $('btn-atualizar').addEventListener('click', () => atualizarTudo(true));
  $('btn-tema').addEventListener('click', alternarTema);
}

// =============================================================================
// Inicialização
// =============================================================================
async function iniciar() {
  $('btn-suporte').href = SUPORTE_URL;
  $('btn-suporte-negado').href = SUPORTE_URL;
  carregarLogos();
  ligarNavegacao();
  ligarPopupPeriodo();
  ligarPopupMais();
  aplicarPreset('hoje', true);

  estado.permissoes = await carregarPermissoes();
  const deps = departamentosPermitidos();
  if (!deps.length) {
    $('sem-acesso').hidden = false;
    if (window.BX24 && BX24.fitWindow) BX24.fitWindow();
    return;
  }
  $('app').hidden = false;
  estado.departamento = deps[0];
  estado.agente = DEPARTAMENTOS[estado.departamento].agentes[0].id;
  pintarSegDepartamento();
  pintarSegAgente();
  pintarFiltrosDoDepartamento();
  atualizarResumoFiltros();
  atualizarTudo();
}

if (window.BX24) {
  BX24.init(() => { iniciar(); if (BX24.fitWindow) BX24.fitWindow(); });
} else {
  document.addEventListener('DOMContentLoaded', iniciar);
}
