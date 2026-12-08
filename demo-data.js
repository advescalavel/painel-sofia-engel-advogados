// =============================================================================
// demo-data.js — conjunto de DEMONSTRAÇÃO do Painel Vigia · Engel Advogados
//
// Usado só quando não há sessão Bitrix24, com ?demo=1, ou quando a API não
// responde. O formato é exatamente o contrato dos endpoints (ver README.md),
// então trocar por dados reais não muda uma linha do app.js.
// Nenhum número aqui é dado real da operação.
// =============================================================================

window.VigiaDemo = (function () {
  'use strict';

  function rng(semente) {
    var s = 0;
    for (var i = 0; i < semente.length; i++) s = (s * 31 + semente.charCodeAt(i)) % 2147483647;
    return function (min, max) {
      s = (s * 1103515245 + 12345) % 2147483647;
      return min + Math.floor((s / 2147483647) * (max - min + 1));
    };
  }

  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function buckets(periodos) {
    var desde = new Date(Math.min.apply(null, periodos.map(function (p) { return +new Date(p.desde); })));
    var ate = new Date(Math.min(Date.now(), Math.max.apply(null, periodos.map(function (p) { return +new Date(p.ate); }))));
    var dias = Math.max(1, Math.round((ate - desde) / 86400000) + 1);

    if (dias > 70) {
      var lista = [];
      var cursor = new Date(desde.getFullYear(), desde.getMonth(), 1);
      while (cursor <= ate && lista.length < 24) {
        lista.push(cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0') + '-01');
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
      return { granularidade: 'mes', chaves: lista, escala: 22 };
    }

    var out = [];
    for (var i = 0; i < Math.min(dias, 31); i++) {
      var d = new Date(desde);
      d.setDate(desde.getDate() + i);
      if (d > ate) break;
      out.push(iso(d));
    }
    if (!out.length) out.push(iso(ate));
    return { granularidade: 'dia', chaves: out, escala: dias <= 1 ? 1 : 2 };
  }

  var MOTIVOS_DESQ = ['Fora da área de atuação', 'Sem documentação mínima', 'Valor da causa inviável', 'Prazo prescrito', 'Já possui advogado', 'Lead duplicado'];
  var OBJECOES = ['Preço / honorários', 'Prazo do processo', 'Vai pensar / falar com a família', 'Desconfiança da IA', 'Já procurou outro escritório', 'Quer garantia de ganho'];
  var MOTIVOS_TRANSF = ['Andamento processual específico', 'Pedido expresso de humano', 'Reclamação sobre o escritório', 'Dúvida financeira / boleto', 'Documento a enviar', 'Falha da IA'];
  var TIPOS_ATEND = ['Andamento processual', 'Dúvidas gerais', 'Golpe do falso advogado'];
  var FALHAS_COM = ['Desqualificação indevida', 'Não transferiu quando deveria', 'Transferência prematura', 'Pulou pergunta obrigatória', 'Promessa indevida', 'Informação inventada'];
  var FALHAS_SC = ['Informação inventada', 'Informação incorreta', 'Ignorou pedido humano', 'Cliente corrigiu a IA', 'Expectativa incorreta', 'Repetição sem evolução'];
  var CRITERIOS_COM = ['Coleta de requisitos', 'Aderência ao roteiro', 'Tratamento de objeção', 'Encaminhamento'];
  var CRITERIOS_SC = ['Compreensão da demanda', 'Precisão da resposta', 'Esforço do cliente', 'Encaminhamento'];
  // Critérios da auditoria humana (colaboradores de Sucesso do Cliente) —
  // nomes ilustrativos, só para exercitar o filtro "Componente avaliado".
  // Mesmos nomes da auditoria humana real (vw_qualidade_humana_sucesso_cliente).
  var CRITERIOS_HUMANO = ['Objetividade', 'Simplicidade', 'Velocidade', 'Previsibilidade', 'Coerência do atendimento', 'Checagem de entendimento'];
  var FALHAS_COLAB = ['Demora no retorno', 'Não registrou o encaminhamento', 'Informação divergente'];
  var NOMES = ['Ana Beatriz Moraes', 'Carlos Eduardo Lima', 'Fernanda Ribeiro', 'Marcos Vinícius Alves', 'Juliana Prado', 'Rafael Antunes', 'Patrícia Nogueira', 'Diego Camargo', 'Larissa Bittencourt', 'Otávio Menezes', 'Simone Vasconcelos', 'Thiago Barreto', 'Camila Deodoro', 'Henrique Salles', 'Vanessa Kuhn', 'Rodrigo Peixoto', 'Bianca Almeida', 'Leandro Furtado', 'Mariana Bastos', 'Gustavo Pinheiro', 'Renata Sampaio', 'Felipe Andrade'];
  var COLABS_COM = ['Bruno Tavares', 'Cíntia Rocha', 'Eduardo Prado'];
  var COLABS_SC = ['Laila Oliveira', 'Mell Ferreira', 'Paula Ventura'];

  var NOME_IA = {
    sdr: 'IA Supervisora SDR',
    fechamento: 'IA Supervisora de Fechamento',
    sucesso: 'IA Supervisora de Sucesso do Cliente'
  };

  function distribuir(rotulos, total, r, campoRotulo, campoValor) {
    var pesos = rotulos.map(function () { return r(4, 20); });
    var soma = pesos.reduce(function (a, b) { return a + b; }, 0);
    return rotulos.map(function (l, i) {
      var o = {};
      o[campoRotulo] = l;
      o[campoValor] = Math.max(1, Math.round((pesos[i] / soma) * total));
      return o;
    }).sort(function (a, b) { return b[campoValor] - a[campoValor]; });
  }


  // Time de Sucesso do Cliente exibido no painel (igual a TIME_SUCESSO_CLIENTE do app.js).
  var TIME_DEMO = ['Ana Bueno', 'Ana Manosso', 'Giovana Campêlo', 'Isabella Almeida', 'Julia Lang', 'Juliana Miranda', 'Matheus Rodrigues', 'Rafaela Espósito'];

  // Fila de conversas — mesmo formato de `fila_operacao` do endpoint de métricas. Fictício.
  function filaOperacaoDemo(soNome) {
    var r = rng('fila|' + new Date().toISOString().slice(0, 13));
    var nomes = soNome ? [soNome] : TIME_DEMO;
    var TRECHOS = [
      ['Já mandei mensagem três vezes e ninguém responde. Vou abrir reclamação no Reclame Aqui.', true, true],
      ['Isso é um absurdo, estou esperando retorno desde a semana passada.', false, true],
      ['Se não tiver resposta hoje vou procurar outro advogado.', true, false],
      ['Cadê a atualização do meu processo? Preciso saber da audiência.', false, true],
      ['Boa tarde, gostaria de saber se já saiu a sentença do meu caso.', false, false]
    ];
    var prioridades = [];
    var por = nomes.map(function (nome, i) {
      var ativas = r(4, 90), aguardando = Math.round(ativas * r(30, 80) / 100);
      var media = aguardando ? r(10, 190) : null;
      var c = { colaborador: nome, ativas: ativas, aguardando: aguardando,
        media_horas_sem_resposta: media, mediana_horas_sem_resposta: media == null ? null : Math.round(media * 0.7),
        maior_espera_horas: media == null ? null : media + r(5, 400),
        mais_24h: Math.round(aguardando * r(0, 60) / 100), mais_168h: Math.round(aguardando * r(0, 15) / 100),
        irritados: r(0, 14), risco_alto: r(0, 2), criticas: 0, altas: 0 };
      var n = r(0, 7);
      for (var j = 0; j < n; j++) {
        var t = TRECHOS[r(0, TRECHOS.length - 1)];
        var horas = r(0, 4) === 0 ? null : r(20, 700);
        var pontos = (t[1] ? 40 : 0) + (t[2] ? 20 : 0) + (horas == null ? 0 : horas >= 720 ? 25 : horas >= 168 ? 20 : horas >= 72 ? 15 : horas >= 24 ? 5 : 0) + (r(0, 2) === 0 ? 5 : 0);
        if (pontos < 30) pontos = 30;
        var prio = pontos >= 50 ? 'critica' : 'alta';
        if (prio === 'critica') c.criticas++; else c.altas++;
        prioridades.push({ session_id: String(370000 + i * 100 + j), chat_id: String(830000 + i * 100 + j), deal_id: r(0, 5) ? String(490000 + i * 100 + j) : null,
          cliente: 'Cliente demonstração ' + (i * 10 + j + 1), colaborador: nome, tipo_atendimento: 'andamento_processual',
          prioridade: prio, prioridade_pontos: pontos, aguardando: horas != null, horas_sem_resposta: horas,
          msgs_cliente_aguardando: r(1, 4), risco_alto: t[1], irritacao: t[2], insatisfacao: false,
          trecho_evidencia: t[1] || t[2] ? t[0] : null, ultima_msg_cliente: t[0] });
      }
      return c;
    });
    var soma = function (k) { return por.reduce(function (a, c) { return a + (c[k] || 0); }, 0); };
    var ag = por.filter(function (c) { return c.aguardando; });
    var media = ag.length ? Math.round(ag.reduce(function (a, c) { return a + c.media_horas_sem_resposta * c.aguardando; }, 0) / Math.max(1, soma('aguardando'))) : null;
    return {
      gerado_em: new Date().toISOString(), janela_dias: 30,
      resumo: { ativas: soma('ativas'), aguardando: soma('aguardando'), media_horas_sem_resposta: media, mediana_horas_sem_resposta: media == null ? null : Math.round(media * 0.7),
        mais_24h: soma('mais_24h'), mais_168h: soma('mais_168h'), irritados: soma('irritados'), risco_alto: soma('risco_alto'),
        criticas: soma('criticas'), altas: soma('altas'), medias: r(20, 90) },
      por_colaborador: por.sort(function (a, b) { return b.aguardando - a.aguardando; }),
      prioridades: prioridades.sort(function (a, b) { return b.prioridade_pontos - a.prioridade_pontos; })
    };
  }

  // Qualidade dos colaboradores (Sucesso do Cliente) — mesmo formato de
  // `colaboradores_qualidade` do endpoint de métricas. Valores fictícios.
  function colaboradoresQualidadeDemo(r, soNome) {
    var nomes = TIME_DEMO.slice();
    var pesos = { Objetividade: 15, Simplicidade: 10, Velocidade: 30, Previsibilidade: 15, 'Coerência do atendimento': 20, 'Checagem de entendimento': 10 };
    function mediaCrit(avals, base) {
      // algumas combinações não se aplicam: a média fica nula (nunca zero)
      if (r(0, 9) === 0) return { media: null, quantidade: 0 };
      var q = Math.max(1, Math.round(avals * (r(45, 95) / 100)));
      return { media: Math.min(100, Math.max(0, base + r(-14, 12))), quantidade: q };
    }
    var colaboradores = nomes.map(function (nome, i) {
      var avals = i === 2 ? 3 : r(8, 60);
      var base = r(52, 96);
      var criterios = CRITERIOS_HUMANO.map(function (c) {
        var m = mediaCrit(avals, base);
        return { criterio: c, media: m.media, quantidade: m.quantidade };
      });
      var validos = criterios.filter(function (c) { return c.media != null; });
      var somaPeso = validos.reduce(function (a, c) { return a + pesos[c.criterio]; }, 0);
      var nota = somaPeso ? validos.reduce(function (a, c) { return a + c.media * pesos[c.criterio]; }, 0) / somaPeso / 100 * 4 : null;
      return { colaborador: nome, avaliacoes: avals, media_nota: nota == null ? null : Math.round(nota * 100) / 100, criterios: criterios };
    });
    if (soNome) colaboradores = colaboradores.filter(function (c) { return c.colaborador === soNome; });
    var totalAvals = colaboradores.reduce(function (a, c) { return a + c.avaliacoes; }, 0);
    var equipeCrit = CRITERIOS_HUMANO.map(function (nome, k) {
      var q = 0, s = 0;
      colaboradores.forEach(function (c) { var x = c.criterios[k]; if (x.media != null) { q += x.quantidade; s += x.media * x.quantidade; } });
      return { criterio: nome, media: q ? Math.round(s / q * 10) / 10 : null, quantidade: q };
    });
    var notaEquipe = colaboradores.reduce(function (a, c) { return a + (c.media_nota || 0) * c.avaliacoes; }, 0) / Math.max(1, totalAvals);
    return {
      escala_max: 4,
      criterios: CRITERIOS_HUMANO.slice(),
      colaboradores: colaboradores,
      equipe: soNome ? null : { avaliacoes: totalAvals, media_nota: Math.round(notaEquipe * 100) / 100, criterios: equipeCrit },
      fora_do_grafico: { sem_colaborador_identificado: r(0, 6), outros_colaboradores: r(0, 9), escala_anterior: r(0, 8) }
    };
  }

  function metricas(agente, periodos, opcoes) {
    var componente = (opcoes && opcoes.componente) || 'ambos';
    var b = buckets(periodos);
    var r = rng(agente + '|' + componente + '|' + b.chaves.join(''));

    var serie = b.chaves.map(function (chave) {
      var atend = r(5, 14) * b.escala;
      var qual = Math.round(atend * (r(38, 62) / 100));
      var desq = Math.max(0, atend - qual - r(0, 2));
      var fech = Math.round(qual * (r(22, 46) / 100));
      var resolvidos = Math.round(atend * (r(62, 88) / 100));
      var humanos = Math.round(atend * (r(10, 26) / 100));
      var temIa = componente !== 'humano';
      var temHumano = componente !== 'ia';
      return {
        // Sucesso do Cliente — nota média por desfecho e alertas por bucket.
        atendidos_humano: humanos,
        nota_media_resolvidos: agente === 'sucesso' && temIa ? r(76, 94) : null,
        nota_media_transferidos: agente === 'sucesso' && temIa ? r(58, 82) : null,
        nota_media_humano: agente === 'sucesso' && temHumano && humanos ? r(64, 90) : null,
        alertas_janela_24h: r(0, 3) * (b.escala > 2 ? 3 : 1),
        alertas_sem_resposta: r(0, 5) * (b.escala > 2 ? 3 : 1),
        alertas_insatisfacao: r(0, 2) * (b.escala > 2 ? 3 : 1),
        bucket: chave,
        atendimentos: atend,
        qualificados: qual,
        desqualificados: desq,
        fechados: fech,
        nao_fechados: Math.max(0, qual - fech),
        resolvidos: resolvidos,
        transferidos: Math.max(0, atend - resolvidos)
      };
    });

    function soma(k) { return serie.reduce(function (a, d) { return a + d[k]; }, 0); }
    function pct(p, t) { return t ? Math.round((p / t) * 1000) / 10 : 0; }

    var atendimentos = soma('atendimentos');
    var qualificados = soma('qualificados');
    var desqualificados = soma('desqualificados');
    var fechados = soma('fechados');
    var resolvidos = soma('resolvidos');
    var transferidos = soma('transferidos');

    var faixas = [
      { chave: 'f0_59', rotulo: '0–59' },
      { chave: 'f60_74', rotulo: '60–74' },
      { chave: 'f75_89', rotulo: '75–89' },
      { chave: 'f90_100', rotulo: '90–100' }
    ];
    var serieScore = serie.map(function (d) {
      var base = Math.max(1, Math.round(d.atendimentos * 0.8));
      var f0 = Math.round(base * (r(4, 14) / 100));
      var f60 = Math.round(base * (r(12, 24) / 100));
      var f75 = Math.round(base * (r(28, 40) / 100));
      return { bucket: d.bucket, f0_59: f0, f60_74: f60, f75_89: f75, f90_100: Math.max(0, base - f0 - f60 - f75) };
    });
    var avaliados = serieScore.reduce(function (a, d) { return a + d.f0_59 + d.f60_74 + d.f75_89 + d.f90_100; }, 0);
    var falhasLista = agente === 'sucesso' ? FALHAS_SC : FALHAS_COM;
    var comFalha = Math.round(avaliados * (r(9, 18) / 100));
    // O back-end real inclui uma linha "Nenhuma" para os atendimentos sem
    // falha crítica; reproduzimos isso aqui para exercitar o filtro no painel.
    var semFalha = Math.max(0, avaliados - comFalha);

    var base = {
      demo: true,
      agente: agente,
      granularidade: b.granularidade,
      serie: serie,
      // taxa_aprovacao_pct = % dos atendimentos avaliados em que o critério foi
      // cumprido; quantidade_avaliada = em quantos atendimentos esse critério
      // pôde ser avaliado (alguns não se aplicam a todo atendimento).
      criterios: criteriosDemo(agente, componente, r, avaliados),
      falha_critica: distribuir(falhasLista, comFalha, r, 'motivo', 'quantidade').concat(
        semFalha ? [{ motivo: 'Nenhuma', quantidade: semFalha }] : []
      ),
      distribuicao_score_faixas: faixas,
      distribuicao_score_serie: serieScore,
      kpis: {
        total_atendimentos: atendimentos,
        avaliados: avaliados,
        com_falha_critica: comFalha,
        janela_2h_agora: r(2, 9),
        sem_resposta_60min_agora: r(3, 14),
        efetividade_media_pct: r(72, 93)
      }
    };

    if (agente === 'sucesso') {
      base.colaboradores_qualidade = colaboradoresQualidadeDemo(r, opcoes && opcoes.colaboradorNome);
      base.fila_operacao = filaOperacaoDemo(opcoes && opcoes.colaboradorNome);
    }

    if (agente === 'sdr' || agente === 'fechamento') {
      base.kpis.qualificacoes = qualificados;
      base.kpis.taxa_qualificacao_pct = pct(qualificados, atendimentos);
      base.kpis.desqualificados = desqualificados;
      base.motivos_desqualificacao = distribuir(MOTIVOS_DESQ, desqualificados, r, 'motivo', 'quantidade');
      base.objecoes = distribuir(OBJECOES, Math.round(atendimentos * 0.55), r, 'objecao', 'quantidade');
    }
    if (agente === 'fechamento') {
      base.kpis.fechamentos = fechados;
      base.kpis.taxa_fechamento_pct = pct(fechados, qualificados);
    }
    if (agente === 'sucesso') {
      // Faixas gerenciais da classificação final (Crítico/Regular/Bom/Excelente).
      base.distribuicao_classificacao_serie = serie.map(function (d) {
        var total = Math.max(1, Math.round(d.atendimentos * 0.8));
        var critico = Math.round(total * (r(3, 12) / 100));
        var regular = Math.round(total * (r(10, 20) / 100));
        var bom = Math.round(total * (r(28, 40) / 100));
        return { bucket: d.bucket, critico: critico, regular: regular, bom: bom, excelente: Math.max(0, total - critico - regular - bom) };
      });
      base.kpis.atendimentos_criticos = base.distribuicao_classificacao_serie.reduce(function (a, d) { return a + d.critico; }, 0);
      base.kpis.resolvidos = resolvidos;
      base.kpis.taxa_resolucao_pct = pct(resolvidos, atendimentos);
      base.kpis.transferidos = transferidos;
      base.kpis.transferidos_sem_atendimento = r(2, 11);
      base.kpis.clientes_insatisfeitos = r(1, 8);
      base.kpis.falhas_ia = comFalha;
      base.motivos_transferencia = distribuir(MOTIVOS_TRANSF, transferidos, r, 'motivo', 'quantidade');
      base.tipos_atendimento = distribuir(TIPOS_ATEND, atendimentos, r, 'tipo', 'quantidade').map(function (t) {
        t.nota_media = r(58, 92);
        return t;
      });
    }
    return base;
  }

  function criteriosDemo(agente, componente, r, avaliados) {
    function lista(nomes, origem) {
      return nomes.map(function (c) {
        return { criterio: c, componente: origem, taxa_aprovacao_pct: r(58, 95), quantidade_avaliada: Math.round(avaliados * (r(70, 100) / 100)) };
      });
    }
    if (agente !== 'sucesso') return lista(CRITERIOS_COM, 'ia');
    if (componente === 'ia') return lista(CRITERIOS_SC, 'ia');
    if (componente === 'humano') return lista(CRITERIOS_HUMANO, 'humano');
    return lista(CRITERIOS_SC, 'ia').concat(lista(CRITERIOS_HUMANO, 'humano'));
  }

  // atendido: true | false | null (não se aplica — excluído do cálculo).
  function criteriosDoItem(nomes, r, forcarFalha) {
    var lista = nomes.map(function (c, i) {
      var sorteio = r(0, 100);
      return { criterio: c, atendido: sorteio < 8 && i > 0 ? null : sorteio < 80 };
    });
    if (forcarFalha && !lista.some(function (c) { return c.atendido === false; })) lista[r(0, lista.length - 1)].atendido = false;
    return lista;
  }

  // Filtro da fila de conversas (drill-down do bloco "Agora"): mesmo recorte e
  // mesma contagem do quadro por colaborador, ordenado pela espera.
  var CAMPO_FILA = { ativas: 'ativas', aguardando: 'aguardando', mais_24h: 'mais_24h', mais_72h: 'mais_24h', mais_168h: 'mais_168h',
    irritados: 'irritados', risco_alto: 'risco_alto', critica: 'criticas', alta: 'altas', critica_alta: null };
  function atendimentosFila(params) {
    var fila = filaOperacaoDemo(null);
    var r = rng('fila-lista|' + params.fila);
    var alvo = params.fila_colaborador || null;
    var itens = [];
    fila.por_colaborador.forEach(function (c, ci) {
      if (alvo && c.colaborador !== alvo) return;
      var prios = fila.prioridades.filter(function (p) {
        return p.colaborador === c.colaborador && (params.fila === 'critica_alta' || params.fila === 'critica' && p.prioridade === 'critica' || params.fila === 'alta' && p.prioridade === 'alta');
      });
      var n = CAMPO_FILA[params.fila] ? c[CAMPO_FILA[params.fila]] : prios.length;
      for (var j = 0; j < n; j++) {
        var p = prios[j];
        var minimo = params.fila === 'mais_168h' ? 168 : params.fila === 'mais_24h' ? 24 : params.fila === 'mais_72h' ? 72 : 1;
        var aguardando = p ? p.aguardando : (params.fila === 'ativas' ? r(0, 100) < 50 : true);
        var horas = p ? p.horas_sem_resposta : (aguardando ? r(minimo, Math.max(minimo + 10, 400)) : null);
        var irr = p ? p.irritacao : (params.fila === 'irritados' || params.fila === 'risco_alto');
        var risco = p ? p.risco_alto : params.fila === 'risco_alto';
        var d = new Date(Date.now() - (horas || r(2, 200)) * 3600000 - r(1, 30) * 86400000);
        itens.push({
          session_id: p ? p.session_id : 'fila-' + ci + '-' + j, chat_id: p ? p.chat_id : String(860000 + ci * 100 + j),
          contact_name: p ? p.cliente : NOMES[(ci * 7 + j) % NOMES.length], responsavel: c.colaborador, origem: 'colaboradores',
          started_at: d.toISOString(), finished_at: null, status: 'em_andamento', tipo_atendimento: TIPOS_ATEND[j % 3],
          score_efetividade: null, falha_critica: null, insatisfacao: false, feedbacks: { total: 0, ultimo: null },
          fila: {
            prioridade: p ? p.prioridade : (horas >= 168 ? 'media' : 'baixa'), aguardando: aguardando, horas_sem_resposta: horas,
            msgs_cliente_aguardando: p ? p.msgs_cliente_aguardando : r(1, 3), risco_alto: risco, irritacao: irr, insatisfacao: false,
            trecho_evidencia: p ? p.trecho_evidencia : (irr ? 'Isso é um absurdo, estou esperando retorno desde a semana passada.' : null),
            deal_id: p ? p.deal_id : String(495000 + ci * 100 + j)
          }
        });
      }
    });
    itens.sort(function (a, b) { return (b.fila.horas_sem_resposta || -1) - (a.fila.horas_sem_resposta || -1); });
    var limite = Number(params.limite) || 25, pagina = Number(params.pagina) || 1;
    return {
      demo: true, total: itens.length, recorte: 'fila_agora',
      contadores: { sem_resposta_60min: 0, falha_ia: 0, janela_2h: 0, com_feedback: 0, insatisfacao: 0 },
      opcoes_filtro: { criterios_ia: CRITERIOS_SC, criterios_colaborador: CRITERIOS_HUMANO,
        falhas_ia: FALHAS_SC.map(function (m) { return { motivo: m, quantidade: 0 }; }),
        falhas_colaborador: FALHAS_COLAB.map(function (m) { return { motivo: m, quantidade: 0 }; }) },
      itens: itens.slice((pagina - 1) * limite, pagina * limite)
    };
  }

  function atendimentos(agente, params) {
    if (agente === 'sucesso' && params.fila && params.fila in CAMPO_FILA) return atendimentosFila(params);
    var r = rng(agente + '|lista');
    var isSC = agente === 'sucesso';
    var itens = [];
    var total = isSC ? 96 : 72;

    for (var i = 0; i < total; i++) {
      var d = new Date();
      d.setDate(d.getDate() - r(0, 24));
      d.setHours(r(8, 19), r(0, 59), 0, 0);
      var qualificado = r(0, 100) < 55;
      var resolvido = r(0, 100) < 74;
      var temFalha = r(0, 100) < 22;
      var falha = temFalha ? (isSC ? FALHAS_SC : FALHAS_COM)[r(0, 5)] : null;
      var nFb = isSC && r(0, 100) < 34 ? r(1, 4) : 0;
      var ehIa = r(0, 100) < 62;

      var item = {
        session_id: 'engel-' + agente + '-' + (1200 + i),
        chat_id: String(41000 + i),
        contact_name: NOMES[i % NOMES.length],
        responsavel: ehIa ? NOME_IA[agente] : (isSC ? COLABS_SC[i % 3] : COLABS_COM[i % 3]),
        origem: ehIa ? 'ia' : 'colaboradores',
        started_at: d.toISOString(),
        score_efetividade: r(0, 100) < 18 ? r(28, 59) : r(62, 98),
        falha_critica: falha,
        janela_2h: r(0, 100) < 9,
        sem_resposta_60min: r(0, 100) < 17,
        justificativa_avaliacao: falha
          ? 'A IA afirmou andamento sem confirmar na base do processo e seguiu a conversa sem corrigir. Ação recomendada: reforçar a checagem antes de afirmar andamento.'
          : 'Atendimento dentro do padrão: coleta completa, tom adequado e encaminhamento correto.'
      };

      // Critérios avaliados pela Supervisora neste atendimento (IA).
      item.criterios = criteriosDoItem(isSC ? CRITERIOS_SC : CRITERIOS_COM, r, temFalha);

      if (isSC) {
        var concluido = r(0, 100) < 82;
        if (concluido) {
          var fim = new Date(d.getTime() + r(6, 260) * 60000);
          item.finished_at = fim.toISOString();
        } else {
          item.finished_at = null;
        }
        item.tipo_atendimento = TIPOS_ATEND[r(0, 100) < 52 ? 0 : (r(0, 100) < 70 ? 1 : 2)];
        item.status = !concluido ? 'em_andamento'
          : (resolvido ? 'resolvido' : (r(0, 100) < 40 ? 'transferido_sem_atendimento' : 'transferido'));
        item.motivo_transferencia = resolvido ? null : MOTIVOS_TRANSF[r(0, 5)];
        item.insatisfacao = r(0, 100) < 11;
        // Avaliação do colaborador (auditoria humana) quando houve humano.
        if (!ehIa || item.status === 'transferido') {
          var colab = COLABS_SC[i % 3];
          var critsHumano = criteriosDoItem(CRITERIOS_HUMANO, r, false);
          // Nova metodologia: nota de 0 a 4 (2 casas). Apenas por demonstração, vem da taxa de critérios atendidos.
          var pctColab = 100 * critsHumano.filter(function (c) { return c.atendido; }).length / (critsHumano.filter(function (c) { return c.atendido !== null; }).length || 1);
          var notaColab = Math.round(pctColab / 100 * 4 * 100) / 100;
          item.avaliacao_colaborador = {
            responsavel: colab,
            score_efetividade: notaColab,
            escala_score: 4,
            justificativa_avaliacao: pctColab >= 70 ? 'Retorno no prazo e demanda resolvida.' : 'Demorou a responder e não registrou o encaminhamento.',
            falha_critica: pctColab < 70 ? FALHAS_COLAB[i % FALHAS_COLAB.length] : null,
            auditado: true,
            criterios: critsHumano
          };
        }
        item.feedbacks = {
          total: nFb,
          ultimo: nFb ? { autor: 'Laila Oliveira', criado_em: d.toISOString(), texto: 'Confirmar com a Mell se o cliente recebeu retorno depois da transferência.' } : null
        };
      } else {
        item.status = qualificado ? (agente === 'fechamento' && r(0, 100) < 42 ? 'fechado' : 'qualificado') : 'desqualificado';
        item.motivo_desqualificacao = qualificado ? null : MOTIVOS_DESQ[r(0, 5)];
        item.objecao = r(0, 100) < 58 ? OBJECOES[r(0, 5)] : null;
        item.feedbacks = { total: 0, ultimo: null };
      }
      itens.push(item);
    }

    // Espelha o backend: em "Somente colaboradores" (Sucesso do Cliente) a nota da linha é a do colaborador
    // (nova metodologia, 0 a 4); nos demais modos a nota da linha é a da IA (0 a 100).
    if (isSC && params.colaborador === 'colaboradores') {
      itens = itens.map(function (a) {
        var av = a.avaliacao_colaborador;
        return Object.assign({}, a, { score_efetividade: av ? av.score_efetividade : null, escala_score: 4, auditado: !!av });
      });
    }
    var filtrados = itens.filter(function (a) {
      if (params.sem_resposta_60min && !a.sem_resposta_60min) return false;
      if (params.falha_ia && !a.falha_critica) return false;
      if (params.janela_2h && !a.janela_2h) return false;
      if (params.com_feedback && !(a.feedbacks && a.feedbacks.total)) return false;
      if (params.insatisfacao && !a.insatisfacao) return false;
      if (params.motivo_falha && a.falha_critica !== params.motivo_falha) return false;
      if (params.tipo_atendimento && a.tipo_atendimento !== params.tipo_atendimento) return false;
      if (params.motivo_transferencia && a.motivo_transferencia !== params.motivo_transferencia) return false;
      // Faixa sempre em % da nota máxima (a nota do colaborador é 0-4; a da IA, 0-100).
      var notaPct = a.score_efetividade == null ? null : (a.escala_score === 4 ? a.score_efetividade * 25 : a.score_efetividade);
      if (params.score_min != null && (notaPct == null || notaPct < Number(params.score_min))) return false;
      if (params.score_max != null && (notaPct == null || notaPct >= Number(params.score_max) + 1)) return false;
      if (params.status && params.status !== 'todos') {
        if (params.status === 'concluido') {
          if (a.status === 'em_andamento') return false;
        } else if (a.status !== params.status) return false;
      }
      if (params.base_data === 'conclusao' && !a.finished_at) return false;
      if (params.colaborador && params.colaborador !== 'todos' && a.origem !== params.colaborador) return false;
      if (params.criterio && !criterioConfere(a.criterios, params.criterio, params.criterio_resultado)) return false;
      var av = a.avaliacao_colaborador;
      if (params.criterio_colaborador && !(av && criterioConfere(av.criterios, params.criterio_colaborador, params.criterio_resultado))) return false;
      if (params.falha_colaborador) {
        var fc = av && av.falha_critica;
        if (params.falha_colaborador === '__qualquer__' ? !fc : fc !== params.falha_colaborador) return false;
      }
      return true;
    }).sort(function (a, b) {
      var campo = params.base_data === 'conclusao' ? 'finished_at' : 'started_at';
      return new Date(b[campo] || b.started_at) - new Date(a[campo] || a.started_at);
    });

    var limite = Number(params.limite) || 25;
    var pagina = Number(params.pagina) || 1;

    return {
      demo: true,
      total: filtrados.length,
      contadores: {
        sem_resposta_60min: itens.filter(function (a) { return a.sem_resposta_60min; }).length,
        falha_ia: itens.filter(function (a) { return !!a.falha_critica; }).length,
        janela_2h: itens.filter(function (a) { return a.janela_2h; }).length,
        com_feedback: itens.filter(function (a) { return a.feedbacks && a.feedbacks.total; }).length,
        insatisfacao: itens.filter(function (a) { return a.insatisfacao; }).length
      },
      opcoes_filtro: {
        criterios_ia: isSC ? CRITERIOS_SC : CRITERIOS_COM,
        criterios_colaborador: isSC ? CRITERIOS_HUMANO : [],
        falhas_ia: (isSC ? FALHAS_SC : FALHAS_COM).map(function (m) { return { motivo: m, quantidade: 0 }; }),
        falhas_colaborador: isSC ? FALHAS_COLAB.map(function (m) { return { motivo: m, quantidade: 0 }; }) : []
      },
      itens: filtrados.slice((pagina - 1) * limite, pagina * limite)
    };
  }

  // Mesmo critério do endpoint: 'nao_atendido' (padrão), 'atendido' ou 'avaliado'.
  function criterioConfere(lista, nome, resultado) {
    var c = (lista || []).filter(function (x) { return x.criterio === nome; })[0];
    if (!c || c.atendido === null || c.atendido === undefined) return false;
    if (resultado === 'avaliado') return true;
    if (resultado === 'atendido') return c.atendido === true;
    return c.atendido === false;
  }

  var threads = {};

  function feedbacks(sessionId, totalConhecido) {
    if (!threads[sessionId]) {
      var r = rng(sessionId + '|fb');
      var textos = [
        'A IA respondeu andamento sem checar a última movimentação. Pedi para a Mell revisar o prompt.',
        'Cliente ficou satisfeito no fim, mas a resposta demorou. Vale olhar o tempo de primeira resposta.',
        'Transferência correta, porém o colaborador só respondeu no dia seguinte.',
        'Reforcei com a equipe o roteiro de golpe do falso advogado neste caso.'
      ];
      var itens = [];
      for (var i = 0; i < (totalConhecido || 0); i++) {
        var d = new Date();
        d.setDate(d.getDate() - (totalConhecido - i) * r(1, 3));
        itens.push({ id: sessionId + '-fb-' + (i + 1), autor: 'Laila Oliveira', criado_em: d.toISOString(), texto: textos[i % textos.length] });
      }
      threads[sessionId] = itens;
    }
    return { session_id: sessionId, itens: threads[sessionId].slice() };
  }

  function novoFeedback(sessionId, texto, autor) {
    if (!threads[sessionId]) threads[sessionId] = [];
    var item = { id: sessionId + '-fb-' + (threads[sessionId].length + 1), autor: autor || 'Laila Oliveira', criado_em: new Date().toISOString(), texto: texto };
    threads[sessionId].push(item);
    return item;
  }

  // Perfil de demonstração: gestão com os dois departamentos.
  var permissoes = {
    demo: true,
    usuario: { id: 'demo', nome: 'Usuário de demonstração' },
    departamentos: ['comercial', 'sucesso_cliente'],
    pode_dar_feedback: true
  };

  return {
    permissoes: permissoes,
    metricas: metricas,
    atendimentos: atendimentos,
    feedbacks: feedbacks,
    novoFeedback: novoFeedback
  };
})();
